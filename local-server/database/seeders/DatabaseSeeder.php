<?php

namespace Database\Seeders;

use App\Models\Room;
use App\Models\RoomType;
use App\Models\SiteBranding;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        User::query()->firstOrCreate(
            ['email' => 'owner@karaoke.local'],
            [
                'name' => 'Owner Karaoke',
                'password' => Hash::make('password'),
                'role' => User::ROLE_OWNER,
                'is_active' => true,
                'email_verified_at' => now(),
            ],
        );

        User::query()->firstOrCreate(
            ['email' => 'kasir@karaoke.local'],
            [
                'name' => 'Kasir Karaoke',
                'password' => Hash::make('password'),
                'role' => User::ROLE_CASHIER,
                'is_active' => true,
                'email_verified_at' => now(),
            ],
        );

        $reguler = RoomType::query()->firstOrCreate(
            ['name' => 'Reguler'],
            ['hourly_rate' => 50000, 'description' => 'Ruangan karaoke standar'],
        );

        $vip = RoomType::query()->firstOrCreate(
            ['name' => 'VIP'],
            ['hourly_rate' => 100000, 'description' => 'Ruangan karaoke premium'],
        );

        $rooms = [
            ['name' => 'Room 1', 'room_type_id' => $reguler->id, 'hourly_rate' => $reguler->hourly_rate],
            ['name' => 'Room 2', 'room_type_id' => $reguler->id, 'hourly_rate' => $reguler->hourly_rate],
            ['name' => 'Room 3', 'room_type_id' => $vip->id, 'hourly_rate' => $vip->hourly_rate],
        ];

        foreach ($rooms as $room) {
            Room::query()->firstOrCreate(
                ['name' => $room['name']],
                [
                    'room_type_id' => $room['room_type_id'],
                    'hourly_rate' => $room['hourly_rate'],
                    'status' => Room::STATUS_AVAILABLE,
                    'is_tablet_locked' => false,
                ],
            );
        }

        SiteBranding::query()->firstOrCreate(
            ['site_name' => 'Karaoke Harmoni'],
            [
                'logo_url' => null,
                'logo_type' => 'image',
                'primary_color' => '#7C3AED',
                'theme' => null,
            ],
        );
    }
}
