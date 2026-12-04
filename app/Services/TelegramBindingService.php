<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\User;
use Illuminate\Support\Facades\DB;

class TelegramBindingService
{
    public function issue(int $userId): array
    {
        return DB::transaction(function () use ($userId) {
            $user = User::lockForUpdate()->findOrFail($userId);
            if ($user->telegram_id) {
                throw new ApiException('账户已经绑定 Telegram', 409);
            }
            // 53 characters including bind_, within Telegram's 64 character limit.
            $token = bin2hex(random_bytes(24));
            $expires = time() + 300;
            DB::table('v2_telegram_binding_challenge')->updateOrInsert(['user_id' => $userId], [
                'token_hash' => hash('sha256', $token), 'expires_at' => $expires,
            ]);
            return ['token' => $token, 'expires_at' => $expires];
        });
    }

    public function consume(string $token, int $telegramId): void
    {
        if (!preg_match('/^[a-f0-9]{48}$/D', $token) || $telegramId <= 0) {
            throw new ApiException('绑定链接无效', 422);
        }
        $hash = hash('sha256', $token);
        $candidate = DB::table('v2_telegram_binding_challenge')->where('token_hash', $hash)->first();
        if (!$candidate) {
            throw new ApiException('绑定链接无效或已使用，请重新生成', 422);
        }
        try {
          DB::transaction(function () use ($candidate, $hash, $telegramId) {
            $user = User::lockForUpdate()->findOrFail($candidate->user_id);
            $challenge = DB::table('v2_telegram_binding_challenge')->where('user_id', $user->id)->lockForUpdate()->first();
            if (!$challenge || !hash_equals($challenge->token_hash, $hash) || $challenge->expires_at <= time()) {
                throw new ApiException('绑定链接已过期或已使用，请重新生成', 422);
            }
            if ($user->telegram_id || User::where('telegram_id', $telegramId)->exists()) {
                throw new ApiException('账户或 Telegram 已有绑定，请先解绑', 409);
            }
            // The unique index also rejects simultaneous claims by different users.
            $user->telegram_id = $telegramId;
            $user->saveOrFail();
            DB::table('v2_telegram_binding_challenge')->where('user_id', $user->id)->delete();
          });
        } catch (\Illuminate\Database\QueryException $error) {
            if (in_array((string) $error->getCode(), ['23000', '23505'], true)) {
                throw new ApiException('账户或 Telegram 已有绑定，请刷新状态', 409);
            }
            throw $error;
        }
        \App\Services\Plugin\HookManager::call('user.telegram.bind.after', [User::findOrFail($candidate->user_id)]);
    }

    public function unbind(int $userId): void
    {
        DB::transaction(function () use ($userId) {
            $user = User::lockForUpdate()->findOrFail($userId);
            $user->telegram_id = null;
            $user->saveOrFail();
            DB::table('v2_telegram_binding_challenge')->where('user_id', $userId)->delete();
        });
    }
}
