<?php

namespace App\Services;

use App\Models\Device;
use App\Models\LocalAuditLog;
use App\Models\User;

class AuditLogger
{
    public function log(string $action, array $details = [], User|Device|null $actor = null): LocalAuditLog
    {
        $userId = null;
        $actorName = 'system';

        if ($actor instanceof User) {
            $userId = $actor->id;
            $actorName = $actor->name;
        } elseif ($actor instanceof Device) {
            $actorName = 'device:'.$actor->device_type;
        }

        return LocalAuditLog::create([
            'user_id' => $userId,
            'actor_name' => $actorName,
            'action' => $action,
            'details_json' => $details,
        ]);
    }
}
