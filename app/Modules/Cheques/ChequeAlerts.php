<?php

namespace App\Modules\Cheques;

use App\Models\Cheque;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Models\User;
use App\Modules\Access\Access;
use App\Modules\Shared\VisibleRecords;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;

/**
 * Cheques that need someone to act, worked out from the cheques themselves each time they are asked for, so nothing
 * has to run on a schedule.
 *
 * - due_today: received cheques waiting to be deposited, dated today. Online cheques (one of our active accounts is
 *   at the cheque's bank) only show from their date.
 * - clearing_tomorrow: received cheques that will go through clearing (none of our active accounts is at the
 *   cheque's bank), shown one working day before their date: on a Friday, cheques dated Saturday to Monday.
 *   Depositing that day means the money arrives on the cheque's date.
 * - overdue: received cheques past their date and still not deposited.
 * - awaiting_clearing: cheques deposited or presented two or more days ago that haven't cleared.
 * - expiring: cheques waiting to be deposited or presented whose validity (six months from the cheque date) ends
 *   within 15 days.
 * - issued_due: our issued cheques dated today or tomorrow, so the account needs the funds.
 */
class ChequeAlerts
{
    /** Alert groups with their labels, in display order. */
    public const GROUPS = [
        'due_today' => 'Due today',
        'clearing_tomorrow' => 'Deposit today for clearing',
        'overdue' => 'Overdue',
        'awaiting_clearing' => 'Awaiting clearing',
        'expiring' => 'Expiring soon',
        'issued_due' => 'Issued cheques due',
    ];

    /** List views offered on the cheques page: alert groups plus plain filters. */
    public const VIEWS = ['received', 'issued', 'waiting', 'deposited', 'bounced', 'cleared', ...self::ALERT_VIEWS];

    private const ALERT_VIEWS = ['due_today', 'clearing_tomorrow', 'overdue', 'awaiting_clearing', 'expiring', 'issued_due'];

    /** Days before the end of a cheque's validity that it shows as expiring. */
    private const EXPIRY_WARNING_DAYS = 15;

    /** Days after deposit after which an uncleared cheque needs a look. */
    private const CLEARING_DAYS = 2;

    private static function today(): CarbonImmutable
    {
        return CarbonImmutable::today();
    }

    /** Narrows a cheque query to one view. */
    public static function scope(Builder $query, string $view): Builder
    {
        $today = self::today();
        $waiting = fn (Builder $cheque): Builder => $cheque->whereIn('stage', ['in_hand', 'issued', 'bounced']);
        $received = fn (Builder $cheque): Builder => $cheque->where('direction', 'Received');

        return match ($view) {
            'received' => $received($query),
            'issued' => $query->where('direction', 'Issued'),
            'waiting' => $waiting($query),
            'deposited' => $query->whereIn('stage', ['deposited', 'presented']),
            'bounced' => $query->where('stage', 'bounced'),
            'cleared' => $query->where('stage', 'cleared'),
            'due_today' => $waiting($received($query))->whereDate('cheque_date', $today),
            'clearing_tomorrow' => Cheque::whereOurAccountAtBank($query->whereIn('stage', ['in_hand', 'bounced'])->where('direction', 'Received'), false)
                ->whereDate('cheque_date', '>', $today)->whereDate('cheque_date', '<=', self::nextWorkingDay($today)),
            'overdue' => $waiting($received($query))->whereDate('cheque_date', '<', $today),
            'awaiting_clearing' => $query->whereIn('stage', ['deposited', 'presented'])->whereDate('deposited_on', '<=', $today->subDays(self::CLEARING_DAYS)),
            'expiring' => $waiting($query)->whereDate('cheque_date', '<=', $today->addDays(self::EXPIRY_WARNING_DAYS)->subMonthsNoOverflow(Cheque::VALID_MONTHS))
                ->whereDate('cheque_date', '>', $today->subMonthsNoOverflow(Cheque::VALID_MONTHS)),
            'issued_due' => $query->where('direction', 'Issued')->whereIn('stage', ['issued', 'bounced'])->whereBetween('cheque_date', [$today->toDateString(), $today->addDay()->toDateString()]),
            default => $query,
        };
    }

    /**
     * How many cheques are in each alert group, and how many need attention in all (a cheque in two groups counts
     * once). Empty when the user can't see cheques.
     *
     * @return array{total: int, groups: array<string, array{label: string, count: int}>}|null
     */
    public static function summary(User $user): ?array
    {
        if (! $user->permits('cheques.view')) {
            return null;
        }
        $groups = [];
        foreach (self::GROUPS as $key => $label) {
            $groups[$key] = ['label' => $label, 'count' => self::scope(VisibleRecords::apply(Access::query('cheques', $user), 'cheques'), $key)->count()];
        }
        $total = VisibleRecords::apply(Access::query('cheques', $user), 'cheques')->where(function (Builder $any): void {
            foreach (self::ALERT_VIEWS as $view) {
                $any->orWhere(fn (Builder $group) => self::scope($group, $view));
            }
        })->count();

        return ['total' => $total, 'groups' => $groups];
    }

    /**
     * The alert groups one cheque is in.
     *
     * @return list<string>
     */
    public static function groupsOf(Cheque $cheque): array
    {
        $today = self::today();
        $date = $cheque->cheque_date ? CarbonImmutable::parse($cheque->cheque_date)->startOfDay() : null;
        $waiting = in_array($cheque->stage, ['in_hand', 'issued', 'bounced'], true);
        $receivedWaiting = $waiting && $cheque->direction === 'Received' && $date !== null;
        $sent = in_array($cheque->stage, ['deposited', 'presented'], true);
        $validTill = $date?->addMonthsNoOverflow(Cheque::VALID_MONTHS);
        $groups = [
            'due_today' => $receivedWaiting && $date->equalTo($today),
            'clearing_tomorrow' => $receivedWaiting && $cheque->followsOurAccounts() && $date->greaterThan($today)
                && $date->lessThanOrEqualTo(self::nextWorkingDay($today)) && $cheque->currentClearingType() === 'Clearing',
            'overdue' => $receivedWaiting && $date->lessThan($today),
            'awaiting_clearing' => $sent && $cheque->deposited_on !== null && CarbonImmutable::parse($cheque->deposited_on)->lessThanOrEqualTo($today->subDays(self::CLEARING_DAYS)),
            'expiring' => $waiting && $validTill !== null && $validTill->greaterThan($today) && $validTill->lessThanOrEqualTo($today->addDays(self::EXPIRY_WARNING_DAYS)),
            'issued_due' => $cheque->direction === 'Issued' && in_array($cheque->stage, ['issued', 'bounced'], true) && $date !== null && $date->betweenIncluded($today, $today->addDay()),
        ];

        return array_keys(array_filter($groups));
    }

    /** The day the money from a deposited cheque is expected: the same day when Online, the next working day through clearing. */
    public static function expectedOn(Cheque $cheque): ?string
    {
        if ($cheque->deposited_on === null || ! in_array($cheque->stage, ['deposited', 'presented'], true)) {
            return null;
        }
        $day = CarbonImmutable::parse($cheque->deposited_on);
        if ($cheque->clearing_type === 'Online') {
            return $day->toDateString();
        }

        return self::nextWorkingDay($day)->toDateString();
    }

    /** The first weekday after the given day. */
    private static function nextWorkingDay(CarbonImmutable $day): CarbonImmutable
    {
        do {
            $day = $day->addDay();
        } while ($day->isWeekend());

        return $day;
    }

    /**
     * What a cheque shows besides its own fields: names of what it points at, its stage, alerts and next steps.
     *
     * @return array<string, mixed>
     */
    public static function describe(Cheque $cheque): array
    {
        $cheque->loadMissing('country', 'bank', 'branch', 'chequeAccount.branch.bank', 'depositAccount.branch.bank', 'party', 'khata.businessType', 'khata.association.company');

        return [
            'country_name' => $cheque->country?->name,
            'bank_name' => $cheque->bank?->name,
            'branch_name' => $cheque->branch?->name,
            'cheque_account_label' => self::accountLabel($cheque->chequeAccount),
            'deposit_account_label' => self::accountLabel($cheque->depositAccount),
            'party_name' => $cheque->party?->displayName(),
            'khata_name' => $cheque->khata === null ? null : trim(($cheque->khata->businessType?->name ?? '').' · '.($cheque->khata->association?->company?->name ?? ''), ' ·'),
            'company_id' => $cheque->khata?->association?->company_id,
            'stage_label' => Cheque::STAGES[$cheque->stage] ?? $cheque->stage,
            'expires_on' => $cheque->cheque_date ? CarbonImmutable::parse($cheque->cheque_date)->addMonthsNoOverflow(Cheque::VALID_MONTHS)->toDateString() : null,
            'expected_on' => self::expectedOn($cheque),
            'alerts' => self::groupsOf($cheque),
            'actions' => ChequeActions::available($cheque),
            ...self::describeSplit($cheque),
            ...self::describePresentations($cheque),
        ];
    }

    /**
     * Each time a received cheque was taken to the bank, oldest first, how many times that was, and the bank's reason
     * while the cheque is still with us after being refused.
     *
     * @return array{presentation_lines: list<array<string, mixed>>, presentation_count: int, last_refusal: string|null}
     */
    private static function describePresentations(Cheque $cheque): array
    {
        $presentations = array_values($cheque->presentations ?? []);
        $accounts = $presentations === [] ? collect() : PersonBankAccount::withTrashed()->with('branch.bank')->whereKey(array_column($presentations, 'deposit_account_id'))->get()->keyBy('id');

        return [
            'presentation_lines' => array_map(fn (array $presentation): array => [
                ...$presentation,
                'account_label' => self::accountLabel($accounts->get($presentation['deposit_account_id'])),
            ], $presentations),
            'presentation_count' => count($presentations),
            'last_refusal' => $cheque->wasRefused() ? $cheque->lastPresentation()['reason'] : null,
        ];
    }

    private static function accountLabel(?PersonBankAccount $account): ?string
    {
        return $account === null ? null : trim($account->account_title.' · '.($account->account_number ?? '').' · '.($account->branch?->bank?->name ?? ''), ' ·');
    }

    /**
     * The split lines with their party and khata names, what they add up to, and how many parties besides the one who
     * handed the cheque over share it.
     *
     * @return array{split_lines: list<array<string, mixed>>, split_total: string|null, split_other_parties: int}
     */
    private static function describeSplit(Cheque $cheque): array
    {
        if (! $cheque->isSplit()) {
            return ['split_lines' => [], 'split_total' => null, 'split_other_parties' => 0];
        }
        $lines = array_values($cheque->split);
        $people = Person::whereKey(array_column($lines, 'party_person_id'))->get()->keyBy('id');
        $khatas = PersonClassification::with('businessType:id,name', 'association.company:id,name')->whereKey(array_column($lines, 'person_classification_id'))->get()->keyBy('id');

        return [
            'split_lines' => array_map(fn (array $line): array => [
                ...$line,
                'party_name' => $people->get($line['party_person_id'])?->displayName(),
                'khata_name' => ($khata = $khatas->get($line['person_classification_id'])) === null ? null
                    : trim(($khata->businessType?->name ?? '').' · '.($khata->association?->company?->name ?? ''), ' ·'),
            ], $lines),
            'split_total' => $cheque->splitTotal(),
            'split_other_parties' => count(array_diff(array_unique(array_column($lines, 'party_person_id')), [(int) $cheque->party_person_id])),
        ];
    }
}
