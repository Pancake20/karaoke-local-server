<?php

namespace Tests\Feature;

use App\Models\Device;
use Tests\TestCase;

class PairingAndDevicesTest extends TestCase
{
    public function test_pairing_code_default_ttl_expires_previous_code_and_is_single_use(): void
    {
        $owner = $this->makeOwner();
        $room = $this->makeRoom();
        $headers = $this->apiHeaders($owner);

        $first = $this->withHeaders($headers)->postJson("/api/local/rooms/{$room->id}/pairing-code");
        $first->assertCreated();
        $first->assertJsonStructure(['pairing_code', 'room_id', 'room_name', 'expires_at', 'expires_in', 'tablet_url']);
        $first->assertJsonMissingPath('data');
        $code1 = $first->json('pairing_code');
        $this->assertMatchesRegularExpression('/^\d{6}$/', $code1);
        $first->assertJsonPath('expires_in', 600);
        $first->assertJsonPath('room_id', $room->id);
        $first->assertJsonPath('room_name', $room->name);
        $first->assertJsonPath('tablet_url', 'https://local.test/pair?code='.$code1);
        $this->assertStringEndsWith('+07:00', $first->json('expires_at'));

        $second = $this->withHeaders($headers)->postJson("/api/local/rooms/{$room->id}/pairing-code");
        $second->assertCreated();
        $code2 = $second->json('pairing_code');
        $this->assertNotSame($code1, $code2);

        $stale = $this->postJson('/api/local/devices/pair', [
            'pairing_code' => $code1,
            'device_type' => 'tablet',
        ]);
        $this->assertErrorEnvelope($stale, 422, 'validation_error');
        $stale->assertJsonStructure(['errors' => ['pairing_code']]);

        $pair = $this->postJson('/api/local/devices/pair', [
            'pairing_code' => $code2,
            'device_type' => 'tablet',
        ]);
        $pair->assertOk();
        $pair->assertJsonStructure(['device_token', 'device_type', 'room_id', 'room_name', 'site_name']);
        $pair->assertJsonMissingPath('data');
        $pair->assertJsonPath('device_type', 'tablet');
        $pair->assertJsonPath('room_id', $room->id);
        $pair->assertJsonPath('room_name', $room->name);
        $this->assertStringStartsWith('dev_', $pair->json('device_token'));

        $device = Device::query()
            ->where('room_id', $room->id)
            ->where('device_type', 'tablet')
            ->firstOrFail();
        $this->assertSame(hash('sha256', $pair->json('device_token')), $device->device_token_hash);
        $this->assertNotSame($pair->json('device_token'), $device->device_token_hash);

        $reused = $this->postJson('/api/local/devices/pair', [
            'pairing_code' => $code2,
            'device_type' => 'tablet',
        ]);
        $this->assertErrorEnvelope($reused, 422, 'validation_error');
    }

    public function test_pairing_code_expires_after_ttl_and_validates_device_type(): void
    {
        $owner = $this->makeOwner();
        $room = $this->makeRoom();
        $headers = $this->apiHeaders($owner);

        $code = $this->withHeaders($headers)
            ->postJson("/api/local/rooms/{$room->id}/pairing-code")
            ->json('pairing_code');

        $badType = $this->postJson('/api/local/devices/pair', [
            'pairing_code' => $code,
            'device_type' => 'tv',
        ]);
        $this->assertErrorEnvelope($badType, 422, 'validation_error');
        $badType->assertJsonStructure(['errors' => ['device_type']]);

        $badFormat = $this->postJson('/api/local/devices/pair', [
            'pairing_code' => '12345',
            'device_type' => 'tablet',
        ]);
        $this->assertErrorEnvelope($badFormat, 422, 'validation_error');
        $badFormat->assertJsonStructure(['errors' => ['pairing_code']]);

        $this->travel(11)->minutes();

        $expired = $this->postJson('/api/local/devices/pair', [
            'pairing_code' => $code,
            'device_type' => 'tablet',
        ]);
        $this->assertErrorEnvelope($expired, 422, 'validation_error');
        $expired->assertJsonStructure(['errors' => ['pairing_code']]);
    }

    public function test_repairing_rotates_device_token_and_invalidates_old_one(): void
    {
        $owner = $this->makeOwner();
        $room = $this->makeRoom();
        $headers = $this->apiHeaders($owner);

        $code1 = $this->withHeaders($headers)
            ->postJson("/api/local/rooms/{$room->id}/pairing-code")
            ->json('pairing_code');
        $token1 = $this->postJson('/api/local/devices/pair', [
            'pairing_code' => $code1,
            'device_type' => 'room_client',
        ])->assertOk()->json('device_token');

        $this->withHeaders($this->deviceHeaders($token1))
            ->getJson('/api/local/room/state')
            ->assertOk();

        $code2 = $this->withHeaders($headers)
            ->postJson("/api/local/rooms/{$room->id}/pairing-code")
            ->json('pairing_code');
        $token2 = $this->postJson('/api/local/devices/pair', [
            'pairing_code' => $code2,
            'device_type' => 'room_client',
        ])->assertOk()->json('device_token');

        $this->assertNotSame($token1, $token2);
        $this->assertSame(1, Device::query()->where('room_id', $room->id)->count());

        $old = $this->withHeaders($this->deviceHeaders($token1))->getJson('/api/local/room/state');
        $this->assertErrorEnvelope($old, 401, 'unauthenticated');

        $this->withHeaders($this->deviceHeaders($token2))
            ->getJson('/api/local/room/state')
            ->assertOk();
    }

    public function test_devices_index_returns_contract_shape_and_online_flags(): void
    {
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();
        $roomA = $this->makeRoom(['name' => 'Alpha']);
        $roomB = $this->makeRoom(['name' => 'Beta']);
        $this->makeDeviceToken($roomA, Device::TYPE_ROOM_CLIENT);

        $response = $this->withHeaders($this->apiHeaders($owner))->getJson('/api/local/devices');
        $response->assertOk();
        $response->assertJsonMissingPath('data');
        $response->assertJsonCount(2);

        $rows = $response->json();
        $this->assertSame(
            ['room_id', 'room_name', 'room_client_online', 'tablet_online', 'room_client_last_seen_at', 'tablet_last_seen_at'],
            array_keys($rows[0]),
        );
        $this->assertSame($roomA->id, $rows[0]['room_id']);
        $this->assertSame('Alpha', $rows[0]['room_name']);
        $this->assertTrue($rows[0]['room_client_online']);
        $this->assertFalse($rows[0]['tablet_online']);
        $this->assertStringEndsWith('+07:00', $rows[0]['room_client_last_seen_at']);
        $this->assertNull($rows[0]['tablet_last_seen_at']);

        $this->assertSame($roomB->id, $rows[1]['room_id']);
        $this->assertFalse($rows[1]['room_client_online']);
        $this->assertFalse($rows[1]['tablet_online']);
        $this->assertNull($rows[1]['room_client_last_seen_at']);
        $this->assertNull($rows[1]['tablet_last_seen_at']);

        $this->withHeaders($this->apiHeaders($cashier))
            ->getJson('/api/local/devices')
            ->assertOk();
    }

    public function test_unpairing_removes_device_and_revokes_token_owner_only(): void
    {
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();
        $roomA = $this->makeRoom();
        $roomB = $this->makeRoom();
        $tokenA = $this->makeDeviceToken($roomA, Device::TYPE_TABLET);
        $this->makeDeviceToken($roomB, Device::TYPE_ROOM_CLIENT);

        $this->withHeaders($this->deviceHeaders($tokenA))
            ->getJson('/api/local/room/state')
            ->assertOk();

        $forbidden = $this->withHeaders($this->apiHeaders($cashier))
            ->deleteJson("/api/local/rooms/{$roomA->id}/devices/tablet");
        $this->assertErrorEnvelope($forbidden, 403, 'forbidden');

        $deleted = $this->withHeaders($this->apiHeaders($owner))
            ->deleteJson("/api/local/rooms/{$roomA->id}/devices/tablet");
        $deleted->assertOk();
        $deleted->assertJsonPath('deleted', true);
        $deleted->assertJsonPath('room_id', $roomA->id);
        $deleted->assertJsonPath('device_type', 'tablet');

        $this->app['auth']->forgetGuards();
        $revoked = $this->withHeaders($this->deviceHeaders($tokenA))->getJson('/api/local/room/state');
        $this->assertErrorEnvelope($revoked, 401, 'unauthenticated');

        $again = $this->withHeaders($this->apiHeaders($owner))
            ->deleteJson("/api/local/rooms/{$roomA->id}/devices/tablet");
        $this->assertErrorEnvelope($again, 404, 'not_found');

        $unknownType = $this->withHeaders($this->apiHeaders($owner))
            ->deleteJson("/api/local/rooms/{$roomB->id}/devices/tv");
        $this->assertErrorEnvelope($unknownType, 404, 'not_found');
    }

    public function test_cashier_can_generate_pairing_code_but_guest_cannot(): void
    {
        $cashier = $this->makeCashier();
        $room = $this->makeRoom();

        $this->withHeaders($this->apiHeaders($cashier))
            ->postJson("/api/local/rooms/{$room->id}/pairing-code")
            ->assertCreated();

        $guest = $this->postJson("/api/local/rooms/{$room->id}/pairing-code");
        $this->assertErrorEnvelope($guest, 401, 'unauthenticated');
    }
}
