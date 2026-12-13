<?php

use App\Http\Controllers\Api\AccessController;
use App\Http\Controllers\Api\AppearanceController;
use App\Http\Controllers\Api\AuditController;
use App\Http\Controllers\Api\BankStatementController;
use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\DocumentController;
use App\Http\Controllers\Api\EmployeeController;
use App\Http\Controllers\Api\ExportController;
use App\Http\Controllers\Api\FormAccessController;
use App\Http\Controllers\Api\GodownStockController;
use App\Http\Controllers\Api\LedgerController;
use App\Http\Controllers\Api\LedgerVoucherController;
use App\Http\Controllers\Api\PendingChangeController;
use App\Http\Controllers\Api\PersonCompanyRoleController;
use App\Http\Controllers\Api\RecordController;
use App\Http\Controllers\Api\SessionController;
use App\Http\Middleware\EnsureAccountReady;
use App\Http\Middleware\HoldForAuthorization;
use App\Modules\Appearance\Appearance;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

Route::get('/csrf-token', fn (Request $request): JsonResponse => response()
    ->json(['token' => $request->session()->token()])
    ->header('Cache-Control', 'no-store, private'));

Route::middleware('auth:sanctum')->get('/api/v1/session', [SessionController::class, 'show']);
Route::middleware(['auth:sanctum', EnsureAccountReady::class, HoldForAuthorization::class])->prefix('api/v1')->group(function () {
    Route::get('pending-changes', [PendingChangeController::class, 'index']);
    Route::get('pending-changes/{change}', [PendingChangeController::class, 'show'])->whereNumber('change');
    Route::post('pending-changes/{change}/authorize', [PendingChangeController::class, 'approve'])->whereNumber('change');
    Route::post('pending-changes/{change}/reject', [PendingChangeController::class, 'reject'])->whereNumber('change');
    Route::post('pending-changes/{change}/withdraw', [PendingChangeController::class, 'withdraw'])->whereNumber('change');
    Route::post('associations/{association}/classifications/batch', [RecordController::class, 'batchClassifications'])->whereNumber('association');
    Route::match(['get', 'put'], 'people/{person}/company-roles/{company}', [PersonCompanyRoleController::class, 'handle'])->whereNumber(['person', 'company']);
    Route::get('people/{person}/user-account', [AccessController::class, 'personUser'])->whereNumber('person');
    Route::get('dashboard', [DashboardController::class, 'show']);
    Route::get('audit', [DashboardController::class, 'audit']);
    Route::get('audit/{event}', [AuditController::class, 'show'])->whereNumber('event');
    Route::post('audit/{event}/revert', [AuditController::class, 'revert'])->whereNumber('event');
    Route::get('appearance', [AppearanceController::class, 'show']);
    Route::put('appearance', [AppearanceController::class, 'update']);
    Route::get('bank-statements/accounts', [BankStatementController::class, 'accounts']);
    Route::get('bank-statements/people/{person}/import-options', [BankStatementController::class, 'importOptions'])->whereNumber('person');
    Route::get('bank-accounts/{account}/statements', [BankStatementController::class, 'index'])->whereNumber('account');
    Route::post('bank-accounts/{account}/statements', [BankStatementController::class, 'store'])->whereNumber('account');
    Route::get('bank-accounts/{account}/balance', [BankStatementController::class, 'balance'])->whereNumber('account');
    Route::get('bank-accounts/{account}/transactions', [BankStatementController::class, 'transactions'])->whereNumber('account');
    Route::get('bank-accounts/{account}/unmatched-entries', [BankStatementController::class, 'unmatched'])->whereNumber('account');
    Route::get('bank-accounts/{account}/reconciliation', [BankStatementController::class, 'reconciliation'])->whereNumber('account');
    Route::get('bank-accounts/{account}/statements/{statement}', [BankStatementController::class, 'show'])->whereNumber(['account', 'statement']);
    Route::get('bank-accounts/{account}/statements/{statement}/download', [BankStatementController::class, 'download'])->whereNumber(['account', 'statement']);
    Route::delete('bank-accounts/{account}/statements/{statement}', [BankStatementController::class, 'destroy'])->whereNumber(['account', 'statement']);
    Route::get('ledgers/people/{person}', [LedgerController::class, 'companies'])->whereNumber('person');
    Route::get('ledgers/people/{person}/companies/{company}', [LedgerController::class, 'show'])->whereNumber(['person', 'company']);
    Route::get('ledgers/entry-options/people/{person}', [LedgerController::class, 'entryOptions'])->whereNumber('person');
    Route::get('godowns/{godown}/stock', [GodownStockController::class, 'show'])->whereNumber('godown');
    Route::post('godowns/{godown}/stock-movements', [GodownStockController::class, 'store'])->whereNumber('godown');
    Route::get('ledgers/bank-accounts', [LedgerVoucherController::class, 'bankAccounts']);
    Route::get('ledgers/controls', [LedgerVoucherController::class, 'controls']);
    Route::put('ledgers/controls', [LedgerVoucherController::class, 'updateControls']);
    Route::post('ledgers/vouchers', [LedgerVoucherController::class, 'store']);
    Route::get('ledgers/vouchers/{voucher}', [LedgerVoucherController::class, 'show'])->whereNumber('voucher');
    Route::put('ledgers/vouchers/{voucher}', [LedgerVoucherController::class, 'update'])->whereNumber('voucher');
    Route::delete('ledgers/vouchers/{voucher}', [LedgerVoucherController::class, 'destroy'])->whereNumber('voucher');
    Route::get('ledgers/entries/{entry}/voucher', [LedgerVoucherController::class, 'forEntry'])->whereNumber('entry');
    Route::get('exports/{entity}', [ExportController::class, 'download']);
    Route::match(['get', 'post'], 'users', [AccessController::class, 'users']);
    Route::get('users/linkable-people', [AccessController::class, 'linkablePeople']);
    Route::put('users/{id}', [AccessController::class, 'users'])->whereNumber('id');
    Route::match(['get', 'post'], 'roles', [AccessController::class, 'roles']);
    Route::get('access/forms/{module}/users/{user}', [FormAccessController::class, 'show'])->where('module', '[a-z-]+')->whereNumber('user');
    Route::put('access/forms/{module}/users/{user}', [FormAccessController::class, 'update'])->where('module', '[a-z-]+')->whereNumber('user');
    Route::get('access/forms/{module}/roles/{role}', [FormAccessController::class, 'roleFields'])->where('module', '[a-z-]+')->whereNumber('role');
    Route::put('access/forms/{module}/roles/{role}', [FormAccessController::class, 'updateRoleFields'])->where('module', '[a-z-]+')->whereNumber('role');
    Route::put('roles/{id}', [AccessController::class, 'roles'])->whereNumber('id');
    Route::match(['get', 'put'], 'people/{person}/employee', [EmployeeController::class, 'handle'])->whereNumber('person');
    Route::get('people/{person}/documents/{document}/download', [DocumentController::class, 'download'])->whereNumber(['person', 'document']);
    Route::match(['get', 'post'], 'people/{person}/documents', [DocumentController::class, 'handle'])->whereNumber('person');
    Route::match(['post', 'delete'], 'people/{person}/documents/{id}', [DocumentController::class, 'handle'])->whereNumber(['person', 'id']);
    Route::match(['get', 'post', 'put', 'patch', 'delete'], '{parentEntity}/{parentId}/{entity}/{id?}', function (Request $request, string $parentEntity, int $parentId, string $entity, ?int $id = null) {
        return app(RecordController::class)->handle($request, $entity, $id, $parentEntity, $parentId);
    })->whereNumber(['parentId', 'id']);
    Route::match(['get', 'post', 'put', 'patch', 'delete'], '{entity}/{id?}', [RecordController::class, 'handle'])->whereNumber('id');
});
Route::get('/{path?}', fn () => view('app', ['appearance' => Appearance::document()]))->where('path', '^(?!api/|sanctum/|user/).*')->name('app');
