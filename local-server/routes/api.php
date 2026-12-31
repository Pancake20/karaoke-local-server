<?php

use App\Http\Controllers\Api\Local\AuditLogController;
use App\Http\Controllers\Api\Local\AuthController;
use App\Http\Controllers\Api\Local\BrandingController;
use App\Http\Controllers\Api\Local\CashierShiftController;
use App\Http\Controllers\Api\Local\DashboardController;
use App\Http\Controllers\Api\Local\DeviceController;
use App\Http\Controllers\Api\Local\ExtensionRequestController;
use App\Http\Controllers\Api\Local\FnbMenuController;
use App\Http\Controllers\Api\Local\FnbOrderController;
use App\Http\Controllers\Api\Local\HealthController;
use App\Http\Controllers\Api\Local\LicenseController;
use App\Http\Controllers\Api\Local\NotificationController;
use App\Http\Controllers\Api\Local\ReportController;
use App\Http\Controllers\Api\Local\RoomClientController;
use App\Http\Controllers\Api\Local\RoomController;
use App\Http\Controllers\Api\Local\RoomTypeController;
use App\Http\Controllers\Api\Local\SessionController;
use App\Http\Controllers\Api\Local\TransactionController;
use App\Http\Controllers\Api\Local\UserController;
use App\Http\Controllers\Api\Local\WaitressCallController;
use App\Http\Controllers\Api\Local\YouTubeController;
use Illuminate\Support\Facades\Route;

Route::prefix('local')->group(function () {
    Route::get('health', [HealthController::class, 'show']);

    Route::post('login', [AuthController::class, 'login'])->middleware('throttle:login');
    
    Route::middleware(['auth:sanctum', 'active'])->group(function () {
        Route::post('logout', [AuthController::class, 'logout']);
        Route::get('me', [AuthController::class, 'me']);
    });

    Route::post('devices/pair', [DeviceController::class, 'pair'])->middleware('throttle:pairing');
    Route::get('branding', [BrandingController::class, 'show']);
    Route::get('branding/logo', [BrandingController::class, 'logo']);
    Route::get('fnb/items/{fnbItem}/image', [FnbMenuController::class, 'image']);
    Route::middleware(['auth.device', 'throttle:device'])->get('realtime/config', [RoomClientController::class, 'realtimeConfig']);

    // Room client / tablet (device token scoped to its room)
    Route::middleware(['auth.device', 'expire.room-session', 'throttle:device'])->prefix('room')->group(function () {
        Route::get('state', [RoomClientController::class, 'state']);
        Route::get('catalog', [RoomClientController::class, 'catalog']);
        Route::post('queue', [RoomClientController::class, 'addQueue']);
        Route::delete('queue/{itemId}', [RoomClientController::class, 'removeQueue']);
        Route::post('playback', [RoomClientController::class, 'playback']);
        Route::post('playback/state', [RoomClientController::class, 'playbackState']);
        Route::get('youtube/search', [YouTubeController::class, 'search']);
        Route::get('playback/source/{videoId}', [YouTubeController::class, 'source']);
        Route::post('waitress-calls', [WaitressCallController::class, 'store']);
        Route::get('fnb/menu', [FnbOrderController::class, 'roomMenu']);
        Route::post('fnb/orders', [FnbOrderController::class, 'store']);
        Route::get('bill', [FnbOrderController::class, 'roomBill']);
        Route::post('extension-requests', [ExtensionRequestController::class, 'store']);
    });

    // Signed local MP4 stream: no device auth, short-lived relative signature.
    Route::get('room/playback/stream/{videoId}', [YouTubeController::class, 'stream'])
        ->name('room.playback.stream');

    // Portal: owner + cashier (Sanctum)
    Route::middleware(['auth:sanctum', 'active', 'throttle:portal'])->group(function () {
        Route::get('dashboard', [DashboardController::class, 'show']);
        Route::get('license', [LicenseController::class, 'show']);
        Route::post('license/refresh', [LicenseController::class, 'refresh'])->middleware('role:owner');

        Route::get('rooms', [RoomController::class, 'index']);
        Route::post('rooms', [RoomController::class, 'store'])->middleware('role:owner');
        Route::get('rooms/{room}', [RoomController::class, 'show']);
        Route::match(['put', 'patch'], 'rooms/{room}', [RoomController::class, 'update'])->middleware('role:owner');
        Route::delete('rooms/{room}', [RoomController::class, 'destroy'])->middleware('role:owner');
        Route::post('rooms/{room}/toggle-lock', [RoomController::class, 'toggleLock']);
        Route::post('rooms/{room}/pairing-code', [DeviceController::class, 'pairingCode']);

        Route::get('room-types', [RoomTypeController::class, 'index']);
        Route::post('room-types', [RoomTypeController::class, 'store'])->middleware('role:owner');
        Route::get('room-types/{roomType}', [RoomTypeController::class, 'show']);
        Route::match(['put', 'patch'], 'room-types/{roomType}', [RoomTypeController::class, 'update'])->middleware('role:owner');
        Route::delete('room-types/{roomType}', [RoomTypeController::class, 'destroy'])->middleware('role:owner');

        Route::get('devices', [DeviceController::class, 'index']);
        Route::delete('rooms/{room}/devices/{deviceType}', [DeviceController::class, 'destroy'])->middleware('role:owner');

        Route::get('sessions', [SessionController::class, 'index']);
        Route::post('sessions/start', [SessionController::class, 'start']);
        Route::post('sessions', [SessionController::class, 'start']);
        Route::get('sessions/{session}', [SessionController::class, 'show']);
        Route::get('sessions/{session}/bill', [SessionController::class, 'bill']);
        Route::post('sessions/{session}/extend', [SessionController::class, 'extend']);
        Route::post('sessions/{session}/end', [SessionController::class, 'end']);

        Route::get('transactions', [TransactionController::class, 'index']);
        Route::post('transactions', [TransactionController::class, 'store']);
        Route::get('transactions/{transaction}', [TransactionController::class, 'show']);
        Route::get('transactions/{transaction}/receipt', [TransactionController::class, 'receipt']);
        Route::get('transactions/{transaction}/print', [TransactionController::class, 'print']);

        Route::get('waitress-calls', [WaitressCallController::class, 'index']);
        Route::post('waitress-calls/{waitressCall}/resolve', [WaitressCallController::class, 'resolve']);

        Route::get('notifications/summary', [NotificationController::class, 'summary']);

        Route::get('fnb/items', [FnbMenuController::class, 'items']);
        Route::get('fnb/orders', [FnbOrderController::class, 'index']);
        Route::post('fnb/orders/{fnbOrder}/process', [FnbOrderController::class, 'process']);
        Route::post('fnb/orders/{fnbOrder}/deliver', [FnbOrderController::class, 'deliver']);
        Route::post('fnb/orders/{fnbOrder}/reject', [FnbOrderController::class, 'reject']);

        Route::get('extension-requests', [ExtensionRequestController::class, 'index']);
        Route::post('extension-requests/{extensionRequest}/approve', [ExtensionRequestController::class, 'approve']);
        Route::post('extension-requests/{extensionRequest}/reject', [ExtensionRequestController::class, 'reject']);

        Route::middleware('role:owner')->group(function () {
            Route::get('reports', [ReportController::class, 'index']);
            Route::get('audit-logs', [AuditLogController::class, 'index']);

            Route::get('shifts', [CashierShiftController::class, 'index']);
            Route::post('shifts', [CashierShiftController::class, 'store']);
            Route::get('shifts/{shift}', [CashierShiftController::class, 'show']);
            Route::post('shifts/{shift}/close', [CashierShiftController::class, 'close']);

            Route::post('fnb/items', [FnbMenuController::class, 'storeItem']);
            Route::match(['put', 'patch'], 'fnb/items/{fnbItem}', [FnbMenuController::class, 'updateItem']);
            Route::delete('fnb/items/{fnbItem}', [FnbMenuController::class, 'destroyItem']);
            Route::post('fnb/items/{fnbItem}/image', [FnbMenuController::class, 'uploadImage']);
            Route::delete('fnb/items/{fnbItem}/image', [FnbMenuController::class, 'deleteImage']);

            Route::get('users', [UserController::class, 'index']);
            Route::post('users', [UserController::class, 'store']);
            Route::get('users/{user}', [UserController::class, 'show']);
            Route::match(['put', 'patch'], 'users/{user}', [UserController::class, 'update']);
            Route::delete('users/{user}', [UserController::class, 'destroy']);

            Route::put('branding', [BrandingController::class, 'update']);
            Route::post('branding/logo', [BrandingController::class, 'uploadLogo']);
            Route::delete('branding/logo', [BrandingController::class, 'deleteLogo']);
        });
    });
});
