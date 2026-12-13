<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Permission;
use App\Models\Role;
use App\Models\RoleFieldPermission;
use App\Models\User;
use App\Models\UserFieldPermission;
use App\Models\UserPermissionOverride;
use App\Modules\Access\Access;
use App\Modules\Access\FieldAccess;
use App\Modules\Shared\Audit;
use App\Modules\Shared\DomainRules;
use App\Modules\Shared\EntityRegistry;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Access to one form for one user, managed from inside that form. A manager picks one user at a time and sees only
 * that user's rights on the form. Rights match the user's role unless they were set for this user.
 *
 * The same applies to the form's fields: each one is editable, read-only or hidden for the user.
 */
class FormAccessController extends Controller
{
    public function show(Request $request, string $module, int $user): JsonResponse
    {
        abort_unless($request->user()->isAdministrator(), 403, 'Only Admins can manage form access.');
        $target = $this->target($request, $module, $user);

        return response()->json(['data' => $this->state($request->user(), $target, $module)]);
    }

    public function update(Request $request, string $module, int $user): JsonResponse
    {
        abort_unless($request->user()->isAdministrator(), 403, 'Only Admins can manage form access.');
        $actions = EntityRegistry::actions($module);
        $data = $request->validate([
            'version' => 'required|integer', 'rights' => 'required|array', 'rights.*' => 'boolean',
            'fields' => 'sometimes|array', 'fields.*' => 'array', 'fields.*.*' => 'string|in:edit,read,hidden',
        ]);
        if (array_diff(array_keys($data['rights']), $actions) || array_diff($actions, array_keys($data['rights']))) {
            DomainRules::fail('rights', 'Send every right of this form.');
        }
        $entities = FieldAccess::entities($module);
        foreach ($data['fields'] ?? [] as $entity => $fields) {
            if (! isset($entities[$entity]) || array_diff_key($fields, FieldAccess::fields((string) $entity))) {
                DomainRules::fail('fields', 'Send only the fields of this form.');
            }
        }

        return DB::transaction(function () use ($request, $module, $user, $data, $actions): JsonResponse {
            DB::table('record_locks')->where('name', 'access')->lockForUpdate()->first();
            $actor = $request->user();
            $target = $this->target($request, $module, $user, lock: true);
            abort_if($target->version !== (int) $data['version'], 409, 'Account changed. Reload before saving.');
            $rights = $data['rights'];
            if (! $rights['view'] && in_array(true, $rights, true)) {
                DomainRules::fail('rights', 'A user who cannot view this form cannot have any other right on it. Tick Can View or choose Not Accessible.');
            }
            $before = $this->rights($target, $module);
            $fieldsBefore = $this->fieldRules($target, $module);
            foreach ($rights as $action => $allowed) {
                if ($allowed && ! $before[$action] && ! $actor->permits("$module.$action")) {
                    abort(403, 'You cannot give a right you do not have.');
                }
            }
            $rolePermissions = $target->role?->permissions->pluck('name')->all() ?? [];
            $permissionIds = Permission::whereIn('name', array_map(fn (string $action): string => "$module.$action", $actions))->pluck('id', 'name');
            foreach ($rights as $action => $allowed) {
                $permission = $permissionIds["$module.$action"] ?? abort(500, 'Missing permission.');
                $matchesRole = $allowed === in_array("$module.$action", $rolePermissions, true);
                if ($matchesRole) {
                    UserPermissionOverride::where('user_id', $target->id)->where('permission_id', $permission)->delete();
                } else {
                    UserPermissionOverride::updateOrCreate(['user_id' => $target->id, 'permission_id' => $permission], ['allowed' => $allowed]);
                }
            }
            $this->saveFieldRules($actor, $target, $data['fields'] ?? [], $fieldsBefore);
            $target->version++;
            $target->save();
            $target->forgetPermissions();
            $fieldsAfter = $this->fieldRules($target, $module);
            Audit::record('update', 'user-access', $target->id,
                $this->auditValues($module, $before) + $this->fieldAuditValues($module, $fieldsBefore, $fieldsAfter),
                $this->auditValues($module, $this->rights($target, $module)) + $this->fieldAuditValues($module, $fieldsAfter, $fieldsBefore),
                label: $target->username.' · '.$module);

            return response()->json(['data' => $this->state($actor, $target, $module)]);
        });
    }

    /** A role's field rules on one form, for the Roles page. Roles are templates, so only Super Admin manages them. */
    public function roleFields(Request $request, string $module, int $role): JsonResponse
    {
        abort_unless($request->user()->isAdministrator(), 403, 'Only Admins can manage form access.');

        return response()->json(['data' => $this->roleFieldState($this->role($request, $module, $role), $module)]);
    }

    /** Saves a role's field rules on one form. Every user with the role follows them, unless set otherwise for the user. */
    public function updateRoleFields(Request $request, string $module, int $role): JsonResponse
    {
        abort_unless($request->user()->isAdministrator(), 403, 'Only Admins can manage form access.');
        $data = $request->validate(['version' => 'required|integer', 'fields' => 'present|array', 'fields.*' => 'array', 'fields.*.*' => 'string|in:edit,read,hidden']);
        $entities = FieldAccess::entities($module);
        foreach ($data['fields'] as $entity => $fields) {
            if (! isset($entities[$entity]) || array_diff_key($fields, FieldAccess::fields((string) $entity))) {
                DomainRules::fail('fields', 'Send only the fields of this form.');
            }
        }

        return DB::transaction(function () use ($request, $module, $role, $data): JsonResponse {
            DB::table('record_locks')->where('name', 'access')->lockForUpdate()->first();
            $target = $this->role($request, $module, $role, lock: true);
            abort_if($target->version !== (int) $data['version'], 409, 'Role changed. Reload before saving.');
            $before = $this->roleModuleRules($target, $module);
            foreach ($data['fields'] as $entity => $fields) {
                foreach ($fields as $field => $access) {
                    if ($access === FieldAccess::EDIT) {
                        RoleFieldPermission::where('role_id', $target->id)->where('entity', $entity)->where('field', $field)->delete();
                    } else {
                        RoleFieldPermission::updateOrCreate(['role_id' => $target->id, 'entity' => $entity, 'field' => $field], ['access' => $access]);
                    }
                }
            }
            $target->version++;
            $target->save();
            $after = $this->roleModuleRules($target, $module);
            Audit::record('update', 'role-field-access', $target->id, $this->fieldAuditValues($module, $before, $after), $this->fieldAuditValues($module, $after, $before), label: $target->name.' · '.$module);

            return response()->json(['data' => $this->roleFieldState($target, $module)]);
        });
    }

    private function role(Request $request, string $module, int $role, bool $lock = false): Role
    {
        abort_unless(in_array($module, EntityRegistry::userManagedModules(), true), 404, 'Unknown form.');
        Access::authorize($request->user(), 'roles', 'view');
        Access::authorize($request->user(), 'roles', 'update');
        $target = Role::when($lock, fn ($query) => $query->lockForUpdate())->findOrFail($role);
        abort_if($target->name === 'Super Admin', 422, 'Super Admin always has full access.');

        return $target;
    }

    /** @return array<string, array<string, string>> */
    private function roleModuleRules(Role $role, string $module): array
    {
        return array_intersect_key(FieldAccess::roleRules($role), FieldAccess::entities($module));
    }

    /**
     * @return array{role: array{id: int, name: string}, module: string, version: int, fields: list<array{entity: string, label: string, fields: list<array{key: string, label: string, required: bool, access: string}>}>}
     */
    private function roleFieldState(Role $role, string $module): array
    {
        $rules = FieldAccess::roleRules($role);
        $sections = [];
        foreach (FieldAccess::entities($module) as $entity => $label) {
            $fields = [];
            foreach (FieldAccess::fields($entity) as $key => $field) {
                $fields[] = ['key' => $key, 'label' => $field['label'], 'required' => $field['required'], 'access' => $rules[$entity][$key] ?? FieldAccess::EDIT];
            }
            $sections[] = ['entity' => $entity, 'label' => $label, 'fields' => $fields];
        }

        return ['role' => ['id' => $role->id, 'name' => $role->name], 'module' => $module, 'version' => $role->version, 'fields' => $sections];
    }

    /**
     * Saves the field rules sent for the user. A rule that matches the role's is stored as no rule, so the field
     * follows the role again. Nobody can give more access to a field than they have themselves.
     *
     * @param  array<string, array<string, string>>  $fields
     * @param  array<string, array<string, string>>  $before
     */
    private function saveFieldRules(User $actor, User $target, array $fields, array $before): void
    {
        $roleRules = FieldAccess::roleRules($target->role);
        foreach ($fields as $entity => $rules) {
            foreach ($rules as $field => $access) {
                $previous = $before[$entity][$field] ?? FieldAccess::EDIT;
                if (FieldAccess::rank($access) > FieldAccess::rank($previous) && FieldAccess::rank($access) > FieldAccess::rank(FieldAccess::access($actor, $entity, $field))) {
                    abort(403, 'You cannot give more access to a field than you have.');
                }
                if ($access === ($roleRules[$entity][$field] ?? FieldAccess::EDIT)) {
                    UserFieldPermission::where('user_id', $target->id)->where('entity', $entity)->where('field', $field)->delete();
                } else {
                    UserFieldPermission::updateOrCreate(['user_id' => $target->id, 'entity' => $entity, 'field' => $field], ['access' => $access]);
                }
            }
        }
    }

    /**
     * The user's field rules on this form's fields, with the user's own rules applied over the role's.
     *
     * @return array<string, array<string, string>>
     */
    private function fieldRules(User $target, string $module): array
    {
        $rules = FieldAccess::roleRules($target->role);
        foreach (FieldAccess::userRules($target) as $entity => $fields) {
            foreach ($fields as $field => $access) {
                $rules[$entity][$field] = $access;
            }
        }

        return collect(FieldAccess::entities($module))
            ->map(fn (string $label, string $entity): array => array_filter(
                array_intersect_key($rules[$entity] ?? [], FieldAccess::fields($entity)),
                fn (string $access): bool => $access !== FieldAccess::EDIT,
            ))
            ->filter()
            ->all();
    }

    /**
     * Field rules as history entries, such as "People: CNIC" => "Hidden". Fields restricted on either side of the
     * change are listed, so a field made editable again shows as "Editable".
     *
     * @param  array<string, array<string, string>>  $rules
     * @param  array<string, array<string, string>>  $other
     * @return array<string, string>
     */
    private function fieldAuditValues(string $module, array $rules, array $other): array
    {
        $values = [];
        foreach (FieldAccess::entities($module) as $entity => $entityLabel) {
            $fields = FieldAccess::fields($entity);
            foreach (array_keys(($rules[$entity] ?? []) + ($other[$entity] ?? [])) as $field) {
                $values[$entityLabel.': '.$fields[$field]['label']] = FieldAccess::LABELS[$rules[$entity][$field] ?? FieldAccess::EDIT];
            }
        }

        return $values;
    }

    private function target(Request $request, string $module, int $user, bool $lock = false): User
    {
        $actor = $request->user();
        abort_unless(in_array($module, EntityRegistry::userManagedModules(), true), 404, 'Unknown form.');
        Access::authorize($actor, 'users', 'view');
        Access::authorize($actor, 'users', 'update');
        $target = User::with('role.permissions')->when($lock, fn ($query) => $query->lockForUpdate())->findOrFail($user);
        abort_if($target->id === $actor->id, 403, 'You cannot change your own access.');
        Access::manageable($actor, $target);
        abort_if($target->isSuperAdmin(), 403, 'Super Admin always has full access.');

        return $target;
    }

    /** @return array<string, bool> */
    private function rights(User $target, string $module): array
    {
        $effective = $target->effectivePermissions();

        return collect(EntityRegistry::actions($module))->mapWithKeys(fn (string $action): array => [$action => in_array("$module.$action", $effective, true)])->all();
    }

    /** @return array<string, string> */
    private function auditValues(string $module, array $rights): array
    {
        return collect($rights)->mapWithKeys(fn (bool $allowed, string $action): array => [EntityRegistry::ACTION_LABELS[$action] => $allowed ? 'Yes' : 'No'])->all()
            + ['Form' => $module];
    }

    /**
     * @return array{user: array{id: int, name: string, username: string, role_name: ?string}, module: string, version: int, rights: list<array{action: string, label: string, allowed: bool, role_allowed: bool, source: string, can_grant: bool}>, fields: list<array{entity: string, label: string, fields: list<array{key: string, label: string, required: bool, access: string, role_access: string, source: string, max_access: string}>}>}
     */
    private function state(User $actor, User $target, string $module): array
    {
        $rolePermissions = $target->role?->permissions->pluck('name')->all() ?? [];
        $rights = $this->rights($target, $module);

        return [
            'user' => ['id' => $target->id, 'name' => $target->name, 'username' => $target->username, 'role_name' => $target->role?->name],
            'module' => $module,
            'version' => $target->version,
            'rights' => array_map(function (string $action) use ($module, $rights, $rolePermissions, $actor): array {
                $roleAllowed = in_array("$module.$action", $rolePermissions, true);

                return ['action' => $action, 'label' => EntityRegistry::ACTION_LABELS[$action], 'allowed' => $rights[$action], 'role_allowed' => $roleAllowed,
                    'source' => $rights[$action] === $roleAllowed ? 'role' : 'user', 'can_grant' => $actor->permits("$module.$action")];
            }, EntityRegistry::actions($module)),
            'fields' => $this->fieldState($actor, $target, $module),
        ];
    }

    /**
     * Each field of the form for the user: its rule, the role's rule, and the most access the manager can give.
     *
     * @return list<array{entity: string, label: string, fields: list<array{key: string, label: string, required: bool, access: string, role_access: string, source: string, max_access: string}>}>
     */
    private function fieldState(User $actor, User $target, string $module): array
    {
        $roleRules = FieldAccess::roleRules($target->role);
        $rules = $this->fieldRules($target, $module);
        $sections = [];
        foreach (FieldAccess::entities($module) as $entity => $label) {
            $fields = [];
            foreach (FieldAccess::fields($entity) as $key => $field) {
                $access = $rules[$entity][$key] ?? FieldAccess::EDIT;
                $roleAccess = $roleRules[$entity][$key] ?? FieldAccess::EDIT;
                $fields[] = ['key' => $key, 'label' => $field['label'], 'required' => $field['required'], 'access' => $access, 'role_access' => $roleAccess,
                    'source' => $access === $roleAccess ? 'role' : 'user', 'max_access' => FieldAccess::access($actor, $entity, $key)];
            }
            $sections[] = ['entity' => $entity, 'label' => $label, 'fields' => $fields];
        }

        return $sections;
    }
}
