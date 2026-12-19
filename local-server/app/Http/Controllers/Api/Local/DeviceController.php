<?php

namespace App\Http\Controllers\Api\Local;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Device;
use App\Models\Room;
use App\Models\PairingCode;
use App\Services\AuditLogger;
use App\Services\PairingService;
use App\Services\Presented;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class DeviceController extends Controller
{
    public function __construct(
        protected PairingService $pairing,
        protected AuditLogger $audit,
    ) {}

    public function index()
    {
        $rooms = Room::query()->with('devices')->orderBy('name')->get();

        return response()->json($rooms->map(function (Room $room) {
            $roomClient = $room->devices->firstWhere('device_type', Device::TYPE_ROOM_CLIENT);
            $tablet = $room->devices->firstWhere('device_type', Device::TYPE_TABLET);

            return [
                'room_id' => $room->id,
                'room_name' => $room->name,
                'room_client_online' => (bool) $roomClient?->isOnline(),
                'tablet_online' => (bool) $tablet?->isOnline(),
                'room_client_last_seen_at' => Presented::iso($roomClient?->last_seen_at),
                'tablet_last_seen_at' => Presented::iso($tablet?->last_seen_at),
            ];
        })->values()->all());
    }

    public function pairingCode(Request $request, Room $room)
    {
        $payload = $this->pairing->createCode($room);

        $this->audit->log('pairing.code_created', [
            'room_id' => $room->id,
            'expires_at' => $payload['expires_at'],
        ], $request->user());

        return response()->json($payload, 201);
    }

    public function pair(Request $request)
    {
        $data = $request->validate([
            'pairing_code' => ['required', 'digits:6'],
            'device_type' => ['required', Rule::in([Device::TYPE_ROOM_CLIENT, Device::TYPE_TABLET])],
        ]);

        $result = $this->pairing->pair($data['pairing_code'], $data['device_type']);

        $this->audit->log('device.paired', [
            'room_id' => $result['room_id'],
            'device_type' => $result['device_type'],
        ]);

        return response()->json($result);
    }

    public function destroy(Request $request, Room $room, string $deviceType)
    {
        if (! in_array($deviceType, [Device::TYPE_ROOM_CLIENT, Device::TYPE_TABLET], true)) {
            throw ApiException::notFound('Tipe perangkat tidak dikenal.');
        }

        $device = Device::query()
            ->where('room_id', $room->id)
            ->where('device_type', $deviceType)
            ->first();

        if (! $device) {
            throw ApiException::notFound('Perangkat tidak ditemukan.');
        }

        $device->delete();

        $this->audit->log('device.unpaired', [
            'room_id' => $room->id,
            'device_type' => $deviceType,
        ], $request->user());

        \App\Services\Realtime::roomState($room, 'device.unpaired');

        return response()->json([
            'deleted' => true,
            'room_id' => $room->id,
            'device_type' => $deviceType,
        ]);
    }
}
