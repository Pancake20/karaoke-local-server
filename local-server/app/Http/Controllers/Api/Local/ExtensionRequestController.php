<?php

namespace App\Http\Controllers\Api\Local;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Device;
use App\Models\KaraokeSession;
use App\Models\Room;
use App\Models\SessionExtensionRequest;
use App\Models\Transaction;
use App\Services\AuditLogger;
use App\Services\Presented;
use App\Services\Realtime;
use App\Services\SessionService;
use App\Support\ListResponder;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class ExtensionRequestController extends Controller
{
    public const ALLOWED_TABLET_MINUTES = [30, 60, 90, 120];

    public function __construct(
        protected SessionService $sessions,
        protected AuditLogger $audit,
    ) {}

    public function store(Request $request)
    {
        $device = $this->device($request);
        $room = $this->room($request);

        if ($device->device_type !== Device::TYPE_TABLET) {
            throw ApiException::forbidden('Hanya tablet ruangan yang dapat mengajukan tambah waktu.');
        }

        if ($room->is_tablet_locked) {
            throw ApiException::operationRejected(
                ['room_id' => ['Tablet ruangan sedang dikunci.']],
                'Tablet ruangan sedang dikunci oleh kasir.'
            );
        }

        $data = $request->validate([
            'duration_minutes' => ['required', 'integer', Rule::in(self::ALLOWED_TABLET_MINUTES)],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $durationMinutes = (int) $data['duration_minutes'];

        try {
            $extRequest = DB::transaction(function () use ($room, $device, $durationMinutes, $data) {
                $session = KaraokeSession::query()
                    ->where('room_id', $room->id)
                    ->where('status', KaraokeSession::STATUS_ACTIVE)
                    ->latest('started_at')
                    ->lockForUpdate()
                    ->first();

                if (! $session) {
                    throw ApiException::operationRejected([], 'Tidak ada sesi aktif di ruangan ini.');
                }

                if ($session->duration_minutes + $durationMinutes > SessionService::MAX_TOTAL_MINUTES) {
                    throw ApiException::operationRejected(
                        ['duration_minutes' => ['Total durasi sesi tidak boleh melebihi 720 menit.']],
                        'Total durasi sesi tidak boleh melebihi 720 menit.'
                    );
                }

                $existing = SessionExtensionRequest::query()
                    ->where('room_id', $room->id)
                    ->where('status', SessionExtensionRequest::STATUS_PENDING)
                    ->lockForUpdate()
                    ->first();

                if ($existing) {
                    throw ApiException::conflict(
                        'Masih ada permintaan tambah waktu yang menunggu konfirmasi kasir.',
                        ['status' => ['Maksimal 1 permintaan tambah waktu menunggu per ruangan.']]
                    );
                }

                $estimated = $this->sessions->prepaidAmount((int) $session->rate_per_hour, $durationMinutes);

                $created = SessionExtensionRequest::create([
                    'room_id' => $room->id,
                    'karaoke_session_id' => $session->id,
                    'device_id' => $device->id,
                    'duration_minutes' => $durationMinutes,
                    'estimated_amount' => $estimated,
                    'status' => SessionExtensionRequest::STATUS_PENDING,
                    'note' => isset($data['note']) && trim((string) $data['note']) !== '' ? trim((string) $data['note']) : null,
                    'requested_at' => now(),
                ]);

                $this->audit->log('extension_request.created', [
                    'extension_request_id' => $created->id,
                    'room_id' => $room->id,
                    'session_id' => $session->id,
                    'duration_minutes' => $durationMinutes,
                    'estimated_amount' => $estimated,
                ], $device);

                return $created;
            });
        } catch (UniqueConstraintViolationException) {
            throw ApiException::conflict(
                'Masih ada permintaan tambah waktu yang menunggu konfirmasi kasir.',
                ['status' => ['Maksimal 1 permintaan tambah waktu menunggu per ruangan.']]
            );
        }

        Realtime::extensionRequest($extRequest, 'created');
        Realtime::roomState($room, 'extension_request.created');

        $extRequest->load(['room', 'resolvedBy']);

        return response()->json(Presented::extensionRequest($extRequest), 201);
    }

    public function index(Request $request)
    {
        $filters = $request->validate([
            'status' => ['nullable', Rule::in([...SessionExtensionRequest::STATUSES, 'all'])],
            'room_id' => ['nullable', 'uuid'],
            'session_id' => ['nullable', 'uuid'],
        ]);

        $status = $filters['status'] ?? SessionExtensionRequest::STATUS_PENDING;

        $query = SessionExtensionRequest::query()
            ->with(['room', 'resolvedBy'])
            ->orderByDesc('requested_at')
            ->orderByDesc('id');

        if ($status !== 'all') {
            $query->where('status', $status);
        }

        if (! empty($filters['room_id'])) {
            $query->where('room_id', $filters['room_id']);
        }

        if (! empty($filters['session_id'])) {
            $query->where('karaoke_session_id', $filters['session_id']);
        }

        return ListResponder::respond($request, $query, fn (SessionExtensionRequest $req) => Presented::extensionRequest($req));
    }

    public function approve(Request $request, SessionExtensionRequest $extensionRequest)
    {
        $data = $request->validate([
            'payment_method' => ['nullable', Rule::in(Transaction::METHODS)],
            'cash_received' => ['nullable', 'integer', 'min:0', 'max:100000000'],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $result = $this->sessions->approveExtensionRequest($request->user(), $extensionRequest, $data);

        return response()->json($result);
    }

    public function reject(Request $request, SessionExtensionRequest $extensionRequest)
    {
        $data = $request->validate([
            'reason' => ['required', 'string', 'min:2', 'max:500'],
        ]);

        $user = $request->user();
        $reason = trim($data['reason']);

        $updated = DB::transaction(function () use ($extensionRequest, $user, $reason) {
            $fresh = SessionExtensionRequest::query()->lockForUpdate()->find($extensionRequest->id);

            if (! $fresh) {
                throw ApiException::notFound('Permintaan tambah waktu tidak ditemukan.');
            }

            if ($fresh->status !== SessionExtensionRequest::STATUS_PENDING) {
                throw ApiException::conflict(
                    'Permintaan tambah waktu sudah diproses.',
                    ['status' => ['Permintaan tambah waktu sudah diproses.']]
                );
            }

            $fresh->update([
                'status' => SessionExtensionRequest::STATUS_REJECTED,
                'rejection_reason' => $reason,
                'resolved_at' => now(),
                'resolved_by_user_id' => $user->id,
            ]);

            $this->audit->log('extension_request.rejected', [
                'extension_request_id' => $fresh->id,
                'room_id' => $fresh->room_id,
                'session_id' => $fresh->karaoke_session_id,
                'reason' => $reason,
            ], $user);

            return $fresh;
        });

        Realtime::extensionRequest($updated, 'updated');
        if ($updated->room) {
            Realtime::roomState($updated->room, 'extension_request.updated');
        }

        $updated->load(['room', 'resolvedBy']);

        return response()->json(Presented::extensionRequest($updated));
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
