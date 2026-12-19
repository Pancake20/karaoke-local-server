<?php

namespace App\Http\Controllers\Api\Local;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\RoomType;
use App\Services\AuditLogger;
use App\Services\Presented;
use App\Support\ListResponder;
use Illuminate\Http\Request;

class RoomTypeController extends Controller
{
    public function __construct(protected AuditLogger $audit) {}

    public function index(Request $request)
    {
        $query = RoomType::query()->orderBy('name');

        return ListResponder::respond($request, $query, fn (RoomType $type) => Presented::roomType($type));
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:100'],
            'hourly_rate' => ['required', 'integer', 'min:0', 'max:100000000'],
            'description' => ['nullable', 'string', 'max:500'],
        ]);

        $type = RoomType::create([
            'name' => $data['name'],
            'hourly_rate' => (int) $data['hourly_rate'],
            'description' => $data['description'] ?? null,
        ]);

        $this->audit->log('room_type.created', ['room_type_id' => $type->id, 'name' => $type->name], $request->user());

        return response()->json(Presented::roomType($type), 201);
    }

    public function show(RoomType $roomType)
    {
        return response()->json(Presented::roomType($roomType));
    }

    public function update(Request $request, RoomType $roomType)
    {
        $data = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:100'],
            'hourly_rate' => ['sometimes', 'required', 'integer', 'min:0', 'max:100000000'],
            'description' => ['sometimes', 'nullable', 'string', 'max:500'],
        ]);

        $roomType->update($data);

        $this->audit->log('room_type.updated', ['room_type_id' => $roomType->id], $request->user());

        return response()->json(Presented::roomType($roomType->fresh()));
    }

    public function destroy(Request $request, RoomType $roomType)
    {
        if ($roomType->rooms()->exists()) {
            throw ApiException::conflict('Tipe ruangan masih digunakan oleh ruangan.');
        }

        $id = $roomType->id;
        $roomType->delete();

        $this->audit->log('room_type.deleted', ['room_type_id' => $id], $request->user());

        return response()->json(['deleted' => true, 'id' => $id]);
    }
}
