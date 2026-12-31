<?php

namespace App\Http\Controllers\Api\Local;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\Presented;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;

class AuthController extends Controller
{
    public function __construct(protected AuditLogger $audit) {}

    public function login(Request $request)
    {
        $credentials = $request->validate([
            'email' => ['required', 'email'],
            'password' => ['required', 'string'],
        ]);

        $user = User::query()->where('email', strtolower(trim($credentials['email'])))->first();

        if (! $user || ! Hash::check($credentials['password'], $user->password)) {
            throw ApiException::validation(['email' => ['Email atau kata sandi salah.']]);
        }

        if (! $user->is_active) {
            throw ApiException::accountDisabled();
        }

        if ($user->isCashier() && ! $user->activeShift()) {
            throw ApiException::shiftNotOpen();
        }

        $token = $user->createToken('local-portal')->plainTextToken;

        $this->audit->log('auth.login', ['email' => $user->email], $user);

        return response()->json([
            'token' => $token,
            'user' => Presented::user($user),
        ]);
    }

    public function me(Request $request)
    {
        $user = $request->user();

        return response()->json([
            'user' => Presented::user($user),
            'license' => app(\App\Services\LicenseService::class)->info(),
        ]);
    }

    public function logout(Request $request)
    {
        $user = $request->user();
        $token = $user?->currentAccessToken();

        if ($token && method_exists($token, 'delete')) {
            $token->delete();
        } else {
            $user?->tokens()->delete();
        }

        if ($user) {
            $this->audit->log('auth.logout', [], $user);
        }

        return response()->json(['message' => 'Berhasil keluar.']);
    }
}
