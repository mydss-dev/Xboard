<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\BalanceRecharge;
use App\Models\Payment;
use App\Models\User;
use Illuminate\Support\Facades\DB;

class BalanceRechargeService
{
    public static function enabled(): bool
    {
        $origin = config('account_extensions.frontend_url', '');
        return (bool) config('account_extensions.recharge_enabled')
            && admin_setting('currency', 'CNY') === 'CNY'
            && is_string($origin) && preg_match('#^https://[^/?\#]+/?$#D', $origin) === 1;
    }

    // First supported adapter: EPay. Other adapters must supply a verified amount.
    public static function methods()
    {
        return Payment::where('enable', 1)->where('payment', 'EPay')->orderBy('sort');
    }

    public static function cents(mixed $value): int
    {
        if ((!is_string($value) && !is_int($value)) || !preg_match('/^(0|[1-9][0-9]{0,7})(?:\.([0-9]{1,2}))?$/D', (string) $value, $match)) {
            throw new ApiException('支付金额无效', 422);
        }
        return (int) $match[1] * 100 + (int) str_pad($match[2] ?? '', 2, '0');
    }

    public function create(int $userId, int $amount, int $paymentId, string $requestKey): BalanceRecharge
    {
        if (!self::enabled()) throw new ApiException('站点暂未开启余额充值', 403);
        if ($amount < config('account_extensions.recharge_min_cents') || $amount > config('account_extensions.recharge_max_cents')) {
            throw new ApiException('充值金额超出允许范围', 422);
        }
        $payment = self::methods()->whereKey($paymentId)->first();
        if (!$payment) throw new ApiException('充值支付方式不可用', 422);
        return DB::transaction(function () use ($userId, $amount, $payment, $requestKey) {
            User::lockForUpdate()->findOrFail($userId);
            $existing = BalanceRecharge::where('user_id', $userId)->where('request_key', $requestKey)->first();
            if ($existing) {
                if ($existing->amount !== $amount || (int) $existing->payment_id !== (int) $payment->id) throw new ApiException('重复请求参数不一致', 409);
                return $existing;
            }
            $fee = max(0, (int) round($amount * (float) $payment->handling_fee_percent / 100 + (float) $payment->handling_fee_fixed));
            return BalanceRecharge::create([
                'user_id' => $userId, 'payment_id' => $payment->id,
                'request_key' => $requestKey, 'trade_no' => 'RC' . bin2hex(random_bytes(16)),
                'amount' => $amount, 'handling_amount' => $fee, 'pay_amount' => $amount + $fee,
                'status' => 'pending', 'expires_at' => time() + 1800,
            ]);
        });
    }

    public function credit(string $tradeNo, int $paymentId, int $verifiedAmount, string $callbackNo): void
    {
        if ($callbackNo === '' || strlen($callbackNo) > 128) throw new ApiException('支付流水无效', 422);
        DB::transaction(function () use ($tradeNo, $paymentId, $verifiedAmount, $callbackNo) {
            $order = BalanceRecharge::where('trade_no', $tradeNo)->lockForUpdate()->first();
            if (!$order || (int) $order->payment_id !== $paymentId || $order->pay_amount !== $verifiedAmount) {
                throw new ApiException('支付订单、渠道或金额不匹配', 422);
            }
            if ($order->status === 'paid') {
                if ($order->callback_no !== $callbackNo) throw new ApiException('支付流水不匹配', 409);
                return; // verified duplicate notification, no second credit
            }
            if ($order->status !== 'pending') throw new ApiException('订单状态无效', 409);
            $user = User::lockForUpdate()->findOrFail($order->user_id);
            if ((int) $user->balance + $order->amount > 2147483647) throw new ApiException('余额超出允许范围', 422);
            $user->balance = (int) $user->balance + $order->amount;
            $user->saveOrFail();
            $order->status = 'paid';
            $order->callback_no = $callbackNo;
            $order->paid_at = time();
            $order->saveOrFail();
        });
    }
}
