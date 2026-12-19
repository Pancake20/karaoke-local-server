<?php

namespace App\Http\Controllers\Api\Local;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Room;
use App\Models\RoomType;
use App\Services\AuditLogger;
use App\Services\LicenseService;
use App\Services\Presented;
use App\Services\Realtime;
use App\Support\ListResponder;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class RoomController extends Controller
{
    public function __construct(
        protected AuditLogger $audit,
        protected LicenseService $license,
    ) {}

    public function index(Request $request)
    {
        $query = Room::query()
            ->with(['roomType', 'devices', 'activeSession'])
            ->orderBy('name');

        return ListResponder::respond($request, $query, fn (Room $room) => Presented::room($room));
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:100'],
            'room_type_id' => ['required', 'uuid', Rule::exists('room_types', 'id')],
            'hourly_rate' => ['nullable', 'integer', 'min:0', 'max:100000000'],
            'status' => ['nullable', Rule::in([Room::STATUS_AVAILABLE, Room::STATUS_MAINTENANCE])],
        ]);

        $maxRooms = $this->license->maxRooms();

        if ($maxRooms <= 0 || Room::query()->count() >= $maxRooms) {
            throw ApiException::roomLimitReached();
        }

        $roomType = RoomType::query()->findOrFail($data['room_type_id']);

        $room = Room::create([
            'name' => $data['name'],
            'room_type_id' => $roomType->id,
            'hourly_rate' => isset($data['hourly_rate']) ? (int) $data['hourly_rate'] : (int) $roomType->hourly_rate,
            'status' => $data['status'] ?? Room::STATUS_AVAILABLE,
            'is_tablet_locked' => false,
        ]);

        $this->audit->log('room.created', ['room_id' => $room->id, 'name' => $room->name], $request->user());

        $room = $room->fresh(['roomType', 'devices', 'activeSession']);

        Realtime::roomState($room, 'room.created');
        Realtime::siteMonitoring($room, 'room.created');

        return response()->json(Presented::room($room), 201);
    }

    public function show(Room $room)
    {
        $room->load(['roomType', 'devices', 'activeSession']);

        return response()->json(Presented::room($room));
    }

    public function update(Request $request, Room $room)
    {
        $data = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:100'],
            'room_type_id' => ['sometimes', 'required', 'uuid', Rule::exists('room_types', 'id')],
            'hourly_rate' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:100000000'],
            'status' => ['sometimes', Rule::in([Room::STATUS_AVAILABLE, Room::STATUS_OCCUPIED, Room::STATUS_MAINTENANCE])],
        ]);

        $hasActiveSession = $room->hasActiveSession();

        if (array_key_exists('status', $data)) {
            if ($hasActiveSession && $data['status'] !== Room::STATUS_OCCUPIED) {
                throw ApiException::conflict('Ruangan sedang memiliki sesi aktif.');
            }

            if (! $hasActiveSession && $data['status'] === Room::STATUS_OCCUPIED) {
                throw ApiException::operationRejected(['status' => ['Status occupied hanya dapat ditetapkan melalui sesi aktif.']], 'Status occupied tidak dapat ditetapkan manual.');
            }

            if ($data['status'] === Room::STATUS_MAINTENANCE && $hasActiveSession) {
                throw ApiException::conflict('Ruangan tidak dapat dijadikan maintenance saat ada sesi aktif.');
            }
        }

        if (array_key_exists('hourly_rate', $data) && $data['hourly_rate'] === null) {
            unset($data['hourly_rate']);
        }

        $room->update($data);

        $this->audit->log('room.updated', ['room_id' => $room->id], $request->user());

        $room = $room->fresh(['roomType', 'devices', 'activeSession']);

        Realtime::roomState($room, 'room.updated');
        Realtime::siteMonitoring($room, 'room.updated');

        return response()->json(Presented::room($room));
    }

    public function destroy(Request $request, Room $room)
    {
        if ($room->hasActiveSession()) {
            throw ApiException::conflict('Ruangan dengan sesi aktif tidak dapat dihapus.');
        }

        if ($room->sessions()->exists() || $room->transactions()->exists()) {
            throw ApiException::conflict('Ruangan memiliki riwayat sesi atau transaksi.');
        }

        $id = $room->id;
        $room->load('devices');

        $room->delete();

        $this->audit->log('room.deleted', ['room_id' => $id], $request->user());

        Realtime::siteMonitoring(null, 'room.deleted');

        return response()->json(['deleted' => true, 'id' => $id]);
    }

    public function toggleLock(Request $request, Room $room)
    {
        $room->update(['is_tablet_locked' => ! $room->is_tablet_locked]);

        $this->audit->log('room.tablet_lock_toggled', [
            'room_id' => $room->id,
            'is_tablet_locked' => $room->is_tablet_locked,
        ], $request->user());

        $room = $room->fresh(['roomType', 'devices', 'activeSession']);

        Realtime::roomState($room, $room->is_tablet_locked ? 'tablet.locked' : 'tablet.unlocked');

        return response()->json(Presented::room($room));
    }
}
