<?php

namespace App\Http\Middleware;

use App\Models\AuditEvent;
use App\Modules\Authorization\Authorization;
use App\Modules\Shared\Audit;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

/**
 * Runs every save as a check first. If the save touched a form where the user can't input authorized, nothing is
 * kept: the save is rolled back and held for an authorizer instead, and the response says so (202). A save that
 * would change a record with a change already waiting is refused.
 *
 * Files written during the check go to a scratch folder, and are moved into place only if the save is kept.
 */
class HoldForAuthorization
{
    public function __construct(private Authorization $authorization) {}

    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        if ($request->isMethodSafe() || $user === null || $request->is('api/v1/pending-changes*')) {
            return $next($request);
        }

        $scratch = storage_path('app/authorization-check/'.Str::uuid());
        $disk = Storage::disk('local');
        Storage::set('local', Storage::build(['root' => $scratch] + config('filesystems.disks.local')));
        $level = DB::transactionLevel();
        $kept = false;
        DB::beginTransaction();
        try {
            [$response, $events] = Audit::capturing(fn (): Response => $next($request));
            $events = Authorization::changes($events);
            if (! $response->isSuccessful() || $events === []) {
                if ($response->isSuccessful()) {
                    DB::commit();
                    $kept = true;
                } else {
                    DB::rollBack($level);
                }

                return $response;
            }
            $locked = Authorization::lockedBy($events);
            if ($locked !== null) {
                DB::rollBack($level);

                return response()->json([
                    'message' => 'This record has a change waiting for authorization. You can change it again once that change is authorized, rejected or withdrawn.',
                    'pending_change_id' => $locked->id,
                ], 409);
            }
            if (! Authorization::needsAuthorization($user, $events)) {
                if (Authorization::modules($events) !== []) {
                    AuditEvent::whereKey(array_map(fn (AuditEvent $event): int => $event->id, $events))->update(['authorized_by' => $user->id]);
                }
                DB::commit();
                $kept = true;

                return $response;
            }
            DB::rollBack($level);
        } catch (Throwable $exception) {
            DB::rollBack($level);
            throw $exception;
        } finally {
            Storage::set('local', $disk);
            if ($kept) {
                $this->keepFiles($scratch);
            }
            File::deleteDirectory($scratch);
        }

        $change = $this->authorization->hold($request, $user, $events);

        return response()->json([
            'message' => 'Sent for authorization. It takes effect once an authorizer approves it.',
            'pending_change' => Authorization::serialize($change->load('inputter:id,name'), $user),
        ], 202);
    }

    /** Moves the files a kept save wrote into their real place. */
    private function keepFiles(string $scratch): void
    {
        if (! File::isDirectory($scratch)) {
            return;
        }
        foreach (File::allFiles($scratch) as $file) {
            $stream = fopen($file->getPathname(), 'rb');
            Storage::disk('local')->writeStream($file->getRelativePathname(), $stream);
            if (is_resource($stream)) {
                fclose($stream);
            }
        }
    }
}
