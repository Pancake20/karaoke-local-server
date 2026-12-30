<?php

namespace App\Http\Controllers\Api\Local;

use App\Http\Controllers\Controller;
use App\Models\FnbOrder;
use App\Models\SessionExtensionRequest;
use App\Services\Presented;

class NotificationController extends Controller
{
    public function summary()
    {
        $fnbOrders = FnbOrder::query()
            ->with(['room', 'items', 'processedBy', 'deliveredBy', 'rejectedBy'])
            ->whereIn('status', FnbOrder::ACTIVE_STATUSES)
            ->orderByDesc('ordered_at')
            ->orderByDesc('id')
            ->get();

        $extensionRequests = SessionExtensionRequest::query()
            ->with(['room', 'resolvedBy'])
            ->where('status', SessionExtensionRequest::STATUS_PENDING)
            ->orderByDesc('requested_at')
            ->orderByDesc('id')
            ->get();

        return response()->json([
            'fnb_orders' => $fnbOrders->map(fn (FnbOrder $order) => Presented::fnbOrder($order))->values()->all(),
            'extension_requests' => $extensionRequests->map(fn (SessionExtensionRequest $req) => Presented::extensionRequest($req))->values()->all(),
            'server_time' => now()->toIso8601String(),
        ]);
    }
}
