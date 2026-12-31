<?php

namespace App\Exceptions;

use RuntimeException;

class ApiException extends RuntimeException
{
    public function __construct(
        public readonly string $errorCode,
        string $message,
        public readonly int $status = 422,
        public readonly array $errors = [],
        public readonly ?int $retryAfter = null,
    ) {
        parent::__construct($message);
    }

    public static function notFound(string $message = 'Data tidak ditemukan.'): self
    {
        return new self('not_found', $message, 404);
    }

    public static function unauthenticated(string $message = 'Autentikasi diperlukan.'): self
    {
        return new self('unauthenticated', $message, 401);
    }

    public static function forbidden(string $message = 'Anda tidak memiliki akses untuk aksi ini.'): self
    {
        return new self('forbidden', $message, 403);
    }

    public static function operationRejected(array $errors = [], string $message = 'Operasi ditolak.'): self
    {
        return new self('operation_rejected', $message, 422, $errors);
    }

    public static function conflict(string $message = 'Operasi ditolak.', array $errors = []): self
    {
        return new self('operation_rejected', $message, 409, $errors);
    }

    public static function validation(array $errors, string $message = 'Data yang diberikan tidak valid.'): self
    {
        return new self('validation_error', $message, 422, $errors);
    }

    public static function licenseSuspended(): self
    {
        return new self('license_suspended', 'Lisensi tidak mengizinkan operasi ini.', 403);
    }

    public static function licenseExpired(): self
    {
        return new self('license_expired', 'Lisensi sudah kedaluwarsa.', 403);
    }

    public static function licenseInvalid(string $message = 'Lisensi tidak valid.'): self
    {
        return new self('license_invalid', $message, 403);
    }

    public static function roomLimitReached(): self
    {
        return new self('room_limit_reached', 'Batas maksimal ruangan sudah tercapai.', 422);
    }

    public static function accountDisabled(): self
    {
        return new self('account_disabled', 'Akun dinonaktifkan.', 403);
    }

    public static function shiftNotOpen(): self
    {
        return new self(
            'shift_not_open',
            'Shift Anda belum dibuka oleh Owner. Hubungi Owner untuk membuka shift.',
            403
        );
    }

    public static function lastOwner(): self
    {
        return new self('last_owner', 'Tidak dapat menghapus atau menonaktifkan owner aktif terakhir.', 422);
    }

    public static function cannotDeleteSelf(): self
    {
        return new self('cannot_delete_self', 'Tidak dapat menghapus akun sendiri.', 422);
    }

    public static function tooManyRequests(int $retryAfter, string $message = 'Terlalu banyak permintaan. Coba lagi nanti.'): self
    {
        return new self('too_many_requests', $message, 429, [], max(1, $retryAfter));
    }
}
