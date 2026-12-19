<?php

namespace App\Http\Controllers\Api\Local;

use App\Http\Controllers\Controller;
use App\Models\KaraokeSession;
use App\Models\Room;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

class ReportController extends Controller
{
    public function index(Request $request)
    {
        $data = $request->validate([
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'group_by' => ['nullable', Rule::in(['room', 'cashier'])],
        ]);

        $from = Carbon::parse($data['from'] ?? now()->startOfMonth()->toDateString())->startOfDay();
        $to = Carbon::parse($data['to'] ?? now()->toDateString())->endOfDay();
        $groupBy = $data['group_by'] ?? 'room';
        $keyColumn = $groupBy === 'cashier' ? 'cashier_id' : 'room_id';

        $sessions = KaraokeSession::query()->whereBetween('started_at', [$from, $to])->get();
        $transactions = Transaction::query()->whereBetween('paid_at', [$from, $to])->get();

        $roomNames = Room::query()->pluck('name', 'id')->all();
        $cashierNames = User::query()->pluck('name', 'id')->all();

        $groups = [];

        foreach ($sessions as $session) {
            $key = (string) ($session->{$keyColumn} ?? '');
            $groups[$key] ??= ['key' => $key, 'sessions' => 0, 'transactions' => 0, 'revenue' => 0];
            $groups[$key]['sessions']++;
        }

        foreach ($transactions as $transaction) {
            $key = (string) ($transaction->{$keyColumn} ?? '');
            $groups[$key] ??= ['key' => $key, 'sessions' => 0, 'transactions' => 0, 'revenue' => 0];
            $groups[$key]['transactions']++;
            $groups[$key]['revenue'] += (int) $transaction->amount;
        }

        $rows = collect($groups)
            ->map(function (array $group) use ($groupBy, $roomNames, $cashierNames) {
                $label = $groupBy === 'cashier'
                    ? ($cashierNames[$group['key']] ?? 'Kasir tidak dikenal')
                    : ($roomNames[$group['key']] ?? 'Ruangan tidak dikenal');

                return [
                    'key' => $group['key'],
                    $groupBy === 'cashier' ? 'cashier_id' : 'room_id' => $group['key'],
                    'label' => $label,
                    'sessions' => $group['sessions'],
                    'transactions' => $group['transactions'],
                    'revenue' => $group['revenue'],
                ];
            })
            ->sortBy('label')
            ->values()
            ->all();

        return response()->json([
            'from' => $from->toDateString(),
            'to' => $to->toDateString(),
            'group_by' => $groupBy,
            'rows' => $rows,
            'totals' => [
                'sessions' => $sessions->count(),
                'transactions' => $transactions->count(),
                'revenue' => (int) $transactions->sum('amount'),
            ],
        ]);
    }
}
