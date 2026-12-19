<?php

namespace App\Http\Controllers\Api\Local;

use App\Http\Controllers\Controller;
use App\Models\KaraokeSession;
use App\Models\Room;
use App\Models\Transaction;
use App\Services\LicenseService;
use App\Services\Presented;
use Illuminate\Http\Request;

class DashboardController extends Controller
{
    public function __construct(protected LicenseService $license) {}

    public function show(Request $request)
    {
        $license = $this->license->info();

        $rooms = Room::query()
            ->with(['roomType', 'devices', 'activeSession'])
            ->orderBy('name')
            ->get();

        $startOfDay = now()->startOfDay();
        $endOfDay = now()->endOfDay();

        $activeSessions = KaraokeSession::query()
            ->where('status', KaraokeSession::STATUS_ACTIVE)
            ->count();

        $todaySessions = KaraokeSession::query()
            ->whereBetween('started_at', [$startOfDay, $endOfDay])
            ->count();

        $todayTransactions = Transaction::query()
            ->whereBetween('paid_at', [$startOfDay, $endOfDay])
            ->get();

        return response()->json([
            'site' => [
                'name' => Presented::siteName(),
                'site_code' => $license['site_code'],
            ],
            'stats' => [
                'active_sessions' => $activeSessions,
                'available_rooms' => $rooms->where('status', Room::STATUS_AVAILABLE)->count(),
                'occupied_rooms' => $rooms->where('status', Room::STATUS_OCCUPIED)->count(),
                'maintenance_rooms' => $rooms->where('status', Room::STATUS_MAINTENANCE)->count(),
                'today_revenue' => (int) $todayTransactions->sum('amount'),
                'today_sessions' => $todaySessions,
                'today_transactions' => $todayTransactions->count(),
            ],
            'rooms' => $rooms->map(fn (Room $room) => Presented::roomSummary($room))->values()->all(),
            'license' => $license,
            'server_time' => now()->toIso8601String(),
        ]);
    }
}
