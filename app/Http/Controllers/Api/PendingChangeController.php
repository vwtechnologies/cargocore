<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PendingChange;
use App\Modules\Authorization\Authorization;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Changes waiting for authorization: the authorizer's queue, the inputter's own changes, and the decisions.
 */
class PendingChangeController extends Controller
{
    public function __construct(private Authorization $authorization) {}

    /**
     * - queue: changes the user may authorize, oldest first.
     * - mine: the user's own recent changes, any status.
     * - record: the change waiting on one record, so its form can show it and stop edits.
     */
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $data = $request->validate([
            'scope' => ['nullable', Rule::in(['queue', 'mine', 'record'])],
            'entity' => ['required_if:scope,record', 'nullable', 'string', 'max:60'],
            'record_id' => ['required_if:scope,record', 'nullable', 'integer'],
        ]);
        $scope = $data['scope'] ?? 'queue';
        if ($scope === 'record') {
            $module = Authorization::moduleFor($data['entity']);
            abort_unless($module !== null && $user->permits("$module.view"), 403, 'You do not have permission for this action.');
            $entities = in_array($data['entity'], ['accounts', 'bank-accounts'], true) ? ['accounts', 'bank-accounts'] : [$data['entity']];
            $change = PendingChange::with('inputter:id,name')->where('status', PendingChange::PENDING)->whereIn('entity', $entities)
                ->where('record_id', (int) $data['record_id'])->latest('id')->first();

            return response()->json(['data' => $change ? [
                'id' => $change->id,
                'inputter' => $change->inputter?->only(['id', 'name']),
                'created_at' => $change->created_at?->toIso8601String(),
                'can_decide' => Authorization::canDecide($user, $change),
                'can_withdraw' => $user->isAdministrator() && $change->inputter_id === $user->id,
            ] : null]);
        }
        abort_unless($user->isAdministrator(), 403, 'Only Admins can view authorizations.');
        $changes = $scope === 'mine'
            ? PendingChange::with(['inputter:id,name', 'authorizer:id,name'])->where('inputter_id', $user->id)->latest('id')->limit(100)->get()
            : Authorization::queue($user);

        return response()->json(['data' => $changes->map(fn (PendingChange $change): array => Authorization::serialize($change, $user))->values()]);
    }

    public function show(Request $request, int $change): JsonResponse
    {
        $record = PendingChange::with(['inputter:id,name', 'authorizer:id,name'])->findOrFail($change);
        abort_unless(Authorization::canSee($request->user(), $record), 404);

        return response()->json(['data' => Authorization::serialize($record, $request->user())]);
    }

    /** Approves the change and applies it. If it can't be applied any more, it's marked out of date (409). */
    public function approve(Request $request, int $change): JsonResponse
    {
        $record = $this->visible($request, $change);
        [$record, $reason] = $this->authorization->authorize($record, $request->user());
        $data = Authorization::serialize($record->load(['inputter:id,name', 'authorizer:id,name']), $request->user());

        return $reason === null
            ? response()->json(['data' => $data])
            : response()->json(['message' => $reason, 'data' => $data], 409);
    }

    public function reject(Request $request, int $change): JsonResponse
    {
        $record = $this->visible($request, $change);
        $note = $request->validate(['note' => ['required', 'string', 'max:1000']], ['note.required' => 'Say why the change is rejected, so the inputter knows what to fix.'])['note'];

        return response()->json(['data' => Authorization::serialize($this->authorization->reject($record, $request->user(), $note)->load(['inputter:id,name', 'authorizer:id,name']), $request->user())]);
    }

    public function withdraw(Request $request, int $change): JsonResponse
    {
        $record = $this->visible($request, $change);

        return response()->json(['data' => Authorization::serialize($this->authorization->withdraw($record, $request->user())->load(['inputter:id,name', 'authorizer:id,name']), $request->user())]);
    }

    private function visible(Request $request, int $change): PendingChange
    {
        $record = PendingChange::findOrFail($change);
        abort_unless(Authorization::canSee($request->user(), $record), 404);

        return $record;
    }
}
