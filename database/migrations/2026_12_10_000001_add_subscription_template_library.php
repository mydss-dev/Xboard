<?php

use App\Models\SubscribeTemplate;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('v2_custom_subscribe_templates', function (Blueprint $table) {
            $table->id();
            $table->string('client', 20);
            $table->string('label', 80);
            $table->mediumText('content')->nullable();
            $table->timestamps();
            $table->unique(['client', 'label']);
        });
        Schema::table('v2_subscribe_templates', function (Blueprint $table) {
            $table->foreignId('active_custom_id')->nullable()
                ->constrained('v2_custom_subscribe_templates')->restrictOnDelete();
        });

        DB::transaction(function () {
            foreach (array_keys(SubscribeTemplate::CLIENTS) as $client) {
                $builtin = SubscribeTemplate::builtin($client);
                $slot = DB::table('v2_subscribe_templates')->where('name', $client)->lockForUpdate()->first();
                if (!$slot) {
                    DB::table('v2_subscribe_templates')->insert([
                        'name' => $client, 'content' => $builtin,
                        'created_at' => now(), 'updated_at' => now(),
                    ]);
                } elseif ($slot->content !== $builtin) {
                    // Preserve the exact active bytes, including an explicitly empty legacy value.
                    $id = DB::table('v2_custom_subscribe_templates')->insertGetId([
                        'client' => $client, 'label' => '迁移模板', 'content' => $slot->content,
                        'created_at' => now(), 'updated_at' => now(),
                    ]);
                    DB::table('v2_subscribe_templates')->where('id', $slot->id)->update(['active_custom_id' => $id]);
                }
            }
        });
    }

    public function down(): void
    {
        if (DB::table('v2_custom_subscribe_templates')->exists()) {
            throw new RuntimeException('仍有自定义订阅模板，请先导出并清理，不能直接回滚模板表。');
        }
        Schema::table('v2_subscribe_templates', function (Blueprint $table) {
            $table->dropConstrainedForeignId('active_custom_id');
        });
        Schema::dropIfExists('v2_custom_subscribe_templates');
    }
};
