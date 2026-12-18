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
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * The steps a cheque goes through after it is entered.
 *
 * - Received: In Hand → Deposited → Cleared. It may bounce (and be deposited again), go back to the party or be cancelled.
 * - Issued: Issued → Presented → Cleared. It may bounce, be stopped or be cancelled.
 *
 * Clearing posts the cheque to the party's khata through the payment entry, so every ledger rule still applies. Undo
 * steps back once; undoing a clearing deletes its entry. Each step is a cheque edit in the history, so maker-checker
 * holds it like any other save.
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
            'in_hand', 'issued', 'bounced' => $issued ? ['present', 'stop', 'cancel'] : ['deposit', 'return', 'cancel'],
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
            } else {
                match ($action) {
                    'deposit' => self::deposit($cheque, (int) $data['deposit_account_id'], $date),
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
            $companyId = PersonClassification::find($cheque->person_classification_id)?->association?->company_id;
            Audit::record('update', 'cheques', $cheque->id, $before, $cheque->toArray(), $companyId, $cheque->code);

            return $cheque;
        });
    }

    private static function deposit(Cheque $cheque, int $accountId, string $date): void
    {
        $account = PersonBankAccount::with('branch')->where('status', true)->where('is_our_account', true)->find($accountId)
            ?? DomainRules::fail('deposit_account_id', 'Select one of our active accounts.');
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

    /** Posts the cheque to the party's khata as one payment entry line, matched to the statement row when given. */
    private static function clear(Request $request, Cheque $cheque, string $date, ?int $statementLineId): void
    {
        Access::authorize($request->user(), 'ledgers', 'create');
        if ($cheque->deposited_on !== null && $date < $cheque->deposited_on->format('Y-m-d')) {
            DomainRules::fail('date', 'The cheque can\'t clear before it was '.($cheque->isIssued() ? 'presented' : 'deposited').'.');
        }
        $accountId = $cheque->isIssued() ? $cheque->person_bank_account_id : $cheque->deposit_account_id;
        $payload = [
            'entry_date' => $date,
            'direction' => $cheque->isIssued() ? 'paid' : 'received',
            'lines' => [[
                'party_person_id' => $cheque->party_person_id,
                'person_classification_id' => $cheque->person_classification_id,
                'person_bank_account_id' => $accountId,
                'payment_mode' => 'cheque',
                'amount' => number_format((float) $cheque->amount, 2, '.', ''),
                'bank_comment' => self::particulars($cheque),
                'party_comment' => self::particulars($cheque),
                'bank_statement_line_id' => $statementLineId,
            ]],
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
                $messages[$field] = [...($messages[$field] ?? []), ...$errors];
            }
            throw ValidationException::withMessages($messages);
        }
        $cheque->ledger_voucher_id = $voucher->id;
        $cheque->cleared_on = $date;
    }

    /** Steps back once. Undoing a clearing deletes its payment entry. */
    private static function undo(Request $request, Cheque $cheque): void
    {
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
