<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Modules\Access\Access;
use App\Modules\Audit\AuditLog;
use App\Modules\Audit\Reverts;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * One change in the audit history with what the viewer can revert in it, and the revert itself.
 */
class AuditController extends Controller
{
    public function __construct(private Reverts $reverts) {}

    public function show(Request $request, int $event): JsonResponse
    {
        Access::authorize($request->user(), 'audit', 'view');
        $record = AuditLog::query($request->user())->findOrFail($event);

        return response()->json(['data' => AuditLog::serialize($record, $request->user()) + [
            'revert' => $this->reverts->describe($record, $request->user()),
        ]]);
    }

    /** Reverts one field of the change, or the whole change when no field is given. */
    public function revert(Request $request, int $event): JsonResponse
    {
        Access::authorize($request->user(), 'audit', 'view');
        $data = $request->validate(['field' => ['nullable', 'string', 'max:120']]);
        $record = AuditLog::query($request->user())->findOrFail($event);
        $revert = $this->reverts->revert($request, $record, $data['field'] ?? null);

        return response()->json(['data' => AuditLog::serialize($revert->load('actor.role'), $request->user())], 201);
    }
}
