<?php

namespace App\Http\Controllers\V2\Admin;

use App\Http\Controllers\Controller;
use App\Models\SubscribeTemplate;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Symfony\Component\Yaml\Yaml;

class SubscriptionTemplateController extends Controller
{
    private const CATALOG = 'v2_custom_subscribe_templates';

    public function index()
    {
        $slots = SubscribeTemplate::query()->pluck('active_custom_id', 'name');
        $custom = DB::table(self::CATALOG)->orderBy('id')->get()->groupBy('client');
        $rows = [];
        foreach (array_keys(SubscribeTemplate::CLIENTS) as $client) {
            abort_unless($slots->has($client), 500, '订阅模板未完成迁移');
            $active = $slots[$client] === null ? null : (int) $slots[$client];
            $rows[] = $this->item($client, null, '内置模板', SubscribeTemplate::builtin($client), $active);
            foreach ($custom->get($client, []) as $row) {
                $rows[] = $this->item($client, (int) $row->id, $row->label, $row->content, $active);
            }
        }
        return $this->success($rows);
    }

    public function show(Request $request)
    {
        $data = $request->validate($this->identity(false));
        $slot = SubscribeTemplate::where('name', $data['client'])->firstOrFail();
        $row = $this->find($data['client'], $data['id'] ?? null);
        $content = $row ? $row->content : SubscribeTemplate::builtin($data['client']);
        return $this->success($this->item(
            $data['client'], $row ? (int) $row->id : null, $row->label ?? '内置模板', $content,
            $slot->active_custom_id === null ? null : (int) $slot->active_custom_id
        ) + ['content' => $content]);
    }

    public function save(Request $request)
    {
        $data = $request->validate($this->identity(false) + [
            'name' => ['required', 'string', 'max:80', Rule::notIn(['内置模板'])],
            'content' => ['required', 'string', 'max:500000'],
            'revision' => ['required_with:id', 'nullable', 'regex:/^[a-f0-9]{64}$/'],
            'confirm_active' => ['sometimes', 'boolean'],
        ]);
        $client = $data['client'];
        $id = isset($data['id']) ? (int) $data['id'] : null;
        $this->validateRender($client, $data['content']);

        return DB::transaction(function () use ($data, $client, $id) {
            $slot = $this->lockSlot($client);
            $row = $this->find($client, $id);
            $this->checkRevision($row, $data['revision'] ?? null);
            $active = $slot->active_custom_id === null ? null : (int) $slot->active_custom_id;
            $using = $id !== null && $active === $id;
            abort_if($using && empty($data['confirm_active']), 409, '模板正在使用，请确认这次保存会影响后续订阅');
            $duplicates = DB::table(self::CATALOG)->where('client', $client)->where('label', $data['name']);
            if ($id !== null) {
                $duplicates->where('id', '!=', $id);
            }
            abort_if($duplicates->exists(), 422, '该客户端已有同名模板');

            $values = ['label' => $data['name'], 'content' => $data['content'], 'updated_at' => now()];
            if ($id === null) {
                $id = DB::table(self::CATALOG)->insertGetId($values + ['client' => $client, 'created_at' => now()]);
            } else {
                DB::table(self::CATALOG)->where('id', $id)->update($values);
            }
            if ($using) {
                $slot->update(['content' => $data['content']]);
            }
            return $this->success($this->item($client, $id, $data['name'], $data['content'], $active));
        });
    }

    public function activate(Request $request)
    {
        $data = $request->validate($this->identity(true) + [
            'expected_active_id' => ['present', 'nullable', 'integer', 'min:1'],
            'revision' => ['required', 'regex:/^[a-f0-9]{64}$/'],
        ]);
        return DB::transaction(function () use ($data) {
            $client = $data['client'];
            $slot = $this->lockSlot($client);
            $active = $slot->active_custom_id === null ? null : (int) $slot->active_custom_id;
            $expected = $data['expected_active_id'] === null ? null : (int) $data['expected_active_id'];
            abort_if($active !== $expected, 409, '当前模板已变化，请刷新后重试');
            $row = $this->find($client, $data['id']);
            $id = $row ? (int) $row->id : null;
            $content = $row ? $row->content : SubscribeTemplate::builtin($client);
            $label = $row->label ?? '内置模板';
            abort_unless(hash_equals($this->revision($label, $content), $data['revision']), 409, '模板已被修改，请刷新后重试');
            $this->validateRender($client, $content);
            $slot->update(['active_custom_id' => $id, 'content' => $content]);
            return $this->success($this->item($client, $id, $label, $content, $id));
        });
    }

    public function drop(Request $request)
    {
        $data = $request->validate($this->identity(true) + ['revision' => ['required', 'regex:/^[a-f0-9]{64}$/']]);
        abort_if($data['id'] === null, 422, '内置模板不能删除');
        return DB::transaction(function () use ($data) {
            $slot = $this->lockSlot($data['client']);
            $row = $this->find($data['client'], $data['id']);
            abort_if((int) $slot->active_custom_id === (int) $row->id, 409, '请先切换当前使用的模板');
            $this->checkRevision($row, $data['revision']);
            DB::table(self::CATALOG)->where('id', $row->id)->delete();
            return $this->success(true);
        });
    }

    private function identity(bool $required): array
    {
        return [
            'client' => ['required', Rule::in(array_keys(SubscribeTemplate::CLIENTS))],
            'id' => [$required ? 'present' : 'sometimes', 'nullable', 'integer', 'min:1'],
        ];
    }

    private function lockSlot(string $client): SubscribeTemplate
    {
        return SubscribeTemplate::where('name', $client)->lockForUpdate()->firstOrFail();
    }

    private function find(string $client, int|string|null $id): ?object
    {
        if ($id === null) {
            return null;
        }
        $row = DB::table(self::CATALOG)->where('client', $client)->where('id', $id)->first();
        abort_unless($row !== null, 404, '该客户端下没有此模板');
        return $row;
    }

    private function revision(string $name, ?string $content): string
    {
        return hash('sha256', json_encode([$name, $content], JSON_THROW_ON_ERROR));
    }

    private function checkRevision(?object $row, ?string $revision): void
    {
        abort_if($row && !hash_equals($this->revision($row->label, $row->content), $revision ?? ''), 409, '模板已被修改，请刷新后重试');
    }

    private function item(string $client, ?int $id, string $name, ?string $content, ?int $active): array
    {
        return [
            'client' => $client, 'id' => $id, 'name' => $name,
            'active' => $id === $active, 'revision' => $this->revision($name, $content),
        ];
    }

    private function validateRender(string $client, ?string $content): void
    {
        abort_if($content === null || trim($content) === '', 422, '模板正文不能为空');
        try {
            if ($client === 'singbox') {
                $parsed = json_decode($content, true, 512, JSON_THROW_ON_ERROR);
                if (!is_array($parsed) || !is_array($parsed['outbounds'] ?? null)) {
                    throw new \InvalidArgumentException('missing outbounds');
                }
            } elseif (in_array($client, ['clash', 'clashmeta', 'stash'], true)) {
                $parsed = Yaml::parse($content);
                foreach (['proxies', 'proxy-groups', 'rules'] as $key) {
                    if (!is_array($parsed) || !array_key_exists($key, $parsed) ||
                        ($parsed[$key] !== null && !is_array($parsed[$key]))) {
                        throw new \InvalidArgumentException('missing yaml section');
                    }
                }
            } elseif (!preg_match('/^\s*\[Proxy\]/mi', $content) || !preg_match('/^\s*\[Rule\]/mi', $content)) {
                throw new \InvalidArgumentException('missing text section');
            }

            $protocol = SubscribeTemplate::CLIENTS[$client][0];
            $response = (new $protocol(
                ['id' => 0, 'token' => 'template-preview-only', 'uuid' => '00000000-0000-4000-8000-000000000000',
                    'u' => 0, 'd' => 0, 'transfer_enable' => 1073741824, 'expired_at' => null],
                [], templateCandidate: $content
            ))->handle();
            if ($response->getStatusCode() !== 200 || trim($response->getContent()) === '') {
                throw new \RuntimeException('empty render');
            }
        } catch (\Throwable) {
            abort(422, '模板未能生成有效订阅，请检查格式和必需字段');
        }
    }
}
