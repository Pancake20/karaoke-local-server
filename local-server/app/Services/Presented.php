<?php

namespace App\Services;

use App\Models\Device;
use App\Models\FnbCategory;
use App\Models\FnbItem;
use App\Models\FnbOrder;
use App\Models\FnbOrderItem;
use App\Models\KaraokeSession;
use App\Models\PlaybackState;
use App\Models\QueueItem;
use App\Models\Room;
use App\Models\RoomType;
use App\Models\SessionExtension;
use App\Models\SessionExtensionRequest;
use App\Models\SiteBranding;
use App\Models\SiteLicenseCache;
use App\Models\Transaction;
use App\Models\User;
use App\Models\WaitressCall;
use Illuminate\Support\Carbon;

final class Presented
{
    private const MONTHS_ID = [
        1 => 'Jan', 2 => 'Feb', 3 => 'Mar', 4 => 'Apr', 5 => 'Mei', 6 => 'Jun',
        7 => 'Jul', 8 => 'Agu', 9 => 'Sep', 10 => 'Okt', 11 => 'Nov', 12 => 'Des',
    ];

    private const PAYMENT_LABELS = [
        'cash' => 'Tunai',
        'qris_static' => 'QRIS',
        'transfer' => 'Transfer',
        'edc' => 'EDC',
    ];

    public static function iso(mixed $date): ?string
    {
        if ($date === null) {
            return null;
        }

        return Carbon::parse($date)->timezone(config('app.timezone', 'Asia/Jakarta'))->toIso8601String();
    }

    public static function user(User $user): array
    {
        return [
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'role' => $user->role,
            'is_active' => (bool) $user->is_active,
            'created_at' => self::iso($user->created_at),
        ];
    }

    public static function roomType(RoomType $type): array
    {
        return [
            'id' => $type->id,
            'name' => $type->name,
            'hourly_rate' => (int) $type->hourly_rate,
            'description' => $type->description,
        ];
    }

    public static function room(Room $room): array
    {
        $roomType = $room->relationLoaded('roomType') ? $room->roomType : $room->roomType()->first();
        $devices = $room->relationLoaded('devices') ? $room->devices : $room->devices()->get();

        $roomClientOnline = $devices->contains(
            fn (Device $d) => $d->device_type === Device::TYPE_ROOM_CLIENT && $d->isOnline()
        );
        $tabletOnline = $devices->contains(
            fn (Device $d) => $d->device_type === Device::TYPE_TABLET && $d->isOnline()
        );

        $activeSession = $room->relationLoaded('activeSession')
            ? $room->activeSession
            : $room->activeSession()->first();

        return [
            'id' => $room->id,
            'name' => $room->name,
            'room_type_id' => $room->room_type_id,
            'room_type_name' => $roomType?->name ?? '',
            'hourly_rate' => (int) $room->hourly_rate,
            'status' => $room->status,
            'is_tablet_locked' => (bool) $room->is_tablet_locked,
            'device_online' => $roomClientOnline,
            'tablet_online' => $tabletOnline,
            'current_session_id' => $activeSession?->id,
        ];
    }

    public static function roomSummary(Room $room): array
    {
        $activeSession = $room->relationLoaded('activeSession')
            ? $room->activeSession
            : $room->activeSession()->first();

        $queueCount = $activeSession
            ? QueueItem::query()
                ->where('session_id', $activeSession->id)
                ->whereIn('status', [QueueItem::STATUS_QUEUED, QueueItem::STATUS_PLAYING])
                ->count()
            : 0;

        return self::room($room) + [
            'session' => $activeSession ? self::session($activeSession) : null,
            'remaining_seconds' => $activeSession ? $activeSession->remainingSeconds() : 0,
            'queue_count' => $queueCount,
        ];
    }

    public static function session(KaraokeSession $session): array
    {
        $room = $session->relationLoaded('room') ? $session->room : $session->room()->first();
        $cashier = $session->relationLoaded('cashier') ? $session->cashier : $session->cashier()->first();
        $fnbUnpaid = $session->unpaidFnbAmount();
        $extensionUnpaid = $session->unpaidExtensionAmount();
        $unpaidTotal = $fnbUnpaid + $extensionUnpaid;
        $paidMinutes = $session->paid_duration_minutes > 0
            ? (int) $session->paid_duration_minutes
            : max(0, (int) $session->duration_minutes - (int) ($session->free_duration_minutes ?? 0));

        return [
            'id' => $session->id,
            'room_id' => $session->room_id,
            'room_name' => $room?->name ?? '',
            'cashier_id' => $session->cashier_id,
            'cashier_name' => $cashier?->name ?? '',
            'started_at' => self::iso($session->started_at),
            'scheduled_end_at' => self::iso($session->scheduled_end_at),
            'actual_end_at' => self::iso($session->actual_end_at),
            'status' => $session->status,
            'duration_minutes' => (int) $session->duration_minutes,
            'paid_duration_minutes' => $paidMinutes,
            'rate_per_hour' => (int) $session->rate_per_hour,
            'total_amount' => (int) $session->total_amount,
            'is_prepaid' => $session->isPrepaid(),
            'fnb_unpaid_amount' => $fnbUnpaid,
            'extension_unpaid_amount' => $extensionUnpaid,
            'unpaid_bill_amount' => $unpaidTotal,
        ];
    }

    public static function queueItem(QueueItem $item): array
    {
        return [
            'id' => $item->id,
            'session_id' => $item->session_id,
            'youtube_url' => $item->youtube_url,
            'youtube_video_id' => $item->youtube_video_id,
            'title' => (string) ($item->title ?? ''),
            'channel_title' => (string) ($item->channel_title ?? ''),
            'thumbnail_url' => $item->thumbnail_url,
            'position' => (int) $item->position,
            'status' => $item->status,
            'added_at' => self::iso($item->created_at),
            'added_by' => $item->added_by,
        ];
    }

    public static function playback(?PlaybackState $state, ?QueueItem $currentItem, ?int $durationSeconds = null): array
    {
        if (! $state) {
            return [
                'status' => PlaybackState::STATUS_IDLE,
                'current_item' => null,
                'position_seconds' => 0,
                'volume' => 100,
                'updated_at' => self::iso(now()),
                'confirmed_at' => null,
                'duration_seconds' => null,
            ];
        }

        return [
            'status' => $state->status,
            'current_item' => $currentItem ? self::queueItem($currentItem) : null,
            'position_seconds' => (int) $state->position_seconds,
            'volume' => (int) $state->volume,
            'updated_at' => self::iso($state->updated_at),
            'confirmed_at' => self::iso($state->confirmed_at),
            'duration_seconds' => $durationSeconds,
        ];
    }

    public static function waitressCall(WaitressCall $call): array
    {
        $room = $call->relationLoaded('room') ? $call->room : $call->room()->first();
        $resolvedBy = $call->relationLoaded('resolvedBy') ? $call->resolvedBy : $call->resolvedBy()->first();

        return [
            'id' => $call->id,
            'room_id' => $call->room_id,
            'room_name' => $room?->name ?? '',
            'session_id' => $call->karaoke_session_id,
            'device_id' => $call->device_id,
            'status' => $call->status,
            'requested_at' => self::iso($call->requested_at),
            'resolved_at' => self::iso($call->resolved_at),
            'resolved_by_user_id' => $call->resolved_by_user_id,
            'resolved_by_name' => $resolvedBy?->name,
            'resolution' => $call->resolution,
        ];
    }

    public static function fnbCategory(FnbCategory $category): array
    {
        $itemsCount = $category->relationLoaded('items')
            ? $category->items->count()
            : ($category->items_count ?? $category->items()->count());

        return [
            'id' => $category->id,
            'name' => $category->name,
            'group_type' => $category->group_type,
            'sort_order' => (int) $category->sort_order,
            'is_active' => (bool) $category->is_active,
            'items_count' => (int) $itemsCount,
            'created_at' => self::iso($category->created_at),
            'updated_at' => self::iso($category->updated_at),
        ];
    }

    public static function fnbItem(FnbItem $item): array
    {
        $category = in_array($item->category, FnbItem::CATEGORIES, true)
            ? $item->category
            : FnbItem::CATEGORY_DRINK;
        $categoryLabel = $category === FnbItem::CATEGORY_FOOD ? 'Makanan' : 'Minuman';
        $imageUrl = '';

        if (filled($item->image_data)) {
            $version = substr(hash('sha256', $item->image_data.$item->updated_at), 0, 12);
            $imageUrl = rtrim((string) config('app.url'), '/').'/api/local/fnb/items/'.$item->id.'/image?v='.$version;
        }

        $isOutOfStock = ! $item->isOrderable();

        return [
            'id' => $item->id,
            'category' => $category,
            'category_label' => $categoryLabel,
            'category_id' => $item->category_id,
            'category_name' => $categoryLabel,
            'group_type' => $category,
            'name' => $item->name,
            'description' => (string) ($item->description ?? ''),
            'price' => (int) $item->price,
            'stock_mode' => $item->stock_mode,
            'stock_quantity' => (int) $item->stock_quantity,
            'is_available' => (bool) $item->is_available,
            'is_active' => (bool) $item->is_active,
            'can_order' => ! $isOutOfStock,
            'is_out_of_stock' => $isOutOfStock,
            'image_url' => $imageUrl,
            'sort_order' => (int) $item->sort_order,
            'created_at' => self::iso($item->created_at),
            'updated_at' => self::iso($item->updated_at),
        ];
    }

    public static function fnbOrderItem(FnbOrderItem $item): array
    {
        return [
            'id' => $item->id,
            'fnb_item_id' => $item->fnb_item_id,
            'item_name' => $item->item_name,
            'unit_price' => (int) $item->unit_price,
            'quantity' => (int) $item->quantity,
            'subtotal' => (int) $item->subtotal,
            'stock_mode' => $item->stock_mode,
        ];
    }

    public static function fnbOrder(FnbOrder $order): array
    {
        $room = $order->relationLoaded('room') ? $order->room : $order->room()->first();
        $items = $order->relationLoaded('items') ? $order->items : $order->items()->get();
        $processedBy = $order->relationLoaded('processedBy') ? $order->processedBy : $order->processedBy()->first();
        $deliveredBy = $order->relationLoaded('deliveredBy') ? $order->deliveredBy : $order->deliveredBy()->first();
        $rejectedBy = $order->relationLoaded('rejectedBy') ? $order->rejectedBy : $order->rejectedBy()->first();

        return [
            'id' => $order->id,
            'room_id' => $order->room_id,
            'room_name' => $room?->name ?? '',
            'session_id' => $order->karaoke_session_id,
            'device_id' => $order->device_id,
            'status' => $order->status,
            'subtotal_amount' => (int) $order->subtotal_amount,
            'is_settled' => (bool) $order->is_settled,
            'note' => (string) ($order->note ?? ''),
            'rejection_reason' => $order->rejection_reason,
            'ordered_at' => self::iso($order->ordered_at),
            'processed_at' => self::iso($order->processed_at),
            'processed_by_name' => $processedBy?->name,
            'delivered_at' => self::iso($order->delivered_at),
            'delivered_by_name' => $deliveredBy?->name,
            'rejected_at' => self::iso($order->rejected_at),
            'rejected_by_name' => $rejectedBy?->name,
            'items' => $items->map(fn (FnbOrderItem $item) => self::fnbOrderItem($item))->values()->all(),
        ];
    }

    public static function extensionRequest(SessionExtensionRequest $request): array
    {
        $room = $request->relationLoaded('room') ? $request->room : $request->room()->first();
        $resolvedBy = $request->relationLoaded('resolvedBy') ? $request->resolvedBy : $request->resolvedBy()->first();

        return [
            'id' => $request->id,
            'room_id' => $request->room_id,
            'room_name' => $room?->name ?? '',
            'session_id' => $request->karaoke_session_id,
            'device_id' => $request->device_id,
            'duration_minutes' => (int) $request->duration_minutes,
            'estimated_amount' => (int) $request->estimated_amount,
            'status' => $request->status,
            'note' => (string) ($request->note ?? ''),
            'rejection_reason' => $request->rejection_reason,
            'requested_at' => self::iso($request->requested_at),
            'resolved_at' => self::iso($request->resolved_at),
            'resolved_by_name' => $resolvedBy?->name,
        ];
    }

    /**
     * Present the guest-facing session bill breakdown.
     * Deliberately excludes any Owner free/compensation extensions!
     */
    public static function sessionBill(KaraokeSession $session): array
    {
        $initialMinutes = (int) ($session->initial_duration_minutes ?? max(0, $session->duration_minutes - (int) ($session->free_duration_minutes ?? 0)));
        $initialAmount = (int) round((int) $session->rate_per_hour * $initialMinutes / 60);

        $paidExtensions = $session->relationLoaded('paidExtensions')
            ? $session->paidExtensions
            : $session->paidExtensions()->get();

        // Fallback for legacy sessions started before session_extensions existed:
        // derive paid extensions from prepaid extend transactions if no session_extensions exist.
        $extensionItems = $paidExtensions->map(fn (SessionExtension $ext) => [
            'id' => $ext->id,
            'duration_minutes' => (int) $ext->duration_minutes,
            'amount' => (int) $ext->amount,
            'is_paid' => (bool) $ext->is_paid,
            'created_at' => self::iso($ext->created_at),
        ])->values()->all();

        $paidExtensionMinutes = (int) $paidExtensions->sum('duration_minutes');
        $paidExtensionAmount = (int) $paidExtensions->sum('amount');
        $unpaidExtensionAmount = (int) $paidExtensions->where('is_paid', false)->sum('amount');

        $roomTotalAmount = $initialAmount + $paidExtensionAmount;
        $roomPaidUpfrontAmount = $initialAmount + ($paidExtensionAmount - $unpaidExtensionAmount);

        $orders = $session->relationLoaded('fnbOrders')
            ? $session->fnbOrders
            : $session->fnbOrders()->with(['room', 'items', 'processedBy', 'deliveredBy', 'rejectedBy'])->get();

        $nonRejectedOrders = $orders->filter(fn (FnbOrder $order) => $order->status !== FnbOrder::STATUS_REJECTED);
        $fnbTotalAmount = (int) $nonRejectedOrders->sum('subtotal_amount');
        $fnbUnpaidAmount = (int) $nonRejectedOrders->where('is_settled', false)->sum('subtotal_amount');
        $activeOrdersCount = $orders->filter(fn (FnbOrder $order) => in_array($order->status, FnbOrder::ACTIVE_STATUSES, true))->count();

        $unpaidTotalAmount = $fnbUnpaidAmount + $unpaidExtensionAmount;
        $grandTotalAmount = $roomTotalAmount + $fnbTotalAmount;

        return [
            'session_id' => $session->id,
            'initial_duration_minutes' => $initialMinutes,
            'initial_room_amount' => $initialAmount,
            'paid_extension_minutes' => $paidExtensionMinutes,
            'paid_extension_amount' => $paidExtensionAmount,
            'extensions' => $extensionItems,
            'room_total_amount' => $roomTotalAmount,
            'room_paid_upfront_amount' => $roomPaidUpfrontAmount,
            'fnb_total_amount' => $fnbTotalAmount,
            'fnb_unpaid_amount' => $fnbUnpaidAmount,
            'extension_unpaid_amount' => $unpaidExtensionAmount,
            'unpaid_total_amount' => $unpaidTotalAmount,
            'grand_total_amount' => $grandTotalAmount,
            'active_orders_count' => $activeOrdersCount,
            'orders' => $orders->map(fn (FnbOrder $order) => self::fnbOrder($order))->values()->all(),
        ];
    }

    public static function transaction(Transaction $transaction): array
    {
        $room = $transaction->relationLoaded('room') ? $transaction->room : $transaction->room()->first();
        $cashier = $transaction->relationLoaded('cashier') ? $transaction->cashier : $transaction->cashier()->first();

        return [
            'id' => $transaction->id,
            'session_id' => $transaction->session_id,
            'room_id' => $transaction->room_id,
            'room_name' => $room?->name ?? '',
            'amount' => (int) $transaction->amount,
            'payment_method' => $transaction->payment_method,
            'receipt_number' => $transaction->receipt_number,
            'paid_at' => self::iso($transaction->paid_at),
            'cashier_id' => $transaction->cashier_id,
            'cashier_name' => $cashier?->name ?? '',
            'cash_received' => $transaction->cash_received !== null ? (int) $transaction->cash_received : null,
            'change' => (int) $transaction->change_amount,
            'note' => (string) ($transaction->note ?? ''),
            'is_prepaid' => $transaction->isPrepaid(),
            'billing_minutes' => $transaction->billing_minutes !== null ? (int) $transaction->billing_minutes : null,
            'period_start_at' => self::iso($transaction->period_start_at),
            'period_end_at' => self::iso($transaction->period_end_at),
        ];
    }

    public static function receipt(Transaction $transaction): array
    {
        $session = $transaction->session;
        $room = $transaction->room;
        $cashier = $transaction->cashier;
        $paidAt = $transaction->paid_at;
        $isPrepaid = $transaction->isPrepaid();

        $startedAt = $isPrepaid
            ? ($transaction->period_start_at ?? $session?->started_at ?? $paidAt)
            : ($session?->started_at ?? $paidAt);
        $endedAt = $isPrepaid
            ? ($transaction->period_end_at ?? $paidAt)
            : ($session?->actual_end_at ?? $paidAt);

        $paymentMethod = $transaction->payment_method;
        $isCash = $paymentMethod === Transaction::METHOD_CASH;

        return [
            'site_name' => self::siteName(),
            'receipt_number' => $transaction->receipt_number,
            'room_name' => $room?->name ?? '',
            'cashier_name' => $cashier?->name ?? '',
            'started_at_label' => self::dateLabel($startedAt),
            'ended_at_label' => self::dateLabel($endedAt),
            'duration_label' => $isPrepaid
                ? self::minutesLabel((int) $transaction->billing_minutes)
                : self::durationLabel($startedAt, $endedAt),
            'rate_label' => 'Rp '.number_format((int) ($session?->rate_per_hour ?? 0), 0, ',', '.').'/jam',
            'amount' => (int) $transaction->amount,
            'amount_label' => self::money($transaction->amount),
            'payment_method' => $paymentMethod,
            'payment_method_label' => self::PAYMENT_LABELS[$paymentMethod] ?? ucfirst($paymentMethod),
            'cash_received_label' => $isCash && $transaction->cash_received !== null
                ? self::money($transaction->cash_received)
                : null,
            'change_label' => $isCash ? self::money($transaction->change_amount) : null,
            'note' => (string) ($transaction->note ?? ''),
            'printed_at_label' => self::dateLabel($paidAt),
            'is_prepaid' => $isPrepaid,
            'billing_minutes' => $isPrepaid ? (int) $transaction->billing_minutes : null,
            'billing_label' => $isPrepaid ? 'Pembayaran di Muka' : null,
        ];
    }

    public static function branding(): array
    {
        $branding = SiteBranding::query()->first();
        $logoUrl = (string) ($branding?->logo_url ?? '');

        if ($branding && filled($branding->logo_data)) {
            $version = substr(hash('sha256', $branding->logo_data.$branding->updated_at), 0, 12);
            $logoUrl = rtrim((string) config('app.url'), '/').'/api/local/branding/logo?v='.$version;
        }

        return [
            'site_name' => self::siteName($branding),
            'tagline' => (string) ($branding?->tagline ?? ''),
            'logo_url' => $logoUrl,
            'logo_type' => $branding?->logo_type ?? 'image',
            'primary_color' => (string) ($branding?->primary_color ?: '#7C3AED'),
            'secondary_color' => (string) ($branding?->secondary_color ?: '#22D3EE'),
            'receipt_footer' => (string) ($branding?->receipt_footer ?? ''),
            'theme' => $branding?->theme,
            'updated_at' => $branding?->updated_at?->toIso8601String(),
        ];
    }

    public static function siteName(?SiteBranding $branding = null): string
    {
        $branding ??= SiteBranding::query()->first();

        if ($branding && $branding->site_name !== '') {
            return $branding->site_name;
        }

        $license = SiteLicenseCache::query()->orderByDesc('updated_at')->first();

        return $license?->site_name ?: 'Karaoke';
    }

    public static function money(int|float $amount): string
    {
        return 'Rp '.number_format((int) round($amount), 0, ',', '.');
    }

    private static function dateLabel(?Carbon $date): string
    {
        if (! $date) {
            return '';
        }

        $local = $date->copy()->timezone(config('app.timezone', 'Asia/Jakarta'));

        return $local->format('j').' '.self::MONTHS_ID[(int) $local->format('n')].' '.$local->format('Y H:i');
    }

    private static function durationLabel(?Carbon $startedAt, ?Carbon $endedAt): string
    {
        if (! $startedAt || ! $endedAt) {
            return '0 menit';
        }

        $minutes = max(0, (int) round(($endedAt->getTimestamp() - $startedAt->getTimestamp()) / 60));

        return self::minutesLabel($minutes);
    }

    private static function minutesLabel(int $minutes): string
    {
        $hours = intdiv($minutes, 60);
        $remaining = $minutes % 60;

        if ($hours > 0 && $remaining > 0) {
            return $hours.' jam '.$remaining.' menit';
        }

        if ($hours > 0) {
            return $hours.' jam';
        }

        return $remaining.' menit';
    }
}
