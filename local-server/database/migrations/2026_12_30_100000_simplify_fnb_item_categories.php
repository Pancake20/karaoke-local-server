<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('fnb_items', 'category')) {
            Schema::table('fnb_items', function (Blueprint $table) {
                $table->string('category', 20)->default('drink')->after('category_id');
                $table->index(['category', 'is_active', 'sort_order'], 'fnb_items_category_active_sort_index');
            });
        }

        if (Schema::hasTable('fnb_categories') && Schema::hasColumn('fnb_items', 'category_id')) {
            DB::statement("
                UPDATE fnb_items
                SET category = COALESCE(
                    (
                        SELECT c.group_type
                        FROM fnb_categories c
                        WHERE c.id = fnb_items.category_id
                          AND c.group_type IN ('food', 'drink')
                    ),
                    'drink'
                )
                WHERE category_id IS NOT NULL
            ");
        }

        if (Schema::hasColumn('fnb_items', 'category_id')) {
            Schema::table('fnb_items', function (Blueprint $table) {
                $table->uuid('category_id')->nullable()->change();
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('fnb_items', 'category')) {
            Schema::table('fnb_items', function (Blueprint $table) {
                $table->dropIndex('fnb_items_category_active_sort_index');
                $table->dropColumn('category');
            });
        }
    }
};
