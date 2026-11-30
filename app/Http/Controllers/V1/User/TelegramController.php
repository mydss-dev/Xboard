<?php

namespace App\Http\Controllers\V1\User;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\TelegramService;
use Illuminate\Http\Request;
use App\Exceptions\ApiException;
use App\Services\TelegramBindingService;
use App\Utils\Helper;

class TelegramController extends Controller
{
    public function getBotInfo()
    {
        $telegramService = new TelegramService();
        $response = $telegramService->getMe();
        $data = [
            'username' => $response->result->username
        ];
        return $this->success($data);
    }

    public function unbind(Request $request)
    {
        $request->validate(['password' => 'required|string|max:128']);
        $user = $request->user();
        if (!Helper::multiPasswordVerify($user->password_algo, $user->password_salt, $request->input('password'), $user->password)) {
            throw new ApiException('当前密码不正确', 422);
        }
        app(TelegramBindingService::class)->unbind($request->user()->id);
        return $this->success(true);
    }

    public function createBindToken(Request $request)
    {
        if (!(int) admin_setting('telegram_bot_enable', 0)
            || !\App\Models\Plugin::where('code', 'telegram')->where('is_enabled', true)->exists()) {
            throw new ApiException('站点暂未开启 Telegram 绑定', 403);
        }
        $bot = (new TelegramService())->getMe();
        $username = $bot->result->username ?? '';
        if (!preg_match('/^\w{5,32}$/D', $username)) throw new ApiException('机器人暂不可用', 503);
        $challenge = app(TelegramBindingService::class)->issue($request->user()->id);
        return $this->success([
            'url' => 'https://t.me/' . $username . '?start=bind_' . $challenge['token'],
            'expires_at' => $challenge['expires_at'],
        ])->header('Cache-Control', 'no-store');
    }
}
