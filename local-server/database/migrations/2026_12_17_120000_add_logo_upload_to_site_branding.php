<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('site_branding', function (Blueprint $table) {
            $table->longText('logo_data')->nullable();
            $table->string('logo_mime', 50)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('site_branding', function (Blueprint $table) {
            $table->dropColumn(['logo_data', 'logo_mime']);
        });
    }
};
