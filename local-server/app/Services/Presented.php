<?php

namespace App\Services;

use App\Models\Device;
use App\Models\KaraokeSession;
use App\Models\PlaybackState;
use App\Models\QueueItem;
use App\Models\Room;
use App\Models\RoomType;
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
            'rate_per_hour' => (int) $session->rate_per_hour,
            'total_amount' => (int) $session->total_amount,
            'is_prepaid' => $session->isPrepaid(),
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
