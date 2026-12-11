<?php

return [
    // Explicitly provisioned, directed links: {"23":[24]}. Empty disables this path.
    'links' => env('XBOARD_IDENTITY_RELAY_LINKS', '{}'),
    'issuer_certificate' => env('XBOARD_RELAY_ISSUER_CERT_FILE'),
    'issuer_key' => env('XBOARD_RELAY_ISSUER_KEY_FILE'),
];
