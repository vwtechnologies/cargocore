<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Godown;
use App\Models\StockMovement;
use App\Modules\Access\Access;
use App\Modules\BankStatements\AccountBalance;
use App\Modules\Shared\Audit;
use App\Modules\Shared\DomainRules;
use App\Modules\Shared\VisibleRecords;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Stock kept in a godown. Any company, a sub-company included, can store goods in any godown: stock coming in links
 * the company to the godown, and once that company's stock there runs out the link is removed. Every movement stays
 * on file, so the godown's history is kept.
 */
class GodownStockController extends Controller
{
    /** Recent movements listed with the stock. */
    public const RECENT_MOVEMENTS = 100;

    /** Quantity held per company and item, and the latest movements. */
    public function show(Request $request, int $godown): JsonResponse
    {
        Access::authorize($request->user(), 'godowns', 'view');
        $record = Access::query('godowns', $request->user())->findOrFail($godown);

        return response()->json(['data' => $this->payload($record, $request)]);
    }

    public function store(Request $request, int $godown): JsonResponse
    {
        $user = $request->user();
        Access::authorize($user, 'godowns', 'update');
        $record = Access::query('godowns', $user)->findOrFail($godown);
        $data = $request->validate([
            'movement_date' => ['required', 'date_format:Y-m-d'],
            'direction' => ['required', 'string', Rule::in(array_keys(StockMovement::DIRECTIONS))],
            'company_id' => ['required', 'integer', 'min:1'],
            'item_id' => ['required', 'integer', 'min:1'],
            'sub_item_id' => ['nullable', 'integer', 'min:1'],
            'quantity' => ['required', 'decimal:0,3', 'gt:0', 'max:999999999999.999'],
            'unit_cost' => ['nullable', 'decimal:0,2', 'min:0', 'max:9999999999999.99'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ], [
            'company_id.required' => 'Select the company the stock belongs to.',
            'item_id.required' => 'Select the item.',
            'quantity.gt' => 'Enter a quantity greater than zero.',
            'quantity.decimal' => 'Enter the quantity with at most three decimal places.',
            'unit_cost.decimal' => 'Enter the rate with at most two decimal places.',
            'unit_cost.min' => 'The rate cannot be negative.',
        ]);
        $stockIn = $data['direction'] === 'in';
        $active = fn (string $entity) => $stockIn ? VisibleRecords::apply(Access::query($entity, $user), $entity) : Access::query($entity, $user);
        $company = $active('companies')->find($data['company_id']) ?? DomainRules::fail('company_id', 'Select an active company.');
        $item = $active('items')->find($data['item_id']) ?? DomainRules::fail('item_id', 'Select an active item.');
        $subItem = null;
        if (! empty($data['sub_item_id'])) {
            $subItem = $active('sub-items')->where('item_id', $item->id)->find($data['sub_item_id'])
                ?? DomainRules::fail('sub_item_id', "Select one of {$item->name}'s active sub-items.");
        }

        DB::transaction(function () use ($user, $record, $data, $stockIn, $company, $item, $subItem): void {
            Godown::whereKey($record->id)->lockForUpdate()->first();
            $quantity = $this->milli($data['quantity']);
            if (! $stockIn) {
                $held = $this->held($record->id, $company->id, $item->id, $subItem?->id);
                if ($quantity > $held) {
                    DomainRules::fail('quantity', 'Only '.$this->quantity($held).' of this item is in the godown for '.$company->name.'.');
                }
            }
            $movement = StockMovement::create([
                'movement_date' => $data['movement_date'],
                'godown_id' => $record->id,
                'company_id' => $company->id,
                'item_id' => $item->id,
                'sub_item_id' => $subItem?->id,
                'direction' => $data['direction'],
                'quantity' => $this->quantity($quantity),
                'unit_cost' => $stockIn && isset($data['unit_cost']) && $data['unit_cost'] !== '' ? AccountBalance::amount(AccountBalance::cents($data['unit_cost'])) : null,
                'notes' => trim((string) ($data['notes'] ?? '')) === '' ? null : trim($data['notes']),
                'created_by' => $user->id,
            ]);
            $links = $this->syncLinks($record, $company->id);
            Audit::record('create', 'stock-movements', $movement->id, [], collect($movement->toArray())->only([
                'movement_date', 'godown_id', 'company_id', 'item_id', 'sub_item_id', 'direction', 'quantity', 'unit_cost', 'notes',
            ])->all() + $links, $company->id, $record->name);
        });

        return response()->json(['data' => $this->payload($record->refresh(), $request)], 201);
    }

    /**
     * Links the company to the godown while it has stock in it, and removes the link once its stock there is used up.
     *
     * @return array{linked?: list<string>, unlinked?: list<string>}
     */
    private function syncLinks(Godown $godown, int $companyId): array
    {
        $changes = [];
        $companyHolds = $this->held($godown->id, $companyId) > 0;
        $companyLinked = $godown->companies()->whereKey($companyId)->exists();
        if ($companyHolds && ! $companyLinked) {
            $godown->companies()->attach($companyId);
            $changes['linked'][] = "company:{$companyId}";
        } elseif (! $companyHolds && $companyLinked) {
            $godown->companies()->detach($companyId);
            $changes['unlinked'][] = "company:{$companyId}";
        }

        return $changes;
    }

    /** Quantity held, in thousandths, for a company and optionally one item and sub-item. */
    private function held(int $godownId, int $companyId, ?int $itemId = null, ?int $subItemId = null): int
    {
        $query = StockMovement::query()->where('godown_id', $godownId)->where('company_id', $companyId);
        if ($itemId !== null) {
            $query->where('item_id', $itemId)->where('sub_item_id', $subItemId);
        }

        return $this->milli($query->sum(DB::raw("CASE WHEN direction = 'in' THEN quantity ELSE -quantity END")));
    }

    /** A quantity such as "12.5" in whole thousandths, so totals never pick up rounding errors. */
    private function milli(string|int|float|null $quantity): int
    {
        $quantity = (string) ($quantity ?? '0');
        $negative = str_starts_with($quantity, '-');
        [$whole, $fraction] = array_pad(explode('.', ltrim($quantity, '-')), 2, '');

        return ($negative ? -1 : 1) * ((int) $whole * 1000 + (int) substr(str_pad($fraction, 3, '0'), 0, 3));
    }

    private function quantity(int $milli): string
    {
        $text = ($milli < 0 ? '-' : '').intdiv(abs($milli), 1000).'.'.str_pad((string) (abs($milli) % 1000), 3, '0', STR_PAD_LEFT);

        return rtrim(rtrim($text, '0'), '.');
    }

    /**
     * The average rate paid for the stock held, over the stock that came in with a rate, and the value of the
     * quantity held at that rate; both are null when no stock came in with a rate.
     *
     * @return array{average_cost: ?string, value: ?string}
     */
    private function valuation(int $heldMilli, string|int|float|null $averageCost): array
    {
        if ($averageCost === null) {
            return ['average_cost' => null, 'value' => null];
        }
        $rate = AccountBalance::cents($averageCost);

        return ['average_cost' => AccountBalance::amount($rate), 'value' => AccountBalance::amount((int) round($heldMilli * $rate / 1000))];
    }

    /**
     * @return array{balances: list<array<string, mixed>>, movements: list<array<string, mixed>>, can_move: bool}
     */
    private function payload(Godown $godown, Request $request): array
    {
        $balances = StockMovement::query()->where('godown_id', $godown->id)
            ->groupBy('company_id', 'item_id', 'sub_item_id')
            ->get(['company_id', 'item_id', 'sub_item_id', DB::raw("SUM(CASE WHEN direction = 'in' THEN quantity ELSE -quantity END) AS held"), DB::raw('MAX(movement_date) AS last_movement'),
                DB::raw("ROUND(SUM(CASE WHEN direction = 'in' AND unit_cost IS NOT NULL THEN quantity * unit_cost ELSE 0 END) / NULLIF(SUM(CASE WHEN direction = 'in' AND unit_cost IS NOT NULL THEN quantity ELSE 0 END), 0), 2) AS average_cost")])
            ->filter(fn (StockMovement $row): bool => $this->milli($row->getAttribute('held')) !== 0)
            ->load(['company:id,name,parent_company_id', 'company.parentCompany:id,name', 'item:id,code,name', 'subItem:id,name'])
            ->sortBy(fn (StockMovement $row): string => mb_strtolower(($row->company?->parentCompany?->name ?? '').'|'.($row->company?->name ?? '').'|'.($row->item?->name ?? '').'|'.($row->subItem?->name ?? '')))
            ->values();
        $movements = StockMovement::query()->where('godown_id', $godown->id)
            ->with(['company:id,name,parent_company_id', 'company.parentCompany:id,name', 'item:id,code,name', 'subItem:id,name', 'creator:id,name'])
            ->orderByDesc('movement_date')->orderByDesc('id')
            ->limit(self::RECENT_MOVEMENTS)->get();
        $names = fn (StockMovement $row): array => [
            'company_id' => $row->company_id,
            'company_name' => $row->company?->name,
            'parent_company_name' => $row->company?->parentCompany?->name,
            'item_id' => $row->item_id,
            'item_name' => $row->item?->name,
            'item_code' => $row->item?->code,
            'sub_item_id' => $row->sub_item_id,
            'sub_item_name' => $row->subItem?->name,
        ];

        return [
            'balances' => $balances->map(fn (StockMovement $row): array => $names($row) + [
                'quantity' => $this->quantity($this->milli($row->getAttribute('held'))),
                ...$this->valuation($this->milli($row->getAttribute('held')), $row->getAttribute('average_cost')),
                'last_movement' => $row->getAttribute('last_movement') ? substr((string) $row->getAttribute('last_movement'), 0, 10) : null,
            ])->all(),
            'movements' => $movements->map(fn (StockMovement $row): array => $names($row) + [
                'id' => $row->id,
                'movement_date' => $row->movement_date->format('Y-m-d'),
                'direction' => $row->direction,
                'quantity' => $this->quantity($this->milli($row->quantity)),
                'unit_cost' => $row->unit_cost === null ? null : AccountBalance::amount(AccountBalance::cents($row->unit_cost)),
                'notes' => $row->notes,
                'entered_by' => $row->creator?->name,
                'entered_at' => $row->created_at?->toIso8601String(),
            ])->all(),
            'can_move' => $request->user()->permits('godowns.update'),
        ];
    }
}
