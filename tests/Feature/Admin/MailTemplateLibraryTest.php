<?php

namespace Tests\Feature\Admin;

use App\Models\MailTemplate;
use App\Models\User;
use App\Utils\CacheKey;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Symfony\Component\Mime\Email;
use Tests\TestCase;

class MailTemplateLibraryTest extends TestCase
{
    private string $admin;
    private const SUBJECT = '此前邮件 {{name}}';
    private const CONTENT = "  <b>legacy</b>\n  <p>{{code}}</p>\n";

    protected function setUp(): void
    {
        parent::setUp();
        config()->set([
            'database.default' => 'sqlite',
            'database.connections.sqlite.database' => ':memory:',
            'session.driver' => 'array',
            'queue.default' => 'sync',
            'cache.default' => 'array',
            'mail.driver' => 'array',
            'mail.default' => 'array',
            'mail.mailers.array' => ['transport' => 'array'],
            'mail.from.address' => 'fixture@example.invalid',
        ]);

        (require database_path('migrations/2025_01_18_140511_create_plugins_table.php'))->up();
        (require database_path('migrations/2026_03_11_000001_replace_v2_log_with_admin_audit_log.php'))->up();
        $this->admin = '/api/v2/' . admin_setting('secure_path', admin_setting('frontend_admin_path', hash('crc32b', config('app.key')))) . '/mail/template';

        (require database_path('migrations/2023_03_19_000000_create_v2_tables.php'))->up();
        (require database_path('migrations/2026_04_20_000001_create_mail_templates_table.php'))->up();
        MailTemplate::create(['name' => 'verify', 'subject' => self::SUBJECT, 'content' => self::CONTENT]);
        (require database_path('migrations/2026_12_10_000002_add_mail_template_library.php'))->up();

        $admin = new User(['email' => 'admin@example.invalid']);
        $admin->id = 1;
        $admin->is_admin = true;
        Sanctum::actingAs($admin);
    }

    public function test_template_selection_controls_the_actual_verification_email_without_changing_other_purposes(): void
    {
        $rows = $this->getJson($this->admin . '/catalogue')->assertOk()->assertJsonCount(6, 'data')->json('data');
        $verifyRows = collect($rows)->where('name', 'verify');
        $legacy = $verifyRows->firstWhere('active');
        $builtin = $verifyRows->firstWhere('id', null);
        $this->assertSame(self::CONTENT, MailTemplate::where('name', 'verify')->firstOrFail()->content);
        $this->getJson($this->admin . '/variant?name=verify&id=' . $legacy['id'])->assertOk()
            ->assertJsonPath('data.subject', self::SUBJECT)->assertJsonPath('data.content', self::CONTENT);
        $this->assertStringContainsString('<b>legacy</b>', $this->verifyMail('before@example.invalid')->getHtmlBody());

        $created = $this->postJson($this->admin . '/save', [
            'name' => 'verify', 'label' => '新模板', 'subject' => '新验证码 {{code}}',
            'content' => '<p>new {{code}}</p>',
        ])->assertOk()->assertJsonPath('data.active', false)->json('data');
        $id = $created['id'];
        $selection = ['name' => 'verify', 'id' => $id, 'revision' => $created['revision'], 'expected_active_id' => $legacy['id']];
        $this->assertStringContainsString('<b>legacy</b>', $this->verifyMail('unswitched@example.invalid')->getHtmlBody());

        $this->postJson($this->admin . '/test', ['name' => 'verify', 'id' => $id, 'email' => 'preview@example.invalid'])
            ->assertOk()->assertJsonPath('data', true);
        $this->assertSame('<p>new 123456</p>', $this->lastMail()->getHtmlBody());

        $this->postJson($this->admin . '/activate', array_replace($selection, ['name' => 'notify']))->assertConflict();
        $this->postJson($this->admin . '/activate', array_replace($selection, ['name' => 'notify', 'expected_active_id' => null]))->assertNotFound();
        $this->postJson($this->admin . '/activate', $selection)->assertOk()->assertJsonPath('data.active', true);
        $sent = $this->verifyMail('after@example.invalid');
        $code = Cache::get(CacheKey::get('EMAIL_VERIFY_CODE', 'after@example.invalid'));
        $this->assertSame('<p>new ' . $code . '</p>', $sent->getHtmlBody());
        $this->assertSame('新验证码 ' . $code, $sent->getSubject());
        $this->getJson($this->admin . '/variant?name=notify')->assertOk()->assertJsonPath('data.active', true);

        $this->postJson($this->admin . '/drop', $selection)->assertConflict();
        $this->postJson($this->admin . '/activate', [
            'name' => 'verify', 'id' => null, 'revision' => $builtin['revision'], 'expected_active_id' => $id,
        ])->assertOk()->assertJsonPath('data.active', true);
        $this->assertStringNotContainsString('<p>new ', $this->verifyMail('builtin@example.invalid')->getHtmlBody());
        $this->postJson($this->admin . '/drop', $selection)->assertOk()->assertJsonPath('data', true);
        $this->getJson($this->admin . '/variant?name=verify&id=' . $id)->assertNotFound();
    }

    public function test_protection_of_required_variables_classification_and_active_edits(): void
    {
        $this->postJson($this->admin . '/save', [
            'name' => 'verify', 'label' => '坏模板', 'subject' => '无变量', 'content' => '<p>missing</p>',
        ])->assertUnprocessable();
        $this->postJson($this->admin . '/save', [
            'name' => 'verify', 'label' => MailTemplate::BUILTIN, 'subject' => '内置', 'content' => '{{code}}',
        ])->assertUnprocessable();
        $this->postJson($this->admin . '/reset', ['name' => 'verify'])->assertConflict();
        $this->postJson($this->admin . '/save', ['name' => 'verify', 'subject' => 'old', 'content' => '{{code}}'])->assertConflict();
        $rows = $this->getJson($this->admin . '/catalogue')->assertOk()->json('data');
        $active = collect($rows)->where('name', 'verify')->firstWhere('active');
        $edit = [
            'name' => 'verify', 'id' => $active['id'], 'revision' => $active['revision'],
            'label' => $active['label'], 'subject' => '已编辑', 'content' => '<p>{{code}} EDITED</p>',
        ];
        $this->postJson($this->admin . '/save', $edit)->assertConflict();
        $this->postJson($this->admin . '/save', $edit + ['confirm_active' => true])->assertOk();
        $this->assertStringContainsString(' EDITED</p>', $this->verifyMail('edited@example.invalid')->getHtmlBody());
        $this->postJson($this->admin . '/save', $edit + ['confirm_active' => true])->assertConflict();
        $audit = (string) DB::table('v2_admin_audit_log')->where('action', 'mail_template.save')->latest('id')->value('request_data');
        $this->assertStringNotContainsString('EDITED', $audit);
        $this->assertStringNotContainsString('subject', $audit);
    }

    private function verifyMail(string $recipient): Email
    {
        $this->postJson('/api/v1/passport/comm/sendEmailVerify', ['email' => $recipient])
            ->assertOk()->assertJsonPath('data', true);
        return $this->lastMail();
    }

    private function lastMail(): Email
    {
        return Mail::mailer()->getSymfonyTransport()->messages()->last()->getOriginalMessage();
    }
}
