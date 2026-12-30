<?php

namespace App\Models;

use App\Models\Concerns\ResolvesUuidRouteBinding;
use Illuminate\Database\Eloquent\Relations\HasMany;

class FnbCategory extends BaseModel
{
    use ResolvesUuidRouteBinding;

    public const GROUP_DRINK = 'drink';

    public const GROUP_FOOD = 'food';

    public const GROUPS = [
        self::GROUP_DRINK,
        self::GROUP_FOOD,
    ];

    protected $fillable = [
        'name',
        'group_type',
        'sort_order',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'sort_order' => 'integer',
            'is_active' => 'boolean',
        ];
    }

    public function items(): HasMany
    {
        return $this->hasMany(FnbItem::class, 'category_id')->orderBy('sort_order')->orderBy('name');
    }
}
