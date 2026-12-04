<?php

namespace App\Http\Controllers\V1\User;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\BalanceRecharge;
use App\Models\Payment;
use App\Services\BalanceRechargeService;
use App\Services\PaymentService;
use Illuminate\Http\Request;

class BalanceRechargeController extends Controller
{
    public function config()
    {
        $enabled = BalanceRechargeService::enabled();
        return $this->success([
            'enabled' => $enabled,
            'currency' => 'CNY',
            'min_amount' => config('account_extensions.recharge_min_cents'),
            'max_amount' => config('account_extensions.recharge_max_cents'),
            'methods' => $enabled ? BalanceRechargeService::methods()->get(['id', 'name', 'handling_fee_fixed', 'handling_fee_percent']) : [],
        ]);
    }

    public function create(Request $request)
    {
        $input = $request->validate(['amount' => 'required|integer', 'payment_id' => 'required|integer', 'request_key' => 'required|uuid']);
        $order = app(BalanceRechargeService::class)->create($request->user()->id, (int) $input['amount'], (int) $input['payment_id'], $input['request_key']);
        return $this->success($order->publicData());
    }

    public function checkout(Request $request)
    {
        if (!BalanceRechargeService::enabled()) throw new ApiException('站点暂未开启余额充值', 403);
        $request->validate(['trade_no' => 'required|string|max:64']);
        $order = $this->ownOrder($request);
        if ($order->status !== 'pending' || $order->expires_at <= time()) throw new ApiException('订单已处理或已过期', 409);
        $payment = BalanceRechargeService::methods()->whereKey($order->payment_id)->first();
        if (!$payment) throw new ApiException('支付方式不可用', 422);
        $notify = url('/api/v1/guest/recharge/notify/EPay/' . $payment->uuid);
        if ($payment->notify_domain) {
            $notify = rtrim($payment->notify_domain, '/') . parse_url($notify, PHP_URL_PATH);
        }
        $return = rtrim(config('account_extensions.frontend_url'), '/') . '/recharge?trade_no=' . rawurlencode($order->trade_no);
        $result = (new PaymentService('EPay', $payment->id))->payRecharge([
            'trade_no' => $order->trade_no, 'total_amount' => $order->pay_amount, 'user_id' => $order->user_id,
        ], $notify, $return);
        return $this->success($result);
    }

    public function detail(Request $request)
    {
        $request->validate(['trade_no' => 'required|string|max:64']);
        return $this->success($this->ownOrder($request)->publicData());
    }

    public function fetch(Request $request)
    {
        return $this->success(BalanceRecharge::where('user_id', $request->user()->id)->orderByDesc('id')->paginate(10)->through(fn ($order) => $order->publicData()));
    }

    private function ownOrder(Request $request): BalanceRecharge
    {
        return BalanceRecharge::where('user_id', $request->user()->id)->where('trade_no', $request->input('trade_no'))->firstOrFail();
    }
}
