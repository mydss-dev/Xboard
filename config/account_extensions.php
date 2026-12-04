<?php

return [
    'recharge_enabled' => env('BALANCE_RECHARGE_ENABLED', false),
    'recharge_min_cents' => (int) env('BALANCE_RECHARGE_MIN_CENTS', 1000),
    'recharge_max_cents' => (int) env('BALANCE_RECHARGE_MAX_CENTS', 1000000),
    // A fixed trusted origin, never taken from a client-supplied return URL.
    'frontend_url' => env('ACCOUNT_FRONTEND_URL', ''),
];
