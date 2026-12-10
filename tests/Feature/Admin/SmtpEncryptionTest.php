<?php

namespace Tests\Feature\Admin;

use App\Models\User;
use App\Services\MailService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class SmtpEncryptionTest extends TestCase
{
    private string $admin;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set([
            'database.default' => 'sqlite',
            'database.connections.sqlite.database' => ':memory:',
            'session.driver' => 'array',
            'cache.default' => 'array',
            'cache.stores.redis' => ['driver' => 'array'],
            'mail.driver' => 'smtp',
            'mail.host' => 'localhost',
            'mail.from.address' => 'sender@fixture.invalid',
        ]);
        app('cache')->purge('redis');
        app()->forgetInstance(\App\Support\Setting::class);
        Schema::create('v2_settings', function (Blueprint $table) {
            $table->id();
            $table->string('name')->unique();
            $table->text('value')->nullable();
            $table->timestamps();
        });
        foreach ([
            '2025_01_18_140511_create_plugins_table.php',
            '2026_03_11_000001_replace_v2_log_with_admin_audit_log.php',
            '2023_03_19_000000_create_v2_tables.php',
            '2026_04_20_000001_create_mail_templates_table.php',
            '2025_07_27_000001_create_v2_subscribe_templates_table.php',
            '2026_12_10_000001_add_subscription_template_library.php',
        ] as $file) {
            (require database_path('migrations/' . $file))->up();
        }
        $admin = new User(['email' => 'admin@fixture.invalid']);
        $admin->id = 1;
        $admin->is_admin = true;
        Sanctum::actingAs($admin);
        $this->admin = '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key'))));
    }

    public function test_encryption_save_and_laravel_transport_selection(): void
    {
        $save = $this->admin . '/config/save';
        $fetch = $this->admin . '/config/fetch';
        $this->postJson($save, ['email_host' => 'localhost', 'email_port' => 465, 'email_encryption' => 'SSL'])->assertOk();
        $this->getJson($fetch)->assertJsonPath('data.email.email_encryption', 'ssl');
        $transport = (new \ReflectionMethod(MailService::class, 'deliveryMailer'))->invoke(null)->getSymfonyTransport();
        $this->assertTrue($transport->getStream()->isTLS());

        $this->postJson($save, ['email_encryption' => 'tls'])->assertOk();
        $transport = (new \ReflectionMethod(MailService::class, 'deliveryMailer'))->invoke(null)->getSymfonyTransport();
        $this->assertFalse($transport->getStream()->isTLS(), 'STARTTLS must not use implicit TLS, even on port 465');
        $this->assertTrue($transport->isTlsRequired());

        foreach (['bogus', '0', ['tls']] as $invalid) {
            $this->postJson($save, ['email_encryption' => $invalid])->assertUnprocessable();
        }
        $this->getJson($fetch)->assertJsonPath('data.email.email_encryption', 'tls');
        $this->postJson($save, ['email_encryption' => ''])->assertOk();
        $this->getJson($fetch)->assertJsonPath('data.email.email_encryption', null);
        $transport = (new \ReflectionMethod(MailService::class, 'deliveryMailer'))->invoke(null)->getSymfonyTransport();
        $this->assertTrue($transport->getStream()->isTLS(), 'Automatic mode keeps the previous port-based inference');
    }

    public function test_admin_send_refuses_a_plain_server_when_tls_is_selected(): void
    {
        foreach (['tls', null] as $mode) {
            [$proc, $pipes] = $this->startPlainSmtp();
            try {
                $port = (int) fgets($pipes[1]);
                $this->assertGreaterThan(0, $port, $port ? '' : stream_get_contents($pipes[2]));
                $this->postJson($this->admin . '/config/save', [
                    'email_host' => '127.0.0.1', 'email_port' => $port, 'email_encryption' => $mode,
                ])->assertOk();
                $result = $this->postJson($this->admin . '/config/testSendMail', [])->assertOk();
                if ($mode === 'tls') {
                    $this->assertStringContainsString('TLS required', $result->json('data.error'));
                } else {
                    $result->assertJsonPath('data.error', null);
                }
                $commands = stream_get_contents($pipes[1]);
                $this->assertStringContainsString('EHLO', $commands);
                if ($mode === 'tls') {
                    $this->assertStringNotContainsString('MAIL FROM', $commands);
                } else {
                    $this->assertStringContainsString('MAIL FROM', $commands);
                }
            } finally {
                foreach ($pipes as $pipe) {
                    fclose($pipe);
                }
                proc_close($proc);
            }
        }
    }

    private function startPlainSmtp(): array
    {
        $fixture = <<<'FIXTURE'
        $server = stream_socket_server('tcp://127.0.0.1:0');
        if (!$server) { exit(2); }
        echo substr(strrchr(stream_socket_get_name($server, false), ':'), 1), PHP_EOL;
        $client = stream_socket_accept($server, 5);
        if (!$client) { exit(3); }
        stream_set_timeout($client, 5);
        fwrite($client, "220 fixture.example.invalid\r\n");
        $data = false;
        while (($line = fgets($client)) !== false) {
            if ($data) {
                if (rtrim($line) === '.') {
                    $data = false;
                    fwrite($client, "250 accepted into fixture only\r\n");
                }
                continue;
            }
            echo $line;
            if (str_starts_with($line, 'QUIT')) {
                fwrite($client, "221 bye\r\n");
                break;
            }
            if (str_starts_with($line, 'DATA')) {
                $data = true;
                fwrite($client, "354 continue\r\n");
            } else {
                fwrite($client, "250 OK\r\n");
            }
        }
        FIXTURE;
        $proc = proc_open([PHP_BINARY, '-n', '-r', $fixture], [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
        $this->assertIsResource($proc);
        stream_set_timeout($pipes[1], 12);
        return [$proc, $pipes];
    }
}
