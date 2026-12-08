<?php

namespace App\Modules\Ledgers;

use App\Models\Setting;
use Carbon\CarbonImmutable;

/**
 * Date controls for payment entries. Dates on or before the closing date are closed, and dates older than the
 * allowed number of days are backdated. Money on a closed or backdated date is only accepted when it matches an
 * unassigned bank statement row, so a party's payment claim can be checked against the bank on the spot.
 */
class LedgerControls
{
    public const KEY = 'ledger_controls';

    /** Days back an entry can be dated without a matching bank statement row. */
    public const DEFAULT_BACKDATE_DAYS = 3;

    /** The business's own time zone, which decides what "today" is. */
    public const TIMEZONE = 'Asia/Karachi';

    /**
     * @return array{closed_through: ?string, backdate_days: int, open_from: string, today: string, version: int}
     */
    public static function current(): array
    {
        $setting = Setting::where('key', self::KEY)->first();
        $value = $setting?->value ?? [];
        $closedThrough = $value['closed_through'] ?? null;
        $days = (int) ($value['backdate_days'] ?? self::DEFAULT_BACKDATE_DAYS);
        $today = self::today();
        $openFrom = $today->subDays($days)->format('Y-m-d');
        if ($closedThrough !== null && $closedThrough >= $openFrom) {
            $openFrom = CarbonImmutable::parse($closedThrough)->addDay()->format('Y-m-d');
        }

        return [
            'closed_through' => $closedThrough,
            'backdate_days' => $days,
            'open_from' => $openFrom,
            'today' => $today->format('Y-m-d'),
            'version' => (int) ($setting?->version ?? 0),
        ];
    }

    public static function today(): CarbonImmutable
    {
        return CarbonImmutable::now(self::TIMEZONE)->startOfDay();
    }

    /** Why money on the date needs a matching bank statement row, or null when the date is open. */
    public static function restriction(string $date): ?string
    {
        $controls = self::current();
        if ($date >= $controls['open_from']) {
            return null;
        }
        $shown = CarbonImmutable::parse($date)->format('d M Y');

        return $controls['closed_through'] !== null && $date <= $controls['closed_through']
            ? "{$shown} is closed (entries are closed up to ".CarbonImmutable::parse($controls['closed_through'])->format('d M Y').')'
            : "{$shown} is more than {$controls['backdate_days']} ".($controls['backdate_days'] === 1 ? 'day' : 'days').' ago';
    }
}
