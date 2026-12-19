<?php

namespace App\Http\Controllers\Api\Local;

use App\Http\Controllers\Controller;
use App\Models\KaraokeSession;
use App\Models\Transaction;
use App\Services\Presented;
use App\Services\SessionService;
use App\Support\ListResponder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

class TransactionController extends Controller
{
    public function __construct(protected SessionService $sessions) {}

    public function index(Request $request)
    {
        $filters = $request->validate([
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'room_id' => ['nullable', 'uuid'],
            'payment_method' => ['nullable', Rule::in(Transaction::METHODS)],
            'limit' => ['nullable', 'integer', 'min:1', 'max:500'],
        ]);

        $query = Transaction::query()
            ->with(['room', 'cashier'])
            ->orderByDesc('paid_at');

        if (! empty($filters['from'])) {
            $query->where('paid_at', '>=', Carbon::parse($filters['from'])->startOfDay());
        }

        if (! empty($filters['to'])) {
            $query->where('paid_at', '<=', Carbon::parse($filters['to'])->endOfDay());
        }

        if (! empty($filters['room_id'])) {
            $query->where('room_id', $filters['room_id']);
        }

        if (! empty($filters['payment_method'])) {
            $query->where('payment_method', $filters['payment_method']);
        }

        if (! empty($filters['limit']) && ! $request->query->has('page')) {
            $query->limit((int) $filters['limit']);
        }

        return ListResponder::respond($request, $query, fn (Transaction $transaction) => Presented::transaction($transaction));
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'session_id' => ['required', 'uuid', Rule::exists('karaoke_sessions', 'id')],
            'payment_method' => ['required', Rule::in(Transaction::METHODS)],
            'amount' => ['nullable', 'integer', 'min:0', 'max:100000000'],
            'cash_received' => ['nullable', 'integer', 'min:0', 'max:100000000'],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $session = KaraokeSession::query()->findOrFail($data['session_id']);
        $idempotencyKey = $request->header('Idempotency-Key');

        $result = $this->sessions->recordPayment(
            $request->user(),
            $session,
            $data,
            is_string($idempotencyKey) ? trim($idempotencyKey) : null,
        );

        return response()->json($result, 201);
    }

    public function show(Transaction $transaction)
    {
        $transaction->load(['room', 'cashier']);

        return response()->json(Presented::transaction($transaction));
    }

    public function receipt(Transaction $transaction)
    {
        $transaction->load(['room', 'cashier', 'session']);

        return response()->json(Presented::receipt($transaction));
    }

    public function print(Request $request, Transaction $transaction)
    {
        $transaction->load(['room', 'cashier', 'session']);

        $receipt = Presented::receipt($transaction);
        $width = (string) $request->query('width', '80');
        $paperWidth = in_array($width, ['58', '80'], true) ? $width.'mm' : '80mm';

        return response()
            ->view('receipt-print', [
                'receipt' => $receipt,
                'transaction' => $transaction,
                'paperWidth' => $paperWidth,
            ])
            ->header('Content-Type', 'text/html; charset=UTF-8');
    }
}
