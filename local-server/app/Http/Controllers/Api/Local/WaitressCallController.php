<?php

namespace App\Http\Controllers\Api\Local;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Device;
use App\Models\KaraokeSession;
use App\Models\Room;
use App\Models\WaitressCall;
use App\Services\AuditLogger;
use App\Services\Presented;
use App\Services\Realtime;
use App\Support\ListResponder;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class WaitressCallController extends Controller
{
    public function __construct(protected AuditLogger $audit) {}

    public function store(Request $request)
    {
        $device = $this->device($request);
        $room = $this->room($request);

        if ($device->device_type !== Device::TYPE_TABLET) {
            throw ApiException::forbidden('Hanya tablet ruangan yang dapat memanggil waitress.');
        }

        if ($room->is_tablet_locked) {
            throw ApiException::operationRejected(
                ['room_id' => ['Tablet ruangan sedang dikunci.']],
                'Tablet ruangan sedang dikunci oleh kasir.'
            );
        }

        $created = false;

        try {
            $call = DB::transaction(function () use ($room, $device, &$created) {
                $session = KaraokeSession::query()
                    ->where('room_id', $room->id)
                    ->where('status', KaraokeSession::STATUS_ACTIVE)
                    ->latest('started_at')
                    ->lockForUpdate()
                    ->first();

                if (! $session) {
                    throw ApiException::operationRejected([], 'Tidak ada sesi aktif di ruangan ini.');
                }

                $existing = WaitressCall::query()
                    ->where('room_id', $room->id)
                    ->where('status', WaitressCall::STATUS_PENDING)
                    ->lockForUpdate()
                    ->first();

                if ($existing) {
                    return $existing;
                }

                $created = true;

                return WaitressCall::create([
                    'room_id' => $room->id,
                    'karaoke_session_id' => $session->id,
                    'device_id' => $device->id,
                    'status' => WaitressCall::STATUS_PENDING,
                    'requested_at' => now(),
                ]);
            });
        } catch (UniqueConstraintViolationException $exception) {
            $call = WaitressCall::query()
                ->where('room_id', $room->id)
                ->where('status', WaitressCall::STATUS_PENDING)
                ->first();

            if (! $call) {
                throw $exception;
            }

            $created = false;
        }

        if ($created) {
            $this->audit->log('waitress.called', [
                'waitress_call_id' => $call->id,
                'room_id' => $room->id,
                'session_id' => $call->karaoke_session_id,
            ], $device);

            Realtime::waitressCall($call, 'called');
        }

        $call->load(['room', 'resolvedBy']);

        return response()->json(
            Presented::waitressCall($call) + ['already_pending' => ! $created],
            $created ? 201 : 200,
        );
    }

    public function index(Request $request)
    {
        $data = $request->validate([
            'status' => ['nullable', Rule::in([WaitressCall::STATUS_PENDING, WaitressCall::STATUS_RESOLVED, 'all'])],
        ]);

        $status = $data['status'] ?? WaitressCall::STATUS_PENDING;

        $query = WaitressCall::query()
            ->with(['room', 'resolvedBy'])
            ->orderByDesc('requested_at')
            ->orderByDesc('id');

        if ($status !== 'all') {
            $query->where('status', $status);
        }

        return ListResponder::respond($request, $query, fn (WaitressCall $call) => Presented::waitressCall($call));
    }

    public function resolve(Request $request, WaitressCall $waitressCall)
    {
        $user = $request->user();

        $call = DB::transaction(function () use ($waitressCall, $user) {
            $fresh = WaitressCall::query()->lockForUpdate()->find($waitressCall->id);

            if (! $fresh) {
                throw ApiException::notFound('Panggilan waitress tidak ditemukan.');
            }

            if ($fresh->status !== WaitressCall::STATUS_PENDING) {
                throw ApiException::conflict(
                    'Panggilan waitress sudah diselesaikan.',
                    ['status' => ['Panggilan waitress sudah diselesaikan.']]
                );
            }

            $fresh->update([
                'status' => WaitressCall::STATUS_RESOLVED,
                'resolved_at' => now(),
                'resolved_by_user_id' => $user->id,
                'resolution' => WaitressCall::RESOLUTION_RESOLVED_BY_STAFF,
            ]);

            $this->audit->log('waitress.resolved', [
                'waitress_call_id' => $fresh->id,
                'room_id' => $fresh->room_id,
                'session_id' => $fresh->karaoke_session_id,
                'resolution' => WaitressCall::RESOLUTION_RESOLVED_BY_STAFF,
            ], $user);

            return $fresh;
        });

        Realtime::waitressCall($call, 'resolved');

        $call->load(['room', 'resolvedBy']);

        return response()->json(Presented::waitressCall($call));
    }

    protected function device(Request $request): Device
    {
        $device = $request->attributes->get('device');

        if (! $device instanceof Device) {
            throw ApiException::unauthenticated('Token perangkat diperlukan.');
        }

        return $device;
    }

    protected function room(Request $request): Room
    {
        $room = $this->device($request)->room;

        if (! $room) {
            throw ApiException::notFound('Ruangan tidak ditemukan.');
        }

        return $room;
    }
}
