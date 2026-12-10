<?php

namespace App\Http\Controllers\V2\Admin;

use App\Http\Controllers\Controller;
use App\Models\MailTemplate;
use App\Services\MailService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Support\Facades\Log;

class MailTemplateController extends Controller
{
    private const CATALOGUE = 'v2_mail_template_library';

    public function list()
    {
        $dbTemplates = MailTemplate::all()->keyBy('name');

        $result = [];
        foreach (MailTemplate::TEMPLATES as $name => $meta) {
            $db = $dbTemplates->get($name);
            $result[] = [
                'name' => $name,
                'label' => $meta['label'],
                'customized' => $db !== null,
                'subject' => $db?->subject,
                'updated_at' => $db?->updated_at?->timestamp,
            ];
        }

        return $this->success($result);
    }

    public function get(Request $request)
    {
        $name = $request->input('name');
        $meta = MailTemplate::getMeta($name);
        if (!$meta) {
            return $this->fail([404, '模板不存在']);
        }

        $db = MailTemplate::where('name', $name)->first();

        return $this->success([
            'name' => $name,
            'label' => $meta['label'],
            'required_vars' => $meta['required_vars'],
            'optional_vars' => $meta['optional_vars'],
            'customized' => $db !== null,
            'subject' => $db?->subject ?? $this->getDefaultSubject($name),
            'content' => $db?->content ?? $this->getDefaultContent($name),
        ]);
    }

    public function catalogue()
    {
        $groups = DB::table(self::CATALOGUE)->orderBy('id')->get()->groupBy('purpose');
        $items = [];
        foreach (MailTemplate::TEMPLATES as $purpose => $meta) {
            $rows = $groups->get($purpose, collect());
            $builtin = $rows->firstWhere('label', MailTemplate::BUILTIN);
            abort_unless($builtin, 503, '邮件模板未完成迁移');
            foreach ($rows as $row) {
                $items[] = $this->item($row, $this->activeId($builtin));
            }
        }
        return $this->success($items);
    }

    public function variant(Request $request)
    {
        $data = $request->validate($this->identity());
        $row = $this->lookup($data['name'], $data['id'] ?? null);
        $active = $this->activeId($this->lookup($data['name'], null));
        $meta = MailTemplate::TEMPLATES[$data['name']];
        return $this->success($this->item($row, $active) + [
            'subject' => $row->subject ?? $this->getDefaultSubject($row->purpose),
            'content' => $row->content ?? $this->getDefaultContent($row->purpose),
            'required_vars' => $meta['required_vars'],
            'optional_vars' => $meta['optional_vars'],
        ]);
    }

    public function retiredWrite()
    {
        abort(409, '邮件模板已升级，请刷新管理后台后再操作');
    }

    public function save(Request $request)
    {
        // The still-cached older admin could otherwise overwrite today's effective template.
        if (!$request->has('label')) {
            return $this->retiredWrite();
        }

        $data = $request->validate($this->identity() + [
            'label' => ['required', 'string', 'max:80', Rule::notIn([MailTemplate::BUILTIN])],
            'subject' => ['required', 'string', 'max:255'],
            'content' => ['required', 'string', 'max:500000'],
            'revision' => ['required_with:id', 'nullable', 'regex:/^[a-f0-9]{64}$/'],
            'confirm_active' => ['sometimes', 'boolean'],
        ]);
        $id = isset($data['id']) ? (int) $data['id'] : null;
        $name = $data['name'];
        abort_if(strpbrk($data['subject'], "\r\n") !== false, 422, '邮件主题必须为单行');
        $this->validateContent($name, $data['content']);

        return DB::transaction(function () use ($data, $id, $name) {
            $slot = $this->lockSlot($name);
            $active = $this->activeId($slot);
            $row = $id === null ? null : $this->lookup($name, $id);
            if ($row) {
                $this->checkRevision($row, $data['revision']);
            }
            $using = $id !== null && $id === $active;
            abort_if($using && empty($data['confirm_active']), 409, '模板正在使用，请确认会影响后续邮件');

            $duplicates = DB::table(self::CATALOGUE)->where('purpose', $name)->where('label', $data['label']);
            if ($id !== null) {
                $duplicates->where('id', '!=', $id);
            }
            abort_if($duplicates->exists(), 422, '该用途下已有同名模板');

            $values = [
                'label' => $data['label'], 'subject' => $data['subject'],
                'content' => $data['content'], 'updated_at' => now(),
            ];

            if ($id === null) {
                $id = DB::table(self::CATALOGUE)->insertGetId($values + ['purpose' => $name, 'created_at' => now()]);
            } else {
                DB::table(self::CATALOGUE)->where('id', $id)->update($values);
            }
            $saved = $this->lookup($name, $id);
            if ($using) {
                $this->setEffective($name, $saved);
            }

            return $this->success($this->item($saved, $active));
        });
    }

    public function activate(Request $request)
    {
        $data = $request->validate(array_replace($this->identity(true), [
            'revision' => ['required', 'regex:/^[a-f0-9]{64}$/'],
            'expected_active_id' => ['present', 'nullable', 'integer', 'min:1'],
        ]));
        $name = $data['name'];
        return DB::transaction(function () use ($data, $name) {
            $slot = $this->lockSlot($name);
            $expected = $data['expected_active_id'] === null ? null : (int) $data['expected_active_id'];
            abort_if($this->activeId($slot) !== $expected, 409, '当前模板已变化，请刷新后重试');
            $id = $data['id'] === null ? null : (int) $data['id'];
            $row = $id === null ? $slot : $this->lookup($name, $id);
            $this->checkRevision($row, $data['revision']);
            if ($id !== null) {
                $this->validateContent($name, $row->content);
            }
            $this->setEffective($name, $id === null ? null : $row);
            DB::table(self::CATALOGUE)->where('id', $slot->id)->update(['active_custom_id' => $id]);

            return $this->success($this->item($row, $id));
        });
    }

    public function drop(Request $request)
    {
        $data = $request->validate($this->identity(true) + [
            'revision' => ['required', 'regex:/^[a-f0-9]{64}$/'],
        ]);
        abort_if($data['id'] === null, 422, '内置模板不能删除');
        $name = $data['name'];
        $id = (int) $data['id'];
        return DB::transaction(function () use ($data, $name, $id) {
            $slot = $this->lockSlot($name);
            $row = $this->lookup($name, $id);
            abort_if($this->activeId($slot) === $id, 409, '请先切换当前使用的模板');
            $this->checkRevision($row, $data['revision']);
            DB::table(self::CATALOGUE)->where('id', $id)->delete();
            return $this->success(true);
        });
    }

    private function identity(bool $idRequired = false): array
    {
        return [
            'name' => ['required', Rule::in(MailTemplate::getNames())],
            'id' => [$idRequired ? 'present' : 'sometimes', 'nullable', 'integer', 'min:1'],
        ];
    }

    private function lookup(string $purpose, int|string|null $id): object
    {
        $query = DB::table(self::CATALOGUE)->where('purpose', $purpose);
        $row = $id === null
            ? $query->where('label', MailTemplate::BUILTIN)->first()
            : $query->where('label', '!=', MailTemplate::BUILTIN)->where('id', $id)->first();
        abort_unless($row, $id === null ? 503 : 404, $id === null ? '邮件模板未完成迁移' : '该用途下没有此模板');
        return $row;
    }

    private function lockSlot(string $purpose): object
    {
        $slot = DB::table(self::CATALOGUE)->where('purpose', $purpose)
            ->where('label', MailTemplate::BUILTIN)->lockForUpdate()->first();
        abort_unless($slot, 503, '邮件模板未完成迁移');
        return $slot;
    }

    private function activeId(object $slot): ?int
    {
        return $slot->active_custom_id === null ? null : (int) $slot->active_custom_id;
    }

    private function item(object $row, ?int $active): array
    {
        $id = $row->label === MailTemplate::BUILTIN ? null : (int) $row->id;
        return [
            'name' => $row->purpose, 'purpose_label' => MailTemplate::TEMPLATES[$row->purpose]['label'],
            'id' => $id, 'label' => $row->label, 'active' => $id === $active,
            'revision' => $this->revision($row),
        ];
    }

    private function revision(object $row): string
    {
        return hash('sha256', json_encode([$row->label, $row->subject, $row->content], JSON_THROW_ON_ERROR));
    }

    private function checkRevision(object $row, string $revision): void
    {
        abort_unless(hash_equals($this->revision($row), $revision), 409, '模板已被修改，请刷新后重试');
    }

    private function validateContent(string $name, string $content): void
    {
        $errors = MailTemplate::validateContent($name, $content);
        abort_if($errors, 422, implode('；', $errors));
    }

    private function setEffective(string $name, ?object $variant): void
    {
        // Preserve the existing send path and keep it reversible with the previous code.
        if ($variant === null) {
            MailTemplate::where('name', $name)->delete();
        } else {
            MailTemplate::updateOrCreate(['name' => $name], [
                'subject' => $variant->subject, 'content' => $variant->content,
            ]);
        }
    }

    public function test(Request $request)
    {
        $data = $request->validate($this->identity() + ['email' => ['sometimes', 'email:rfc', 'max:254']]);
        $name = $data['name'];
        $params = [
            'email' => $data['email'] ?? $request->user()->email,
            'subject' => $this->getTestSubject($name),
            'template_name' => $name,
            'template_value' => $this->getTestVars($name),
        ];
        $explicit = array_key_exists('id', $data);
        $variant = $explicit ? $this->lookup($name, $data['id']) : null;

        try {
            $log = $explicit
                ? MailService::sendSavedTemplateTest($params, $data['id'] === null ? null : new MailTemplate([
                    'subject' => $variant->subject, 'content' => $variant->content,
                ]))
                : MailService::sendEmail($params);

            return $log['error'] ? $this->fail([500, '测试邮件发送失败，请检查邮件服务日志']) : $this->success(true);
        } catch (\Exception $e) {
            Log::error($e);
            return $this->fail([500, '测试邮件发送失败，请检查邮件服务日志']);
        }
    }

    private function getTestSubject(string $name): string
    {
        $appName = admin_setting('app_name', 'XBoard');
        return match ($name) {
            'verify' => "{$appName} - 验证码测试",
            'notify' => "{$appName} - 通知测试",
            'remindExpire' => "{$appName} - 到期提醒测试",
            'remindTraffic' => "{$appName} - 流量提醒测试",
            'mailLogin' => "{$appName} - 登录链接测试",
            default => "{$appName} - 邮件测试",
        };
    }

    private function getTestVars(string $name): array
    {
        $appName = admin_setting('app_name', 'XBoard');
        $appUrl = admin_setting('app_url', 'https://example.com');

        return match ($name) {
            'verify' => [
                'name' => $appName,
                'code' => '123456',
                'url' => $appUrl,
            ],
            'notify' => [
                'name' => $appName,
                'content' => '这是一封测试通知邮件。',
                'url' => $appUrl,
            ],
            'remindExpire' => [
                'name' => $appName,
                'url' => $appUrl,
            ],
            'remindTraffic' => [
                'name' => $appName,
                'url' => $appUrl,
            ],
            'mailLogin' => [
                'name' => $appName,
                'link' => $appUrl . '/login?token=test-token',
                'url' => $appUrl,
            ],
            default => ['name' => $appName, 'url' => $appUrl],
        };
    }

    private function getDefaultSubject(string $name): string
    {
        $appName = admin_setting('app_name', 'XBoard');
        return match ($name) {
            'verify' => "{$appName} - 邮箱验证码",
            'notify' => "{$appName} - 站点通知",
            'remindExpire' => "{$appName} - 服务即将到期",
            'remindTraffic' => "{$appName} - 流量使用提醒",
            'mailLogin' => "{$appName} - 邮件登录",
            default => "{$appName}",
        };
    }

    private function getDefaultContent(string $name): string
    {
        $theme = 'default';
        $viewName = "mail.{$theme}.{$name}";

        try {
            $viewPath = resource_path("views/mail/{$theme}/{$name}.blade.php");
            if (file_exists($viewPath)) {
                $blade = file_get_contents($viewPath);
                return self::bladeToPlaceholder($blade);
            }
        } catch (\Throwable $e) {
            // ignore
        }

        return self::hardcodedDefault($name);
    }

    /**
     * Convert Blade syntax to {{placeholder}} syntax for editing.
     */
    private static function bladeToPlaceholder(string $blade): string
    {
        // {{$var}} → {{var}}
        $result = preg_replace('/\{\{\s*\$([a-zA-Z_]+)\s*\}\}/', '{{$1}}', $blade);
        // {!! nl2br($var) !!} → {{var}}
        $result = preg_replace('/\{!!\s*nl2br\(\$([a-zA-Z_]+)\)\s*!!\}/', '{{$1}}', $result);
        // {!! $var !!} → {{var}}
        $result = preg_replace('/\{!!\s*\$([a-zA-Z_]+)\s*!!\}/', '{{$1}}', $result);
        return $result;
    }

    private static function hardcodedDefault(string $name): string
    {
        $layout = fn($title, $body) => <<<HTML
<div style="background: #eee">
    <table width="600" border="0" align="center" cellpadding="0" cellspacing="0">
        <tbody>
        <tr>
            <td>
                <div style="background:#fff">
                    <table width="100%" border="0" cellspacing="0" cellpadding="0">
                        <thead>
                        <tr>
                            <td valign="middle" style="padding-left:30px;background-color:#415A94;color:#fff;padding:20px 40px;font-size: 21px;">{{name}}</td>
                        </tr>
                        </thead>
                        <tbody>
                        <tr style="padding:40px 40px 0 40px;display:table-cell">
                            <td style="font-size:24px;line-height:1.5;color:#000;margin-top:40px">{$title}</td>
                        </tr>
                        <tr>
                            <td style="font-size:14px;color:#333;padding:24px 40px 0 40px">
                                尊敬的用户您好！<br /><br />{$body}
                            </td>
                        </tr>
                        </tbody>
                    </table>
                </div>
                <div>
                    <table width="100%" border="0" cellspacing="0" cellpadding="0">
                        <tbody>
                        <tr>
                            <td style="padding:20px 40px;font-size:12px;color:#999;line-height:20px;background:#f7f7f7"><a href="{{url}}" style="font-size:14px;color:#929292">返回{{name}}</a></td>
                        </tr>
                        </tbody>
                    </table>
                </div>
            </td>
        </tr>
        </tbody>
    </table>
</div>
HTML;

        return match ($name) {
            'verify' => $layout('邮箱验证码', '您的验证码是：{{code}}，请在 5 分钟内进行验证。如果该验证码不为您本人申请，请无视。'),
            'notify' => $layout('网站通知', '{{content}}'),
            'remindExpire' => $layout('服务到期提醒', '您的服务即将在24小时内到期，如需继续使用请及时续费。'),
            'remindTraffic' => $layout('流量使用提醒', '您的流量使用已达到80%，请注意流量使用情况。'),
            'mailLogin' => $layout('登入到{{name}}', '您正在登入到{{name}}, 请在 5 分钟内点击下方链接进行登入。如果您未授权该登入请求，请无视。<a href="{{link}}">{{link}}</a>'),
            default => $layout('通知', '{{content}}'),
        };
    }
}
