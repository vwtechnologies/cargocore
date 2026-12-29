<?php

namespace App\Modules\Ledgers;

use App\Models\BankStatementLine;
use App\Models\CashAccount;
use App\Models\LedgerEntry;
use App\Models\LedgerVoucher;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Models\User;
use App\Modules\Access\Access;
use App\Modules\BankStatements\AccountBalance;
use App\Modules\Shared\Audit;
use App\Modules\Shared\DomainRules;
use App\Modules\Shared\VisibleRecords;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Saves the payment entry form: one voucher with one or more lines, each posted to a party's account (khata).
 *
 * - New lines are added and lines left out are removed, so an entry can be reopened and split later.
 * - With "combine" on the bank side every line goes through the first line's bank; on the party side every line
 *   is for the first line's party.
 * - A line through a bank is linked to the unassigned statement row it matches, so the row moves into the ledger.
 *   With the bank side combined, lines added to an entry already linked to a row share that row.
 * - A cash payment names the cash account it went into or came out of, so it moves that account's Cash in Hand.
 * - On a closed or backdated date, new money must match an unassigned bank statement row. Moving the same money
 *   between parties or accounts on that date is still allowed.
 * - A transfer moves money between two bank accounts of the same holder. Each line posts two entries to the
 *   holder's khata, paid out of the first account and received into the second, so the transfer shows in the
 *   holder's ledger while the khata balance stays the same. Each entry is matched on its own account's statement.
 *   The form still shows the pair as one line, with the paid-out entry's id.
 */
class Vouchers
{
    /** Most lines one voucher can have. */
    public const MAX_LINES = 50;

    private const LINE_FIELDS = [
        'party_person_id', 'person_classification_id', 'person_bank_account_id', 'party_bank_account_id', 'cash_account_id', 'payment_mode',
        'amount', 'bank_comment', 'party_comment', 'bank_statement_line_id', 'party_statement_line_id',
    ];

    public static function save(Request $request, ?LedgerVoucher $voucher): LedgerVoucher
    {
        $user = $request->user();
        Access::authorize($user, 'ledgers', $voucher === null ? 'create' : 'update');
        Access::authorize($user, 'people', 'view');
        $data = $request->validate([
            'entry_date' => ['required', 'date_format:Y-m-d'],
            'direction' => ['required', 'string', Rule::in(array_keys(LedgerVoucher::DIRECTIONS))],
            'combine_bank' => ['boolean'],
            'combine_party' => ['boolean'],
            'version' => [Rule::requiredIf($voucher !== null), 'integer'],
            'lines' => ['required', 'array', 'min:1', 'max:'.self::MAX_LINES],
            'lines.*' => ['array:id,'.implode(',', self::LINE_FIELDS)],
            'lines.*.id' => ['nullable', 'integer'],
            'lines.*.party_person_id' => ['required', 'integer', 'min:1'],
            'lines.*.person_classification_id' => ['required', 'integer', 'min:1'],
            'lines.*.person_bank_account_id' => ['nullable', 'integer', 'min:1'],
            'lines.*.party_bank_account_id' => ['nullable', 'integer', 'min:1'],
            'lines.*.cash_account_id' => ['nullable', 'integer', 'min:1'],
            'lines.*.payment_mode' => ['required', 'string', Rule::in(array_keys(LedgerEntry::PAYMENT_MODES))],
            'lines.*.amount' => ['required', 'decimal:0,2', 'min:0.01', 'max:99999999999.99'],
            'lines.*.bank_comment' => ['nullable', 'string', 'max:1000'],
            'lines.*.party_comment' => ['nullable', 'string', 'max:1000'],
            'lines.*.bank_statement_line_id' => ['nullable', 'integer', 'min:1'],
            'lines.*.party_statement_line_id' => ['nullable', 'integer', 'min:1'],
        ], [
            'lines.required' => 'Add at least one line.',
            'lines.*.party_person_id.required' => 'Select the party.',
            'lines.*.person_classification_id.required' => 'Select the party\'s account (khata).',
            'lines.*.amount.required' => 'Enter the amount.',
            'lines.*.amount.min' => 'Enter an amount greater than zero.',
            'lines.*.amount.decimal' => 'Enter the amount with at most two decimal places.',
        ]);

        return DB::transaction(function () use ($user, $voucher, $data): LedgerVoucher {
            $stored = collect();
            if ($voucher !== null) {
                $voucher = LedgerVoucher::lockForUpdate()->findOrFail($voucher->id);
                abort_if($voucher->version !== (int) $data['version'], 409, 'This entry was changed by someone else. Reload it before saving.');
                $stored = $voucher->entries()->get()->keyBy('id');
            }
            $previous = collect(self::formEntries($stored->all()))->keyBy('id');
            $received = $stored->filter(fn (LedgerEntry $entry): bool => $entry->transfer_entry_id !== null)->keyBy('transfer_entry_id');
            $entryType = LedgerVoucher::entryTypeFor($data['direction']);
            $transfer = $data['direction'] === 'transfer';
            if ($transfer) {
                $data['combine_party'] = false;
            }
            $lines = [];
            foreach (array_values($data['lines']) as $index => $line) {
                $before = null;
                if (! empty($line['id'])) {
                    $before = $previous->get((int) $line['id']) ?? DomainRules::fail("lines.{$index}.id", 'This line is not part of the entry. Reload it before saving.');
                }
                $lines[] = $transfer
                    ? self::resolveTransfer($user, $index, $line, $before)
                    : self::resolve($user, $index, $line, $before, $entryType, $data['entry_date']);
            }
            self::checkCombined($data, $lines);
            self::linkStatementLines($user, $data, $lines, $entryType, $voucher?->id);
            self::checkAllocations($lines, $voucher?->id);
            self::checkDates($data, $lines, $voucher, $previous);

            $before = $voucher ? self::snapshot($voucher, $stored->values()->all()) : [];
            $voucher ??= new LedgerVoucher(['created_by' => $user->id]);
            $voucher->fill([
                'entry_date' => $data['entry_date'],
                'direction' => $data['direction'],
                'combine_bank' => (bool) ($data['combine_bank'] ?? false),
                'combine_party' => (bool) ($data['combine_party'] ?? false),
                'updated_by' => $user->id,
            ]);
            if ($voucher->exists) {
                $voucher->version++;
            }
            $voucher->save();

            $kept = [];
            $store = function (?LedgerEntry $entry, string $type, array $values) use ($user, $voucher, $data, &$kept): LedgerEntry {
                $entry ??= new LedgerEntry(['created_by' => $user->id]);
                $entry->fill([
                    'ledger_voucher_id' => $voucher->id,
                    'transfer_entry_id' => null,
                    'entry_date' => $data['entry_date'],
                    'entry_type' => $type,
                    ...$values,
                ]);
                if ($entry->exists && $entry->isDirty()) {
                    $entry->version++;
                }
                $entry->save();
                $kept[] = $entry->id;

                return $entry;
            };
            foreach ($lines as $line) {
                $entry = $line['before'] === null ? null : $stored->get($line['before']->id);
                if (! $transfer) {
                    $store($entry, $entryType, $line['values']);

                    continue;
                }
                $values = $line['values'];
                $paid = $store($entry, $entryType, [...$values, 'party_bank_account_id' => null, 'party_statement_line_id' => null]);
                $store($entry === null ? null : $received->get($entry->id), LedgerVoucher::entryTypeFor('received'), [
                    ...$values,
                    'transfer_entry_id' => $paid->id,
                    'person_bank_account_id' => $values['party_bank_account_id'],
                    'bank_statement_line_id' => $values['party_statement_line_id'],
                    'party_bank_account_id' => null,
                    'party_statement_line_id' => null,
                ]);
            }
            $removed = $stored->except($kept);
            $removed->each(fn (LedgerEntry $entry) => $entry->delete());

            $voucher->unsetRelation('entries');
            $after = self::snapshot($voucher, $voucher->entries()->get()->all());
            $first = $lines[0];
            Audit::record($before === [] ? 'create' : 'update', 'ledger-vouchers', $voucher->id, $before, $after, $first['values']['company_id'], $first['party']->name);

            return $voucher->refresh();
        });
    }

    /**
     * Deletes the whole entry with its lines. Statement rows it was matched to become unassigned again. An entry on
     * a closed or backdated date stays, because its money is part of a closed period.
     */
    public static function delete(Request $request, LedgerVoucher $voucher): void
    {
        $user = $request->user();
        Access::authorize($user, 'ledgers', 'delete');
        $data = $request->validate(['version' => ['required', 'integer']]);
        DB::transaction(function () use ($voucher, $data, $user): void {
            $voucher = LedgerVoucher::lockForUpdate()->findOrFail($voucher->id);
            abort_if($voucher->version !== (int) $data['version'], 409, 'This entry was changed by someone else. Reload it before deleting.');
            $restriction = LedgerControls::restriction($voucher->entry_date->format('Y-m-d'));
            if ($restriction !== null) {
                DomainRules::fail('entry_date', "{$restriction}, so this entry can't be deleted.");
            }
            $entries = $voucher->entries()->get();
            $before = self::snapshot($voucher, $entries->all());
            $entries->each(fn (LedgerEntry $entry) => $entry->delete());
            $voucher->fill(['updated_by' => $user->id])->save();
            $voucher->delete();
            $party = $entries->first()?->receiver_person_id ?? $entries->first()?->sender_person_id;
            Audit::record('delete', 'ledger-vouchers', $voucher->id, $before, [], $entries->first()?->company_id, $party ? Person::find($party)?->name : null);
        });
    }

    /**
     * Checks one line and works out what is stored for it. People, accounts and roles must be active, except ones
     * the line already had, so an old entry can still be edited after something on it is deactivated.
     *
     * @param  array<string, mixed>  $line
     * @return array{index: int, before: ?LedgerEntry, party: Person, bank: ?PersonBankAccount, party_bank: ?PersonBankAccount, values: array<string, mixed>}
     */
    private static function resolve(User $user, int $index, array $line, ?LedgerEntry $before, string $entryType, string $date): array
    {
        $field = fn (string $key): string => "lines.{$index}.{$key}";
        $kept = fn (string $key, mixed $value): bool => $before !== null && (int) $before->getAttribute($key) === (int) $value;
        [$party, $role] = self::partyAndKhata($user, $index, $line, $before);

        $bank = null;
        if (! empty($line['person_bank_account_id'])) {
            $bank = self::account($user, (int) $line['person_bank_account_id'], $kept('person_bank_account_id', $line['person_bank_account_id']))
                ?? DomainRules::fail($field('person_bank_account_id'), 'Select an active bank account.');
            if ((int) $bank->person_id === $party->id) {
                DomainRules::fail($field('person_bank_account_id'), "This bank account is {$party->name}'s own. Choose it as the party's bank instead.");
            }
        }
        $partyBank = null;
        if (! empty($line['party_bank_account_id'])) {
            $partyBank = self::account($user, (int) $line['party_bank_account_id'], $kept('party_bank_account_id', $line['party_bank_account_id']));
            if ($partyBank === null || (int) $partyBank->person_id !== $party->id) {
                DomainRules::fail($field('party_bank_account_id'), "Select one of {$party->name}'s active bank accounts.");
            }
        }
        if ($line['payment_mode'] !== 'cash' && $bank === null && $partyBank === null) {
            DomainRules::fail($field('person_bank_account_id'), 'Select the bank for a bank transfer, cheque or card payment.');
        }
        $cash = $line['payment_mode'] === 'cash' && $bank === null && $partyBank === null ? self::cashAccount($user, $index, $line, $before) : null;

        $other = $bank?->person_id;
        if ($other === null && $before !== null && $before->person_bank_account_id === null) {
            $other = $before->entry_type === 'debit' ? $before->receiver_person_id : $before->sender_person_id;
            $other = (int) $other === $party->id ? null : $other;
        }
        $sent = $entryType === 'debit';

        return [
            'index' => $index,
            'before' => $before,
            'party' => $party,
            'bank' => $bank,
            'party_bank' => $partyBank,
            'values' => [
                'sender_person_id' => $sent ? $party->id : $other,
                'receiver_person_id' => $sent ? $other : $party->id,
                'company_id' => $role->association->company_id,
                'person_classification_id' => $role->id,
                'person_bank_account_id' => $bank?->id,
                'party_bank_account_id' => $partyBank?->id,
                'cash_account_id' => $cash?->id,
                'payment_mode' => $line['payment_mode'],
                'amount' => AccountBalance::amount(AccountBalance::cents($line['amount'])),
                'bank_comment' => self::text($line['bank_comment'] ?? null),
                'notes' => self::text($line['party_comment'] ?? null),
                'bank_statement_line_id' => empty($line['bank_statement_line_id']) ? null : (int) $line['bank_statement_line_id'],
                'party_statement_line_id' => empty($line['party_statement_line_id']) ? null : (int) $line['party_statement_line_id'],
            ],
        ];
    }

    /**
     * The line's party and the khata it is posted to: the party must be active and the khata one of the party's active
     * accounts, unless the line already had them.
     *
     * @param  array<string, mixed>  $line
     * @return array{0: Person, 1: PersonClassification}
     */
    private static function partyAndKhata(User $user, int $index, array $line, ?LedgerEntry $before): array
    {
        $partyId = (int) $line['party_person_id'];
        $samePartyAsBefore = $before !== null && $before->ledgerPersonId() === $partyId;
        $party = ($samePartyAsBefore ? Access::query('people', $user) : VisibleRecords::apply(Access::query('people', $user), 'people'))->find($partyId)
            ?? DomainRules::fail("lines.{$index}.party_person_id", 'Select an active party.');

        $roleQuery = $before !== null && (int) $before->person_classification_id === (int) $line['person_classification_id']
            ? Access::query('classifications', $user)
            : VisibleRecords::apply(Access::query('classifications', $user), 'classifications')->whereHas('association', fn ($associations) => $associations->where('status', true));
        $role = $roleQuery->with('association')->find((int) $line['person_classification_id']);
        if ($role === null || $role->association === null || (int) $role->association->person_id !== $party->id) {
            DomainRules::fail("lines.{$index}.person_classification_id", "Select one of {$party->name}'s active accounts (khatas).");
        }

        return [$party, $role];
    }

    /**
     * Checks one transfer line: the money leaves one bank account of the holder and reaches another of theirs, and
     * both sides are posted to one of the holder's khatas.
     *
     * @param  array<string, mixed>  $line
     * @return array{index: int, before: ?LedgerEntry, party: Person, bank: PersonBankAccount, party_bank: PersonBankAccount, values: array<string, mixed>}
     */
    private static function resolveTransfer(User $user, int $index, array $line, ?LedgerEntry $before): array
    {
        $field = fn (string $key): string => "lines.{$index}.{$key}";
        $kept = fn (string $key, mixed $value): bool => $before !== null && (int) $before->getAttribute($key) === (int) $value;
        [$holder, $role] = self::partyAndKhata($user, $index, $line, $before);
        $from = empty($line['person_bank_account_id']) ? null
            : self::account($user, (int) $line['person_bank_account_id'], $kept('person_bank_account_id', $line['person_bank_account_id']));
        if ($from === null) {
            DomainRules::fail($field('person_bank_account_id'), 'Select the active bank account the money left.');
        }
        $to = empty($line['party_bank_account_id']) ? null
            : self::account($user, (int) $line['party_bank_account_id'], $kept('party_bank_account_id', $line['party_bank_account_id']));
        if ($to === null) {
            DomainRules::fail($field('party_bank_account_id'), 'Select the active bank account the money reached.');
        }
        if ((int) $from->person_id !== $holder->id) {
            DomainRules::fail($field('person_bank_account_id'), "Select one of {$holder->name}'s bank accounts.");
        }
        if ($to->id === $from->id) {
            DomainRules::fail($field('party_bank_account_id'), 'Choose a different account to transfer to.');
        }
        if ((int) $to->person_id !== $holder->id) {
            DomainRules::fail($field('party_bank_account_id'), "A transfer is between two accounts of the same holder. Choose another of {$holder->name}'s accounts.");
        }

        return [
            'index' => $index,
            'before' => $before,
            'party' => $holder,
            'bank' => $from,
            'party_bank' => $to,
            'values' => [
                'sender_person_id' => $holder->id,
                'receiver_person_id' => $holder->id,
                'company_id' => $role->association->company_id,
                'person_classification_id' => $role->id,
                'person_bank_account_id' => $from->id,
                'party_bank_account_id' => $to->id,
                'cash_account_id' => null,
                'payment_mode' => 'bank',
                'amount' => AccountBalance::amount(AccountBalance::cents($line['amount'])),
                'bank_comment' => self::text($line['bank_comment'] ?? null),
                'notes' => self::text($line['party_comment'] ?? null),
                'bank_statement_line_id' => empty($line['bank_statement_line_id']) ? null : (int) $line['bank_statement_line_id'],
                'party_statement_line_id' => empty($line['party_statement_line_id']) ? null : (int) $line['party_statement_line_id'],
            ],
        ];
    }

    /**
     * The cash account a cash line moves. Ledgers are in PKR, so it must be a PKR one. Cash lines saved before there
     * were cash accounts can stay without one, and then don't count in any cash account.
     *
     * @param  array<string, mixed>  $line
     */
    private static function cashAccount(User $user, int $index, array $line, ?LedgerEntry $before): ?CashAccount
    {
        $field = "lines.{$index}.cash_account_id";
        if (empty($line['cash_account_id'])) {
            if ($before !== null && self::isCashWithoutAccount($before)) {
                return null;
            }
            DomainRules::fail($field, 'Select the cash account.');
        }
        $id = (int) $line['cash_account_id'];
        $kept = $before !== null && (int) $before->cash_account_id === $id;
        $account = ($kept ? Access::query('cash-accounts', $user) : VisibleRecords::apply(Access::query('cash-accounts', $user), 'cash-accounts'))->find($id);
        if ($account === null || $account->currency !== 'PKR') {
            DomainRules::fail($field, 'Select an active PKR cash account.');
        }

        return $account;
    }

    private static function isCashWithoutAccount(LedgerEntry $entry): bool
    {
        return $entry->payment_mode === 'cash' && $entry->cash_account_id === null && $entry->person_bank_account_id === null && $entry->party_bank_account_id === null;
    }

    private static function account(User $user, int $id, bool $kept): ?PersonBankAccount
    {
        return ($kept ? Access::query('bank-accounts', $user) : VisibleRecords::apply(Access::query('bank-accounts', $user), 'bank-accounts'))->find($id);
    }

    private static function text(?string $value): ?string
    {
        $value = trim((string) $value);

        return $value === '' ? null : $value;
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  list<array<string, mixed>>  $lines
     */
    private static function checkCombined(array $data, array $lines): void
    {
        $first = $lines[0];
        foreach (array_slice($lines, 1) as $line) {
            if (! empty($data['combine_bank']) && ($first['bank'] === null || $line['values']['person_bank_account_id'] !== $first['values']['person_bank_account_id'])) {
                DomainRules::fail("lines.{$line['index']}.person_bank_account_id", $first['bank'] === null
                    ? 'Select the bank on the first line to combine the bank side.'
                    : 'With the bank side combined, every line goes through the first line\'s bank.');
            }
            if ($data['direction'] === 'transfer' && ! empty($data['combine_bank']) && $line['values']['party_bank_account_id'] !== $first['values']['party_bank_account_id']) {
                DomainRules::fail("lines.{$line['index']}.party_bank_account_id", 'With the same accounts on every line, every line goes to the first line\'s account.');
            }
            if (! empty($data['combine_party']) && $line['party']->id !== $first['party']->id) {
                DomainRules::fail("lines.{$line['index']}.party_person_id", 'With the party side combined, every line is for the first line\'s party.');
            }
        }
        if (! empty($data['combine_bank']) && $first['bank'] === null) {
            DomainRules::fail('lines.0.person_bank_account_id', 'Select the bank on the first line to combine the bank side.');
        }
    }

    /**
     * Checks statement rows picked on the form, then links every other line through a bank to the unassigned row it
     * matches: lines with the bank side combined are matched together against one row for their total.
     *
     * @param  array<string, mixed>  $data
     * @param  list<array<string, mixed>>  $lines
     */
    private static function linkStatementLines(User $user, array $data, array &$lines, string $entryType, ?int $voucherId): void
    {
        $sides = [
            ['bank', 'person_bank_account_id', 'bank_statement_line_id', StatementMatching::bankFlow($entryType)],
            ['party_bank', 'party_bank_account_id', 'party_statement_line_id', StatementMatching::partyFlow($entryType)],
        ];
        foreach ($sides as [$accountKey, $accountColumn, $lineColumn, $flow]) {
            $taken = [];
            foreach ($lines as $line) {
                $lineId = $line['values'][$lineColumn];
                if ($lineId === null) {
                    continue;
                }
                $field = "lines.{$line['index']}.{$lineColumn}";
                if ((int) $line['before']?->getAttribute($lineColumn) !== $lineId) {
                    Access::authorize($user, 'bank-statements', 'view');
                }
                $row = $line[$accountKey] === null ? null : StatementMatching::lines($line[$accountKey]->id)->find($lineId);
                if ($row === null) {
                    DomainRules::fail($field, 'This bank statement entry is not on the selected bank account.');
                }
                if ($row->transaction_date->format('Y-m-d') !== $data['entry_date'] || StatementMatching::flow($row) !== $flow) {
                    DomainRules::fail($field, 'The date and direction must match the bank statement entry ('.$row->transaction_date->format('d/m/Y').', '.($row->credit !== null ? 'money in' : 'money out').').');
                }
                $taken[] = $lineId;
            }

            $open = array_values(array_filter($lines, fn (array $line): bool => $line[$accountKey] !== null && $line['values'][$lineColumn] === null));
            if ($open === []) {
                continue;
            }
            if ($accountKey === 'bank' && ! empty($data['combine_bank']) && $taken !== []) {
                foreach ($open as $line) {
                    $lines[$line['index']]['values'][$lineColumn] = $taken[0];
                }

                continue;
            }
            $groups = $accountKey === 'bank' && ! empty($data['combine_bank']) ? [$open] : array_map(fn (array $line): array => [$line], $open);
            foreach ($groups as $group) {
                $cents = array_sum(array_map(fn (array $line): int => AccountBalance::cents($line['values']['amount']), $group));
                $match = StatementMatching::findUnassigned($group[0][$accountKey]->id, $data['entry_date'], $flow, $cents, $taken, $voucherId);
                if ($match === null) {
                    continue;
                }
                $taken[] = $match->id;
                foreach ($group as $line) {
                    $lines[$line['index']]['values'][$lineColumn] = $match->id;
                }
            }
        }
    }

    /**
     * Lines linked to a statement row may not add up to more than the row, counting entries already linked to it.
     *
     * @param  list<array<string, mixed>>  $lines
     */
    private static function checkAllocations(array $lines, ?int $voucherId): void
    {
        $totals = [];
        foreach ($lines as $line) {
            foreach (['bank_statement_line_id', 'party_statement_line_id'] as $column) {
                if ($line['values'][$column] !== null) {
                    $totals[$line['values'][$column]][] = [$line['index'], $column, AccountBalance::cents($line['values']['amount'])];
                }
            }
        }
        if ($totals === []) {
            return;
        }
        $allocated = StatementMatching::allocated(array_keys($totals), $voucherId);
        $rows = BankStatementLine::whereKey(array_keys($totals))->get()->keyBy('id');
        foreach ($totals as $lineId => $parts) {
            $available = StatementMatching::cents($rows[$lineId]) - ($allocated[$lineId] ?? 0);
            if (array_sum(array_column($parts, 2)) > $available) {
                [$index, $column] = $parts[array_key_last($parts)];
                DomainRules::fail("lines.{$index}.{$column}", 'These lines add up to more than the bank statement entry. Only PKR '.number_format($available / 100, 2).' of it is left to assign.');
            }
        }
    }

    /**
     * On a closed or backdated date only money that matches the bank statement can be added. Splitting or moving
     * money already entered on that date is fine as long as the totals through each bank and cash account stay the
     * same. Naming the cash account of an old cash line that had none is also allowed.
     *
     * @param  array<string, mixed>  $data
     * @param  list<array<string, mixed>>  $lines
     * @param  Collection<int, LedgerEntry>  $previous
     */
    private static function checkDates(array $data, array $lines, ?LedgerVoucher $voucher, $previous): void
    {
        $restriction = LedgerControls::restriction($data['entry_date']);
        $oldDate = $voucher?->entry_date->format('Y-m-d');
        $oldRestriction = $oldDate === null || $oldDate === $data['entry_date'] ? null : LedgerControls::restriction($oldDate);
        if ($restriction === null && $oldRestriction === null) {
            return;
        }
        if ($oldRestriction !== null) {
            DomainRules::fail('entry_date', "{$oldRestriction}, so this entry can't be moved to another date.");
        }
        $totals = function (iterable $entries): array {
            $sums = [];
            foreach ($entries as $entry) {
                $key = ($entry['person_bank_account_id'] ?? 0).'|'.($entry['party_bank_account_id'] ?? 0).'|'.($entry['cash_account_id'] ?? 0);
                $sums[$key] = ($sums[$key] ?? 0) + AccountBalance::cents($entry['amount']);
            }
            ksort($sums);

            return $sums;
        };
        $after = array_map(fn (array $line): array => $line['before'] !== null && self::isCashWithoutAccount($line['before'])
            ? [...$line['values'], 'cash_account_id' => null]
            : $line['values'], $lines);
        $unchanged = $voucher !== null && $voucher->direction === $data['direction']
            && $totals($previous->map(fn (LedgerEntry $entry): array => $entry->only(['person_bank_account_id', 'party_bank_account_id', 'cash_account_id', 'amount']))) === $totals($after);
        if ($unchanged) {
            return;
        }
        foreach ($lines as $line) {
            $values = $line['values'];
            if ($values['bank_statement_line_id'] !== null || $values['party_statement_line_id'] !== null) {
                continue;
            }
            $bank = $line['bank'] ?? $line['party_bank'];
            $amount = 'PKR '.number_format(AccountBalance::cents($values['amount']) / 100, 2);
            DomainRules::fail("lines.{$line['index']}.amount", $bank === null
                ? "{$restriction}. Cash can't be entered on this date; only money that matches the bank statement can."
                : "{$restriction}. There is no unassigned {$amount} ".match ($data['direction']) {
                    'received' => 'deposit',
                    'transfer' => 'transfer',
                    default => 'payment',
                }." in {$bank->account_title} on ".CarbonImmutable::parse($data['entry_date'])->format('d/m/Y').' in the bank statement, so this entry can\'t be saved.');
        }
    }

    /**
     * @param  list<LedgerEntry>  $entries
     * @return array<string, mixed>
     */
    public static function snapshot(LedgerVoucher $voucher, array $entries): array
    {
        $entries = self::formEntries($entries);

        return [
            'entry_date' => $voucher->entry_date?->format('Y-m-d'),
            'direction' => $voucher->direction,
            'combine_bank' => (bool) $voucher->combine_bank,
            'combine_party' => (bool) $voucher->combine_party,
            'lines' => array_map(fn (LedgerEntry $entry): array => $entry->only([
                'id', 'sender_person_id', 'receiver_person_id', 'company_id', 'person_classification_id', 'person_bank_account_id', 'party_bank_account_id', 'cash_account_id',
                'payment_mode', 'amount', 'bank_comment', 'notes', 'bank_statement_line_id', 'party_statement_line_id',
            ]), $entries),
        ];
    }

    /**
     * Turns an entry as the audit history recorded it back into what the entry form sends, so a revert goes through
     * the same checks as a normal save. Lines keep their id only while that line is still part of the entry.
     *
     * @param  array<string, mixed>  $snapshot
     * @param  list<int>  $currentLineIds
     * @return array<string, mixed>
     */
    public static function inputFromSnapshot(array $snapshot, array $currentLineIds): array
    {
        $partySent = ($snapshot['direction'] ?? null) === 'received';

        return [
            'entry_date' => $snapshot['entry_date'] ?? null,
            'direction' => $snapshot['direction'] ?? null,
            'combine_bank' => (bool) ($snapshot['combine_bank'] ?? false),
            'combine_party' => (bool) ($snapshot['combine_party'] ?? false),
            'lines' => array_map(fn (array $line): array => [
                'id' => in_array((int) ($line['id'] ?? 0), $currentLineIds, true) ? (int) $line['id'] : null,
                'party_person_id' => $partySent ? $line['sender_person_id'] : $line['receiver_person_id'],
                'person_classification_id' => $line['person_classification_id'],
                'person_bank_account_id' => $line['person_bank_account_id'],
                'party_bank_account_id' => $line['party_bank_account_id'],
                'cash_account_id' => $line['cash_account_id'] ?? null,
                'payment_mode' => $line['payment_mode'],
                'amount' => $line['amount'],
                'bank_comment' => $line['bank_comment'],
                'party_comment' => $line['notes'],
                'bank_statement_line_id' => $line['bank_statement_line_id'],
                'party_statement_line_id' => $line['party_statement_line_id'],
            ], array_values($snapshot['lines'] ?? [])),
        ];
    }

    /**
     * The voucher as the form shows it. Statement rows are described only to users who may see bank statements.
     *
     * @return array<string, mixed>
     */
    public static function payload(LedgerVoucher $voucher, User $user): array
    {
        $voucher->loadMissing([
            'creator:id,name', 'editor:id,name',
            'entries.sender:id,name', 'entries.receiver:id,name', 'entries.company:id,code,name', 'entries.businessRole.businessType:id,name',
            'entries.bankAccount.branch.bank:id,name,short_name', 'entries.partyBankAccount.branch.bank:id,name,short_name',
            'entries.bankStatementLine', 'entries.partyStatementLine', 'entries.cashAccount:id,name',
        ]);
        $canSeeStatements = $user->permits('bank-statements.view');
        $entries = collect(self::formEntries($voucher->entries->all()));
        $lineIds = $entries->flatMap(fn (LedgerEntry $entry): array => array_filter([$entry->bank_statement_line_id, $entry->party_statement_line_id]))->unique()->values()->all();
        $allocated = StatementMatching::allocated($lineIds);
        $row = fn (?BankStatementLine $line): ?array => $line === null || ! $canSeeStatements ? null : [
            'id' => $line->id,
            'transaction_date' => $line->transaction_date->format('Y-m-d'),
            'description' => $line->description,
            'reference' => $line->reference,
            'flow' => StatementMatching::flow($line),
            'amount' => AccountBalance::amount(StatementMatching::cents($line)),
            'unassigned' => AccountBalance::amount(StatementMatching::cents($line) - ($allocated[$line->id] ?? 0)),
        ];
        $date = $voucher->entry_date->format('Y-m-d');

        return [
            'id' => $voucher->id,
            'entry_date' => $date,
            'direction' => $voucher->direction,
            'combine_bank' => (bool) $voucher->combine_bank,
            'combine_party' => (bool) $voucher->combine_party,
            'version' => $voucher->version,
            'restriction' => LedgerControls::restriction($date),
            'created_by' => $voucher->creator?->name,
            'created_at' => $voucher->created_at?->toIso8601String(),
            'updated_by' => $voucher->editor?->name,
            'updated_at' => $voucher->updated_at?->toIso8601String(),
            'total' => AccountBalance::amount($entries->sum(fn (LedgerEntry $entry): int => AccountBalance::cents($entry->amount))),
            'lines' => $entries->map(fn (LedgerEntry $entry): array => [
                'id' => $entry->id,
                'party_person_id' => $entry->ledgerPersonId(),
                'party_name' => ($entry->entry_type === 'debit' ? $entry->sender : $entry->receiver)?->name,
                'company_id' => $entry->company_id,
                'company_code' => $entry->company?->code,
                'company_name' => $entry->company?->name,
                'person_classification_id' => $entry->person_classification_id,
                'role_name' => $entry->businessRole?->businessType?->name,
                'person_bank_account_id' => $entry->person_bank_account_id,
                'bank_label' => self::accountLabel($entry->bankAccount),
                'party_bank_account_id' => $entry->party_bank_account_id,
                'party_bank_label' => self::accountLabel($entry->partyBankAccount),
                'cash_account_id' => $entry->cash_account_id,
                'cash_account_name' => $entry->cashAccount?->name,
                'payment_mode' => $entry->payment_mode,
                'amount' => AccountBalance::amount(AccountBalance::cents($entry->amount)),
                'bank_comment' => $entry->bank_comment,
                'party_comment' => $entry->notes,
                'bank_statement_line_id' => $entry->bank_statement_line_id,
                'party_statement_line_id' => $entry->party_statement_line_id,
                'bank_statement_line' => $row($entry->bankStatementLine),
                'party_statement_line' => $row($entry->partyStatementLine),
            ])->values()->all(),
        ];
    }

    /**
     * The voucher's entries as the form shows them: each transfer's received entry is folded into its paid-out entry,
     * which then carries the receiving account and its statement row on the party side. The folded copies are for
     * reading only.
     *
     * @param  list<LedgerEntry>  $entries
     * @return list<LedgerEntry>
     */
    public static function formEntries(array $entries): array
    {
        $received = collect($entries)->filter(fn (LedgerEntry $entry): bool => $entry->transfer_entry_id !== null)->keyBy('transfer_entry_id');
        $lines = [];
        foreach ($entries as $entry) {
            if ($entry->transfer_entry_id !== null) {
                continue;
            }
            $in = $received->get($entry->id);
            if ($in === null) {
                $lines[] = $entry;

                continue;
            }
            $line = clone $entry;
            $line->forceFill(['party_bank_account_id' => $in->person_bank_account_id, 'party_statement_line_id' => $in->bank_statement_line_id]);
            foreach (['bankAccount' => 'partyBankAccount', 'bankStatementLine' => 'partyStatementLine'] as $from => $to) {
                if ($in->relationLoaded($from)) {
                    $line->setRelation($to, $in->getRelation($from));
                } else {
                    $line->unsetRelation($to);
                }
            }
            $lines[] = $line;
        }

        return $lines;
    }

    public static function accountLabel(?PersonBankAccount $account): ?string
    {
        if ($account === null) {
            return null;
        }

        $bank = $account->branch?->bank;

        return implode(' · ', array_filter([$account->account_title, $account->account_number, $bank?->short_name ?: $bank?->name]));
    }
}
