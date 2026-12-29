<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\CashAccount;
use App\Models\LedgerEntry;
use App\Models\LedgerVoucher;
use App\Models\PersonBankAccount;
use App\Models\Setting;
use App\Modules\Access\Access;
use App\Modules\Ledgers\LedgerControls;
use App\Modules\Ledgers\Vouchers;
use App\Modules\Shared\Audit;
use App\Modules\Shared\VisibleRecords;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * The payment entry form: one entry (voucher) with one or more lines, opened from the bank side, from a party's
 * ledger or from a bank statement row. Also the date controls that decide which dates need a bank statement match.
 */
class LedgerVoucherController extends Controller
{
    public function show(Request $request, int $voucher): JsonResponse
    {
        $this->authorizeView($request);

        return response()->json(['data' => Vouchers::payload(LedgerVoucher::findOrFail($voucher), $request->user())]);
    }

    /** The entry a ledger or bank row belongs to, so double-clicking a row opens the whole entry. */
    public function forEntry(Request $request, int $entry): JsonResponse
    {
        $this->authorizeView($request);
        $record = LedgerEntry::findOrFail($entry);
        abort_if($record->ledger_voucher_id === null, 404, 'This entry is unavailable.');

        return response()->json(['data' => Vouchers::payload(LedgerVoucher::findOrFail($record->ledger_voucher_id), $request->user())]);
    }

    public function store(Request $request): JsonResponse
    {
        $voucher = Vouchers::save($request, null);

        return response()->json(['data' => Vouchers::payload($voucher, $request->user())], 201);
    }

    public function update(Request $request, int $voucher): JsonResponse
    {
        $saved = Vouchers::save($request, LedgerVoucher::findOrFail($voucher));

        return response()->json(['data' => Vouchers::payload($saved, $request->user())]);
    }

    public function destroy(Request $request, int $voucher): JsonResponse
    {
        Vouchers::delete($request, LedgerVoucher::findOrFail($voucher));

        return response()->json(null, 204);
    }

    /**
     * Every active bank account the money can go through, whoever it belongs to: the business's own accounts and
     * other people's, each named with its owner. The active PKR cash accounts are listed beside them.
     */
    public function bankAccounts(Request $request): JsonResponse
    {
        abort_unless($request->user()->permits('ledgers.create') || $request->user()->permits('ledgers.update'), 403, 'You do not have permission for this action.');
        $accounts = VisibleRecords::apply(Access::query('bank-accounts', $request->user()), 'bank-accounts')
            ->with(['person:id,name', 'branch.bank:id,name,short_name'])
            ->whereHas('person', fn ($people) => $people->where('status', true))
            ->orderBy('account_title')->orderBy('id')
            ->get();
        $cashAccounts = VisibleRecords::apply(Access::query('cash-accounts', $request->user()), 'cash-accounts')
            ->with('company:id,name')->where('currency', 'PKR')
            ->orderBy('display_sequence')->orderBy('id')
            ->get();

        return response()->json(['data' => [
            'payment_modes' => collect(LedgerEntry::PAYMENT_MODES)->map(fn (string $label, string $key): array => ['key' => $key, 'label' => $label])->values(),
            'controls' => LedgerControls::current(),
            'bank_accounts' => $accounts->map(fn (PersonBankAccount $account): array => [
                'id' => $account->id,
                'person_id' => $account->person_id,
                'person_name' => $account->person?->name,
                'account_title' => $account->account_title,
                'account_number' => $account->account_number,
                'bank_name' => $account->branch?->bank?->name,
                'bank_short_name' => $account->branch?->bank?->short_name,
                'branch_name' => $account->branch?->name,
                'label' => Vouchers::accountLabel($account),
            ])->values(),
            'cash_accounts' => $cashAccounts->map(fn (CashAccount $account): array => [
                'id' => $account->id,
                'name' => $account->name,
                'company_id' => $account->company_id,
                'company_name' => $account->company?->name,
            ])->values(),
        ]]);
    }

    public function controls(Request $request): JsonResponse
    {
        $this->authorizeView($request);

        return response()->json(['data' => LedgerControls::current()]);
    }

    /** Sets the closing date and how many days back entries can be dated without a bank statement match. */
    public function updateControls(Request $request): JsonResponse
    {
        Access::authorize($request->user(), 'bank-statements', 'create');
        $data = $request->validate([
            'closed_through' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:'.LedgerControls::today()->format('Y-m-d')],
            'backdate_days' => ['required', 'integer', 'min:0', 'max:60'],
            'version' => ['required', 'integer', 'min:0'],
        ], [
            'closed_through.before_or_equal' => 'The closing date can\'t be in the future.',
        ]);

        DB::transaction(function () use ($data, $request): void {
            $setting = Setting::lockForUpdate()->firstOrNew(['key' => LedgerControls::KEY], ['value' => [], 'version' => 0]);
            abort_if((int) $setting->version !== (int) $data['version'], 409, 'The closing date was changed by someone else. Reload before saving.');
            $before = $setting->value ?? [];
            $after = ['closed_through' => $data['closed_through'] ?? null, 'backdate_days' => (int) $data['backdate_days']];
            $setting->fill(['value' => $after, 'version' => $setting->version + 1, 'updated_by' => $request->user()->id])->save();
            Audit::record('update', 'ledger-controls', $setting->id, $before, $after, label: 'Ledger closing date');
        });

        return response()->json(['data' => LedgerControls::current()]);
    }

    private function authorizeView(Request $request): void
    {
        $user = $request->user();
        abort_unless($user->permits('ledgers.view') || $user->permits('bank-statements.view'), 403, 'You do not have permission for this action.');
    }
}
