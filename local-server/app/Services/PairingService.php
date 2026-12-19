<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Device;
use App\Models\PairingCode;
use App\Models\Room;
use Illuminate\Support\Str;

class PairingService
{
    public function ttlMinutes(): int
    {
        return max(1, (int) config('services.pairing.ttl_minutes', 10));
    }

    public function createCode(Room $room): array
    {
        // Expire any previous live code for this room.
        PairingCode::query()
            ->where('room_id', $room->id)
            ->whereNull('used_at')
            ->where('expires_at', '>', now())
            ->update(['expires_at' => now()]);

        $code = $this->generateUniqueCode();
        $ttl = $this->ttlMinutes();
        $expiresAt = now()->addMinutes($ttl);

        $pairing = PairingCode::create([
            'room_id' => $room->id,
            'code' => $code,
            'expires_at' => $expiresAt,
        ]);

        $baseUrl = rtrim((string) config('app.url', ''), '/');

        return [
            'pairing_code' => $pairing->code,
            'room_id' => $room->id,
            'room_name' => $room->name,
            'expires_at' => Presented::iso($expiresAt),
            'expires_in' => $ttl * 60,
            'tablet_url' => $baseUrl.'/pair?code='.$pairing->code,
        ];
    }

    public function pair(string $code, string $deviceType): array
    {
        if (! in_array($deviceType, [Device::TYPE_ROOM_CLIENT, Device::TYPE_TABLET], true)) {
            throw ApiException::validation(['device_type' => ['Tipe perangkat tidak valid.']]);
        }

        $pairing = PairingCode::query()
            ->where('code', $code)
            ->whereNull('used_at')
            ->where('expires_at', '>', now())
            ->latest('created_at')
            ->first();

        if (! $pairing) {
            throw ApiException::validation(['pairing_code' => ['Kode pairing tidak valid atau sudah kedaluwarsa.']]);
        }

        $room = $pairing->room;

        if (! $room) {
            throw ApiException::notFound('Ruangan tidak ditemukan.');
        }

        $plainToken = 'dev_'.Str::random(48);

        $pairing->update(['used_at' => now()]);

        $device = Device::query()->firstOrNew([
            'room_id' => $room->id,
            'device_type' => $deviceType,
        ]);

        $device->fill([
            'device_token_hash' => hash('sha256', $plainToken),
            'paired_at' => now(),
            'last_seen_at' => now(),
        ]);
        $device->save();

        return [
            'device_token' => $plainToken,
            'device_type' => $deviceType,
            'room_id' => $room->id,
            'room_name' => $room->name,
            'site_name' => Presented::siteName(),
        ];
    }

    private function generateUniqueCode(): string
    {
        for ($attempt = 0; $attempt < 50; $attempt++) {
            $code = (string) random_int(100000, 999999);

            $exists = PairingCode::query()
                ->where('code', $code)
                ->whereNull('used_at')
                ->where('expires_at', '>', now())
                ->exists();

            if (! $exists) {
                return $code;
            }
        }

        throw new \RuntimeException('Unable to generate a unique pairing code.');
    }
}
