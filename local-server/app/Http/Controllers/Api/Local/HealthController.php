<?php

namespace App\Http\Controllers\Api\Local;

use App\Http\Controllers\Controller;
use App\Services\LicenseService;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Throwable;

class HealthController extends Controller
{
    public function __construct(protected LicenseService $license) {}

    public function show()
    {
        $database = true;
        $cache = true;
        $error = null;

        try {
            DB::connection()->getPdo();
            DB::select('select 1');
        } catch (Throwable $e) {
            $database = false;
            $error = 'Database tidak dapat diakses.';
        }

        try {
            Cache::put('local_health_probe', '1', 5);

            if (Cache::get('local_health_probe') !== '1') {
                $cache = false;
                $error ??= 'Cache tidak dapat ditulis.';
            }
        } catch (Throwable $e) {
            $cache = false;
            $error ??= 'Cache tidak dapat diakses.';
        }

        $license = $this->license->info();
        $healthy = $database && $cache;

        return response()->json([
            'service' => 'local-server',
            'status' => $healthy ? 'ok' : 'degraded',
            'database' => $database,
            'cache' => $cache,
            'license_status' => $license['status'],
            'license_can_start_session' => $license['can_start_session'],
            'version' => (string) config('app.version', '1.0.0'),
            'error' => $healthy ? null : ($error ?? 'Health check gagal.'),
        ], $healthy ? 200 : 503);
    }
}
