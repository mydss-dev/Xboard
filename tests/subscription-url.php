<?php

// Pure resolver regression checks, runnable without a database or Composer dev packages.
require __DIR__ . '/../app/Support/SubscriptionUrl.php';

use App\Support\SubscriptionUrl;

$checks = 0;
$expand = static fn ($s) => str_replace(['[1-4]', '[uuid]'], ['2', '12345678-1234-1234-1234-123456789abc'], $s);
$resolve = static fn ($config, $entry = null, $host = 'https://origin.example', $site = 'https://origin.example', $apiOnly = true)
    => SubscriptionUrl::resolve($config, $entry, $host, $site, $apiOnly, $expand);
$same = static function ($expected, $actual) use (&$checks) {
    if ($expected !== $actual) {
        throw new RuntimeException('Expected ' . var_export($expected, true) . '; got ' . var_export($actual, true));
    }
    $checks++;
};
$rejects = static function (callable $call) use (&$checks) {
    try {
        $call();
    } catch (InvalidArgumentException $e) {
        $checks++;
        return;
    }
    throw new RuntimeException('Expected invalid public entry to be rejected');
};

$four = 'https://a.example, https://b.example/,https://c.example,https://d.example';
foreach (['a', 'b', 'c', 'd'] as $label) {
    $same("https://{$label}.example", $resolve($four, "https://{$label}.example"));
    $same("https://{$label}.example", $resolve($four, null, "https://{$label}.example"));
}
$same('https://a.example', $resolve($four)); // Older proxies never expose the origin.
$same('https://b.example/prefix', $resolve('https://b.example/prefix/', 'https://b.example'));
$same('https://b.example:8443', $resolve('https://b.example:8443', 'https://b.example:8443'));
$same('https://b.example', $resolve('https://B.EXAMPLE.:443/', 'https://b.example'));
$same('http://localhost:8080', $resolve('http://localhost:8080', 'http://localhost:8080'));
$same('https://[2001:db8::1]:8443', $resolve('https://[2001:db8::1]:8443', 'https://[2001:db8::1]:8443'));
$same('https://sub3.example', $resolve('https://sub[1-4].example', 'https://sub3.example'));
$same('https://sub2.example', $resolve('https://sub[1-4].example'));
$uuid = '12345678-1234-1234-1234-123456789abc';
$same("https://{$uuid}.example", $resolve('https://[uuid].example', "https://{$uuid}.example"));
$same('https://site.example', $resolve('', null, 'https://site.example', 'https://site.example', false));
$same('https://site.example', $resolve('', null, 'https://site.example', null, false));
$same('https://site.example', $resolve('', 'https://site.example', 'https://origin.example', 'https://site.example', false));

foreach (['https://evil.example', 'https://b.example.evil.example', 'http://b.example', 'https://b.example:8443',
    'https://user@b.example', 'https://b.example?x=1', 'https://b.example/path', 'https://b.example/#x',
    "https://b.example\r\nX-Test: bad", 'https://b.example\\evil', 'https://b.example,https://evil.example', ''] as $entry) {
    $rejects(static fn () => $resolve($four, $entry));
}
$rejects(static fn () => $resolve('https://sub[1-4].example', 'https://sub5.example'));
$rejects(static fn () => $resolve('https://[uuid].example', 'https://arbitrary.example'));
$rejects(static fn () => $resolve(''));
foreach (['not-a-url', 'ftp://a.example', 'https://user:password@a.example', 'https://a.example:99999', 'https://a.example?x=1'] as $config) {
    $rejects(static fn () => $resolve($config));
}
echo "Subscription URL checks passed: {$checks}\n";
