<?php

namespace App\Models;

use App\Models\Concerns\ResolvesUuidRouteBinding;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasApiTokens, HasFactory, HasUuids, Notifiable;
    use ResolvesUuidRouteBinding;

    public const ROLE_OWNER = 'owner';

    public const ROLE_CASHIER = 'cashier';

    protected $fillable = [
        'name',
        'email',
        'password',
        'role',
        'is_active',
    ];

    protected $hidden = [
        'password',
        'remember_token',
    ];

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'is_active' => 'boolean',
        ];
    }

    public function isOwner(): bool
    {
        return $this->role === self::ROLE_OWNER;
    }

    public function isCashier(): bool
    {
        return $this->role === self::ROLE_CASHIER;
    }

    public function sessions(): HasMany
    {
        return $this->hasMany(KaraokeSession::class, 'cashier_id');
    }

    public function transactions(): HasMany
    {
        return $this->hasMany(Transaction::class, 'cashier_id');
    }

    public function shifts(): HasMany
    {
        return $this->hasMany(CashierShift::class, 'user_id');
    }

    public function activeShift(): ?CashierShift
    {
        return $this->shifts()
            ->where('status', CashierShift::STATUS_OPEN)
            ->orderByDesc('opened_at')
            ->first();
    }
}
