<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Setting;
use App\Modules\Access\Access;
use App\Modules\Appearance\Appearance;
use App\Modules\Shared\Audit;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class AppearanceController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        Access::authorize($request->user(), 'appearance', 'view');

        return response()->json(['data' => Appearance::payload()]);
    }

    public function update(Request $request): JsonResponse
    {
        Access::authorize($request->user(), 'appearance', 'update');
        $data = $request->validate(Appearance::rules() + ['version' => 'required|integer|min:0']);

        DB::transaction(function () use ($data, $request): void {
            $setting = Setting::lockForUpdate()->firstOrNew(['key' => Appearance::KEY], ['value' => [], 'version' => 0]);
            abort_if($setting->version !== (int) $data['version'], 409, 'Appearance settings were changed by someone else. Reload before saving.');
            $before = Appearance::clean($setting->value ?? []);
            $after = Appearance::clean($data['values'] ?? []);
            $setting->fill(['value' => $after, 'version' => $setting->version + 1, 'updated_by' => $request->user()->id])->save();
            Audit::record('update', 'appearance', $setting->id, $before, $after, label: 'Appearance Settings');
        });

        return response()->json(['data' => Appearance::payload()]);
    }
}
