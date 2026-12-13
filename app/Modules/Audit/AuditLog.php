<?php

namespace App\Modules\Audit;

use App\Models\AuditEvent;
use App\Models\Role;
use App\Models\User;
use App\Modules\Access\FieldAccess;
use App\Modules\Shared\Audit;
use Illuminate\Database\Eloquent\Builder;

/**
 * Which audit history rows a user may see, and how each row is shown to them.
 *
 * - Super Admin sees everything.
 * - Admin sees everything except changes to Super Admin accounts and the Super Admin role.
 * - Everyone else sees no account or role changes except their own account's.
 *
 * Fields hidden from the viewer in a form are left out of that form's history.
 */
class AuditLog
{
    /** @return Builder<AuditEvent> */
    public static function query(User $viewer): Builder
    {
        $query = AuditEvent::with('actor.role');
        if ($viewer->isSuperAdmin()) {
            return $query;
        }
        if ($viewer->role?->name === 'Admin') {
            $accounts = User::whereHas('role', fn (Builder $role) => $role->where('name', '!=', 'Super Admin'))->select('id');
            $query->where(fn (Builder $event) => $event->whereNotIn('entity', ['users', 'user-access'])->orWhereIn('record_id', $accounts));
            $query->where(fn (Builder $event) => $event->where('entity', '!=', 'roles')->orWhereNotIn('record_id', Role::withTrashed()->where('name', 'Super Admin')->select('id')));

            return $query;
        }

        return $query->where(fn (Builder $q) => $q->whereNotIn('entity', ['users', 'roles', 'user-access', 'role-field-access'])->orWhere(fn (Builder $self) => $self->whereIn('entity', ['users', 'user-access'])->where('record_id', $viewer->id)));
    }

    /** @return array<string, mixed> */
    public static function serialize(AuditEvent $event, User $viewer): array
    {
        $data = $event->toArray();
        $data['changes'] = Audit::visibleChanges(FieldAccess::visibleChanges($viewer, $event->entity, $event->changes ?? []), $viewer);
        $hideActor = ! $viewer->isSuperAdmin() && $event->actor?->role?->name === 'Super Admin';
        $data['actor'] = ! $hideActor && $event->actor ? $event->actor->only(['id', 'name']) : null;
        if ($hideActor) {
            $data['user_id'] = null;
            $data['ip_address'] = null;
        }

        return $data;
    }
}
