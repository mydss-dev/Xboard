<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('v2_server_machine', function (Blueprint $table) {
            $table->string('agent_version', 48)->nullable();
            $table->boolean('upgrade_capable')->default(false);
            $table->json('upgrade_status')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('v2_server_machine', function (Blueprint $table) {
            $table->dropColumn(['agent_version', 'upgrade_capable', 'upgrade_status']);
        });
    }
};