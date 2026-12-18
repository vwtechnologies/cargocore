<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PersonClassification;
use App\Modules\Access\Access;
use App\Modules\Cheques\ChequeActions;
use App\Modules\Cheques\ChequeAlerts;
use App\Modules\Shared\RecordService;
use App\Modules\Shared\VisibleRecords;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The steps on a cheque (deposit, clear, bounce and so on) and the cheque alerts. Adding and editing cheques goes
 * through the generic record endpoints.
 */
class ChequeController extends Controller
{
    public function __construct(private RecordService $records) {}

    public function alerts(Request $request): JsonResponse
    {
        Access::authorize($request->user(), 'cheques', 'view');

        return response()->json(['data' => ChequeAlerts::summary($request->user())]);
    }

    /** The party's active khatas (business role in a company), for the cheque form. */
    public function khatas(Request $request, int $person): JsonResponse
    {
        $user = $request->user();
        abort_unless($user->permits('cheques.create') || $user->permits('cheques.update'), 403, 'You do not have permission for this action.');
        $khatas = VisibleRecords::apply(PersonClassification::query(), 'classifications')
            ->whereHas('association', fn ($association) => VisibleRecords::apply(Access::scope($association, 'associations', $user), 'associations')->where('person_id', $person))
            ->with('businessType:id,name', 'association.company:id,name')->orderBy('id')->get();

        return response()->json(['data' => $khatas->map(fn (PersonClassification $khata): array => [
            'id' => $khata->id,
            'name' => trim(($khata->businessType?->name ?? '').' · '.($khata->association?->company?->name ?? ''), ' ·'),
        ])->values()]);
    }

    /** Saves who the cheque is shared between; see ChequeActions::saveSplit. */
    public function split(Request $request, int $cheque): JsonResponse
    {
        $saved = ChequeActions::saveSplit($request, $cheque);

        return response()->json(['data' => $this->records->serialize('cheques', $saved)]);
    }

    public function action(Request $request, int $cheque, string $action): JsonResponse
    {
        $saved = ChequeActions::perform($request, $cheque, $action);

        return response()->json(['data' => $this->records->serialize('cheques', $saved)]);
    }
}
