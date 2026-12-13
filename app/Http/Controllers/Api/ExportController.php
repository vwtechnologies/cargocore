<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Modules\Access\Access;
use App\Modules\Shared\Audit;
use App\Modules\Shared\RecordExport;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\StreamedResponse;

class ExportController extends Controller
{
    /** Streams a master list as a UTF-8 CSV that opens cleanly in Excel, inactive records included. */
    public function download(Request $request, string $entity): StreamedResponse
    {
        abort_unless(in_array($entity, RecordExport::ENTITIES, true), 404, 'This list cannot be exported.');
        $definition = RecordExport::definition($entity);
        foreach ($definition['modules'] as $module) {
            Access::authorize($request->user(), $module, 'view');
        }
        Audit::record('export', $entity, null, label: $definition['filename'].'.csv');
        $visible = array_flip(RecordExport::visibleColumns($definition, $request->user()));

        return response()->streamDownload(function () use ($definition, $visible): void {
            $output = fopen('php://output', 'w');
            fwrite($output, "\xEF\xBB\xBF");
            fputcsv($output, array_values(array_intersect_key($definition['headings'], $visible)), escape: '');
            foreach ($definition['query']->lazy(200) as $record) {
                foreach (($definition['rows'])($record) as $row) {
                    fputcsv($output, array_map(RecordExport::cell(...), array_values(array_intersect_key($row, $visible))), escape: '');
                }
            }
            fclose($output);
        }, $definition['filename'].'-'.now()->format('Y-m-d').'.csv', [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Cache-Control' => 'private, no-store',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}
