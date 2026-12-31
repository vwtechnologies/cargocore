<?php

namespace App\Modules\Cheques;

use App\Models\Cheque;
use App\Models\LedgerVoucher;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Modules\Access\Access;
use App\Modules\Ledgers\Vouchers;
use App\Modules\Shared\Audit;
use App\Modules\Shared\DomainRules;
use App\Modules\Shared\VisibleRecords;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * The steps a cheque goes through after it is entered.
 *
 * - Received: In Hand → Deposited → Cleared. It may bounce (and be deposited again), go back to the party or be cancelled.
 *   Present records a visit to the bank: accepted, it is deposited; refused, it stays where it was with the reason.
 * - Issued: Issued → Presented → Cleared. It may bounce, be stopped or be cancelled.
 *
 * Clearing posts the cheque through the payment entry, so every ledger rule still applies: one line to the party's
 * khata, or one line per party when the cheque is split. Undo steps back once; undoing a clearing deletes its entry,
 * and undoing on a refused cheque removes that visit to the bank.
 * Each step, and each change to the split, is a cheque edit in the history, so maker-checker holds it like any other
 * save.
 */
class ChequeActions
{
    public const ACTIONS = ['deposit', 'present', 'clear', 'bounce', 'return', 'stop', 'cancel', 'undo'];

    /** The stage each step moves a cheque to. */
    private const TARGETS = ['deposit' => 'deposited', 'present' => 'presented', 'clear' => 'cleared', 'bounce' => 'bounced', 'return' => 'returned', 'stop' => 'stopped', 'cancel' => 'cancelled'];

    /**
     * The steps that can be taken on the cheque now.
     *
     * @return list<string>
     */
    public static function available(Cheque $cheque): array
    {
        $issued = $cheque->isIssued();

        return match ($cheque->stage) {
            'in_hand', 'issued', 'bounced' => $issued ? ['present', 'stop', 'cancel'] : ['present', 'deposit', 'return', 'cancel', ...($cheque->wasRefused() ? ['undo'] : [])],
            'deposited', 'presented' => ['clear', 'bounce', 'undo'],
            'cleared', 'returned', 'stopped', 'cancelled' => ['undo'],
            default => [],
        };
    }

    public static function perform(Request $request, int $chequeId, string $action): Cheque
    {
        $user = $request->user();
        Access::authorize($user, 'cheques', 'update');
        abort_unless(in_array($action, self::ACTIONS, true), 404);
        $data = $request->validate([
            'version' => ['required', 'integer'],
            'date' => [Rule::requiredIf($action !== 'undo'), 'nullable', 'date_format:Y-m-d'],
            'note' => ['nullable', 'string', 'max:1000'],
            'deposit_account_id' => [Rule::requiredIf($action === 'deposit'), 'nullable', 'integer', 'min:1'],
            'bank_statement_line_id' => ['nullable', 'integer', 'min:1'],
            'result' => ['nullable', Rule::in(Cheque::PRESENTATION_RESULTS)],
            'reason' => ['nullable', Rule::in(Cheque::REFUSAL_REASONS)],
        ], [
            'date.required' => 'Enter the date.',
            'deposit_account_id.required' => 'Select the account the cheque is deposited into.',
        ]);

        return DB::transaction(function () use ($request, $user, $chequeId, $action, $data): Cheque {
            $cheque = Access::query('cheques', $user)->lockForUpdate()->findOrFail($chequeId);
            abort_if($cheque->version !== (int) $data['version'], 409, 'This cheque was changed by someone else. Reload it first.');
            if (! in_array($action, self::available($cheque), true)) {
                DomainRules::fail('action', 'This cheque is '.mb_strtolower(Cheque::STAGES[$cheque->stage] ?? $cheque->stage).', so this step isn\'t possible now.');
            }
            $before = $cheque->toArray();
            $date = $data['date'] ?? null;
            if ($date !== null && $date < $cheque->received_on?->format('Y-m-d')) {
                DomainRules::fail('date', 'The date can\'t be before the cheque was '.($cheque->isIssued() ? 'issued' : 'received').'.');
            }

            if ($action === 'undo') {
                self::undo($request, $cheque);
            } elseif ($action === 'present' && ! $cheque->isIssued()) {
                self::presentAtBank($cheque, $data, $date);
            } else {
                match ($action) {
                    'deposit' => self::deposit($cheque, (int) $data['deposit_account_id'], $date, $data['note'] ?? null),
                    'present' => self::present($cheque, $date),
                    'clear' => self::clear($request, $cheque, $date, $data['bank_statement_line_id'] ?? null),
                    default => null,
                };
                $cheque->stage = self::TARGETS[$action];
                $cheque->stage_date = $date;
                $cheque->stage_note = $data['note'] ?? null;
            }
            $cheque->version++;
            $cheque->save();
            $cheque->refresh();
            Audit::record('update', 'cheques', $cheque->id, $before, $cheque->toArray(), $cheque->companyId(), $cheque->code);

            return $cheque;
        });
    }

    /**
     * Records a received cheque being taken to the bank. When the bank takes it, it is deposited in the same step.
     * When the bank refuses it, only the visit and its reason are kept, so the cheque can be presented again.
     *
     * @param  array<string, mixed>  $data
     */
    private static function presentAtBank(Cheque $cheque, array $data, string $date): void
    {
        $result = $data['result'] ?? DomainRules::fail('result', 'Select whether the bank took the cheque.');
        $accountId = (int) ($data['deposit_account_id'] ?? DomainRules::fail('deposit_account_id', 'Select the account the cheque was presented for.'));
        $note = trim((string) ($data['note'] ?? '')) ?: null;
        if ($result === 'Deposited') {
            self::deposit($cheque, $accountId, $date, $note);
            $cheque->stage = 'deposited';
            $cheque->stage_date = $date;
            $cheque->stage_note = $note;

            return;
        }
        $reason = $data['reason'] ?? DomainRules::fail('reason', 'Select why the bank refused the cheque.');
        if ($reason === 'Other' && $note === null) {
            DomainRules::fail('note', 'Write what the bank said.');
        }
        self::addPresentation($cheque, self::ourAccount($accountId), $date, 'Refused', $reason, $note);
    }

    private static function addPresentation(Cheque $cheque, PersonBankAccount $account, string $date, string $result, ?string $reason, ?string $note): void
    {
        $cheque->presentations = [...($cheque->presentations ?? []), ['date' => $date, 'deposit_account_id' => $account->id, 'result' => $result, 'reason' => $reason, 'note' => $note]];
    }

    private static function ourAccount(int $accountId): PersonBankAccount
    {
        return PersonBankAccount::with('branch')->where('status', true)->where('is_our_account', true)->find($accountId)
            ?? DomainRules::fail('deposit_account_id', 'Select one of our active accounts.');
    }

    private static function deposit(Cheque $cheque, int $accountId, string $date, ?string $note): void
    {
        $account = self::ourAccount($accountId);
        self::addPresentation($cheque, $account, $date, 'Deposited', null, $note);
        $cheque->deposit_account_id = $account->id;
        $cheque->clearing_type = Cheque::clearingTypeFor($cheque->bank_id, $account) ?? $cheque->clearing_type;
        $cheque->deposited_on = $date;
    }

    private static function present(Cheque $cheque, string $date): void
    {
        if ($cheque->person_bank_account_id === null) {
            DomainRules::fail('action', 'Choose the account the cheque is drawn on before presenting it.');
        }
        $cheque->deposited_on = $date;
    }

    /**
     * Posts the cheque as one payment entry: one line for the party's khata, or one per split line. All lines go
     * through our account together, so they are matched to one statement row for the cheque's amount.
     */
    private static function clear(Request $request, Cheque $cheque, string $date, ?int $statementLineId): void
    {
        Access::authorize($request->user(), 'ledgers', 'create');
        if ($cheque->deposited_on !== null && $date < $cheque->deposited_on->format('Y-m-d')) {
            DomainRules::fail('date', 'The cheque can\'t clear before it was '.($cheque->isIssued() ? 'presented' : 'deposited').'.');
        }
        if ($cheque->isSplit() && bccomp($cheque->splitTotal(), (string) $cheque->amount, 2) !== 0) {
            DomainRules::fail('action', 'The split adds up to '.number_format((float) $cheque->splitTotal(), 2).' but the cheque is for '.number_format((float) $cheque->amount, 2).'. Finish the split before clearing.');
        }
        if (! $cheque->isSplit() && $cheque->person_classification_id === null) {
            DomainRules::fail('action', 'Choose the party\'s khata, or split the cheque between parties, before clearing.');
        }
        $accountId = $cheque->isIssued() ? $cheque->person_bank_account_id : $cheque->deposit_account_id;
        $particulars = self::particulars($cheque);
        $lines = [];
        foreach ($cheque->postingLines() as $index => $line) {
            $comment = trim($particulars.(empty($line['comment']) ? '' : ' · '.$line['comment']));
            $lines[] = [
                'party_person_id' => $line['party_person_id'],
                'person_classification_id' => $line['person_classification_id'],
                'person_bank_account_id' => $accountId,
                'payment_mode' => 'cheque',
                'amount' => $line['amount'],
                'bank_comment' => $comment,
                'party_comment' => $comment,
                'bank_statement_line_id' => $index === 0 ? $statementLineId : null,
            ];
        }
        $payload = [
            'entry_date' => $date,
            'direction' => $cheque->isIssued() ? 'paid' : 'received',
            'combine_bank' => count($lines) > 1,
            'lines' => $lines,
        ];
        try {
            $voucher = Vouchers::save(self::request($request, 'POST', $payload), null);
        } catch (ValidationException $exception) {
            $messages = [];
            foreach ($exception->errors() as $key => $errors) {
                $field = match (true) {
                    $key === 'entry_date' => 'date',
                    str_ends_with($key, 'bank_statement_line_id') => 'bank_statement_line_id',
                    default => 'action',
                };
                if ($field === 'action' && count($lines) > 1 && preg_match('/^lines\.(\d+)\./', $key, $match) === 1) {
                    $errors = array_map(fn (string $error): string => 'Split line '.((int) $match[1] + 1).': '.$error, $errors);
                }
                $messages[$field] = [...($messages[$field] ?? []), ...$errors];
            }
            throw ValidationException::withMessages($messages);
        }
        $cheque->ledger_voucher_id = $voucher->id;
        $cheque->cleared_on = $date;
    }

    /**
     * Saves who the cheque is shared between. An empty list removes the split, so the cheque posts to its own party and
     * khata again. Lines may add up to less than the cheque while it is being worked out, but never to more, and the
     * split is fixed once the cheque has cleared.
     */
    public static function saveSplit(Request $request, int $chequeId): Cheque
    {
        $user = $request->user();
        Access::authorize($user, 'cheques', 'update');
        $data = $request->validate([
            'version' => ['required', 'integer'],
            'lines' => ['present', 'array', 'max:'.Vouchers::MAX_LINES],
            'lines.*.party_person_id' => ['required', 'integer', 'min:1'],
            'lines.*.person_classification_id' => ['required', 'integer', 'min:1'],
            'lines.*.amount' => ['required', 'decimal:0,2', 'min:0.01', 'max:99999999999.99'],
            'lines.*.comment' => ['nullable', 'string', 'max:500'],
        ], [
            'lines.*.party_person_id.required' => 'Select the party.',
            'lines.*.person_classification_id.required' => 'Select the party\'s khata.',
            'lines.*.amount.required' => 'Enter the amount.',
            'lines.*.amount.min' => 'Enter an amount greater than zero.',
            'lines.*.amount.decimal' => 'Enter the amount with at most two decimal places.',
        ]);

        return DB::transaction(function () use ($user, $chequeId, $data): Cheque {
            $cheque = Access::query('cheques', $user)->lockForUpdate()->findOrFail($chequeId);
            abort_if($cheque->version !== (int) $data['version'], 409, 'This cheque was changed by someone else. Reload it first.');
            if ($cheque->stage === 'cleared') {
                DomainRules::fail('lines', 'This cheque is cleared, so its split can\'t be changed. Undo the clearing first.');
            }
            $lines = [];
            $total = '0.00';
            foreach (array_values($data['lines']) as $index => $line) {
                $partyId = (int) $line['party_person_id'];
                if (! VisibleRecords::apply(Access::query('people', $user), 'people')->whereKey($partyId)->exists()) {
                    DomainRules::fail("lines.{$index}.party_person_id", 'Select an active party.');
                }
                $khataId = (int) $line['person_classification_id'];
                $khataBelongs = VisibleRecords::apply(PersonClassification::query(), 'classifications')->whereKey($khataId)
                    ->whereHas('association', fn ($association) => VisibleRecords::apply(Access::scope($association, 'associations', $user), 'associations')->where('person_id', $partyId))
                    ->exists();
                if (! $khataBelongs) {
                    DomainRules::fail("lines.{$index}.person_classification_id", 'Select one of the party\'s active khatas.');
                }
                $amount = number_format((float) $line['amount'], 2, '.', '');
                $total = bcadd($total, $amount, 2);
                $comment = trim((string) ($line['comment'] ?? ''));
                $lines[] = ['party_person_id' => $partyId, 'person_classification_id' => $khataId, 'amount' => $amount, 'comment' => $comment === '' ? null : $comment];
            }
            if (bccomp($total, (string) $cheque->amount, 2) > 0) {
                DomainRules::fail('lines', 'The split adds up to '.number_format((float) $total, 2).', which is more than the cheque\'s '.number_format((float) $cheque->amount, 2).'.');
            }
            $before = $cheque->toArray();
            $cheque->split = $lines === [] ? null : $lines;
            $cheque->version++;
            $cheque->save();
            $cheque->refresh();
            Audit::record('update', 'cheques', $cheque->id, $before, $cheque->toArray(), $cheque->companyId(), $cheque->code);

            return $cheque;
        });
    }

    /** Steps back once. Undoing a clearing deletes its payment entry. */
    private static function undo(Request $request, Cheque $cheque): void
    {
        if ($cheque->wasRefused()) {
            self::removeLastPresentation($cheque);

            return;
        }
        if ($cheque->stage === 'deposited' && ($cheque->lastPresentation()['result'] ?? null) === 'Deposited') {
            self::removeLastPresentation($cheque);
        }
        $sentStage = $cheque->isIssued() ? 'presented' : 'deposited';
        $previous = match ($cheque->stage) {
            'cleared', 'bounced' => $sentStage,
            'returned', 'stopped', 'cancelled' => $cheque->deposited_on !== null ? 'bounced' : Cheque::firstStage($cheque->direction),
            default => Cheque::firstStage($cheque->direction),
        };
        if ($cheque->stage === 'cleared') {
            $voucher = $cheque->ledger_voucher_id === null ? null : LedgerVoucher::find($cheque->ledger_voucher_id);
            if ($voucher !== null) {
                Vouchers::delete(self::request($request, 'DELETE', ['version' => $voucher->version]), $voucher);
            }
            $cheque->ledger_voucher_id = null;
            $cheque->cleared_on = null;
        }
        if (in_array($cheque->stage, ['deposited', 'presented'], true)) {
            $cheque->deposited_on = null;
        }
        $cheque->stage = $previous;
        $cheque->stage_date = match ($previous) {
            'deposited', 'presented' => $cheque->deposited_on,
            'bounced' => CarbonImmutable::today(),
            default => $cheque->received_on,
        };
        $cheque->stage_note = null;
    }

    private static function removeLastPresentation(Cheque $cheque): void
    {
        $presentations = array_slice($cheque->presentations ?? [], 0, -1);
        $cheque->presentations = $presentations === [] ? null : $presentations;
    }

    /** How the cheque reads in the ledger, e.g. "Cheque #123456 · HBL". */
    public static function particulars(Cheque $cheque): string
    {
        $bank = $cheque->bank()->value('name');

        return 'Cheque #'.$cheque->cheque_number.($bank ? ' · '.$bank : '');
    }

    /** @param  array<string, mixed>  $payload */
    private static function request(Request $request, string $method, array $payload): Request
    {
        $inner = Request::create('/', $method, $payload);
        $inner->setUserResolver(fn () => $request->user());

        return $inner;
    }
}
