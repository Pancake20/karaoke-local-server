<?php

namespace App\Http\Controllers\Api\Local;

use App\Http\Controllers\Controller;
use App\Models\KaraokeSession;
use App\Models\Room;
use App\Models\Transaction;
use App\Services\Presented;
use App\Services\SessionService;
use App\Support\ListResponder;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class SessionController extends Controller
{
    public function __construct(protected SessionService $sessions) {}

    public function index(Request $request)
    {
        $filters = $request->validate([
            'status' => ['nullable', Rule::in([KaraokeSession::STATUS_ACTIVE, KaraokeSession::STATUS_ENDED])],
            'room_id' => ['nullable', 'uuid'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'limit' => ['nullable', 'integer', 'min:1', 'max:500'],
        ]);

        $query = KaraokeSession::query()
            ->with(['room', 'cashier', 'transactions'])
            ->orderByDesc('started_at');

        if (! empty($filters['status'])) {
            $query->where('status', $filters['status']);
        }

        if (! empty($filters['room_id'])) {
            $query->where('room_id', $filters['room_id']);
        }

        if (! empty($filters['from'])) {
            $query->where('started_at', '>=', \Illuminate\Support\Carbon::parse($filters['from'])->startOfDay());
        }

        if (! empty($filters['to'])) {
            $query->where('started_at', '<=', \Illuminate\Support\Carbon::parse($filters['to'])->endOfDay());
        }

        if (! empty($filters['limit']) && ! $request->query->has('page')) {
            $query->limit((int) $filters['limit']);
        }

        return ListResponder::respond($request, $query, fn (KaraokeSession $session) => Presented::session($session));
    }

    public function show(KaraokeSession $session)
    {
        $session->load(['room', 'cashier', 'transactions']);

        return response()->json(Presented::session($session));
    }

    public function bill(KaraokeSession $session)
    {
        $session->load([
            'paidExtensions',
            'fnbOrders.room',
            'fnbOrders.items',
            'fnbOrders.processedBy',
            'fnbOrders.deliveredBy',
            'fnbOrders.rejectedBy',
        ]);

        return response()->json(Presented::sessionBill($session));
    }

    public function start(Request $request)
    {
        $data = $request->validate([
            'room_id' => ['required', 'uuid', Rule::exists('rooms', 'id')],
            'duration_minutes' => [
                'required', 'integer',
                'min:'.SessionService::MIN_START_MINUTES,
                'max:'.SessionService::MAX_START_MINUTES,
                'multiple_of:60',
            ],
            'payment_method' => ['required', Rule::in(Transaction::METHODS)],
            'cash_received' => ['nullable', 'integer', 'min:0', 'max:100000000'],
            'note' => ['nullable', 'string', 'max:500'],
            'amount' => ['prohibited'],
        ]);

        $result = $this->sessions->start(
            $request->user(),
            $data['room_id'],
            (int) $data['duration_minutes'],
            $data,
            $this->idempotencyKey($request),
        );

        $room = Room::query()->with(['roomType', 'devices', 'activeSession'])->findOrFail($result['session']['room_id']);

        return response()->json([
            'session' => $result['session'],
            'transaction' => $result['transaction'],
            'receipt' => $result['receipt'],
            'room' => Presented::room($room),
        ], 201);
    }

    public function extend(Request $request, KaraokeSession $session)
    {
        $user = $request->user();
        $mode = (string) ($request->input('mode') ?? SessionService::EXTEND_MODE_PAID);

        if (! in_array($mode, [SessionService::EXTEND_MODE_PAID, SessionService::EXTEND_MODE_FREE], true)) {
            throw \App\Exceptions\ApiException::validation([
                'mode' => ['Mode perpanjangan harus paid atau free.'],
            ]);
        }

        if ($mode === SessionService::EXTEND_MODE_FREE && ! $user->isOwner()) {
            throw \App\Exceptions\ApiException::forbidden('Hanya owner yang dapat menambahkan durasi gratis.');
        }

        $durationRules = $user->isOwner()
            ? ['required', 'integer', 'min:'.SessionService::MIN_OWNER_EXTEND_MINUTES, 'max:'.SessionService::MAX_EXTEND_MINUTES]
            : ['required', 'integer', 'min:'.SessionService::MIN_EXTEND_MINUTES, 'max:'.SessionService::MAX_EXTEND_MINUTES, 'multiple_of:'.SessionService::CASHIER_EXTEND_STEP_MINUTES];

        $rules = [
            'duration_minutes' => $durationRules,
            'mode' => ['nullable', Rule::in([SessionService::EXTEND_MODE_PAID, SessionService::EXTEND_MODE_FREE])],
            'note' => ['nullable', 'string', 'max:500'],
            'amount' => ['prohibited'],
        ];

        if ($mode === SessionService::EXTEND_MODE_PAID) {
            $rules['payment_method'] = ['required', Rule::in(Transaction::METHODS)];
            $rules['cash_received'] = ['nullable', 'integer', 'min:0', 'max:100000000'];
        } else {
            $rules['payment_method'] = ['nullable', Rule::in(Transaction::METHODS)];
            $rules['cash_received'] = ['nullable', 'integer', 'min:0', 'max:100000000'];
        }

        $data = $request->validate($rules);

        $result = $this->sessions->extend(
            $user,
            $session,
            (int) $data['duration_minutes'],
            $data,
            $this->idempotencyKey($request),
            $mode,
        );

        return response()->json($result);
    }

    public function end(Request $request, KaraokeSession $session)
    {
        $data = $request->validate([
            'payment_method' => ['nullable', Rule::in(Transaction::METHODS)],
            'amount' => ['nullable', 'integer', 'min:0', 'max:100000000'],
            'cash_received' => ['nullable', 'integer', 'min:0', 'max:100000000'],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $result = $this->sessions->end(
            $request->user(),
            $session,
            $data,
            $this->idempotencyKey($request),
        );

        return response()->json($result);
    }

    private function idempotencyKey(Request $request): ?string
    {
        $key = $request->header('Idempotency-Key');

        if (! is_string($key)) {
            return null;
        }

        $key = trim($key);

        return $key === '' ? null : $key;
    }
}
