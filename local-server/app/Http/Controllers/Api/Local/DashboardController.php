<?php

namespace App\Http\Controllers\Api\Local;

use App\Http\Controllers\Controller;
use App\Models\KaraokeSession;
use App\Models\Room;
use App\Models\Transaction;
use App\Services\LicenseService;
use App\Services\Presented;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

class DashboardController extends Controller
{
    public function __construct(protected LicenseService $license) {}

    public function show(Request $request)
    {
        $filters = $request->validate([
            'period' => ['nullable', Rule::in(['today', '7d', '30d', 'month', 'custom'])],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
        ]);

        [$preset, $rangeStart, $rangeEnd] = $this->resolvePeriod($filters);

        $license = $this->license->info();

        $rooms = Room::query()
            ->with(['roomType', 'devices', 'activeSession'])
            ->orderBy('name')
            ->get();

        $activeSessions = KaraokeSession::query()
            ->where('status', KaraokeSession::STATUS_ACTIVE)
            ->count();

        // Indexed aggregation over karaoke_sessions(started_at, paid_duration_minutes).
        // Deliberately sums paid_duration_minutes only (initial + paid extensions; excludes owner free compensation).
        $sessionAgg = KaraokeSession::query()
            ->whereBetween('started_at', [$rangeStart, $rangeEnd])
            ->selectRaw('COUNT(*) AS total_sessions, COALESCE(SUM(paid_duration_minutes), 0) AS total_sold_minutes')
            ->first();

        $txAgg = Transaction::query()
            ->whereBetween('paid_at', [$rangeStart, $rangeEnd])
            ->selectRaw('COUNT(*) AS total_transactions, COALESCE(SUM(amount), 0) AS total_revenue')
            ->first();

        $periodSessions = (int) ($sessionAgg?->total_sessions ?? 0);
        $totalSoldMinutes = (int) ($sessionAgg?->total_sold_minutes ?? 0);
        $totalSoldHours = round($totalSoldMinutes / 60, 2);
        $periodRevenue = (int) ($txAgg?->total_revenue ?? 0);
        $periodTransactions = (int) ($txAgg?->total_transactions ?? 0);

        return response()->json([
            'site' => [
                'name' => Presented::siteName(),
                'site_code' => $license['site_code'],
            ],
            'period' => [
                'preset' => $preset,
                'from' => $rangeStart->toDateString(),
                'to' => $rangeEnd->toDateString(),
            ],
            'stats' => [
                'active_sessions' => $activeSessions,
                'available_rooms' => $rooms->where('status', Room::STATUS_AVAILABLE)->count(),
                'occupied_rooms' => $rooms->where('status', Room::STATUS_OCCUPIED)->count(),
                'maintenance_rooms' => $rooms->where('status', Room::STATUS_MAINTENANCE)->count(),
                'today_revenue' => $periodRevenue,
                'today_sessions' => $periodSessions,
                'today_transactions' => $periodTransactions,
                'period_revenue' => $periodRevenue,
                'period_sessions' => $periodSessions,
                'period_transactions' => $periodTransactions,
                'total_sold_minutes' => $totalSoldMinutes,
                'total_sold_hours' => $totalSoldHours,
            ],
            'rooms' => $rooms->map(fn (Room $room) => Presented::roomSummary($room))->values()->all(),
            'license' => $license,
            'server_time' => now()->toIso8601String(),
        ]);
    }

    /**
     * @return array{0:string,1:Carbon,2:Carbon}
     */
    private function resolvePeriod(array $filters): array
    {
        $now = now();
        $preset = $filters['period'] ?? (isset($filters['from']) || isset($filters['to']) ? 'custom' : 'today');

        return match ($preset) {
            '7d' => ['7d', $now->copy()->subDays(6)->startOfDay(), $now->copy()->endOfDay()],
            '30d' => ['30d', $now->copy()->subDays(29)->startOfDay(), $now->copy()->endOfDay()],
            'month' => ['month', $now->copy()->startOfMonth()->startOfDay(), $now->copy()->endOfDay()],
            'custom' => [
                'custom',
                Carbon::parse($filters['from'] ?? $now->toDateString())->startOfDay(),
                Carbon::parse($filters['to'] ?? $filters['from'] ?? $now->toDateString())->endOfDay(),
            ],
            default => ['today', $now->copy()->startOfDay(), $now->copy()->endOfDay()],
        };
    }
}
