<?php

namespace Tests\Feature;

use App\Models\Device;
use Tests\TestCase;

class NonUuidRouteBindingTest extends TestCase
{
    public function test_non_uuid_ids_return_not_found_instead_of_server_error(): void
    {
        // SQLite stores UUID columns as text and simply finds no match, so the Postgres 22P02
        // error is not reproduced here; this locks in the 404 envelope on both databases.
        $this->installLicense();
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);

        foreach ([
            '/api/local/rooms/not-a-uuid',
            '/api/local/room-types/not-a-uuid',
            '/api/local/sessions/not-a-uuid',
            '/api/local/transactions/not-a-uuid',
            '/api/local/users/not-a-uuid',
        ] as $uri) {
            $response = $this->withHeaders($headers)->getJson($uri);
            $this->assertErrorEnvelope($response, 404, 'not_found');
        }

        $room = $this->makeRoom();
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);

        $queueResponse = $this->withHeaders($this->deviceHeaders($token))
            ->deleteJson('/api/local/room/queue/not-a-uuid');
        $this->assertErrorEnvelope($queueResponse, 404, 'not_found');
    }
}
