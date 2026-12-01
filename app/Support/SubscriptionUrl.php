<?php

namespace App\Support;

use InvalidArgumentException;

/** Resolve a public subscription entry without trusting the upstream Host. */
final class SubscriptionUrl
{
    public static function resolve(
        string $configuration,
        ?string $forwardedOrigin,
        string $requestOrigin,
        ?string $siteUrl,
        bool $apiOnly,
        callable $expand,
    ): string {
        $entries = array_values(array_filter(array_map('trim', explode(',', $configuration)), static fn ($v) => $v !== ''));
        $bases = array_map(static fn ($entry) => self::parse($entry, true), $entries);

        if (!$bases) {
            if ($apiOnly) {
                throw new InvalidArgumentException('请先配置公开订阅 URL');
            }
            // Integrated deployments may keep the original, empty subscribe_url setting.
            $bases[] = self::parse($siteUrl ?: $requestOrigin);
        }

        $candidate = self::parse($forwardedOrigin !== null ? $forwardedOrigin : $requestOrigin);
        if ($forwardedOrigin !== null && $candidate['path'] !== '') {
            throw new InvalidArgumentException('公开订阅入口必须是已配置的域名');
        }
        foreach ($bases as $base) {
            if ($candidate['scheme'] === $base['scheme'] && $candidate['port'] === $base['port']
                && self::hostMatches($candidate['host'], $base['host'])) {
                return self::origin($candidate) . $base['path'];
            }
        }
        if ($forwardedOrigin !== null) {
            throw new InvalidArgumentException('公开订阅入口不在订阅 URL 配置中');
        }

        // Old proxies and direct origin requests still emit an explicitly configured public URL.
        $base = self::parse($expand(self::origin($bases[0]) . $bases[0]['path']));
        return self::origin($base) . $base['path'];
    }

    private static function parse(string $url, bool $patterns = false): array
    {
        if ($url !== trim($url) || preg_match('/[\x00-\x20\x7f\\\\]/', $url)) {
            throw new InvalidArgumentException('公开订阅 URL 格式无效');
        }
        try {
            $parts = parse_url($url);
        } catch (\ValueError $e) {
            throw new InvalidArgumentException('公开订阅 URL 格式无效', 0, $e);
        }
        if (!$parts || !isset($parts['scheme'], $parts['host'])
            || isset($parts['user']) || isset($parts['pass']) || isset($parts['query']) || isset($parts['fragment'])) {
            throw new InvalidArgumentException('公开订阅 URL 必须是完整的 HTTP(S) 地址，不含认证、查询参数或片段');
        }
        $scheme = strtolower($parts['scheme']);
        $host = strtolower(rtrim($parts['host'], '.'));
        if (str_starts_with($host, '[') && str_ends_with($host, ']')
            && filter_var(substr($host, 1, -1), FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
            $host = substr($host, 1, -1);
        }
        if (!in_array($scheme, ['http', 'https'], true)) {
            throw new InvalidArgumentException('公开订阅 URL 必须使用 HTTP(S)');
        }
        $checkHost = $patterns ? preg_replace('/\[(?:uuid|\d+-\d+)\]/', 'pattern', $host) : $host;
        if (!filter_var($checkHost, FILTER_VALIDATE_IP) && !filter_var($checkHost, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME)) {
            throw new InvalidArgumentException('公开订阅 URL 的域名无效');
        }
        $port = $parts['port'] ?? ($scheme === 'https' ? 443 : 80);
        if ($port < 1 || $port > 65535) {
            throw new InvalidArgumentException('公开订阅 URL 的端口无效');
        }
        return ['scheme' => $scheme, 'host' => $host, 'port' => $port, 'path' => rtrim($parts['path'] ?? '', '/')];
    }

    private static function origin(array $base): string
    {
        $host = str_contains($base['host'], ':') ? '[' . $base['host'] . ']' : $base['host'];
        $defaultPort = $base['scheme'] === 'https' ? 443 : 80;
        return $base['scheme'] . '://' . $host . ($base['port'] === $defaultPort ? '' : ':' . $base['port']);
    }

    private static function hostMatches(string $host, string $template): bool
    {
        $tokens = preg_split('/(\[uuid\]|\[\d+-\d+\])/', $template, -1, PREG_SPLIT_DELIM_CAPTURE);
        $expression = '';
        $ranges = [];
        $capture = 0;
        foreach ($tokens as $token) {
            if ($token === '[uuid]') {
                $expression .= '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
            } elseif (preg_match('/^\[(\d+)-(\d+)\]$/', $token, $bounds)) {
                $expression .= '(\d+)';
                $ranges[++$capture] = [min((int) $bounds[1], (int) $bounds[2]), max((int) $bounds[1], (int) $bounds[2])];
            } else {
                $expression .= preg_quote($token, '~');
            }
        }
        if (!preg_match('~^' . $expression . '$~D', $host, $matches)) {
            return false;
        }
        foreach ($ranges as $index => [$min, $max]) {
            $value = filter_var($matches[$index], FILTER_VALIDATE_INT);
            if ($value === false || $value < $min || $value > $max) {
                return false;
            }
        }
        return true;
    }
}
