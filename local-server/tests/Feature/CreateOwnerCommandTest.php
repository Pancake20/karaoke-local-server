<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class CreateOwnerCommandTest extends TestCase
{
    public function test_creates_first_owner_with_valid_options(): void
    {
        $this->artisan('local:create-owner', [
            '--name' => 'Owner Baru',
            '--email' => 'Owner@Example.ID',
            '--password' => 'rahasia-123',
        ])->assertExitCode(0);

        $user = User::query()->where('email', 'owner@example.id')->firstOrFail();

        $this->assertSame('Owner Baru', $user->name);
        $this->assertSame(User::ROLE_OWNER, $user->role);
        $this->assertTrue($user->is_active);
        $this->assertTrue(Hash::check('rahasia-123', $user->password));
    }

    public function test_defaults_name_to_owner(): void
    {
        $this->artisan('local:create-owner', [
            '--email' => 'owner@example.id',
            '--password' => 'rahasia-123',
        ])->assertExitCode(0);

        $user = User::query()->where('email', 'owner@example.id')->firstOrFail();

        $this->assertSame('Owner', $user->name);
        $this->assertSame(User::ROLE_OWNER, $user->role);
    }

    public function test_updates_existing_account_password_and_keeps_name(): void
    {
        $user = $this->makeCashier(['email' => 'kasir@example.id', 'name' => 'Kasir Lama']);

        $this->artisan('local:create-owner', [
            '--email' => 'kasir@example.id',
            '--password' => 'password-baru',
        ])->assertExitCode(0);

        $user->refresh();

        $this->assertSame('Kasir Lama', $user->name);
        $this->assertSame(User::ROLE_OWNER, $user->role);
        $this->assertTrue($user->is_active);
        $this->assertTrue(Hash::check('password-baru', $user->password));
    }

    public function test_if_missing_skips_when_owner_already_exists(): void
    {
        $owner = $this->makeOwner(['email' => 'owner-lama@example.id']);

        $this->artisan('local:create-owner', [
            '--email' => 'owner-baru@example.id',
            '--password' => 'rahasia-123',
            '--if-missing' => true,
        ])->assertExitCode(0);

        $this->assertSame(1, User::query()->where('role', User::ROLE_OWNER)->count());
        $this->assertNull(User::query()->where('email', 'owner-baru@example.id')->first());
        $this->assertSame($owner->id, User::query()->where('email', 'owner-lama@example.id')->value('id'));
    }

    public function test_if_missing_creates_when_no_owner_exists(): void
    {
        $this->makeCashier();

        $this->artisan('local:create-owner', [
            '--email' => 'owner@example.id',
            '--password' => 'rahasia-123',
            '--if-missing' => true,
        ])->assertExitCode(0);

        $this->assertSame(1, User::query()->where('role', User::ROLE_OWNER)->count());
    }

    public function test_rejects_invalid_input(): void
    {
        $this->artisan('local:create-owner', [
            '--email' => 'bukan-email',
            '--password' => 'rahasia-123',
        ])->assertExitCode(1);

        $this->artisan('local:create-owner', [
            '--email' => 'owner@example.id',
            '--password' => 'pendek',
        ])->assertExitCode(1);

        $this->artisan('local:create-owner', [
            '--password' => 'rahasia-123',
        ])->assertExitCode(1);

        $this->assertSame(0, User::query()->count());
    }
}
