<?php

namespace Tests\Feature\Server;

use App\Models\Server;
use App\Models\ServerMachine;
use App\Models\User;
use App\Services\ServerService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Bus;
use Tests\TestCase;

class ManagedRouteExitTest extends TestCase
{
    use RefreshDatabase;

    private function adminPath(): string
    {
        // Configure before the route provider registers its admin prefix.
        return '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key'))));
    }

    public function test_exit_route_builds_one_outbound_for_two_references(): void
    {
        Bus::fake();
        $this->withoutMiddleware();
        $exit = $this->node('US exit');
        $source = $this->node('JP entry');
        $account = $this->account();
        $input = [
            'action' => 'proxy_node',
            'exit_node_id' => $exit->id,
            'exit_user_id' => $account->id,
        ];
        $base = $this->adminPath();
        $this->postJson($base . '/server/route/save', $input + [
            'remarks' => 'AI', 'match' => ['openai.com'],
        ])->assertSuccessful();
        $this->postJson($base . '/server/route/save', $input + [
            'remarks' => 'Second rule', 'match' => ['example.com'],
        ])->assertSuccessful();
        $routes = $this->getJson($base . '/server/route/fetch')->assertSuccessful()->json('data');
        $ids = array_column($routes, 'id');
        $source->update(['route_ids' => $ids]);

        $machine = ServerMachine::create(['name' => 'JP test machine', 'token' => 'test-only-token', 'is_active' => true]);
        $source->update(['machine_id' => $machine->id]);
        $this->withMiddleware();
        $url = '/api/v2/server/config?' . http_build_query([
            'machine_id' => $machine->id, 'node_id' => $source->id, 'token' => $machine->token,
        ]);
        $config = $this->getJson($url)->assertSuccessful()->json();
        $this->assertCount(1, $config['custom_outbounds']);
        $this->assertSame('us.example.com', $config['custom_outbounds'][0]['settings']['server']);
        $tag = 'xboard-exit-' . $exit->id . '-' . $account->id;
        $this->assertSame([$tag, $tag], array_column($config['routes'], 'action_value'));
        $this->assertSame(['proxy', 'proxy'], array_column($config['routes'], 'action'));
        $this->assertArrayNotHasKey('exit_user_id', $config['routes'][0]);
        $this->assertStringNotContainsString($account->uuid, json_encode($routes));
        $this->assertArrayNotHasKey('custom_outbounds', ServerService::buildNodeConfig($exit));

        $this->withoutMiddleware();
        $this->postJson($base . '/server/route/save', array_replace($input, [
            'remarks' => 'Bad account',
            'match' => ['example.com'],
            'exit_user_id' => 1000000,
        ]))->assertUnprocessable()->assertJsonValidationErrors('exit_user_id');
    }

    public function test_machine_command_resolves_and_installs_the_same_owned_release(): void
    {
        $this->withoutMiddleware();
        $command = $this->postJson($this->adminPath() . '/server/machine/save', [
            'name' => 'test',
        ])->assertSuccessful()->json('data.install_command');
        $this->assertStringContainsString("release_base='https://github.com/mydss-dev/Xboard-Node/releases'", $command);
        $this->assertStringContainsString('"$release_base/latest"', $command);
        $this->assertStringContainsString('"$release_base/tag/"*) version=${release_url#"$release_base/tag/"}', $command);
        $this->assertStringContainsString('"$release_base/download/$version/install.sh"', $command);
        $this->assertStringContainsString('--version "$version" --mode machine', $command);
        $this->assertStringNotContainsString('cedar2025', $command);
    }

    private function node(string $name): Server
    {
        return Server::create([
            'name' => $name,
            'type' => Server::TYPE_VLESS,
            'host' => 'us.example.com',
            'port' => 443,
            'server_port' => 443,
            'rate' => 1,
            'group_ids' => [1],
            'enabled' => true,
            'protocol_settings' => ['network' => 'tcp', 'tls' => 1],
        ]);
    }

    private function account(): User
    {
        return User::create([
            'email' => 'route-exit@example.test',
            'password' => 'test-only',
            'group_id' => 1,
            'uuid' => '36433ea3-331a-4500-95a6-a310fd55f13a',
            'token' => str_repeat('1', 32),
            'transfer_enable' => 10000,
            'expired_at' => null,
        ]);
    }
}
