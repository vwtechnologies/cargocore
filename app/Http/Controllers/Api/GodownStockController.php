<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Godown;
use App\Models\StockMovement;
use App\Models\SubCompany;
use App\Modules\Access\Access;
use App\Modules\Shared\Audit;
use App\Modules\Shared\DomainRules;
use App\Modules\Shared\VisibleRecords;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Stock kept in a godown. Any company can store goods in any godown: stock coming in links the company (and its
 * sub-company) to the godown, and once that company's stock there runs out the link is removed. Every movement
 * stays on file, so the godown's history is kept.
 */
class GodownStockController extends Controller
{
    /** Recent movements listed with the stock. */
    public const RECENT_MOVEMENTS = 100;

    /** Quantity held per company, sub-company and item, and the latest movements. */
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
            'sub_company_id' => ['nullable', 'integer', 'min:1'],
            'item_id' => ['required', 'integer', 'min:1'],
            'sub_item_id' => ['nullable', 'integer', 'min:1'],
            'quantity' => ['required', 'decimal:0,3', 'gt:0', 'max:999999999999.999'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ], [
            'company_id.required' => 'Select the company the stock belongs to.',
            'item_id.required' => 'Select the item.',
            'quantity.gt' => 'Enter a quantity greater than zero.',
            'quantity.decimal' => 'Enter the quantity with at most three decimal places.',
        ]);
        $stockIn = $data['direction'] === 'in';
        $active = fn (string $entity) => $stockIn ? VisibleRecords::apply(Access::query($entity, $user), $entity) : Access::query($entity, $user);
        $company = $active('companies')->find($data['company_id']) ?? DomainRules::fail('company_id', 'Select an active company.');
        $subCompany = null;
        if (! empty($data['sub_company_id'])) {
            $subCompany = $active('sub-companies')->where('company_id', $company->id)->find($data['sub_company_id'])
                ?? DomainRules::fail('sub_company_id', "Select one of {$company->name}'s active sub-companies.");
        }
        $item = $active('items')->find($data['item_id']) ?? DomainRules::fail('item_id', 'Select an active item.');
        $subItem = null;
        if (! empty($data['sub_item_id'])) {
            $subItem = $active('sub-items')->where('item_id', $item->id)->find($data['sub_item_id'])
                ?? DomainRules::fail('sub_item_id', "Select one of {$item->name}'s active sub-items.");
        }

        DB::transaction(function () use ($user, $record, $data, $stockIn, $company, $subCompany, $item, $subItem): void {
            Godown::whereKey($record->id)->lockForUpdate()->first();
            $quantity = $this->milli($data['quantity']);
            if (! $stockIn) {
                $held = $this->held($record->id, $company->id, $subCompany?->id, $item->id, $subItem?->id);
                if ($quantity > $held) {
                    DomainRules::fail('quantity', 'Only '.$this->quantity($held).' of this item is in the godown for '.($subCompany?->name ?? $company->name).'.');
                }
            }
            $movement = StockMovement::create([
                'movement_date' => $data['movement_date'],
                'godown_id' => $record->id,
                'company_id' => $company->id,
                'sub_company_id' => $subCompany?->id,
                'item_id' => $item->id,
                'sub_item_id' => $subItem?->id,
                'direction' => $data['direction'],
                'quantity' => $this->quantity($quantity),
                'notes' => trim((string) ($data['notes'] ?? '')) === '' ? null : trim($data['notes']),
                'created_by' => $user->id,
            ]);
            $links = $this->syncLinks($record, $company->id, $subCompany);
            Audit::record('create', 'stock-movements', $movement->id, [], collect($movement->toArray())->only([
                'movement_date', 'godown_id', 'company_id', 'sub_company_id', 'item_id', 'sub_item_id', 'direction', 'quantity', 'notes',
            ])->all() + $links, $company->id, $record->name);
        });

        return response()->json(['data' => $this->payload($record->refresh(), $request)], 201);
    }

    /**
     * Links the company and sub-company to the godown while they have stock in it, and removes the links once their
     * stock there is used up.
     *
     * @return array{linked?: list<string>, unlinked?: list<string>}
     */
    private function syncLinks(Godown $godown, int $companyId, ?SubCompany $subCompany): array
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
        if ($subCompany !== null) {
            $subHolds = $this->held($godown->id, $companyId, $subCompany->id) > 0;
            $subLinked = $godown->subCompanies()->whereKey($subCompany->id)->exists();
            if ($subHolds && ! $subLinked) {
                $godown->subCompanies()->attach($subCompany->id);
                $changes['linked'][] = "sub-company:{$subCompany->id}";
            } elseif (! $subHolds && $subLinked) {
                $godown->subCompanies()->detach($subCompany->id);
                $changes['unlinked'][] = "sub-company:{$subCompany->id}";
            }
        }

        return $changes;
    }

    /** Quantity held, in thousandths, for a company and optionally one sub-company, item and sub-item. */
    private function held(int $godownId, int $companyId, ?int $subCompanyId = null, ?int $itemId = null, ?int $subItemId = null): int
    {
        $query = StockMovement::query()->where('godown_id', $godownId)->where('company_id', $companyId);
        if ($itemId !== null) {
            $query->where('item_id', $itemId)->where('sub_company_id', $subCompanyId)->where('sub_item_id', $subItemId);
        } elseif ($subCompanyId !== null) {
            $query->where('sub_company_id', $subCompanyId);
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
     * @return array{balances: list<array<string, mixed>>, movements: list<array<string, mixed>>, can_move: bool}
     */
    private function payload(Godown $godown, Request $request): array
    {
        $balances = StockMovement::query()->where('godown_id', $godown->id)
            ->groupBy('company_id', 'sub_company_id', 'item_id', 'sub_item_id')
            ->get(['company_id', 'sub_company_id', 'item_id', 'sub_item_id', DB::raw("SUM(CASE WHEN direction = 'in' THEN quantity ELSE -quantity END) AS held"), DB::raw('MAX(movement_date) AS last_movement')])
            ->filter(fn (StockMovement $row): bool => $this->milli($row->getAttribute('held')) !== 0)
            ->load(['company:id,name', 'subCompany:id,name', 'item:id,code,name', 'subItem:id,name'])
            ->sortBy(fn (StockMovement $row): string => mb_strtolower(($row->company?->name ?? '').'|'.($row->subCompany?->name ?? '').'|'.($row->item?->name ?? '').'|'.($row->subItem?->name ?? '')))
            ->values();
        $movements = StockMovement::query()->where('godown_id', $godown->id)
            ->with(['company:id,name', 'subCompany:id,name', 'item:id,code,name', 'subItem:id,name', 'creator:id,name'])
            ->orderByDesc('movement_date')->orderByDesc('id')
            ->limit(self::RECENT_MOVEMENTS)->get();
        $names = fn (StockMovement $row): array => [
            'company_id' => $row->company_id,
            'company_name' => $row->company?->name,
            'sub_company_id' => $row->sub_company_id,
            'sub_company_name' => $row->subCompany?->name,
            'item_id' => $row->item_id,
            'item_name' => $row->item?->name,
            'item_code' => $row->item?->code,
            'sub_item_id' => $row->sub_item_id,
            'sub_item_name' => $row->subItem?->name,
        ];

        return [
            'balances' => $balances->map(fn (StockMovement $row): array => $names($row) + [
                'quantity' => $this->quantity($this->milli($row->getAttribute('held'))),
                'last_movement' => $row->getAttribute('last_movement') ? substr((string) $row->getAttribute('last_movement'), 0, 10) : null,
            ])->all(),
            'movements' => $movements->map(fn (StockMovement $row): array => $names($row) + [
                'id' => $row->id,
                'movement_date' => $row->movement_date->format('Y-m-d'),
                'direction' => $row->direction,
                'quantity' => $this->quantity($this->milli($row->quantity)),
                'notes' => $row->notes,
                'entered_by' => $row->creator?->name,
                'entered_at' => $row->created_at?->toIso8601String(),
            ])->all(),
            'can_move' => $request->user()->permits('godowns.update'),
        ];
    }
}
