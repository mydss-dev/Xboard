<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        if (DB::table('v2_user')->select('telegram_id')->whereNotNull('telegram_id')->groupBy('telegram_id')->havingRaw('COUNT(*) > 1')->exists()) {
            throw new RuntimeException('Duplicate Telegram bindings exist; resolve them before applying this migration.');
        }
        Schema::table('v2_user', fn (Blueprint $table) => $table->unique('telegram_id', 'v2_user_telegram_id_unique'));
        Schema::create('v2_telegram_binding_challenge', function (Blueprint $table) {
            $table->unsignedBigInteger('user_id')->primary();
            $table->char('token_hash', 64)->unique();
            $table->unsignedInteger('expires_at');
        });
        Schema::create('v2_balance_recharge', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('user_id')->index();
            $table->string('request_key', 36);
            $table->string('trade_no', 64)->unique();
            $table->unsignedBigInteger('payment_id');
            $table->unsignedInteger('amount');
            $table->unsignedInteger('handling_amount')->default(0);
            $table->unsignedInteger('pay_amount');
            $table->string('status', 16)->default('pending');
            $table->string('callback_no', 128)->nullable();
            $table->unsignedInteger('expires_at');
            $table->unsignedInteger('paid_at')->nullable();
            $table->unsignedInteger('created_at');
            $table->unsignedInteger('updated_at');
            $table->unique(['user_id', 'request_key']);
            $table->unique(['payment_id', 'callback_no']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('v2_balance_recharge');
        Schema::dropIfExists('v2_telegram_binding_challenge');
        Schema::table('v2_user', fn (Blueprint $table) => $table->dropUnique('v2_user_telegram_id_unique'));
    }
};
