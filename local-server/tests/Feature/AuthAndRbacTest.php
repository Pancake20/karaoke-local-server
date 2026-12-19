<?php

namespace Tests\Feature;

use App\Models\User;
use Tests\TestCase;

class AuthAndRbacTest extends TestCase
{
    public function test_login_returns_flat_token_user_and_metadata_headers(): void
    {
        $user = $this->makeOwner(['email' => 'owner@example.test', 'name' => 'Owner Satu']);

        $response = $this->postJson('/api/local/login', [
            'email' => 'owner@example.test',
            'password' => 'password',
        ], ['X-Request-Id' => 'req-abc-123']);

        $response->assertOk();
        $response->assertHeader('X-Request-Id', 'req-abc-123');
        $response->assertHeader('X-Server-Time');
        $response->assertJsonStructure([
            'token',
            'user' => ['id', 'name', 'email', 'role', 'is_active', 'created_at'],
        ]);
        $response->assertJsonPath('user.id', $user->id);
        $response->assertJsonPath('user.role', User::ROLE_OWNER);
        $response->assertJsonPath('user.is_active', true);
        $response->assertJsonMissingPath('data');
        $this->assertStringEndsWith('+07:00', $response->json('user.created_at'));
    }

    public function test_login_generates_request_id_when_missing(): void
    {
        $this->makeOwner(['email' => 'owner2@example.test']);

        $response = $this->postJson('/api/local/login', [
            'email' => 'owner2@example.test',
            'password' => 'password',
        ]);

        $response->assertOk();
        $this->assertNotEmpty($response->headers->get('X-Request-Id'));
    }

    public function test_login_with_bad_credentials_returns_error_envelope(): void
    {
        $this->makeOwner(['email' => 'owner3@example.test']);

        $response = $this->postJson('/api/local/login', [
            'email' => 'owner3@example.test',
            'password' => 'wrong-password',
        ]);

        $this->assertErrorEnvelope($response, 422, 'validation_error');
        $response->assertJsonStructure(['errors' => ['email']]);
    }

    public function test_inactive_user_cannot_login_or_use_existing_token(): void
    {
        $user = $this->makeCashier([
            'email' => 'inactive@example.test',
            'is_active' => false,
        ]);

        $login = $this->postJson('/api/local/login', [
            'email' => 'inactive@example.test',
            'password' => 'password',
        ]);
        $this->assertErrorEnvelope($login, 403, 'account_disabled');

        $token = $this->tokenFor($user);
        $me = $this->withHeaders(['Authorization' => 'Bearer '.$token, 'Accept' => 'application/json'])
            ->getJson('/api/local/me');
        $this->assertErrorEnvelope($me, 403, 'account_disabled');
    }

    public function test_me_and_logout_revoke_token(): void
    {
        $user = $this->makeCashier(['name' => 'Kasir Logout']);
        $token = $this->tokenFor($user);
        $headers = ['Authorization' => 'Bearer '.$token, 'Accept' => 'application/json'];

        $me = $this->withHeaders($headers)->getJson('/api/local/me');
        $me->assertOk();
        $me->assertJsonPath('user.id', $user->id);
        $me->assertJsonPath('user.name', 'Kasir Logout');

        $logout = $this->withHeaders($headers)->postJson('/api/local/logout');
        $logout->assertOk();
        $logout->assertJsonPath('message', 'Berhasil keluar.');

        $this->app['auth']->forgetGuards();
        $after = $this->withHeaders($headers)->getJson('/api/local/me');
        $this->assertErrorEnvelope($after, 401, 'unauthenticated');
    }

    public function test_unauthenticated_requests_are_rejected(): void
    {
        $response = $this->getJson('/api/local/dashboard');
        $this->assertErrorEnvelope($response, 401, 'unauthenticated');
    }

    public function test_cashier_cannot_access_owner_routes(): void
    {
        $cashier = $this->makeCashier();
        $headers = $this->apiHeaders($cashier);

        $createRoom = $this->withHeaders($headers)->postJson('/api/local/rooms', [
            'name' => 'Ruang Terlarang',
            'room_type_id' => $this->makeRoomType()->id,
        ]);
        $this->assertErrorEnvelope($createRoom, 403, 'forbidden');

        $users = $this->withHeaders($headers)->getJson('/api/local/users');
        $this->assertErrorEnvelope($users, 403, 'forbidden');

        $reports = $this->withHeaders($headers)->getJson('/api/local/reports');
        $this->assertErrorEnvelope($reports, 403, 'forbidden');

        $rooms = $this->withHeaders($headers)->getJson('/api/local/rooms');
        $rooms->assertOk();
    }

    public function test_login_is_rate_limited(): void
    {
        $this->makeOwner(['email' => 'ratelimit@example.test']);

        for ($i = 0; $i < 5; $i++) {
            $response = $this->postJson('/api/local/login', [
                'email' => 'ratelimit@example.test',
                'password' => 'wrong',
            ]);
            $response->assertStatus(422);
        }

        $blocked = $this->postJson('/api/local/login', [
            'email' => 'ratelimit@example.test',
            'password' => 'wrong',
        ]);
        $this->assertErrorEnvelope($blocked, 429, 'too_many_requests');
    }
}
