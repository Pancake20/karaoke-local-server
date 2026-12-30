<?php

namespace App\Http\Controllers\Api\Local;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Device;
use App\Models\FnbItem;
use App\Models\FnbOrder;
use App\Models\FnbOrderItem;
use App\Models\KaraokeSession;
use App\Models\Room;
use App\Services\AuditLogger;
use App\Services\Presented;
use App\Services\Realtime;
use App\Support\ListResponder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\Rule;

class FnbOrderController extends Controller
{
    public function __construct(protected AuditLogger $audit) {}

    public function roomMenu(Request $request)
    {
        $room = $this->room($request);
        $session = KaraokeSession::query()
            ->where('room_id', $room->id)
            ->where('status', KaraokeSession::STATUS_ACTIVE)
            ->latest('started_at')
            ->first();

        $items = FnbItem::query()
            ->where('is_active', true)
            ->orderBy('sort_order')
            ->orderBy('name')
            ->get();

        return response()->json([
            'can_order' => $session !== null && ! $room->is_tablet_locked,
            'cooldown_seconds' => $this->cooldownSeconds(),
            'items' => $items->map(fn (FnbItem $item) => Presented::fnbItem($item))->values()->all(),
        ]);
    }

    public function roomBill(Request $request)
    {
        $room = $this->room($request);
        $session = KaraokeSession::query()
            ->where('room_id', $room->id)
            ->where('status', KaraokeSession::STATUS_ACTIVE)
            ->with([
                'paidExtensions',
                'fnbOrders.room',
                'fnbOrders.items',
                'fnbOrders.processedBy',
                'fnbOrders.deliveredBy',
                'fnbOrders.rejectedBy',
            ])
            ->latest('started_at')
            ->first();

        return response()->json([
            'bill' => $session ? Presented::sessionBill($session) : null,
            'server_time' => now()->toIso8601String(),
        ]);
    }

    public function store(Request $request)
    {
        $device = $this->device($request);
        $room = $this->room($request);

        if ($device->device_type !== Device::TYPE_TABLET) {
            throw ApiException::forbidden('Hanya tablet ruangan yang dapat memesan F&B.');
        }

        if ($room->is_tablet_locked) {
            throw ApiException::operationRejected(
                ['room_id' => ['Tablet ruangan sedang dikunci.']],
                'Tablet ruangan sedang dikunci oleh kasir.'
            );
        }

        $data = $request->validate([
            'items' => ['required', 'array', 'min:1', 'max:30'],
            'items.*.fnb_item_id' => ['required', 'uuid'],
            'items.*.quantity' => ['required', 'integer', 'min:1', 'max:50'],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        // Light cooldown/throttle between submits to prevent spam.
        $cooldown = $this->cooldownSeconds();
        $limiterKey = 'fnb-order:'.$device->id;

        if ($cooldown > 0 && RateLimiter::tooManyAttempts($limiterKey, 1)) {
            $retryAfter = max(1, RateLimiter::availableIn($limiterKey));

            throw ApiException::tooManyRequests(
                $retryAfter,
                'Tunggu sebentar sebelum mengirim pesanan F&B berikutnya.'
            );
        }

        // Coalesce duplicate item IDs and sort deterministically to prevent deadlocks.
        $requested = [];
        foreach ($data['items'] as $line) {
            $itemId = (string) $line['fnb_item_id'];
            $requested[$itemId] = ($requested[$itemId] ?? 0) + (int) $line['quantity'];
        }
        ksort($requested);

        $order = DB::transaction(function () use ($room, $device, $requested, $data) {
            $session = KaraokeSession::query()
                ->where('room_id', $room->id)
                ->where('status', KaraokeSession::STATUS_ACTIVE)
                ->latest('started_at')
                ->lockForUpdate()
                ->first();

            if (! $session) {
                throw ApiException::operationRejected([], 'Tidak ada sesi aktif di ruangan ini.');
            }

            $subtotal = 0;
            $linesToInsert = [];

            foreach ($requested as $itemId => $quantity) {
                /** @var FnbItem|null $item */
                $item = FnbItem::query()
                    ->lockForUpdate()
                    ->find($itemId);

                if (! $item || ! $item->is_active) {
                    throw ApiException::operationRejected(
                        ['items' => ['Item menu tidak tersedia.']],
                        'Salah satu item menu tidak ditemukan atau sedang nonaktif.'
                    );
                }

                if (! $item->is_available) {
                    throw ApiException::operationRejected(
                        ['items' => [$item->name.' sedang habis.']],
                        $item->name.' sedang habis.'
                    );
                }

                if ($item->stock_mode === FnbItem::STOCK_MODE_TRACKED) {
                    // Atomic conditional decrement prevents oversell under concurrent PostgreSQL requests.
                    $affected = FnbItem::query()
                        ->where('id', $item->id)
                        ->where('is_active', true)
                        ->where('is_available', true)
                        ->where('stock_mode', FnbItem::STOCK_MODE_TRACKED)
                        ->where('stock_quantity', '>=', $quantity)
                        ->decrement('stock_quantity', $quantity);

                    if ($affected === 0) {
                        throw ApiException::operationRejected(
                            ['items' => ['Stok '.$item->name.' tidak mencukupi.']],
                            'Stok '.$item->name.' tidak mencukupi.'
                        );
                    }
                }

                $lineSubtotal = (int) $item->price * $quantity;
                $subtotal += $lineSubtotal;

                $linesToInsert[] = [
                    'fnb_item_id' => $item->id,
                    'item_name' => $item->name,
                    'unit_price' => (int) $item->price,
                    'quantity' => $quantity,
                    'subtotal' => $lineSubtotal,
                    'stock_mode' => $item->stock_mode,
                ];
            }

            $order = FnbOrder::create([
                'room_id' => $room->id,
                'karaoke_session_id' => $session->id,
                'device_id' => $device->id,
                'status' => FnbOrder::STATUS_PENDING,
                'subtotal_amount' => $subtotal,
                'is_settled' => false,
                'note' => isset($data['note']) && trim((string) $data['note']) !== '' ? trim((string) $data['note']) : null,
                'ordered_at' => now(),
            ]);

            foreach ($linesToInsert as $line) {
                FnbOrderItem::create($line + ['fnb_order_id' => $order->id]);
            }

            $this->audit->log('fnb.order.created', [
                'fnb_order_id' => $order->id,
                'room_id' => $room->id,
                'session_id' => $session->id,
                'subtotal_amount' => $subtotal,
                'items_count' => count($linesToInsert),
            ], $device);

            return $order;
        });

        if ($cooldown > 0) {
            RateLimiter::hit($limiterKey, $cooldown);
        }

        Realtime::fnbOrder($order, 'created');
        Realtime::roomState($room, 'fnb.order.created');

        $order->load(['room', 'items', 'processedBy', 'deliveredBy', 'rejectedBy']);

        return response()->json(Presented::fnbOrder($order), 201);
    }

    public function index(Request $request)
    {
        $filters = $request->validate([
            'status' => ['nullable', Rule::in([...FnbOrder::STATUSES, 'active', 'all'])],
            'room_id' => ['nullable', 'uuid'],
            'session_id' => ['nullable', 'uuid'],
            'limit' => ['nullable', 'integer', 'min:1', 'max:200'],
        ]);

        $status = $filters['status'] ?? 'active';

        $query = FnbOrder::query()
            ->with(['room', 'items', 'processedBy', 'deliveredBy', 'rejectedBy'])
            ->orderByDesc('ordered_at')
            ->orderByDesc('id');

        if ($status === 'active') {
            $query->whereIn('status', FnbOrder::ACTIVE_STATUSES);
        } elseif ($status !== 'all') {
            $query->where('status', $status);
        }

        if (! empty($filters['room_id'])) {
            $query->where('room_id', $filters['room_id']);
        }

        if (! empty($filters['session_id'])) {
            $query->where('karaoke_session_id', $filters['session_id']);
        }

        if (! empty($filters['limit']) && ! $request->query->has('page')) {
            $query->limit((int) $filters['limit']);
        }

        return ListResponder::respond($request, $query, fn (FnbOrder $order) => Presented::fnbOrder($order));
    }

    public function process(Request $request, FnbOrder $fnbOrder)
    {
        $user = $request->user();

        $order = DB::transaction(function () use ($fnbOrder, $user) {
            $fresh = FnbOrder::query()->lockForUpdate()->find($fnbOrder->id);

            if (! $fresh) {
                throw ApiException::notFound('Pesanan F&B tidak ditemukan.');
            }

            if ($fresh->status !== FnbOrder::STATUS_PENDING) {
                throw ApiException::conflict(
                    'Pesanan F&B tidak dapat diproses karena statusnya sudah berubah.',
                    ['status' => ['Pesanan F&B tidak berstatus menunggu.']]
                );
            }

            $fresh->update([
                'status' => FnbOrder::STATUS_PROCESSING,
                'processed_at' => now(),
                'processed_by_user_id' => $user->id,
            ]);

            $this->audit->log('fnb.order.processing', [
                'fnb_order_id' => $fresh->id,
                'room_id' => $fresh->room_id,
                'session_id' => $fresh->karaoke_session_id,
            ], $user);

            return $fresh;
        });

        Realtime::fnbOrder($order, 'updated');
        if ($order->room) {
            Realtime::roomState($order->room, 'fnb.order.updated');
        }

        $order->load(['room', 'items', 'processedBy', 'deliveredBy', 'rejectedBy']);

        return response()->json(Presented::fnbOrder($order));
    }

    public function deliver(Request $request, FnbOrder $fnbOrder)
    {
        $user = $request->user();

        $order = DB::transaction(function () use ($fnbOrder, $user) {
            $fresh = FnbOrder::query()->lockForUpdate()->find($fnbOrder->id);

            if (! $fresh) {
                throw ApiException::notFound('Pesanan F&B tidak ditemukan.');
            }

            if (! in_array($fresh->status, FnbOrder::ACTIVE_STATUSES, true)) {
                throw ApiException::conflict(
                    'Pesanan F&B sudah selesai atau ditolak.',
                    ['status' => ['Pesanan F&B sudah selesai atau ditolak.']]
                );
            }

            $now = now();
            $fresh->update([
                'status' => FnbOrder::STATUS_DELIVERED,
                'processed_at' => $fresh->processed_at ?? $now,
                'processed_by_user_id' => $fresh->processed_by_user_id ?? $user->id,
                'delivered_at' => $now,
                'delivered_by_user_id' => $user->id,
            ]);

            $this->audit->log('fnb.order.delivered', [
                'fnb_order_id' => $fresh->id,
                'room_id' => $fresh->room_id,
                'session_id' => $fresh->karaoke_session_id,
            ], $user);

            return $fresh;
        });

        Realtime::fnbOrder($order, 'updated');
        if ($order->room) {
            Realtime::roomState($order->room, 'fnb.order.updated');
        }

        $order->load(['room', 'items', 'processedBy', 'deliveredBy', 'rejectedBy']);

        return response()->json(Presented::fnbOrder($order));
    }

    public function reject(Request $request, FnbOrder $fnbOrder)
    {
        $data = $request->validate([
            'reason' => ['required', 'string', 'min:2', 'max:500'],
        ]);

        $user = $request->user();
        $reason = trim($data['reason']);

        $order = DB::transaction(function () use ($fnbOrder, $user, $reason) {
            $fresh = FnbOrder::query()->with('items')->lockForUpdate()->find($fnbOrder->id);

            if (! $fresh) {
                throw ApiException::notFound('Pesanan F&B tidak ditemukan.');
            }

            if (! in_array($fresh->status, FnbOrder::ACTIVE_STATUSES, true)) {
                throw ApiException::conflict(
                    'Pesanan F&B sudah selesai atau ditolak.',
                    ['status' => ['Pesanan F&B sudah selesai atau ditolak.']]
                );
            }

            $now = now();

            // Atomically restore tracked stock once per order.
            if ($fresh->stock_restored_at === null) {
                foreach ($fresh->items as $line) {
                    if ($line->stock_mode === FnbItem::STOCK_MODE_TRACKED) {
                        FnbItem::query()
                            ->where('id', $line->fnb_item_id)
                            ->where('stock_mode', FnbItem::STOCK_MODE_TRACKED)
                            ->increment('stock_quantity', (int) $line->quantity);
                    }
                }
            }

            $fresh->update([
                'status' => FnbOrder::STATUS_REJECTED,
                'rejection_reason' => $reason,
                'rejected_at' => $now,
                'rejected_by_user_id' => $user->id,
                'stock_restored_at' => $fresh->stock_restored_at ?? $now,
            ]);

            $this->audit->log('fnb.order.rejected', [
                'fnb_order_id' => $fresh->id,
                'room_id' => $fresh->room_id,
                'session_id' => $fresh->karaoke_session_id,
                'reason' => $reason,
            ], $user);

            return $fresh;
        });

        Realtime::fnbOrder($order, 'updated');
        if ($order->room) {
            Realtime::roomState($order->room, 'fnb.order.updated');
        }

        $order->load(['room', 'items', 'processedBy', 'deliveredBy', 'rejectedBy']);

        return response()->json(Presented::fnbOrder($order));
    }

    protected function cooldownSeconds(): int
    {
        return max(0, (int) env('FNB_ORDER_COOLDOWN_SECONDS', 5));
    }

    protected function device(Request $request): Device
    {
        $device = $request->attributes->get('device');

        if (! $device instanceof Device) {
            throw ApiException::unauthenticated('Token perangkat diperlukan.');
        }

        return $device;
    }

    protected function room(Request $request): Room
    {
        $room = $this->device($request)->room;

        if (! $room) {
            throw ApiException::notFound('Ruangan tidak ditemukan.');
        }

        return $room;
    }
}
