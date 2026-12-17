<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\ServerMachine;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

class MachineUpgrade
{
    private const RELEASE_API = 'https://api.github.com/repos/mydss-dev/Xboard-Node/releases/latest';
    private const STABLE = '/\Av(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\z/';

    public static function latest(): string
    {
        try {
            $response = Http::accept('application/vnd.github+json')
                ->withHeaders(['User-Agent' => 'XBoard-Machine-Updates'])
                ->withoutRedirecting()->connectTimeout(3)->timeout(8)->get(self::RELEASE_API);
        } catch (\Illuminate\Http\Client\ConnectionException) {
            throw new ApiException('无法检查最新版本，请重试', 502);
        }

        $release = $response->json();
        $version = is_array($release) ? ($release['tag_name'] ?? null) : null;
        if (!$response->ok() || !is_string($version) || !preg_match(self::STABLE, $version)
            || ($release['draft'] ?? null) !== false || ($release['prerelease'] ?? null) !== false) {
            throw new ApiException('未能确认最新正式版', 502);
        }

        $assets = collect($release['assets'] ?? [])->keyBy('name');
        foreach (['amd64', 'arm64'] as $arch) {
            foreach (["xboard-node-linux-$arch", "xbctl-linux-$arch"] as $file) {
                foreach ([$file, "$file.sha256"] as $name) {
                    $asset = $assets->get($name);
                    $expected = "https://github.com/mydss-dev/Xboard-Node/releases/download/$version/$name";
                    if (($asset['state'] ?? null) !== 'uploaded' || ($asset['size'] ?? 0) <= 0
                        || ($asset['browser_download_url'] ?? null) !== $expected) {
                        throw new ApiException('最新版本的安装包或校验文件不完整', 502);
                    }
                }
            }
        }

        return $version;
    }

    public static function report(ServerMachine $machine, array $load, ?string $version, bool $capable, int $now): ?array
    {
        return DB::transaction(function () use ($machine, $load, $version, $capable, $now) {
            $locked = self::lockAuthenticated($machine);
            $job = self::current($locked, $now);
            if (($job['state'] ?? null) === 'running' && $job['version'] === $version) {
                $job['state'] = 'succeeded';
            }

            $locked->forceFill([
                'load_status' => $load,
                'last_seen_at' => $now,
                'agent_version' => $version,
                'upgrade_capable' => $capable && $version !== null,
                'upgrade_status' => $job,
            ])->save();

            return $capable && ($job['state'] ?? null) === 'pending'
                ? ['id' => $job['id'], 'version' => $job['version']]
                : null;
        });
    }

    public static function queue(int $machineId, string $expected): array
    {
        $latest = self::latest();
        if ($expected !== $latest) {
            throw new ApiException('最新版已变化，请重新检查更新', 409);
        }

        return DB::transaction(function () use ($machineId, $latest) {
            $machine = ServerMachine::whereKey($machineId)->lockForUpdate()->firstOrFail();
            $now = now()->timestamp;
            $previous = self::current($machine, $now);
            if (in_array($previous['state'] ?? null, ['pending', 'running'], true)) {
                throw new ApiException('这台主机已有升级任务', 409);
            }

            $observed = $machine->agent_version;
            $lastReport = (int) ($machine->load_status['updated_at'] ?? 0);
            $window = max(180, (int) admin_setting('server_push_interval', 60) * 3);
            if (!$machine->is_active || !$machine->upgrade_capable || !$observed || $lastReport < $now - $window) {
                throw new ApiException('主机未在线上报或暂不支持面板升级', 409);
            }

            if (!preg_match('/\Av[0-9]{1,6}\.[0-9]{1,6}(?:\.[0-9]{1,6})?(?:-[A-Za-z0-9.-]+)?\z/', $observed)
                || version_compare(substr($observed, 1), substr($latest, 1), '>=')) {
                throw new ApiException('当前版本无需升级或无法确认版本顺序', 409);
            }

            $job = [
                'id' => (string) Str::uuid(),
                'version' => $latest,
                'state' => 'pending',
                'deadline' => $now + 300,
            ];
            $machine->forceFill(['upgrade_status' => $job])->save();

            return self::visible($job);
        });
    }

    public static function claim(ServerMachine $machine, string $id): bool
    {
        return DB::transaction(function () use ($machine, $id) {
            $locked = self::lockAuthenticated($machine);
            $now = now()->timestamp;
            $job = self::current($locked, $now);
            if (!$locked->upgrade_capable || ($job['id'] ?? null) !== $id || $job['state'] !== 'pending') {
                return false;
            }
            $job['state'] = 'running';
            $job['deadline'] = $now + 900;
            $locked->forceFill(['upgrade_status' => $job])->save();

            return true;
        });
    }

    public static function fail(ServerMachine $machine, string $id): bool
    {
        return DB::transaction(function () use ($machine, $id) {
            $locked = self::lockAuthenticated($machine);
            $job = self::current($locked, now()->timestamp);
            if (($job['id'] ?? null) !== $id || $job['state'] !== 'running') {
                return false;
            }
            $job['state'] = 'failed';
            $locked->forceFill(['upgrade_status' => $job])->save();

            return true;
        });
    }

    public static function forList(ServerMachine $machine): ?array
    {
        $job = self::current($machine, now()->timestamp);

        return $job ? self::visible($job) : null;
    }

    private static function lockAuthenticated(ServerMachine $machine): ServerMachine
    {
        $locked = ServerMachine::whereKey($machine->id)->lockForUpdate()->first();
        abort_unless($locked?->is_active && hash_equals($locked->token, $machine->token), 403);

        return $locked;
    }

    private static function current(ServerMachine $machine, int $now): ?array
    {
        $job = $machine->upgrade_status;
        if (in_array($job['state'] ?? null, ['pending', 'running'], true) && $job['deadline'] <= $now) {
            $job['state'] = 'failed';
        }

        return $job;
    }

    private static function visible(array $job): array
    {
        return array_intersect_key($job, array_flip(['id', 'version', 'state']));
    }
}
