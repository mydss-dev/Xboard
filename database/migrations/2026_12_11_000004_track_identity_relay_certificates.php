<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('identity_relay_certificates', function (Blueprint $table): void {
            $table->unsignedBigInteger('node_id')->primary();
            $table->unsignedBigInteger('machine_id');
            $table->char('key_hash', 64);
            $table->text('certificate');
            $table->unsignedBigInteger('expires_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('identity_relay_certificates');
    }
};
