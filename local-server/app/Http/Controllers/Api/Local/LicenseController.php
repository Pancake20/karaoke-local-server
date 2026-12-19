<?php

namespace App\Http\Controllers\Api\Local;

use App\Http\Controllers\Controller;
use App\Services\LicenseService;
use Illuminate\Http\Request;

class LicenseController extends Controller
{
    public function __construct(protected LicenseService $license) {}

    public function show()
    {
        return response()->json($this->license->info());
    }

    public function refresh(Request $request)
    {
        $info = $this->license->refreshOnline();

        return response()->json($info);
    }
}
