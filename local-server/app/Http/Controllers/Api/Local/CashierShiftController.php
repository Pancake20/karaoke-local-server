<?php

namespace App\Http\Controllers\Api\Local;

use App\Http\Controllers\Controller;
use App\Models\CashierShift;
use App\Services\CashierShiftService;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class CashierShiftController extends Controller
{
    public function __construct(protected CashierShiftService $shifts) {}

    public function index(Request $request)
    {
        $filters = $request->validate([
            'status' => ['nullable', Rule::in([CashierShift::STATUS_OPEN, CashierShift::STATUS_CLOSED, 'all'])],
        ]);

        $status = $filters['status'] ?? 'all';

        $query = CashierShift::query()
            ->with(['cashier', 'openedBy', 'closedBy'])
            ->orderByRaw("CASE WHEN status = 'open' THEN 0 ELSE 1 END")
            ->orderByDesc('opened_at');

        if ($status !== 'all') {
            $query->where('status', $status);
        }

        $items = $query->get()->map(fn (CashierShift $shift) => $this->shifts->summarize($shift))->values();

        return response()->json($items);
    }

    public function show(CashierShift $shift)
    {
        return response()->json($this->shifts->summarize($shift));
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'user_id' => ['required', 'uuid'],
            'label' => ['nullable', 'string', 'max:100'],
            'opening_cash' => ['required', 'integer', 'min:0', 'max:1000000000'],
            'opening_note' => ['nullable', 'string', 'max:500'],
        ]);

        $shift = $this->shifts->open($request->user(), $data);

        return response()->json($this->shifts->summarize($shift), 201);
    }

    public function close(Request $request, CashierShift $shift)
    {
        $data = $request->validate([
            'actual_cash' => ['required', 'integer', 'min:0', 'max:1000000000'],
            'closing_note' => ['nullable', 'string', 'max:500'],
        ]);

        $closed = $this->shifts->close($request->user(), $shift, $data);

        return response()->json($this->shifts->summarize($closed));
    }
}
