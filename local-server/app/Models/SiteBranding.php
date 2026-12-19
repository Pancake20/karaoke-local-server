<?php

namespace App\Models;

class SiteBranding extends BaseModel
{
    protected $table = 'site_branding';

    protected $fillable = [
        'site_name',
        'tagline',
        'logo_url',
        'logo_type',
        'primary_color',
        'secondary_color',
        'receipt_footer',
        'theme',
        'logo_data',
        'logo_mime',
    ];

    protected function casts(): array
    {
        return [
            'theme' => 'array',
        ];
    }
}
