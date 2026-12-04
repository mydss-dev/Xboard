<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class BalanceRecharge extends Model
{
    protected $table = 'v2_balance_recharge';
    protected $dateFormat = 'U';
    protected $guarded = ['id'];
    protected $casts = ['amount' => 'integer', 'handling_amount' => 'integer', 'pay_amount' => 'integer', 'created_at' => 'timestamp', 'updated_at' => 'timestamp'];

    public function publicData(): array
    {
        return $this->only(['trade_no', 'amount', 'handling_amount', 'pay_amount', 'status', 'expires_at', 'paid_at', 'created_at']);
    }
}
