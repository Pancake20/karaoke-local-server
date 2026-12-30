<?php

namespace App\Http\Controllers\Api\Local;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\FnbItem;
use App\Services\AuditLogger;
use App\Services\Presented;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class FnbMenuController extends Controller
{
    public function __construct(protected AuditLogger $audit) {}

    public function items(Request $request)
    {
        $filters = $request->validate([
            'category' => ['nullable', Rule::in(FnbItem::CATEGORIES)],
            'group_type' => ['nullable', Rule::in(FnbItem::CATEGORIES)],
            'active_only' => ['nullable', 'boolean'],
        ]);

        $query = FnbItem::query()
            ->orderBy('sort_order')
            ->orderBy('name');

        $categoryFilter = $filters['category'] ?? $filters['group_type'] ?? null;
        if (! empty($categoryFilter)) {
            $query->where('category', $categoryFilter);
        }

        if ($request->boolean('active_only')) {
            $query->where('is_active', true);
        }

        return response()->json(
            $query->get()->map(fn (FnbItem $item) => Presented::fnbItem($item))->values()->all()
        );
    }

    public function storeItem(Request $request)
    {
        $data = $request->validate([
            'category' => ['required', Rule::in(FnbItem::CATEGORIES)],
            'name' => ['required', 'string', 'max:120'],
            'description' => ['nullable', 'string', 'max:500'],
            'price' => ['required', 'integer', 'min:0', 'max:100000000'],
            'stock_mode' => ['required', Rule::in(FnbItem::STOCK_MODES)],
            'stock_quantity' => ['nullable', 'integer', 'min:0', 'max:100000'],
            'is_available' => ['nullable', 'boolean'],
            'is_active' => ['nullable', 'boolean'],
            'sort_order' => ['nullable', 'integer', 'min:0', 'max:9999'],
        ]);

        $item = FnbItem::create([
            'category' => $data['category'],
            'category_id' => null,
            'name' => trim($data['name']),
            'description' => isset($data['description']) ? trim($data['description']) : null,
            'price' => (int) $data['price'],
            'stock_mode' => $data['stock_mode'],
            'stock_quantity' => $data['stock_mode'] === FnbItem::STOCK_MODE_TRACKED
                ? (int) ($data['stock_quantity'] ?? 0)
                : 0,
            'is_available' => (bool) ($data['is_available'] ?? true),
            'is_active' => (bool) ($data['is_active'] ?? true),
            'sort_order' => (int) ($data['sort_order'] ?? 0),
        ]);

        $this->audit->log('fnb.item.created', [
            'item_id' => $item->id,
            'category' => $item->category,
            'name' => $item->name,
            'price' => $item->price,
            'stock_mode' => $item->stock_mode,
            'stock_quantity' => $item->stock_quantity,
        ], $request->user());

        return response()->json(Presented::fnbItem($item), 201);
    }

    public function updateItem(Request $request, FnbItem $fnbItem)
    {
        $data = $request->validate([
            'category' => ['sometimes', 'required', Rule::in(FnbItem::CATEGORIES)],
            'name' => ['sometimes', 'required', 'string', 'max:120'],
            'description' => ['sometimes', 'nullable', 'string', 'max:500'],
            'price' => ['sometimes', 'required', 'integer', 'min:0', 'max:100000000'],
            'stock_mode' => ['sometimes', 'required', Rule::in(FnbItem::STOCK_MODES)],
            'stock_quantity' => ['sometimes', 'integer', 'min:0', 'max:100000'],
            'is_available' => ['sometimes', 'boolean'],
            'is_active' => ['sometimes', 'boolean'],
            'sort_order' => ['sometimes', 'integer', 'min:0', 'max:9999'],
        ]);

        if (isset($data['name'])) {
            $data['name'] = trim($data['name']);
        }

        if (array_key_exists('description', $data) && $data['description'] !== null) {
            $data['description'] = trim($data['description']);
        }

        $fnbItem->fill($data)->save();

        $this->audit->log('fnb.item.updated', [
            'item_id' => $fnbItem->id,
            'category' => $fnbItem->category,
            'name' => $fnbItem->name,
            'price' => $fnbItem->price,
            'stock_mode' => $fnbItem->stock_mode,
            'stock_quantity' => $fnbItem->stock_quantity,
            'is_available' => $fnbItem->is_available,
            'is_active' => $fnbItem->is_active,
        ], $request->user());

        return response()->json(Presented::fnbItem($fnbItem));
    }

    public function destroyItem(Request $request, FnbItem $fnbItem)
    {
        if ($fnbItem->orderItems()->exists()) {
            throw ApiException::operationRejected(
                ['item_id' => ['Item sudah memiliki riwayat pesanan.']],
                'Item sudah memiliki riwayat pesanan. Nonaktifkan item agar tidak muncul di tablet.'
            );
        }

        $snapshot = ['item_id' => $fnbItem->id, 'name' => $fnbItem->name];
        $fnbItem->delete();

        $this->audit->log('fnb.item.deleted', $snapshot, $request->user());

        return response()->noContent();
    }

    public function uploadImage(Request $request, FnbItem $fnbItem)
    {
        $request->validate([
            'image' => ['required', 'file', 'mimes:jpg,jpeg,png,webp', 'max:1024', 'dimensions:max_width=4000,max_height=4000'],
        ]);

        $file = $request->file('image');
        $raw = (string) file_get_contents($file->getRealPath());
        $mime = match ($file->getMimeType()) {
            'image/jpeg', 'image/jpg' => 'image/jpeg',
            'image/webp' => 'image/webp',
            default => 'image/png',
        };

        $fnbItem->fill([
            'image_data' => base64_encode($raw),
            'image_mime' => $mime,
        ])->save();

        $this->audit->log('fnb.item.image_uploaded', [
            'item_id' => $fnbItem->id,
            'image_mime' => $mime,
            'image_bytes' => strlen($raw),
        ], $request->user());

        return response()->json(Presented::fnbItem($fnbItem));
    }

    public function deleteImage(Request $request, FnbItem $fnbItem)
    {
        $fnbItem->fill([
            'image_data' => null,
            'image_mime' => null,
        ])->save();

        $this->audit->log('fnb.item.image_deleted', [
            'item_id' => $fnbItem->id,
        ], $request->user());

        return response()->json(Presented::fnbItem($fnbItem));
    }

    public function image(FnbItem $fnbItem)
    {
        $encoded = $fnbItem->image_data;

        if (! is_string($encoded) || $encoded === '') {
            abort(404);
        }

        $bytes = base64_decode($encoded, true);

        if ($bytes === false) {
            abort(404);
        }

        $mime = in_array($fnbItem->image_mime, ['image/jpeg', 'image/png', 'image/webp'], true)
            ? $fnbItem->image_mime
            : 'image/png';

        return response($bytes, 200, [
            'Content-Type' => $mime,
            'Content-Length' => (string) strlen($bytes),
            'Cache-Control' => 'public, max-age=86400',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}
