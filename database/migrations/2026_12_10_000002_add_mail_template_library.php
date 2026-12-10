<?php

use App\Models\MailTemplate;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('v2_mail_template_library', function (Blueprint $table) {
            $table->id();
            $table->string('purpose', 64);
            $table->string('label', 80);
            $table->string('subject', 255)->nullable();
            $table->longText('content')->nullable();
            $table->timestamps();
            $table->unique(['purpose', 'label']);
        });
        Schema::table('v2_mail_template_library', function (Blueprint $table) {
            $table->foreignId('active_custom_id')->nullable()
                ->constrained('v2_mail_template_library')->restrictOnDelete();
        });

        DB::transaction(function () {
            foreach (MailTemplate::getNames() as $purpose) {
                // This immutable row owns the active selection and serializes writes for the purpose.
                $slot = DB::table('v2_mail_template_library')->insertGetId([
                    'purpose' => $purpose, 'label' => MailTemplate::BUILTIN,
                    'created_at' => now(), 'updated_at' => now(),
                ]);
                $previous = DB::table('v2_mail_templates')->where('name', $purpose)->lockForUpdate()->first();
                if (!$previous) {
                    continue;
                }
                $id = DB::table('v2_mail_template_library')->insertGetId([
                    'purpose' => $purpose, 'label' => '迁移模板',
                    'subject' => $previous->subject, 'content' => $previous->content,
                    'created_at' => $previous->created_at, 'updated_at' => $previous->updated_at,
                ]);
                DB::table('v2_mail_template_library')->where('id', $slot)->update(['active_custom_id' => $id]);
            }
        });
    }

    public function down(): void
    {
        if (DB::table('v2_mail_template_library')->where('label', '!=', MailTemplate::BUILTIN)->exists()) {
            throw new RuntimeException('仍有自定义邮件模板，不能直接删除模板库。');
        }
        Schema::dropIfExists('v2_mail_template_library');
    }
};
