<?php

namespace App\Modules\Audit;

use App\Http\Controllers\Api\AccessController;
use App\Http\Controllers\Api\AppearanceController;
use App\Http\Controllers\Api\FormAccessController;
use App\Http\Controllers\Api\LedgerVoucherController;
use App\Models\AuditEvent;
use App\Models\LedgerVoucher;
use App\Models\Person;
use App\Models\Record;
use App\Models\Role;
use App\Models\Setting;
use App\Models\User;
use App\Modules\Access\Access;
use App\Modules\Access\FieldAccess;
use App\Modules\Appearance\Appearance;
use App\Modules\Ledgers\LedgerControls;
use App\Modules\Ledgers\Vouchers;
use App\Modules\Shared\Audit;
use App\Modules\Shared\DomainRules;
use App\Modules\Shared\EntityRegistry;
use App\Modules\Shared\RecordService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Undoes a change from the audit history, one field or the whole change.
 *
 * Every revert goes through the form's own save, so validation, business rules and the user's rights on that form
 * apply exactly as for a normal edit. The revert is recorded in the history as a "revert" pointing to the change it
 * undid, and can itself be reverted.
 *
 * - An edit is undone by putting back the old values.
 * - An added record is undone by deleting it, which needs the form's Delete right.
 * - A deleted record is undone by restoring it, which needs the form's Add right.
 * - Ledger entries and form access are put back as a whole, because their parts depend on each other.
 * - Bank statement imports, documents and other file changes can't be reverted: the original file is needed.
 */
class Reverts
{
    /** History entries whose fields can be put back one at a time, besides the generic record forms. */
    private const FIELD_ENTITIES = ['users', 'roles', 'appearance', 'ledger-controls'];

    /** History entries that can only be put back as a whole. */
    private const WHOLE_ENTITIES = ['ledger-vouchers', 'user-access', 'role-field-access'];

    /** The fields of an account that can be put back. */
    private const USER_FIELDS = ['name', 'username', 'email', 'status', 'person_id', 'role_id', 'company_ids'];

    /** The fields of a role that can be put back. */
    private const ROLE_FIELDS = ['name', 'status', 'permissions'];

    public function __construct(private RecordService $records) {}

    /**
     * What the viewer can revert in a change, field by field, and whether each value changed again since.
     *
     * @return array{available: bool, reason: ?string, kind: string, whole_only: bool, fields: array<string, array{label: string, sensitive: bool, revertable: bool, reason: ?string, changed_since: bool}>}
     */
    public function describe(AuditEvent $event, User $viewer): array
    {
        $kind = $this->kind($event);
        $reason = $this->unavailable($event, $viewer, $kind);
        $current = $reason === null && $kind === 'updated' ? $this->current($event) : null;
        if ($reason === null && $kind === 'updated' && $current === null) {
            $reason = 'The record was deleted since. Revert its deletion first.';
        }
        $fields = [];
        foreach (FieldAccess::visibleChanges($viewer, $event->entity, $event->changes ?? []) as $key => $change) {
            $fieldReason = $reason ?? $this->fieldReason($event, $viewer, $kind, (string) $key, $change);
            $fields[$key] = [
                'label' => self::label($event->entity, (string) $key),
                'sensitive' => Audit::isSensitive((string) $key),
                'revertable' => $fieldReason === null,
                'reason' => $fieldReason,
                'changed_since' => $current !== null && array_key_exists($key, $current) && Audit::isRecorded($change['after'] ?? null) && ! $this->same($current[$key], $change['after'] ?? null),
            ];
        }
        if ($reason === null && $kind === 'updated' && ! in_array(true, array_column($fields, 'revertable'), true)) {
            $reason = 'None of these values can be put back.';
        }

        return [
            'available' => $reason === null,
            'reason' => $reason,
            'kind' => $kind,
            'whole_only' => in_array($event->entity, self::WHOLE_ENTITIES, true) || $kind !== 'updated',
            'fields' => $fields,
        ];
    }

    /**
     * Reverts one field, or with no field every field the user can revert, and returns the revert's history entry.
     */
    public function revert(Request $request, AuditEvent $event, ?string $field): AuditEvent
    {
        $user = $request->user();
        Access::authorize($user, 'audit', 'view');
        Access::authorize($user, 'audit', 'revert');
        abort_unless(AuditLog::query($user)->whereKey($event->id)->exists(), 404);
        $description = $this->describe($event, $user);
        if (! $description['available']) {
            DomainRules::fail('revert', (string) $description['reason']);
        }
        if ($field !== null) {
            abort_if($description['whole_only'], 422, 'This change can only be reverted as a whole.');
            $info = $description['fields'][$field] ?? abort(404, 'This change has no such field.');
            if (! $info['revertable']) {
                DomainRules::fail('revert', (string) $info['reason']);
            }
        }
        $fields = $field !== null ? [$field] : array_keys(array_filter($description['fields'], fn (array $info): bool => $info['revertable']));

        return DB::transaction(function () use ($user, $event, $fields, $description): AuditEvent {
            $latest = AuditEvent::max('id');
            Audit::reverting($event->id, fn () => $this->apply($user, $event, $description['kind'], $fields));

            return AuditEvent::where('reverted_from_id', $event->id)->where('id', '>', (int) $latest)
                ->orderByRaw('entity = ? desc', [$event->entity])->orderByDesc('id')->first()
                ?? abort(422, 'Nothing changed: the values are already as they were before.');
        });
    }

    /** Whether the change added a record, deleted one, or edited one. A revert counts as the opposite of what it undid. */
    private function kind(AuditEvent $event): string
    {
        if ($event->action === 'revert' && $event->reverted_from_id !== null) {
            $original = AuditEvent::find($event->reverted_from_id);

            return match ($original ? $this->kind($original) : 'other') {
                'created' => 'deleted',
                'deleted' => 'created',
                'updated' => 'updated',
                default => 'other',
            };
        }

        return match ($event->action) {
            'create' => 'created',
            'delete' => 'deleted',
            'update' => 'updated',
            'restore' => 'created',
            default => 'other',
        };
    }

    private function unavailable(AuditEvent $event, User $viewer, string $kind): ?string
    {
        if (! $viewer->permits('audit.revert')) {
            return 'You don\'t have the right to revert changes.';
        }
        if (in_array($event->entity, ['bank-statements', 'documents'], true)) {
            return 'Changes with files can\'t be reverted, because the original file is needed.';
        }
        if ($kind === 'other' || $event->record_id === null) {
            return 'This kind of activity can\'t be reverted.';
        }
        if ($event->entity === 'cheques' && array_key_exists('stage', $event->changes ?? [])) {
            return 'This was a step on the cheque. Use Undo on the cheque instead.';
        }
        if ($event->entity === 'cheques' && array_key_exists('split', $event->changes ?? [])) {
            return 'This changed how the cheque is split between parties. Edit the split on the cheque instead.';
        }
        if ($event->entity === 'cheques' && array_key_exists('presentations', $event->changes ?? [])) {
            return 'This recorded the cheque being presented at the bank. Use Undo on the cheque instead.';
        }
        $generic = $this->isRecordForm($event->entity);
        if (! $generic && ! in_array($event->entity, [...self::FIELD_ENTITIES, ...self::WHOLE_ENTITIES], true)) {
            return 'Changes to this form can\'t be reverted yet.';
        }
        if ($kind !== 'updated' && ! $generic && $event->entity !== 'ledger-vouchers') {
            return 'Only edits to this form can be reverted.';
        }
        if ($kind === 'deleted' && $event->entity === 'ledger-vouchers' && empty($event->changes['lines']['before'] ?? null)) {
            return 'The entry\'s lines weren\'t recorded, so it can\'t be restored.';
        }

        return null;
    }

    /** @param array{before?: mixed, after?: mixed} $change */
    private function fieldReason(AuditEvent $event, User $viewer, string $kind, string $key, array $change): ?string
    {
        if ($kind !== 'updated') {
            return null;
        }
        if (! Audit::isRecorded($change['before'] ?? null) || ! Audit::isRecorded($change['after'] ?? null)) {
            return 'The old value wasn\'t recorded.';
        }
        if (Audit::isSensitive($key) && ! $viewer->permits('audit.sensitive')) {
            return 'You can\'t revert values you aren\'t allowed to see.';
        }
        if (in_array($event->entity, self::WHOLE_ENTITIES, true)) {
            return null;
        }
        if (FieldAccess::access($viewer, $event->entity, $key) === FieldAccess::READ) {
            return 'This field is read-only for you.';
        }
        if (! in_array($key, $this->revertableFields($event->entity), true)) {
            return 'This value is worked out by the system, so it can\'t be put back by itself.';
        }

        return null;
    }

    /** @return list<string> */
    private function revertableFields(string $entity): array
    {
        if ($this->isRecordForm($entity)) {
            $definition = EntityRegistry::get($entity);
            $keys = array_keys(array_filter($definition['fields'], fn (array $field): bool => ! ($field['virtual'] ?? false) && ! ($field['immutable'] ?? false)));

            return [...$keys, ...match ($entity) {
                'people' => ['linked_person_ids'],
                'godowns' => ['company_ids'],
                default => [],
            }];
        }

        return match ($entity) {
            'users' => self::USER_FIELDS,
            'roles' => self::ROLE_FIELDS,
            'appearance' => array_keys(Appearance::FIELDS),
            'ledger-controls' => ['closed_through', 'backdate_days'],
            default => [],
        };
    }

    private function isRecordForm(string $entity): bool
    {
        return array_key_exists($entity, EntityRegistry::all());
    }

    /** What a field in a history entry is called on screen. */
    public static function label(string $entity, string $key): string
    {
        $label = null;
        if (array_key_exists($entity, EntityRegistry::all())) {
            $label = EntityRegistry::get($entity)['fields'][$key]['label'] ?? null;
        } elseif ($entity === 'appearance') {
            $label = Appearance::FIELDS[$key]['label'] ?? null;
        }

        return $label ?? match ($key) {
            'linked_person_ids' => 'Linked people',
            'company_ids' => 'Companies',
            'sub_company_ids' => 'Sub-companies',
            'role_id' => 'Role',
            'person_id' => 'Linked person',
            'closed_through' => 'Closed through',
            'backdate_days' => 'Days entries can be backdated',
            default => ucfirst(str_replace('_', ' ', $key)),
        };
    }

    /**
     * The record's values now, keyed like the history, or null when it no longer exists.
     *
     * @return array<string, mixed>|null
     */
    private function current(AuditEvent $event): ?array
    {
        $id = (int) $event->record_id;
        if ($this->isRecordForm($event->entity)) {
            $record = EntityRegistry::get($event->entity)['model']::find($id);

            return $record ? $this->recordValues($event->entity, $record) : null;
        }

        return match ($event->entity) {
            'users' => ($user = User::with('companies')->find($id)) ? $this->userValues($user) : null,
            'roles' => ($role = Role::with('permissions')->find($id)) ? $role->toArray() : null,
            'appearance' => Appearance::current(),
            'ledger-controls' => Setting::where('key', LedgerControls::KEY)->value('value') ?? [],
            'ledger-vouchers' => ($voucher = LedgerVoucher::find($id)) ? Vouchers::snapshot($voucher, $voucher->entries()->get()->all()) : null,
            'user-access' => User::find($id) ? [] : null,
            'role-field-access' => Role::find($id) ? [] : null,
            default => null,
        };
    }

    /** @return array<string, mixed> */
    private function recordValues(string $entity, Record $record): array
    {
        $values = $record->toArray();
        if ($record instanceof Person) {
            $values['linked_person_ids'] = $record->linkedPeople()->pluck('people.id')->all();
        }
        if ($entity === 'godowns') {
            $values['company_ids'] = $record->companies()->pluck('companies.id')->all();
        }

        return $values;
    }

    /** @return array<string, mixed> */
    private function userValues(User $user): array
    {
        return ['name' => $user->name, 'username' => $user->username, 'email' => $user->email, 'status' => $user->status, 'person_id' => $user->person_id, 'role_id' => $user->role_id, 'company_ids' => $user->companies->pluck('id')->all()];
    }

    /** @param list<string> $fields */
    private function apply(User $user, AuditEvent $event, string $kind, array $fields): void
    {
        $before = collect($event->changes ?? [])->only($fields)->map(fn (array $change): mixed => $change['before'] ?? null)->all();
        $id = (int) $event->record_id;
        if ($this->isRecordForm($event->entity)) {
            $this->applyRecord($user, $event, $kind, $before);

            return;
        }
        match ($event->entity) {
            'ledger-vouchers' => $this->applyVoucher($user, $event, $kind),
            'users' => app(AccessController::class)->users($this->request($user, 'PUT', [
                ...$this->userValues(User::with('companies')->findOrFail($id)), ...$before, 'version' => User::whereKey($id)->value('version'),
            ]), $id),
            'roles' => app(AccessController::class)->roles($this->request($user, 'PUT', [
                ...$this->roleValues(Role::with('permissions')->findOrFail($id)), ...$this->roleInput($before), 'version' => Role::whereKey($id)->value('version'),
            ]), $id),
            'appearance' => app(AppearanceController::class)->update($this->request($user, 'PUT', [
                'values' => [...Appearance::current(), ...$before], 'version' => Appearance::setting()?->version ?? 0,
            ])),
            'ledger-controls' => app(LedgerVoucherController::class)->updateControls($this->request($user, 'PUT', [
                ...$this->controlValues(), ...$before, 'version' => Setting::where('key', LedgerControls::KEY)->value('version') ?? 0,
            ])),
            'user-access' => $this->applyFormAccess($user, $event, $before),
            'role-field-access' => $this->applyRoleFieldAccess($user, $event, $before),
        };
    }

    /** @param array<string, mixed> $before */
    private function applyRecord(User $user, AuditEvent $event, string $kind, array $before): void
    {
        $entity = $event->entity;
        $definition = EntityRegistry::get($entity);
        $id = (int) $event->record_id;
        if ($kind === 'deleted') {
            $snapshot = collect($event->changes ?? [])->map(fn (array $change): mixed => $change['before'] ?? null)->all();
            $this->records->restore($this->request($user, 'POST', []), $entity, $id, $snapshot);

            return;
        }
        $record = Access::query($entity, $user)->find($id) ?? DomainRules::fail('revert', 'The record was deleted since. Revert its deletion first.');
        $parent = $definition['parent'] ? [$definition['parent']['key'] => $record->getAttribute($definition['parent']['key'])] : [];
        if ($kind === 'created') {
            $this->records->delete($this->request($user, 'DELETE', ['version' => $record->version]), $entity, $id, $parent);

            return;
        }
        $serialized = $this->records->serialize($entity, $record);
        $input = collect($definition['fields'])->map(fn (array $field, string $key): mixed => $serialized[$key] ?? null)->all();
        $input = [...$input, ...array_intersect_key($this->recordValues($entity, $record), array_flip(['linked_person_ids', 'company_ids']))];
        $this->records->save($this->request($user, 'PUT', [...$input, ...$before, 'version' => $record->version]), $entity, $id, $parent);
    }

    private function applyVoucher(User $user, AuditEvent $event, string $kind): void
    {
        $id = (int) $event->record_id;
        if ($kind === 'created') {
            $voucher = LedgerVoucher::find($id) ?? DomainRules::fail('revert', 'This entry was already deleted.');
            Vouchers::delete($this->request($user, 'DELETE', ['version' => $voucher->version]), $voucher);

            return;
        }
        $snapshot = collect($event->changes ?? [])->map(fn (array $change): mixed => $change['before'] ?? null)->all();
        if ($kind === 'deleted') {
            $voucher = LedgerVoucher::onlyTrashed()->lockForUpdate()->find($id) ?? DomainRules::fail('revert', 'This entry is not deleted any more, so there is nothing to restore.');
            $voucher->restore();
        } else {
            $voucher = LedgerVoucher::find($id) ?? DomainRules::fail('revert', 'The entry was deleted since. Revert its deletion first.');
            $current = Vouchers::snapshot($voucher, $voucher->entries()->get()->all());
            $snapshot = [...$current, ...$snapshot];
        }
        $lineIds = $voucher->entries()->pluck('id')->map(fn (mixed $value): int => (int) $value)->all();
        Vouchers::save($this->request($user, 'PUT', [...Vouchers::inputFromSnapshot($snapshot, $lineIds), 'version' => $voucher->version]), $voucher);
    }

    /** @param array<string, mixed> $before */
    private function applyFormAccess(User $user, AuditEvent $event, array $before): void
    {
        $module = str_contains((string) $event->record_label, ' · ') ? substr((string) $event->record_label, strrpos((string) $event->record_label, ' · ') + strlen(' · ')) : '';
        abort_unless(in_array($module, EntityRegistry::userManagedModules(), true), 422, 'This change doesn\'t say which form it was for, so it can\'t be reverted.');
        $target = User::findOrFail((int) $event->record_id);
        $effective = $target->effectivePermissions();
        $labels = array_flip(EntityRegistry::ACTION_LABELS);
        $rights = collect(EntityRegistry::actions($module))->mapWithKeys(fn (string $action): array => [$action => in_array("$module.$action", $effective, true)])->all();
        foreach ($before as $label => $value) {
            $action = $labels[$label] ?? null;
            if ($action !== null && array_key_exists($action, $rights)) {
                $rights[$action] = $value === 'Yes';
            }
        }
        app(FormAccessController::class)->update($this->request($user, 'PUT', ['version' => $target->version, 'rights' => $rights, 'fields' => $this->fieldRulesFrom($module, $before)]), $module, $target->id);
    }

    /** @param array<string, mixed> $before */
    private function applyRoleFieldAccess(User $user, AuditEvent $event, array $before): void
    {
        $module = str_contains((string) $event->record_label, ' · ') ? substr((string) $event->record_label, strrpos((string) $event->record_label, ' · ') + strlen(' · ')) : '';
        abort_unless(in_array($module, EntityRegistry::userManagedModules(), true), 422, 'This change doesn\'t say which form it was for, so it can\'t be reverted.');
        $role = Role::findOrFail((int) $event->record_id);
        app(FormAccessController::class)->updateRoleFields($this->request($user, 'PUT', ['version' => $role->version, 'fields' => $this->fieldRulesFrom($module, $before)]), $module, $role->id);
    }

    /**
     * Field rules read back from history entries such as "People: CNIC" => "Hidden".
     *
     * @param  array<string, mixed>  $values
     * @return array<string, array<string, string>>
     */
    private function fieldRulesFrom(string $module, array $values): array
    {
        $fieldLabels = [];
        foreach (FieldAccess::entities($module) as $entity => $entityLabel) {
            foreach (FieldAccess::fields($entity) as $key => $field) {
                $fieldLabels[$entityLabel.': '.$field['label']] = [$entity, $key];
            }
        }
        $accessLabels = array_flip(FieldAccess::LABELS);
        $fields = [];
        foreach ($values as $label => $value) {
            if (isset($fieldLabels[$label]) && is_string($value) && isset($accessLabels[$value])) {
                [$entity, $key] = $fieldLabels[$label];
                $fields[$entity][$key] = $accessLabels[$value];
            }
        }

        return $fields;
    }

    /** @return array{name: string, status: bool, permissions: list<string>} */
    private function roleValues(Role $role): array
    {
        return ['name' => $role->name, 'status' => (bool) $role->status, 'permissions' => $role->permissions->pluck('name')->all()];
    }

    /**
     * The history keeps a role's permissions as records; the role form takes their names.
     *
     * @param  array<string, mixed>  $before
     * @return array<string, mixed>
     */
    private function roleInput(array $before): array
    {
        if (array_key_exists('permissions', $before)) {
            $before['permissions'] = collect($before['permissions'] ?? [])->map(fn (mixed $permission): mixed => is_array($permission) ? ($permission['name'] ?? null) : $permission)->filter()->values()->all();
        }

        return $before;
    }

    /** @return array{closed_through: ?string, backdate_days: int} */
    private function controlValues(): array
    {
        $current = LedgerControls::current();

        return ['closed_through' => $current['closed_through'] ?? null, 'backdate_days' => (int) ($current['backdate_days'] ?? 0)];
    }

    /** @param array<string, mixed> $payload */
    private function request(User $user, string $method, array $payload): Request
    {
        $request = Request::create('/', $method, $payload);
        $request->setUserResolver(fn (): User => $user);

        return $request;
    }

    private function same(mixed $left, mixed $right): bool
    {
        $normalize = function (mixed $value) use (&$normalize): mixed {
            if (is_array($value)) {
                $value = array_map($normalize, $value);
                if (array_is_list($value)) {
                    sort($value);
                }

                return $value;
            }

            return match (true) {
                $value === null, $value === '' => null,
                is_bool($value) => $value ? '1' : '0',
                default => (string) $value,
            };
        };

        return json_encode($normalize($left)) === json_encode($normalize($right));
    }
}
