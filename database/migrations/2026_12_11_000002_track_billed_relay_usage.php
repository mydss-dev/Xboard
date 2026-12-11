<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('identity_relay_user_usage', function (Blueprint $table) {
            $table->unsignedBigInteger('node_id');
            $table->uuid('session_id');
            $table->unsignedBigInteger('user_id');
            $table->unsignedBigInteger('u')->default(0);
            $table->unsignedBigInteger('d')->default(0);
            $table->primary(['node_id', 'session_id', 'user_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('identity_relay_user_usage');
    }
};
