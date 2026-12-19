<?php

namespace Tests\Feature;

use Illuminate\Support\Str;
use Tests\TestCase;

class RoomsAndRoomTypesTest extends TestCase
{
    public function test_room_type_crud_validation_rbac_and_in_use_conflict(): void
    {
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();
        $ownerHeaders = $this->apiHeaders($owner);
        $cashierHeaders = $this->apiHeaders($cashier);

        $create = $this->withHeaders($ownerHeaders)->postJson('/api/local/room-types', [
            'name' => 'VIP',
            'hourly_rate' => 150000,
            'description' => 'Ruangan VIP',
        ]);
        $create->assertCreated();
        $create->assertJsonStructure(['id', 'name', 'hourly_rate', 'description']);
        $create->assertJsonMissingPath('data');
        $create->assertJsonPath('name', 'VIP');
        $create->assertJsonPath('hourly_rate', 150000);
        $create->assertJsonPath('description', 'Ruangan VIP');
        $typeId = $create->json('id');

        $invalid = $this->withHeaders($ownerHeaders)->postJson('/api/local/room-types', ['name' => 'X']);
        $this->assertErrorEnvelope($invalid, 422, 'validation_error');
        $invalid->assertJsonStructure(['errors' => ['hourly_rate']]);

        $forbidden = $this->withHeaders($cashierHeaders)->postJson('/api/local/room-types', [
            'name' => 'Lain',
            'hourly_rate' => 50000,
        ]);
        $this->assertErrorEnvelope($forbidden, 403, 'forbidden');

        $list = $this->withHeaders($cashierHeaders)->getJson('/api/local/room-types');
        $list->assertOk();
        $list->assertJsonMissingPath('data');
        $this->assertContains($typeId, array_column($list->json(), 'id'));

        $show = $this->withHeaders($ownerHeaders)->getJson("/api/local/room-types/{$typeId}");
        $show->assertOk();
        $show->assertJsonPath('id', $typeId);

        $update = $this->withHeaders($ownerHeaders)->patchJson("/api/local/room-types/{$typeId}", [
            'hourly_rate' => 175000,
            'description' => null,
        ]);
        $update->assertOk();
        $update->assertJsonPath('hourly_rate', 175000);
        $update->assertJsonPath('description', null);

        $this->makeRoom(['room_type_id' => $typeId]);

        $inUse = $this->withHeaders($ownerHeaders)->deleteJson("/api/local/room-types/{$typeId}");
        $this->assertErrorEnvelope($inUse, 409, 'operation_rejected');

        $unused = $this->withHeaders($ownerHeaders)->postJson('/api/local/room-types', [
            'name' => 'Unused',
            'hourly_rate' => 40000,
        ]);
        $unusedId = $unused->json('id');
        $delete = $this->withHeaders($ownerHeaders)->deleteJson("/api/local/room-types/{$unusedId}");
        $delete->assertOk();
        $delete->assertJsonPath('deleted', true);
        $delete->assertJsonPath('id', $unusedId);

        $cashierDelete = $this->withHeaders($cashierHeaders)->deleteJson("/api/local/room-types/{$unusedId}");
        $this->assertErrorEnvelope($cashierDelete, 404, 'not_found');
    }

    public function test_room_crud_license_limit_toggle_lock_and_rbac(): void
    {
        $this->installLicense(['max_rooms' => 2]);
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();
        $type = $this->makeRoomType(['name' => 'Reguler', 'hourly_rate' => 75000]);
        $ownerHeaders = $this->apiHeaders($owner);
        $cashierHeaders = $this->apiHeaders($cashier);

        $create = $this->withHeaders($ownerHeaders)->postJson('/api/local/rooms', [
            'name' => 'Ruang Satu',
            'room_type_id' => $type->id,
        ]);
        $create->assertCreated();
        $create->assertJsonStructure([
            'id', 'name', 'room_type_id', 'room_type_name', 'hourly_rate', 'status',
            'is_tablet_locked', 'device_online', 'tablet_online', 'current_session_id',
        ]);
        $create->assertJsonMissingPath('data');
        $create->assertJsonPath('name', 'Ruang Satu');
        $create->assertJsonPath('room_type_name', 'Reguler');
        $create->assertJsonPath('hourly_rate', 75000);
        $create->assertJsonPath('status', 'available');
        $create->assertJsonPath('is_tablet_locked', false);
        $create->assertJsonPath('current_session_id', null);
        $roomId = $create->json('id');

        $second = $this->withHeaders($ownerHeaders)->postJson('/api/local/rooms', [
            'name' => 'Ruang Dua',
            'room_type_id' => $type->id,
            'hourly_rate' => 90000,
            'status' => 'maintenance',
        ]);
        $second->assertCreated();
        $second->assertJsonPath('hourly_rate', 90000);
        $second->assertJsonPath('status', 'maintenance');

        $limit = $this->withHeaders($ownerHeaders)->postJson('/api/local/rooms', [
            'name' => 'Ruang Tiga',
            'room_type_id' => $type->id,
        ]);
        $this->assertErrorEnvelope($limit, 422, 'room_limit_reached');

        $invalid = $this->withHeaders($ownerHeaders)->postJson('/api/local/rooms', [
            'room_type_id' => $type->id,
        ]);
        $this->assertErrorEnvelope($invalid, 422, 'validation_error');
        $invalid->assertJsonStructure(['errors' => ['name']]);

        $cashierForbidden = $this->withHeaders($cashierHeaders)->postJson('/api/local/rooms', [
            'name' => 'Ruang X',
            'room_type_id' => $type->id,
        ]);
        $this->assertErrorEnvelope($cashierForbidden, 403, 'forbidden');

        $list = $this->withHeaders($cashierHeaders)->getJson('/api/local/rooms');
        $list->assertOk();
        $list->assertJsonMissingPath('data');
        $this->assertCount(2, $list->json());

        $show = $this->withHeaders($cashierHeaders)->getJson("/api/local/rooms/{$roomId}");
        $show->assertOk();
        $show->assertJsonPath('id', $roomId);

        $patch = $this->withHeaders($ownerHeaders)->patchJson("/api/local/rooms/{$roomId}", [
            'name' => 'Ruang Satu Renamed',
        ]);
        $patch->assertOk();
        $patch->assertJsonPath('name', 'Ruang Satu Renamed');

        $maintenance = $this->withHeaders($ownerHeaders)->patchJson("/api/local/rooms/{$roomId}", [
            'status' => 'maintenance',
        ]);
        $maintenance->assertOk();
        $maintenance->assertJsonPath('status', 'maintenance');

        $available = $this->withHeaders($ownerHeaders)->patchJson("/api/local/rooms/{$roomId}", [
            'status' => 'available',
        ]);
        $available->assertOk();
        $available->assertJsonPath('status', 'available');

        $manualOccupied = $this->withHeaders($ownerHeaders)->patchJson("/api/local/rooms/{$roomId}", [
            'status' => 'occupied',
        ]);
        $this->assertErrorEnvelope($manualOccupied, 422, 'operation_rejected');
        $manualOccupied->assertJsonStructure(['errors' => ['status']]);

        $toggle = $this->withHeaders($cashierHeaders)->postJson("/api/local/rooms/{$roomId}/toggle-lock");
        $toggle->assertOk();
        $toggle->assertJsonPath('is_tablet_locked', true);
        $toggleAgain = $this->withHeaders($cashierHeaders)->postJson("/api/local/rooms/{$roomId}/toggle-lock");
        $toggleAgain->assertJsonPath('is_tablet_locked', false);

        $deleteForbidden = $this->withHeaders($cashierHeaders)->deleteJson("/api/local/rooms/{$roomId}");
        $this->assertErrorEnvelope($deleteForbidden, 403, 'forbidden');

        $delete = $this->withHeaders($ownerHeaders)->deleteJson("/api/local/rooms/{$roomId}");
        $delete->assertOk();
        $delete->assertJsonPath('deleted', true);
        $delete->assertJsonPath('id', $roomId);

        $missing = $this->withHeaders($ownerHeaders)->getJson('/api/local/rooms/'.Str::uuid());
        $this->assertErrorEnvelope($missing, 404, 'not_found');
    }

    public function test_room_with_active_session_or_history_cannot_be_deleted_or_changed_status(): void
    {
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);

        $room = $this->makeRoom(['name' => 'Alpha']);
        $session = $this->makeActiveSession($room);

        $toAvailable = $this->withHeaders($headers)
            ->patchJson("/api/local/rooms/{$room->id}", ['status' => 'available']);
        $this->assertErrorEnvelope($toAvailable, 409, 'operation_rejected');

        $toMaintenance = $this->withHeaders($headers)
            ->patchJson("/api/local/rooms/{$room->id}", ['status' => 'maintenance']);
        $this->assertErrorEnvelope($toMaintenance, 409, 'operation_rejected');

        $delete = $this->withHeaders($headers)->deleteJson("/api/local/rooms/{$room->id}");
        $this->assertErrorEnvelope($delete, 409, 'operation_rejected');

        $room2 = $this->makeRoom(['name' => 'Beta']);
        $ended = $this->makeActiveSession($room2);
        $ended->update([
            'status' => 'ended',
            'actual_end_at' => now(),
            'total_amount' => 75000,
        ]);
        $room2->update(['status' => 'available']);

        $deleteHistory = $this->withHeaders($headers)->deleteJson("/api/local/rooms/{$room2->id}");
        $this->assertErrorEnvelope($deleteHistory, 409, 'operation_rejected');

        $this->assertNotNull($session->fresh());
    }
}
