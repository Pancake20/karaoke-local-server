<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('playback_states', function (Blueprint $table) {
            $table->timestamp('confirmed_at')->nullable()->after('updated_at');
        });
    }

    public function down(): void
    {
        Schema::table('playback_states', function (Blueprint $table) {
            $table->dropColumn('confirmed_at');
        });
    }
};
