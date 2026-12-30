<?php

namespace Tests\Feature;

use App\Events\FnbOrderChanged;
use App\Events\RoomStateChanged;
use App\Models\Device;
use App\Models\FnbItem;
use App\Models\FnbOrder;
use App\Models\Transaction;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\RateLimiter;
use Tests\TestCase;

class FnbMenuAndOrdersTest extends TestCase
{
    private function tinyPngUpload(string $name = 'drink.png'): UploadedFile
    {
        $png = base64_decode(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
            true,
        );

        return UploadedFile::fake()->createWithContent($name, (string) $png);
    }

    public function test_owner_can_crud_fnb_items_with_fixed_categories_and_images_while_cashier_is_forbidden(): void
    {
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();
        $ownerHeaders = $this->apiHeaders($owner);
        $cashierHeaders = $this->apiHeaders($cashier);

        // Custom category CRUD routes are removed
        $this->withHeaders($ownerHeaders)->getJson('/api/local/fnb/categories')->assertNotFound();
        $this->withHeaders($ownerHeaders)->postJson('/api/local/fnb/categories', [
            'name' => 'Bir',
            'group_type' => 'drink',
        ])->assertNotFound();

        // Cashier cannot mutate items
        $cashierCreateItem = $this->withHeaders($cashierHeaders)->postJson('/api/local/fnb/items', [
            'category' => 'drink',
            'name' => 'Air Mineral',
            'price' => 15000,
            'stock_mode' => 'tracked',
            'stock_quantity' => 10,
        ]);
        $this->assertErrorEnvelope($cashierCreateItem, 403, 'forbidden');

        // Invalid category is rejected with 422
        $invalidCategory = $this->withHeaders($ownerHeaders)->postJson('/api/local/fnb/items', [
            'category' => 'dessert',
            'name' => 'Puding',
            'price' => 20000,
            'stock_mode' => 'untracked',
        ]);
        $this->assertErrorEnvelope($invalidCategory, 422, 'validation_error');

        // Owner creates tracked drink item & untracked food item directly without category_id
        $bottle = $this->withHeaders($ownerHeaders)->postJson('/api/local/fnb/items', [
            'category' => 'drink',
            'name' => 'Red Label 750ml',
            'description' => 'Blended Scotch Whisky',
            'price' => 650000,
            'stock_mode' => 'tracked',
            'stock_quantity' => 5,
        ])->assertCreated();
        $bottle->assertJsonPath('category', 'drink');
        $bottle->assertJsonPath('category_label', 'Minuman');
        $bottle->assertJsonPath('group_type', 'drink');
        $bottle->assertJsonPath('stock_mode', 'tracked');
        $bottle->assertJsonPath('stock_quantity', 5);
        $bottle->assertJsonPath('can_order', true);
        $bottleId = $bottle->json('id');

        $snack = $this->withHeaders($ownerHeaders)->postJson('/api/local/fnb/items', [
            'category' => 'food',
            'name' => 'French Fries',
            'price' => 35000,
            'stock_mode' => 'untracked',
            'is_available' => true,
        ])->assertCreated();
        $snack->assertJsonPath('category', 'food');
        $snack->assertJsonPath('category_label', 'Makanan');
        $snack->assertJsonPath('group_type', 'food');
        $snack->assertJsonPath('stock_mode', 'untracked');
        $snack->assertJsonPath('can_order', true);
        $snackId = $snack->json('id');

        // Filter by category (food / drink)
        $this->withHeaders($ownerHeaders)->getJson('/api/local/fnb/items?category=food')->assertOk()->assertJsonCount(1);
        $this->withHeaders($ownerHeaders)->getJson('/api/local/fnb/items?category=drink')->assertOk()->assertJsonCount(1);

        // Cashier can read items, but cannot edit/delete/upload
        $this->withHeaders($cashierHeaders)->getJson('/api/local/fnb/items')->assertOk()->assertJsonCount(2);
        $this->assertErrorEnvelope(
            $this->withHeaders($cashierHeaders)->patchJson("/api/local/fnb/items/{$bottleId}", ['stock_quantity' => 99]),
            403,
            'forbidden',
        );
        $this->assertErrorEnvelope(
            $this->withHeaders($cashierHeaders)->deleteJson("/api/local/fnb/items/{$snackId}"),
            403,
            'forbidden',
        );

        // Owner uploads and deletes item photo
        $upload = $this->withHeaders($ownerHeaders)->post("/api/local/fnb/items/{$bottleId}/image", [
            'image' => $this->tinyPngUpload(),
        ]);
        $upload->assertOk();
        $imageUrl = (string) $upload->json('image_url');
        $this->assertStringContainsString("/api/local/fnb/items/{$bottleId}/image?v=", $imageUrl);

        $served = $this->get("/api/local/fnb/items/{$bottleId}/image");
        $served->assertOk();
        $served->assertHeader('Content-Type', 'image/png');

        $this->withHeaders($ownerHeaders)->deleteJson("/api/local/fnb/items/{$bottleId}/image")
            ->assertOk()
            ->assertJsonPath('image_url', '');
        $this->get("/api/local/fnb/items/{$bottleId}/image")->assertNotFound();

        // Owner can update category directly and delete an unused item
        $this->withHeaders($ownerHeaders)->patchJson("/api/local/fnb/items/{$snackId}", ['category' => 'drink'])
            ->assertOk()
            ->assertJsonPath('category', 'drink')
            ->assertJsonPath('category_label', 'Minuman');
        $this->withHeaders($ownerHeaders)->deleteJson("/api/local/fnb/items/{$snackId}")->assertNoContent();
    }

    public function test_tablet_fnb_order_atomic_stock_oversell_prevention_cooldown_and_reject_restore(): void
    {
        Event::fake([FnbOrderChanged::class, RoomStateChanged::class]);
        $this->installLicense();

        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();
        $ownerHeaders = $this->apiHeaders($owner);
        $cashierHeaders = $this->apiHeaders($cashier);

        $room1 = $this->makeRoom(['name' => 'VIP 1', 'hourly_rate' => 150000]);
        $room2 = $this->makeRoom(['name' => 'VIP 2', 'hourly_rate' => 150000]);
        $tablet1Token = $this->makeDeviceToken($room1, Device::TYPE_TABLET);
        $tablet2Token = $this->makeDeviceToken($room2, Device::TYPE_TABLET);
        $roomClient1Token = $this->makeDeviceToken($room1, Device::TYPE_ROOM_CLIENT);
        $tablet1Device = Device::query()->where('room_id', $room1->id)->where('device_type', Device::TYPE_TABLET)->firstOrFail();

        $beerId = $this->withHeaders($ownerHeaders)->postJson('/api/local/fnb/items', [
            'category' => 'drink',
            'name' => 'Bintang Pitcher',
            'price' => 120000,
            'stock_mode' => 'tracked',
            'stock_quantity' => 1,
        ])->assertCreated()->json('id');

        $unavailableId = $this->withHeaders($ownerHeaders)->postJson('/api/local/fnb/items', [
            'category' => 'drink',
            'name' => 'Mojito',
            'price' => 80000,
            'stock_mode' => 'untracked',
            'is_available' => false,
        ])->assertCreated()->json('id');

        // Without active session, tablet cannot order
        $noSession = $this->withHeaders($this->deviceHeaders($tablet1Token))
            ->postJson('/api/local/room/fnb/orders', [
                'items' => [['fnb_item_id' => $beerId, 'quantity' => 1]],
            ]);
        $this->assertErrorEnvelope($noSession, 422, 'operation_rejected');

        // Start sessions on both rooms
        $session1Id = $this->withHeaders($cashierHeaders)->postJson('/api/local/sessions/start', [
            'room_id' => $room1->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ])->assertCreated()->json('session.id');

        $this->withHeaders($cashierHeaders)->postJson('/api/local/sessions/start', [
            'room_id' => $room2->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ])->assertCreated();

        // room_client cannot order F&B
        $rcForbidden = $this->withHeaders($this->deviceHeaders($roomClient1Token))
            ->postJson('/api/local/room/fnb/orders', [
                'items' => [['fnb_item_id' => $beerId, 'quantity' => 1]],
            ]);
        $this->assertErrorEnvelope($rcForbidden, 403, 'forbidden');

        // Unavailable item cannot be ordered
        $unavail = $this->withHeaders($this->deviceHeaders($tablet1Token))
            ->postJson('/api/local/room/fnb/orders', [
                'items' => [['fnb_item_id' => $unavailableId, 'quantity' => 1]],
            ]);
        $this->assertErrorEnvelope($unavail, 422, 'operation_rejected');

        // Room 1 orders the LAST 1 Bintang Pitcher -> succeeds, stock becomes 0
        $order1 = $this->withHeaders($this->deviceHeaders($tablet1Token))
            ->postJson('/api/local/room/fnb/orders', [
                'items' => [['fnb_item_id' => $beerId, 'quantity' => 1]],
                'note' => 'Pakai gelas dingin',
            ]);
        $order1->assertCreated();
        $order1->assertJsonPath('status', 'pending');
        $order1->assertJsonPath('subtotal_amount', 120000);
        $order1->assertJsonPath('note', 'Pakai gelas dingin');
        $order1Id = $order1->json('id');

        $this->assertSame(0, FnbItem::query()->findOrFail($beerId)->stock_quantity);
        Event::assertDispatched(FnbOrderChanged::class);

        // Room 2 tries to order the same item simultaneously -> rejected (no oversell, stock stays 0)
        $order2Oversell = $this->withHeaders($this->deviceHeaders($tablet2Token))
            ->postJson('/api/local/room/fnb/orders', [
                'items' => [['fnb_item_id' => $beerId, 'quantity' => 1]],
            ]);
        $this->assertErrorEnvelope($order2Oversell, 422, 'operation_rejected');
        $this->assertSame(0, FnbItem::query()->findOrFail($beerId)->stock_quantity);

        // Cooldown prevents Room 1 spamming immediately (429 + Retry-After)
        $spam = $this->withHeaders($this->deviceHeaders($tablet1Token))
            ->postJson('/api/local/room/fnb/orders', [
                'items' => [['fnb_item_id' => $beerId, 'quantity' => 1]],
            ]);
        $this->assertErrorEnvelope($spam, 429, 'too_many_requests');
        $spam->assertHeader('Retry-After');

        // Cashier rejects Order 1 with reason -> stock restored atomically to 1
        $missingReason = $this->withHeaders($cashierHeaders)
            ->postJson("/api/local/fnb/orders/{$order1Id}/reject", []);
        $this->assertErrorEnvelope($missingReason, 422, 'validation_error');

        $reject = $this->withHeaders($cashierHeaders)
            ->postJson("/api/local/fnb/orders/{$order1Id}/reject", [
                'reason' => 'Stok pitcher sedang habis',
            ]);
        $reject->assertOk();
        $reject->assertJsonPath('status', 'rejected');
        $reject->assertJsonPath('rejection_reason', 'Stok pitcher sedang habis');
        $this->assertSame(1, FnbItem::query()->findOrFail($beerId)->stock_quantity);

        // Second reject fails with 409 and does NOT double-restore stock
        $doubleReject = $this->withHeaders($cashierHeaders)
            ->postJson("/api/local/fnb/orders/{$order1Id}/reject", [
                'reason' => 'Ulangi tolak',
            ]);
        $this->assertErrorEnvelope($doubleReject, 409, 'operation_rejected');
        $this->assertSame(1, FnbItem::query()->findOrFail($beerId)->stock_quantity);

        // Clear cooldown, Room 1 orders again, Cashier processes -> delivers -> checkout open bill!
        RateLimiter::clear('fnb-order:'.$tablet1Device->id);

        $order3 = $this->withHeaders($this->deviceHeaders($tablet1Token))
            ->postJson('/api/local/room/fnb/orders', [
                'items' => [['fnb_item_id' => $beerId, 'quantity' => 1]],
            ])->assertCreated();
        $order3Id = $order3->json('id');

        $this->withHeaders($cashierHeaders)
            ->postJson("/api/local/fnb/orders/{$order3Id}/process")
            ->assertOk()
            ->assertJsonPath('status', 'processing');

        $this->withHeaders($cashierHeaders)
            ->postJson("/api/local/fnb/orders/{$order3Id}/deliver")
            ->assertOk()
            ->assertJsonPath('status', 'delivered');

        // Tablet RoomState includes session_bill with room + F&B open bill (rejected order excluded from total!)
        $roomState = $this->withHeaders($this->deviceHeaders($tablet1Token))
            ->getJson('/api/local/room/state')
            ->assertOk();
        $roomState->assertJsonPath('session_bill.room_total_amount', 150000);
        $roomState->assertJsonPath('session_bill.fnb_total_amount', 120000);
        $roomState->assertJsonPath('session_bill.fnb_unpaid_amount', 120000);
        $roomState->assertJsonPath('session_bill.unpaid_total_amount', 120000);
        $roomState->assertJsonPath('session_bill.grand_total_amount', 270000);
        $roomState->assertJsonPath('active_fnb_orders_count', 0);

        // Ending prepaid session with unpaid F&B requires payment method
        $endWithoutPay = $this->withHeaders($cashierHeaders)
            ->postJson("/api/local/sessions/{$session1Id}/end", []);
        $this->assertErrorEnvelope($endWithoutPay, 422, 'validation_error');

        // Checkout settles F&B open bill cleanly
        $endWithPay = $this->withHeaders($cashierHeaders)
            ->postJson("/api/local/sessions/{$session1Id}/end", [
                'payment_method' => 'cash',
                'cash_received' => 150000,
            ]);
        $endWithPay->assertOk();
        $endWithPay->assertJsonPath('transaction.amount', 120000);
        $endWithPay->assertJsonPath('transaction.change', 30000);
        $endWithPay->assertJsonPath('session.fnb_unpaid_amount', 0);
        $this->assertTrue(FnbOrder::query()->findOrFail($order3Id)->is_settled);
        $this->assertSame(2, Transaction::query()->where('session_id', $session1Id)->count());
    }
}
