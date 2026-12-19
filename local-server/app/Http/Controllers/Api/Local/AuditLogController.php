<?php

namespace App\Http\Controllers\Api\Local;

use App\Http\Controllers\Controller;
use App\Models\LocalAuditLog;
use App\Services\Presented;
use App\Support\ListResponder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

class AuditLogController extends Controller
{
    public function index(Request $request)
    {
        $filters = $request->validate([
            'action' => ['nullable', 'string', 'max:100'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'limit' => ['nullable', 'integer', 'min:1', 'max:500'],
        ]);

        $query = LocalAuditLog::query()->orderByDesc('created_at');

        if (! empty($filters['action'])) {
            $query->where('action', $filters['action']);
        }

        if (! empty($filters['from'])) {
            $query->where('created_at', '>=', Carbon::parse($filters['from'])->startOfDay());
        }

        if (! empty($filters['to'])) {
            $query->where('created_at', '<=', Carbon::parse($filters['to'])->endOfDay());
        }

        if (! empty($filters['limit']) && ! $request->query->has('page')) {
            $query->limit((int) $filters['limit']);
        }

        return ListResponder::respond($request, $query, fn (LocalAuditLog $log) => [
            'id' => $log->id,
            'user_id' => $log->user_id,
            'actor_name' => $log->actor_name,
            'action' => $log->action,
            'details' => empty($log->details_json) ? (object) [] : $log->details_json,
            'occurred_at' => Presented::iso($log->created_at),
            'synced_to_cloud_at' => Presented::iso($log->synced_to_cloud_at),
        ]);
    }
}
