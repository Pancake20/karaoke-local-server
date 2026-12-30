<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class FnbOrderItem extends BaseModel
{
    protected $fillable = [
        'fnb_order_id',
        'fnb_item_id',
        'item_name',
        'unit_price',
        'quantity',
        'subtotal',
        'stock_mode',
    ];

    protected function casts(): array
    {
        return [
            'unit_price' => 'integer',
            'quantity' => 'integer',
            'subtotal' => 'integer',
        ];
    }

    public function order(): BelongsTo
    {
        return $this->belongsTo(FnbOrder::class, 'fnb_order_id');
    }

    public function item(): BelongsTo
    {
        return $this->belongsTo(FnbItem::class, 'fnb_item_id');
    }
}
