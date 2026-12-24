<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Company;
use App\Models\TradeParty;
use App\Modules\Access\Access;
use App\Modules\Shared\RecordService;
use App\Modules\Shared\VisibleRecords;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * A company's details as a trade party shows them, so the details fill in as soon as a company is picked on the
 * Trade Parties form, before the party is saved.
 */
class TradePartyController extends Controller
{
    public function company(Request $request, int $company): JsonResponse
    {
        Access::authorize($request->user(), 'trade-parties', 'view');
        Access::lookup($request->user(), 'companies');
        $record = VisibleRecords::apply(Company::query(), 'companies')->with(array_map(fn (string $relation): string => substr($relation, strlen('company.')), TradeParty::DETAIL_RELATIONS))->findOrFail($company);

        return response()->json(['data' => RecordService::tradePartyCompany($record)]);
    }
}
