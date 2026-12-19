<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('site_branding', function (Blueprint $table) {
            $table->string('tagline', 150)->nullable();
            $table->string('secondary_color', 20)->nullable();
            $table->string('receipt_footer', 255)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('site_branding', function (Blueprint $table) {
            $table->dropColumn(['tagline', 'secondary_color', 'receipt_footer']);
        });
    }
};
