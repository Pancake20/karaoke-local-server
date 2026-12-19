<?php

namespace App\Http\Controllers\Api\Local;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\Presented;
use App\Support\ListResponder;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class UserController extends Controller
{
    public function __construct(protected AuditLogger $audit) {}

    public function index(Request $request)
    {
        $query = User::query()->orderBy('name');

        return ListResponder::respond($request, $query, fn (User $user) => Presented::user($user));
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:100'],
            'email' => ['required', 'email', 'max:150', Rule::unique('users', 'email')],
            'password' => ['required', 'string', 'min:8', 'max:100'],
            'role' => ['required', Rule::in([User::ROLE_OWNER, User::ROLE_CASHIER])],
            'is_active' => ['nullable', 'boolean'],
        ]);

        $user = User::create([
            'name' => $data['name'],
            'email' => strtolower(trim($data['email'])),
            'password' => $data['password'],
            'role' => $data['role'],
            'is_active' => (bool) ($data['is_active'] ?? true),
        ]);

        $this->audit->log('user.created', [
            'user_id' => $user->id,
            'email' => $user->email,
            'role' => $user->role,
        ], $request->user());

        return response()->json(Presented::user($user->fresh()), 201);
    }

    public function show(User $user)
    {
        return response()->json(Presented::user($user));
    }

    public function update(Request $request, User $user)
    {
        $data = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:100'],
            'email' => ['sometimes', 'required', 'email', 'max:150', Rule::unique('users', 'email')->ignore($user->id)],
            'password' => ['sometimes', 'nullable', 'string', 'min:8', 'max:100'],
            'role' => ['sometimes', 'required', Rule::in([User::ROLE_OWNER, User::ROLE_CASHIER])],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $newRole = $data['role'] ?? $user->role;
        $newActive = array_key_exists('is_active', $data) ? (bool) $data['is_active'] : (bool) $user->is_active;

        $wasActiveOwner = $user->role === User::ROLE_OWNER && $user->is_active;

        if ($wasActiveOwner && ($newRole !== User::ROLE_OWNER || ! $newActive)) {
            $otherActiveOwners = User::query()
                ->where('role', User::ROLE_OWNER)
                ->where('is_active', true)
                ->where('id', '!=', $user->id)
                ->count();

            if ($otherActiveOwners === 0) {
                throw ApiException::lastOwner();
            }
        }

        if (array_key_exists('password', $data) && $data['password'] === null) {
            unset($data['password']);
        }

        if (isset($data['email'])) {
            $data['email'] = strtolower(trim($data['email']));
        }

        $user->update($data);

        if (! $user->is_active) {
            $user->tokens()->delete();
        }

        $this->audit->log('user.updated', ['user_id' => $user->id], $request->user());

        return response()->json(Presented::user($user->fresh()));
    }

    public function destroy(Request $request, User $user)
    {
        if ($request->user()?->id === $user->id) {
            throw ApiException::cannotDeleteSelf();
        }

        if ($user->role === User::ROLE_OWNER && $user->is_active) {
            $otherActiveOwners = User::query()
                ->where('role', User::ROLE_OWNER)
                ->where('is_active', true)
                ->where('id', '!=', $user->id)
                ->count();

            if ($otherActiveOwners === 0) {
                throw ApiException::lastOwner();
            }
        }

        if ($user->sessions()->exists() || $user->transactions()->exists()) {
            throw ApiException::conflict('Pengguna memiliki riwayat sesi atau transaksi.');
        }

        $id = $user->id;
        $user->tokens()->delete();
        $user->delete();

        $this->audit->log('user.deleted', ['user_id' => $id], $request->user());

        return response()->json(['deleted' => true, 'id' => $id]);
    }
}
