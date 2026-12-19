<?php

namespace App\Models;

use App\Models\Concerns\ResolvesUuidRouteBinding;
use Illuminate\Database\Eloquent\Relations\HasMany;

class RoomType extends BaseModel
{
    use ResolvesUuidRouteBinding;

    protected $fillable = ['name', 'hourly_rate', 'description'];

    protected function casts(): array
    {
        return [
            'hourly_rate' => 'integer',
        ];
    }

    public function rooms(): HasMany
    {
        return $this->hasMany(Room::class);
    }
}
