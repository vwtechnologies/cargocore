<?php

namespace App\Modules\Access;

use App\Models\Role;
use App\Models\RoleFieldPermission;
use App\Models\User;
use App\Models\UserFieldPermission;
use App\Modules\Shared\EntityRegistry;
use DateTimeInterface;

/**
 * Field rules: which fields of a form a user can only read, or cannot see at all.
 *
 * - A role can make a field read-only or hidden. A rule set for a single user replaces the role's rule for that field.
 * - A field with no rule is editable. Super Admin has no field rules.
 * - Fields only used to narrow a selection (such as Country before City) follow the field they narrow.
 * - The person tab's bank accounts follow the rules of the Bank Accounts form, because they are the same records.
 */
class FieldAccess
{
    public const EDIT = 'edit';

    public const READ = 'read';

    public const HIDDEN = 'hidden';

    /** What each rule is called on screen. */
    public const LABELS = [self::EDIT => 'Editable', self::READ => 'Read-only', self::HIDDEN => 'Hidden'];

    /** Forms that show the same records as another form, and so share its field rules. */
    private const SAME_RULES_AS = ['accounts' => 'bank-accounts'];

    /** Fields only used to narrow a selection, and the field each one narrows. */
    private const NARROWS = [
        'branches' => ['country_id' => 'city_id'],
        'godowns' => ['country_id' => 'city_id'],
        'bank-accounts' => ['country_id' => 'bank_branch_id', 'city_id' => 'bank_branch_id', 'bank_id' => 'bank_branch_id'],
    ];

    /** Values worked out from a field, which are hidden with it. Names of selected records ({x}_id → {x}_name) are added automatically. */
    private const DERIVED = [
        'trade-parties' => ['company_id' => ['company', 'country_name', 'telephone', 'owner_name']],
        'bank-accounts' => ['bank_branch_id' => ['branch_name', 'branch_code', 'bank_code', 'swift_code'], 'company_address_id' => ['company_address_title', 'company_address']],
        'officers' => ['bank_branch_id' => ['branch_name']],
        'cash-entries' => ['cash_account_id' => ['currency']],
        'person-markas' => ['marka_id' => ['marka_code', 'marka_description']],
    ];

    /** The form whose rules apply to an entity. */
    public static function ruleEntity(string $entity): string
    {
        return self::SAME_RULES_AS[$entity] ?? $entity;
    }

    /**
     * The fields a rule can be set for, with their labels. Fields only used to narrow a selection are left out.
     *
     * @return array<string, array{label: string, required: bool}>
     */
    public static function fields(string $entity): array
    {
        $definition = EntityRegistry::all()[self::ruleEntity($entity)] ?? null;
        if (! $definition) {
            return [];
        }

        return collect($definition['fields'])
            ->reject(fn (array $field): bool => $field['virtual'] ?? false)
            ->map(fn (array $field): array => ['label' => $field['label'], 'required' => (bool) ($field['required'] ?? false)])
            ->all();
    }

    /**
     * The forms inside a module that have field rules, with their names.
     *
     * @return array<string, string>
     */
    public static function entities(string $module): array
    {
        return collect(EntityRegistry::all())
            ->filter(fn (array $definition, string $entity): bool => $definition['module'] === $module && ! isset(self::SAME_RULES_AS[$entity]))
            ->map(fn (array $definition): string => $definition['label'])
            ->all();
    }

    /**
     * A role's own rules, keyed by form and field.
     *
     * @return array<string, array<string, string>>
     */
    public static function roleRules(?Role $role): array
    {
        if (! $role) {
            return [];
        }
        $rules = [];
        foreach (RoleFieldPermission::where('role_id', $role->id)->get(['entity', 'field', 'access']) as $rule) {
            if (isset(self::fields($rule->entity)[$rule->field])) {
                $rules[$rule->entity][$rule->field] = $rule->access;
            }
        }

        return $rules;
    }

    /**
     * Rules set for this user only, keyed by form and field. "edit" undoes a role's rule.
     *
     * @return array<string, array<string, string>>
     */
    public static function userRules(User $user): array
    {
        $rules = [];
        foreach (UserFieldPermission::where('user_id', $user->id)->get(['entity', 'field', 'access']) as $rule) {
            if (isset(self::fields($rule->entity)[$rule->field])) {
                $rules[$rule->entity][$rule->field] = $rule->access;
            }
        }

        return $rules;
    }

    /**
     * The fields the user can only read or cannot see, keyed by form and field, including the fields that narrow
     * them. Worked out again on every request, so a changed rule applies to the user's next request.
     *
     * @return array<string, array<string, string>>
     */
    public static function rulesFor(User $user): array
    {
        if ($user->isSuperAdmin()) {
            return [];
        }
        $rules = self::roleRules($user->role);
        foreach (self::userRules($user) as $entity => $fields) {
            foreach ($fields as $field => $access) {
                if ($access === self::EDIT) {
                    unset($rules[$entity][$field]);
                } else {
                    $rules[$entity][$field] = $access;
                }
            }
        }
        foreach ($rules as $entity => $fields) {
            foreach (self::NARROWS[$entity] ?? [] as $narrowing => $narrowed) {
                if (isset($fields[$narrowed])) {
                    $rules[$entity][$narrowing] = $fields[$narrowed];
                }
            }
        }
        foreach (self::SAME_RULES_AS as $alias => $entity) {
            if (! empty($rules[$entity])) {
                $rules[$alias] = $rules[$entity];
            }
        }

        return array_filter($rules);
    }

    /**
     * The fields of one form the user can only read or cannot see.
     *
     * @return array<string, string>
     */
    public static function for(?User $user, string $entity): array
    {
        return $user ? ($user->fieldRules()[$entity] ?? []) : [];
    }

    public static function access(?User $user, string $entity, string $field): string
    {
        return self::for($user, $entity)[$field] ?? self::EDIT;
    }

    /**
     * A record's values without the fields the user cannot see, and without the values worked out from them.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public static function strip(?User $user, string $entity, array $data): array
    {
        foreach (self::hiddenKeys($user, $entity) as $key) {
            unset($data[$key]);
        }

        return $data;
    }

    /**
     * Every key the user cannot see in a form's records: the hidden fields and the values worked out from them.
     *
     * @return list<string>
     */
    public static function hiddenKeys(?User $user, string $entity): array
    {
        $keys = [];
        $derived = self::DERIVED[self::ruleEntity($entity)] ?? [];
        foreach (self::for($user, $entity) as $field => $access) {
            if ($access !== self::HIDDEN) {
                continue;
            }
            $keys[] = $field;
            if (str_ends_with($field, '_id')) {
                $keys[] = substr($field, 0, -3).'_name';
            }
            array_push($keys, ...($derived[$field] ?? []));
        }

        return array_values(array_unique($keys));
    }

    /**
     * Change history without the fields the user cannot see in that form.
     *
     * @param  array<string, mixed>  $changes
     * @return array<string, mixed>
     */
    public static function visibleChanges(?User $user, string $entity, array $changes): array
    {
        return array_diff_key($changes, array_flip(self::hiddenKeys($user, $entity)));
    }

    /** The required field that stops the user adding records to a form, because they cannot fill it in. */
    public static function blockingRequiredField(?User $user, string $entity): ?string
    {
        $fields = EntityRegistry::all()[$entity]['fields'] ?? [];
        foreach (self::for($user, $entity) as $key => $access) {
            $field = $fields[$key] ?? null;
            if ($field && ($field['required'] ?? false) && ! ($field['virtual'] ?? false)) {
                return $field['label'];
            }
        }

        return null;
    }

    /** How permissive a rule is: hidden < read-only < editable. */
    public static function rank(string $access): int
    {
        return match ($access) {
            self::HIDDEN => 0,
            self::READ => 1,
            default => 2,
        };
    }

    public static function isEmpty(mixed $value): bool
    {
        return $value === null || $value === '' || $value === [];
    }

    /**
     * Whether a value sent by a form is the same as the stored one, allowing for how forms send numbers, dates,
     * yes/no values and lists.
     *
     * @param  array<string, mixed>  $field
     */
    public static function same(mixed $sent, mixed $current, array $field): bool
    {
        $type = $field['type'] ?? 'text';
        if ($type === 'boolean') {
            return (bool) filter_var($sent, FILTER_VALIDATE_BOOL) === (bool) filter_var($current, FILTER_VALIDATE_BOOL);
        }
        if (self::isEmpty($sent) && self::isEmpty($current)) {
            return true;
        }
        if ($type === 'list') {
            return array_values((array) $sent) === array_values((array) $current);
        }
        if ($current instanceof DateTimeInterface) {
            $current = $current->format('Y-m-d');
        }
        if (in_array($type, ['money', 'number', 'reference'], true)) {
            return is_numeric($sent) && is_numeric($current) && (float) $sent === (float) $current;
        }

        return is_scalar($sent) && is_scalar($current) && (string) $sent === (string) $current;
    }
}
