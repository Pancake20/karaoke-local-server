<?php

namespace App\Models;

use App\Models\Concerns\ResolvesUuidRouteBinding;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class FnbItem extends BaseModel
{
    use ResolvesUuidRouteBinding;

    public const CATEGORY_FOOD = 'food';

    public const CATEGORY_DRINK = 'drink';

    public const CATEGORIES = [
        self::CATEGORY_FOOD,
        self::CATEGORY_DRINK,
    ];

    public const STOCK_MODE_TRACKED = 'tracked';

    public const STOCK_MODE_UNTRACKED = 'untracked';

    public const STOCK_MODES = [
        self::STOCK_MODE_TRACKED,
        self::STOCK_MODE_UNTRACKED,
    ];

    protected $fillable = [
        'category',
        'category_id',
        'name',
        'description',
        'price',
        'stock_mode',
        'stock_quantity',
        'is_available',
        'is_active',
        'image_data',
        'image_mime',
        'sort_order',
    ];

    protected function casts(): array
    {
        return [
            'price' => 'integer',
            'stock_quantity' => 'integer',
            'is_available' => 'boolean',
            'is_active' => 'boolean',
            'sort_order' => 'integer',
        ];
    }

    public function legacyCategory(): BelongsTo
    {
        return $this->belongsTo(FnbCategory::class, 'category_id');
    }

    public function orderItems(): HasMany
    {
        return $this->hasMany(FnbOrderItem::class, 'fnb_item_id');
    }

    public function isOrderable(): bool
    {
        if (! $this->is_active || ! $this->is_available) {
            return false;
        }

        if ($this->stock_mode === self::STOCK_MODE_TRACKED) {
            return (int) $this->stock_quantity > 0;
        }

        return true;
    }
}
