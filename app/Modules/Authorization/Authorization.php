<?php

namespace App\Modules\Authorization;

use App\Models\AuditEvent;
use App\Models\PendingChange;
use App\Models\User;
use App\Modules\Access\FieldAccess;
use App\Modules\Audit\Reverts;
use App\Modules\Shared\Audit;
use App\Modules\Shared\EntityRegistry;
use Illuminate\Contracts\Debug\ExceptionHandler;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Arr;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

/**
 * Maker-checker on every form.
 *
 * - A user with "Can Input Authorized" on a form saves as before: the change applies at once.
 * - Anyone else's save is fully checked (validation, business rules, rights) and then held, without changing
 *   anything: ledger balances, stock and statement matching don't move until the change is authorized.
 * - An authorizer approves or rejects it. Approving their own change needs "Can Authorize Self Entry"; approving
 *   someone else's needs "Can Be Authorizer for Another Inputter".
 * - Approving applies the change as the inputter, through the same form save, so the inputter must still hold the
 *   rights it needs and the record must not have changed. Otherwise the change is marked out of date and the
 *   inputter enters it again.
 * - While a record has a change waiting, nobody can change it.
 */
class Authorization
{
    /** History entries that only read and never need authorization. */
    private const READ_ACTIONS = ['download', 'export', 'login', 'logout', 'login_failed'];

    /** History entries that add a record. The record doesn't exist while the change waits. */
    private const CREATE_ACTIONS = ['create', 'upload', 'import'];

    /** Where uploaded files wait until the change is decided. */
    private const FILES_FOLDER = 'pending-changes';

    /** The form a history entry belongs to, or null for entries outside any form. */
    public static function moduleFor(string $entity): ?string
    {
        return EntityRegistry::all()[$entity]['module'] ?? match ($entity) {
            'employee-details' => 'employee-details',
            'documents' => 'documents',
            'users', 'user-access' => 'users',
            'roles', 'role-field-access' => 'roles',
            'appearance' => 'appearance',
            'bank-statements', 'ledger-controls' => 'bank-statements',
            'ledger-vouchers' => 'ledgers',
            'stock-movements' => 'godowns',
            default => null,
        };
    }

    /** Whether the form's saves go through authorization at all. */
    public static function isAuthorized(string $module): bool
    {
        return in_array('input_authorized', EntityRegistry::actions($module), true);
    }

    /**
     * The history entries of a save that change something, leaving out reads such as downloads.
     *
     * @param  list<AuditEvent>  $events
     * @return list<AuditEvent>
     */
    public static function changes(array $events): array
    {
        return array_values(array_filter($events, fn (AuditEvent $event): bool => ! in_array($event->action, self::READ_ACTIONS, true)));
    }

    /**
     * The forms a save touched that go through authorization.
     *
     * @param  list<AuditEvent>  $events
     * @return list<string>
     */
    public static function modules(array $events): array
    {
        $modules = [];
        foreach ($events as $event) {
            $module = self::moduleFor($event->entity);
            if ($module !== null && self::isAuthorized($module)) {
                $modules[] = $module;
            }
        }

        return array_values(array_unique($modules));
    }

    /**
     * Whether the save has to wait for an authorizer: it touched a form where the user can't input authorized.
     *
     * @param  list<AuditEvent>  $events
     */
    public static function needsAuthorization(User $user, array $events): bool
    {
        foreach (self::modules($events) as $module) {
            if (! $user->permits("$module.input_authorized")) {
                return true;
            }
        }

        return false;
    }

    /**
     * The waiting change that holds one of the records this save changed, if any.
     *
     * @param  list<AuditEvent>  $events
     */
    public static function lockedBy(array $events): ?PendingChange
    {
        $records = [];
        foreach ($events as $event) {
            if ($event->record_id !== null && ! in_array($event->action, self::CREATE_ACTIONS, true)) {
                $records[self::recordKey($event->entity, (int) $event->record_id)] = true;
            }
        }
        if ($records === []) {
            return null;
        }
        foreach (PendingChange::where('status', PendingChange::PENDING)->get(['id', 'summary', 'inputter_id', 'module', 'record_label']) as $change) {
            foreach ($change->summary as $item) {
                if ($item['record_id'] !== null && isset($records[self::recordKey($item['entity'], (int) $item['record_id'])])) {
                    return $change;
                }
            }
        }

        return null;
    }

    /**
     * Holds a checked save for authorization. Call after the save was rolled back.
     *
     * @param  list<AuditEvent>  $events
     */
    public function hold(Request $request, User $user, array $events): PendingChange
    {
        $modules = self::modules($events);
        $primaryIndex = (int) collect($events)->search(fn (AuditEvent $event): bool => in_array(self::moduleFor($event->entity), $modules, true));
        $primary = $events[$primaryIndex];
        $summary = array_map(fn (AuditEvent $event): array => [
            'action' => $event->action,
            'entity' => $event->entity,
            'record_id' => in_array($event->action, self::CREATE_ACTIONS, true) || $event->record_id === null ? null : (int) $event->record_id,
            'record_label' => $event->record_label,
            'company_id' => $event->company_id,
            'changes' => $event->changes ?? [],
        ], $events);
        $folder = self::FILES_FOLDER.'/'.Str::uuid();
        $files = [];
        foreach (Arr::dot($request->allFiles()) as $key => $file) {
            if ($file instanceof UploadedFile) {
                $files[] = [
                    'key' => (string) $key,
                    'path' => Storage::disk('local')->putFileAs($folder, $file, (string) count($files)),
                    'name' => mb_substr(basename($file->getClientOriginalName()), 0, 240),
                    'mime' => $file->getClientMimeType(),
                ];
            }
        }

        try {
            return DB::transaction(function () use ($request, $user, $modules, $primary, $primaryIndex, $summary, $files): PendingChange {
                $change = PendingChange::create([
                    'module' => self::moduleFor($primary->entity) ?? $modules[0],
                    'modules' => $modules,
                    'action' => $primary->action,
                    'entity' => $primary->entity,
                    'record_id' => $summary[$primaryIndex]['record_id'],
                    'record_label' => $primary->record_label,
                    'method' => $request->method(),
                    'path' => $request->path(),
                    'payload' => Arr::except($request->all(), array_column($files, 'key')),
                    'files' => $files === [] ? null : $files,
                    'summary' => $summary,
                    'inputter_id' => $user->id,
                    'status' => PendingChange::PENDING,
                    'ip_address' => $request->ip(),
                ]);
                Audit::record('submit', 'pending-changes', $change->id, [], ['status' => PendingChange::PENDING, 'form' => $change->module], label: $this->title($change));

                return $change;
            });
        } catch (Throwable $exception) {
            Storage::disk('local')->deleteDirectory($folder);
            throw $exception;
        }
    }

    /**
     * Approves a waiting change and applies it as the inputter. Returns the change and, when it couldn't be applied,
     * why. A change that can't be applied is marked out of date.
     *
     * @return array{0: PendingChange, 1: ?string}
     */
    public function authorize(PendingChange $change, User $authorizer): array
    {
        $level = DB::transactionLevel();
        DB::beginTransaction();
        try {
            $change = $this->lock($change, $authorizer);
            $inputter = $change->inputter()->firstOrFail();
            $response = Audit::authorizing($change->id, $inputter->id, $authorizer->id, fn (): Response => $this->replay($change, $inputter));
            if ($response->isSuccessful()) {
                $change->update(['status' => PendingChange::AUTHORIZED, 'authorizer_id' => $authorizer->id, 'decided_at' => now()]);
                Audit::record('authorize', 'pending-changes', $change->id, ['status' => PendingChange::PENDING], ['status' => PendingChange::AUTHORIZED], label: $this->title($change));
                DB::commit();
                $this->deleteFiles($change);

                return [$change, null];
            }
            DB::rollBack($level);
        } catch (Throwable $exception) {
            DB::rollBack($level);
            throw $exception;
        }

        $reason = $this->reason($response);

        return [$this->close($change, $authorizer, PendingChange::STALE, $reason), $reason];
    }

    public function reject(PendingChange $change, User $authorizer, string $note): PendingChange
    {
        return $this->close($change, $authorizer, PendingChange::REJECTED, $note);
    }

    /** The inputter takes back their own waiting change, which unlocks the record. */
    public function withdraw(PendingChange $change, User $inputter): PendingChange
    {
        abort_unless($change->inputter_id === $inputter->id, 403, 'Only the person who made this change can withdraw it.');

        return $this->close($change, $inputter, PendingChange::WITHDRAWN, null);
    }

    /** Whether the user may approve or reject the change. */
    public static function canDecide(User $user, PendingChange $change): bool
    {
        if (! $user->isAdministrator()) {
            return false;
        }
        $right = $change->inputter_id === $user->id ? 'authorize_self' : 'authorize_others';
        foreach ($change->modules as $module) {
            if (! $user->permits("$module.$right")) {
                return false;
            }
        }

        return true;
    }

    /**
     * The waiting changes the user may decide, oldest first.
     *
     * @return Collection<int, PendingChange>
     */
    public static function queue(User $user): Collection
    {
        if (! self::authorizesAnything($user)) {
            return collect();
        }

        return PendingChange::with(['inputter:id,name', 'authorizer:id,name'])->where('status', PendingChange::PENDING)->oldest('id')->get()
            ->filter(fn (PendingChange $change): bool => self::canDecide($user, $change))->values();
    }

    /** Whether the user can authorize anything at all, so the queue is worth loading. */
    public static function authorizesAnything(User $user): bool
    {
        if (! $user->isAdministrator()) {
            return false;
        }
        foreach (EntityRegistry::modules() as $module) {
            if (self::isAuthorized($module) && ($user->permits("$module.authorize_self") || $user->permits("$module.authorize_others"))) {
                return true;
            }
        }

        return false;
    }

    /** Whether the user may see the change: they made it, or they may decide it. */
    public static function canSee(User $user, PendingChange $change): bool
    {
        return $user->isAdministrator() && ($change->inputter_id === $user->id || self::canDecide($user, $change));
    }

    /**
     * The change as the viewer may see it: hidden fields left out, sensitive values masked.
     *
     * @return array<string, mixed>
     */
    public static function serialize(PendingChange $change, User $viewer): array
    {
        $items = [];
        foreach ($change->summary as $item) {
            $changes = Audit::visibleChanges(FieldAccess::visibleChanges($viewer, $item['entity'], $item['changes'] ?? []), $viewer);
            $fields = [];
            foreach (Arr::except($changes, ['id', 'version', 'created_at', 'updated_at']) as $key => $values) {
                $fields[] = ['key' => (string) $key, 'label' => Reverts::label($item['entity'], (string) $key), 'before' => $values['before'] ?? null, 'after' => $values['after'] ?? null];
            }
            $items[] = ['action' => $item['action'], 'entity' => $item['entity'], 'record_id' => $item['record_id'], 'record_label' => $item['record_label'], 'fields' => $fields];
        }

        return [
            'id' => $change->id,
            'module' => $change->module,
            'modules' => $change->modules,
            'action' => $change->action,
            'entity' => $change->entity,
            'record_id' => $change->record_id,
            'record_label' => $change->record_label,
            'status' => $change->status,
            'items' => $items,
            'files' => array_map(fn (array $file): array => ['name' => $file['name']], $change->files ?? []),
            'inputter' => $change->inputter?->only(['id', 'name']),
            'authorizer' => $change->authorizer?->only(['id', 'name']),
            'decision_note' => $change->decision_note,
            'created_at' => $change->created_at?->toIso8601String(),
            'decided_at' => $change->decided_at?->toIso8601String(),
            'can_decide' => $change->status === PendingChange::PENDING && self::canDecide($viewer, $change),
            'can_withdraw' => $change->status === PendingChange::PENDING && $change->inputter_id === $viewer->id,
        ];
    }

    /** Locks the change for a decision and checks it's still waiting and the user may decide it. */
    private function lock(PendingChange $change, User $user): PendingChange
    {
        $change = PendingChange::lockForUpdate()->findOrFail($change->id);
        abort_unless($change->status === PendingChange::PENDING, 409, 'This change was already decided.');
        abort_unless(self::canDecide($user, $change), 403, $change->inputter_id === $user->id
            ? 'You can\'t authorize your own changes on this form.'
            : 'You can\'t authorize other people\'s changes on this form.');

        return $change;
    }

    private function close(PendingChange $change, User $user, string $status, ?string $note): PendingChange
    {
        $change = DB::transaction(function () use ($change, $user, $status, $note): PendingChange {
            if ($status === PendingChange::WITHDRAWN) {
                $change = PendingChange::lockForUpdate()->findOrFail($change->id);
                abort_unless($change->status === PendingChange::PENDING, 409, 'This change was already decided.');
            } else {
                $change = $this->lock($change, $user);
            }
            $change->update(['status' => $status, 'authorizer_id' => $status === PendingChange::WITHDRAWN ? null : $user->id, 'decision_note' => $note, 'decided_at' => now()]);
            Audit::record(match ($status) {
                PendingChange::REJECTED => 'reject',
                PendingChange::WITHDRAWN => 'withdraw',
                default => 'authorize_failed',
            }, 'pending-changes', $change->id, ['status' => PendingChange::PENDING], ['status' => $status, 'note' => $note], label: $this->title($change), actorId: $user->id);

            return $change;
        });
        $this->deleteFiles($change);

        return $change;
    }

    /** Runs the held request through its route as the inputter, without the request-level middleware. */
    private function replay(PendingChange $change, User $inputter): Response
    {
        $files = [];
        foreach ($change->files ?? [] as $file) {
            Arr::set($files, $file['key'], new UploadedFile(Storage::disk('local')->path($file['path']), $file['name'], $file['mime'], null, true));
        }
        $server = ['HTTP_ACCEPT' => 'application/json', 'REMOTE_ADDR' => $change->ip_address ?? '127.0.0.1'];
        $request = $files === []
            ? Request::create('/'.$change->path, $change->method, [], [], [], $server + ['CONTENT_TYPE' => 'application/json'], (string) json_encode($change->payload))
            : Request::create('/'.$change->path, $change->method, $change->payload, [], $files, $server);

        $previous = app('request');
        app()->instance('request', $request);
        $request->setUserResolver(fn (): User => $inputter);
        try {
            $router = app('router');
            $route = $router->getRoutes()->match($request);
            $route->setContainer(app());
            $request->setRouteResolver(fn () => $route);

            return $router->prepareResponse($request, $route->run());
        } catch (Throwable $exception) {
            return app(ExceptionHandler::class)->render($request, $exception);
        } finally {
            app()->instance('request', $previous);
        }
    }

    /** Why a held change couldn't be applied, from the form's own error. */
    private function reason(Response $response): string
    {
        $body = json_decode((string) $response->getContent(), true);
        $first = is_array($body['errors'] ?? null) ? Arr::first(Arr::flatten($body['errors'])) : null;
        $message = is_string($first) ? $first : (is_string($body['message'] ?? null) ? $body['message'] : null);

        return 'It couldn\'t be applied: '.($message ?? 'the record or the inputter\'s rights changed since.').' The inputter needs to enter it again.';
    }

    private function deleteFiles(PendingChange $change): void
    {
        foreach ($change->files ?? [] as $file) {
            Storage::disk('local')->deleteDirectory(dirname($file['path']));
        }
    }

    private function title(PendingChange $change): string
    {
        return trim(($change->record_label ?? '').' · '.$change->module, ' ·');
    }

    /** One key per database record, so a person's bank account matches whichever form changed it. */
    private static function recordKey(string $entity, int $id): string
    {
        return ($entity === 'accounts' ? 'bank-accounts' : $entity).':'.$id;
    }
}
