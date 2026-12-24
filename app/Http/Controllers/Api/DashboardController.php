<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AuditEvent;
use App\Models\User;
use App\Modules\Access\Access;
use App\Modules\Audit\AuditLog;
use App\Modules\Cheques\ChequeAlerts;
use App\Modules\Shared\EntityRegistry;
use App\Modules\Shared\VisibleRecords;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;

class DashboardController extends Controller
{
    public function show(Request $r): array
    {
        $counts = [];
        foreach (['companies', 'people', 'banks', 'markas'] as $entity) {
            $counts[$entity] = $r->user()->permits(EntityRegistry::get($entity)['module'].'.view') ? ['total' => VisibleRecords::apply(Access::query($entity, $r->user()), $entity)->count(), 'active' => VisibleRecords::apply(Access::query($entity, $r->user()), $entity)->count()] : null;
        }

        return ['counts' => $counts, 'recent_people' => $r->user()->permits('people.view') ? VisibleRecords::apply(Access::query('people', $r->user()), 'people')->latest()->limit(5)->get(['id', 'code', 'name', 'status', 'created_at']) : [],
            'recent_activity' => $r->user()->permits('audit.view') ? AuditLog::query($r->user())->latest()->limit(6)->get()->map(fn (AuditEvent $event) => AuditLog::serialize($event, $r->user())) : [],
            'companies' => $r->user()->permits('companies.view') ? VisibleRecords::apply(Access::query('companies', $r->user()), 'companies')->withCount(['childCompanies as sub_companies_count' => fn (Builder $children) => VisibleRecords::apply($children, 'companies')])->orderBy('name')->limit(6)->get(['id', 'name', 'short_name', 'status', 'is_default']) : [],
            'cheque_alerts' => ChequeAlerts::summary($r->user())];
    }

    public function audit(Request $r): array
    {
        Access::authorize($r->user(), 'audit', 'view');
        $q = AuditLog::query($r->user());
        foreach (['entity', 'action', 'user_id', 'record_id'] as $key) {
            if ($r->filled($key)) {
                if ($key === 'user_id' && ! $r->user()->isSuperAdmin() && User::whereKey($r->integer($key))->whereHas('role', fn (Builder $role) => $role->where('name', 'Super Admin'))->exists()) {
                    $q->whereRaw('1 = 0');

                    continue;
                }
                $q->where($key, $r->input($key));
            }
        }
        if ($r->filled('company_id')) {
            Access::company($r->user(), $r->integer('company_id'));
            $q->where('company_id', $r->integer('company_id'));
        }
        if ($r->filled('search')) {
            $s = '%'.mb_substr($r->input('search'), 0, 150).'%';
            $q->where(fn (Builder $v) => $v->where('record_label', 'like', $s)->orWhere('entity', 'like', $s)->orWhere('action', 'like', $s));
        }
        $page = $q->latest('id')->paginate(25);

        return [
            'data' => $page->getCollection()->map(fn (AuditEvent $event) => AuditLog::serialize($event, $r->user())),
            'meta' => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'total' => $page->total()],
            'entities' => AuditLog::query($r->user())->reorder()->distinct()->orderBy('entity')->pluck('entity'),
        ];
    }
}
