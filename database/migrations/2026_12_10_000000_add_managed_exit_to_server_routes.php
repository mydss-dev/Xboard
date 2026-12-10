<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('v2_server_route', function (Blueprint $table) {
            $table->unsignedBigInteger('exit_node_id')->nullable()->index();
            $table->unsignedBigInteger('exit_user_id')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('v2_server_route', function (Blueprint $table) {
            $table->dropIndex(['exit_node_id']);
            $table->dropColumn(['exit_node_id', 'exit_user_id']);
        });
    }
};
