<?php

namespace App\Http\Controllers\V1\Guest;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Payment;
use App\Services\BalanceRechargeService;
use App\Services\PaymentService;
use Illuminate\Http\Request;

class BalanceRechargeController extends Controller
{
    public function notify(string $method, string $uuid, Request $request)
    {
        if ($method !== 'EPay') throw new ApiException('充值支付渠道不支持', 422);
        $payment = Payment::where('uuid', $uuid)->where('payment', 'EPay')->where('enable', 1)->firstOrFail();
        $verified = (new PaymentService('EPay', null, $uuid))->notify($request->input());
        if (!$verified) throw new ApiException('支付验证失败', 422);
        // money is part of the EPay signed payload, checked by the configured verifier.
        $amount = BalanceRechargeService::cents($request->input('money'));
        app(BalanceRechargeService::class)->credit((string) $verified['trade_no'], $payment->id, $amount, (string) $verified['callback_no']);
        return response('success', 200)->header('Content-Type', 'text/plain');
    }
}
