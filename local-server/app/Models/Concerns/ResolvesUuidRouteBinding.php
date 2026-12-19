<?php

namespace App\Models\Concerns;

use Illuminate\Support\Str;

trait ResolvesUuidRouteBinding
{
    public function resolveRouteBinding($value, $field = null)
    {
        if (! is_string($value) || ! Str::isUuid($value)) {
            return null;
        }

        return parent::resolveRouteBinding($value, $field);
    }
}
