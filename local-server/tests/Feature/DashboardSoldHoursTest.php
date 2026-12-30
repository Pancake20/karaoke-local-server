<?php

namespace Tests\Feature;

use App\Models\Device;
use Tests\TestCase;

class DashboardSoldHoursTest extends TestCase
{
    public function test_dashboard_period_filter_and_sold_hours_aggregation(): void
    {
        $this->installLicense();
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);
        $room = $this->makeRoom(['name' => 'Room A', 'hourly_rate' => 100000]);

        // 5 days ago: 120 min paid session
        $fiveDaysAgo = now()->subDays(5)->startOfDay()->addHours(15);
        $this->travelTo($fiveDaysAgo);
        $s1 = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 120,
            'payment_method' => 'transfer',
        ])->assertCreated()->json('session.id');
        $this->withHeaders($headers)->postJson("/api/local/sessions/{$s1}/end", [])->assertOk();

        // Today: 60 min start + 30 min paid extend + 30 min FREE owner compensation
        $today = now()->addDays(5)->startOfDay()->addHours(12);
        $this->travelTo($today);
        $s2 = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ])->assertCreated()->json('session.id');

        $this->withHeaders($headers)->postJson("/api/local/sessions/{$s2}/extend", [
            'duration_minutes' => 30,
            'mode' => 'paid',
            'payment_method' => 'transfer',
        ])->assertOk();

        $this->withHeaders($headers)->postJson("/api/local/sessions/{$s2}/extend", [
            'duration_minutes' => 30,
            'mode' => 'free',
        ])->assertOk();

        // Default (today): 1 session, 90 paid minutes = 1.5 hours (free 30 min excluded!)
        $todayDash = $this->withHeaders($headers)->getJson('/api/local/dashboard')->assertOk();
        $todayDash->assertJsonPath('period.preset', 'today');
        $todayDash->assertJsonPath('stats.today_sessions', 1);
        $todayDash->assertJsonPath('stats.total_sold_minutes', 90);
        $todayDash->assertJsonPath('stats.total_sold_hours', 1.5);

        // 7d period: 2 sessions, 120 + 90 = 210 paid minutes = 3.5 hours
        $weekDash = $this->withHeaders($headers)->getJson('/api/local/dashboard?period=7d')->assertOk();
        $weekDash->assertJsonPath('period.preset', '7d');
        $weekDash->assertJsonPath('stats.period_sessions', 2);
        $weekDash->assertJsonPath('stats.total_sold_minutes', 210);
        $weekDash->assertJsonPath('stats.total_sold_hours', 3.5);

        // Custom range covering only 5 days ago: 1 session, 120 minutes = 2 hours
        $date = $fiveDaysAgo->toDateString();
        $customDash = $this->withHeaders($headers)
            ->getJson("/api/local/dashboard?period=custom&from={$date}&to={$date}")
            ->assertOk();
        $customDash->assertJsonPath('period.preset', 'custom');
        $customDash->assertJsonPath('stats.period_sessions', 1);
        $customDash->assertJsonPath('stats.total_sold_minutes', 120);
        $customDash->assertJsonPath('stats.total_sold_hours', 2);
    }

    public function test_notifications_summary_and_broadcast_channel_auth(): void
    {
        $this->installLicense();
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();
        $room = $this->makeRoom(['name' => 'Room Notif', 'hourly_rate' => 100000]);
        $tabletToken = $this->makeDeviceToken($room, Device::TYPE_TABLET);

        $itemId = $this->withHeaders($this->apiHeaders($owner))->postJson('/api/local/fnb/items', [
            'category' => 'drink',
            'name' => 'Cola',
            'price' => 25000,
            'stock_mode' => 'untracked',
        ])->assertCreated()->json('id');

        $this->withHeaders($this->apiHeaders($cashier))->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ])->assertCreated();

        $this->withHeaders($this->deviceHeaders($tabletToken))->postJson('/api/local/room/fnb/orders', [
            'items' => [['fnb_item_id' => $itemId, 'quantity' => 2]],
        ])->assertCreated();

        $this->withHeaders($this->deviceHeaders($tabletToken))->postJson('/api/local/room/extension-requests', [
            'duration_minutes' => 60,
        ])->assertCreated();

        $summary = $this->withHeaders($this->apiHeaders($cashier))
            ->getJson('/api/local/notifications/summary')
            ->assertOk();
        $summary->assertJsonCount(1, 'fnb_orders');
        $summary->assertJsonCount(1, 'extension_requests');

        // Channel auth: cashier & owner allowed on private-site.notifications; device token rejected
        config([
            'broadcasting.default' => 'reverb',
            'broadcasting.connections.reverb.key' => 'test-key',
            'broadcasting.connections.reverb.secret' => 'test-secret',
            'broadcasting.connections.reverb.app_id' => 'test-app',
        ]);
        require base_path('routes/channels.php');

        $this->withHeaders($this->apiHeaders($cashier))
            ->postJson('/broadcasting/auth', [
                'socket_id' => '1234.5678',
                'channel_name' => 'private-site.notifications',
            ])
            ->assertOk()
            ->assertJsonStructure(['auth']);

        $this->withHeaders($this->deviceHeaders($tabletToken))
            ->postJson('/broadcasting/auth', [
                'socket_id' => '1234.5678',
                'channel_name' => 'private-site.notifications',
            ])
            ->assertForbidden();
    }
}
