import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  mailList,
  mailDetail,
  mailPayload,
  saveMail,
  resetMail,
  renderMailSample,
  parseMail,
} from '../src/domain/mail'
import { configField, configDraftEqual } from '../src/domain/config-fields'
import {
  configPayload,
  saveConfig,
  verifyConfig,
  verifyConfigPreserved,
} from '../src/domain/config'
import { requiresReview } from '../src/domain/mutation'
const raw = {
    name: 'verify',
    label: '验证码',
    customized: false,
    subject: '{{name}} 验证码',
    content: '<!--keep--><p>{{code}}</p>',
    required_vars: ['code'],
    optional_vars: ['name', 'url'],
  },
  detail = parseMail(raw),
  api = (f: typeof fetch) =>
    new XboardApi({ apiOrigin: 'https://fixture.invalid', securePath: 'fixture' }, '', f),
  json = (d: unknown) => new Response(JSON.stringify({ data: d })),
  draft = {
    subject: '新主题 {{name}}',
    content: '<!--keep--><p>{{code}}</p><custom data-x="0">{{extra|fallback}}</custom>',
  }
it('uses definitions for integer booleans, null numbers, enums and sensitive credentials', () => {
  expect(configField('stop_register', 0).kind).toBe('boolean')
  expect(configField('email_port', null).kind).toBe('number')
  expect(configField('email_password', null).kind).toBe('password')
  expect(configField('captcha_type', 'turnstile').options).toContainEqual([
    'turnstile',
    'Turnstile',
  ])
  expect(configField('secure_path', 'path')).toMatchObject({ disabled: false, kind: 'text' })
})
it('reverting switches, selects and JSON formatting clears drafts', () => {
  expect(configDraftEqual('stop_register', false, 0)).toBe(true)
  expect(configDraftEqual('reset_traffic_method', '0', 0)).toBe(true)
  expect(configDraftEqual('email_port', 587, '587')).toBe(true)
  expect(
    configDraftEqual('email_whitelist_suffix', '[\n"example.invalid"\n]', ['example.invalid']),
  ).toBe(true)
  expect(configDraftEqual('email_whitelist_suffix', 'bad', ['example.invalid'])).toBe(false)
})
it('rejects compatibility aliases and unknown fields before saving', () => {
  for (const key of ['recaptcha_enable', 'frontend_theme', 'unknown'])
    expect(() => configPayload({ safe: { [key]: 'original' } }, { [key]: 'new' })).toThrow()
})
it('saves the original secure_path through the old path then verifies through the new path', async () => {
  const original = { safe: { secure_path: 'old_path_123' }, site: { app_name: 'keep' } },
    updated = { ...original, safe: { secure_path: 'new-path_456' } },
    f = vi
      .fn()
      .mockResolvedValueOnce(json(original))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(json(updated)),
    client = new XboardApi(
      { apiOrigin: 'https://fixture.invalid', securePath: 'old_path_123' },
      'Bearer fixture',
      f,
    )
  expect(await saveConfig(client, original, { secure_path: 'new-path_456' })).toEqual(updated)
  expect(f.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
    '/api/v2/old_path_123/config/fetch',
    '/api/v2/old_path_123/config/save',
    '/api/v2/new-path_456/config/fetch',
  ])
  expect(new Headers(f.mock.calls[2][1].headers).get('Authorization')).toBe('Bearer fixture')
  expect(client.config.securePath).toBe('old_path_123')
  for (const secure_path of ['short', 'contains/slash', 'with space'])
    expect(() => configPayload(original, { secure_path })).toThrow('管理安全路径')
})
it('enforces typed ranges, required numeric values, arrays and original singbox text', () => {
  const source = {
    email: { email_port: null },
    safe: { recaptcha_v3_score_threshold: 0.5, email_whitelist_suffix: [] },
    subscribe_template: { subscribe_template_singbox: '{}' },
  }
  expect(() => configPayload(source, { email_port: 65536 })).toThrow()
  expect(() => configPayload(source, { email_port: null })).toThrow()
  expect(() => configPayload(source, { recaptcha_v3_score_threshold: 1.1 })).toThrow()
  expect(() => configPayload(source, { email_whitelist_suffix: '[0,false]' })).toThrow()
  expect(() => configPayload(source, { subscribe_template_singbox: '{bad' })).toThrow()
  const text = '{ "advanced": [0, false, null], "name": "{{name}}" }'
  expect(configPayload(source, { subscribe_template_singbox: text })).toEqual({
    subscribe_template_singbox: text,
  })
})
it('saves yuan, nullable percentages and numeric switches without hidden changes', () => {
  const source = {
    site: { stop_register: 0, subscribe_url: 'https://preserve.invalid' },
    invite: { commission_withdraw_limit: 100, commission_distribution_l1: null },
    email: { email_password: 'canary' },
  }
  expect(
    configPayload(source, {
      stop_register: true,
      commission_withdraw_limit: 12.34,
      commission_distribution_l1: null,
    }),
  ).toEqual({
    stop_register: 1,
    commission_withdraw_limit: 12.34,
    commission_distribution_l1: null,
  })
})
it('verifies boolean casting, nullable strings, preserved unknown fields and captcha alias only', () => {
  expect(() =>
    verifyConfig(
      { stop_register: 0, captcha_enable: true, email_encryption: '' },
      {
        site: { stop_register: false },
        safe: { captcha_enable: 1 },
        email: { email_encryption: null },
      },
    ),
  ).not.toThrow()
  const before = {
    safe: { captcha_enable: false, recaptcha_enable: false },
    extra: { advanced: { zero: 0, off: false, unset: null } },
  }
  expect(() =>
    verifyConfigPreserved(
      before,
      { ...before, safe: { captcha_enable: true, recaptcha_enable: true } },
      ['captcha_enable'],
    ),
  ).not.toThrow()
  expect(() =>
    verifyConfigPreserved(before, { safe: before.safe, extra: { advanced: {} } }, []),
  ).toThrow('回读')
})
it('does config preflight and full readback with no auto-retry if unrelated advanced config is lost', async () => {
  const source = { site: { app_name: 'old' }, advanced: { extra: { zero: 0 } } },
    calls: string[] = [],
    f = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push(String(url))
      if (init?.method === 'POST') return json(true)
      return json(
        calls.length === 1 ? source : { site: { app_name: 'new' }, advanced: { extra: {} } },
      )
    })
  const err = await saveConfig(api(f), source, { app_name: 'new' }).catch((e) => e)
  expect(requiresReview(err)).toBe(true)
  expect(calls.filter((p) => p.endsWith('/save'))).toHaveLength(1)
})
it('strips template bodies and extra fields from cached list summaries', async () => {
  const r = await mailList(api(async () => json([{ ...raw, token: 'canary', updated_at: 100 }])))
  expect(JSON.stringify(r)).not.toMatch(/content|subject|canary|optional_vars/)
  expect(r[0].name).toBe('verify')
  await expect(mailList(api(async () => json([{ name: 'verify' }])))).rejects.toThrow('状态格式')
})
it('loads details via GET with a known template name and whitelisted metadata', async () => {
  const f = vi.fn(async () => json({ ...raw, credential: 'canary' }))
  expect(await mailDetail(api(f), 'verify')).toEqual(detail)
  const args = f.mock.calls[0] as unknown as [string, RequestInit]
  expect(args[0]).toContain('get?name=verify')
  expect(args[1].method).toBe('GET')
  expect(() => parseMail({ ...raw, required_vars: [2] })).toThrow()
})
it('rejects a different valid template returned for the requested identity before any write', async () => {
  const f = vi.fn().mockResolvedValue(json({ ...raw, name: 'notify' }))
  await expect(mailDetail(api(f), 'verify')).rejects.toThrow('身份不匹配')
  expect(f).toHaveBeenCalledOnce()
  expect(f.mock.calls[0][1].method).toBe('GET')
})
it('accepts middleware trimming for a saved template while sending its original source', async () => {
  const value = {
      subject: '  新主题  ',
      content: ' \n<!--keep--><p>{{code}}</p>\n  内部缩进  \n末行\n ',
    },
    saved = {
      ...raw,
      subject: value.subject.trim(),
      content: value.content.trim(),
      customized: true,
    },
    f = vi
      .fn()
      .mockResolvedValueOnce(json(raw))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(json(saved))
  expect((await saveMail(api(f), detail, value)).content).toBe(saved.content)
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ name: 'verify', ...value })
  const broken = vi
    .fn()
    .mockResolvedValueOnce(json(raw))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(
      json({ ...saved, content: saved.content.replace('  内部缩进  ', '内部缩进') }),
    )
  await expect(saveMail(api(broken), detail, value)).rejects.toThrow('邮件模板')
})
it('accepts only known request-boundary normalizations for ordinary and nested settings', () => {
  const source = {
    app_name: '  测试站点  ',
    email_whitelist_suffix: [' one.test ', 'two.test'],
    app_description: ' \n首行\n  内部缩进  \n末行\n ',
  }
  expect(() =>
    verifyConfig(source, {
      site: { app_name: '测试站点', app_description: '首行\n  内部缩进  \n末行' },
      safe: { email_whitelist_suffix: ['one.test', 'two.test'] },
    }),
  ).not.toThrow()
  expect(() =>
    verifyConfig(source, {
      site: { app_name: '测试站点', app_description: '首行\n内部缩进\n末行' },
      safe: { email_whitelist_suffix: ['one.test', 'two.test'] },
    }),
  ).toThrow('app_description')
})
it('matches required placeholders exactly, without treating spaced placeholders as valid', () => {
  expect(() => mailPayload(detail, { ...draft, content: '{{ code }}' })).toThrow('{{code}}')
  expect(() => mailPayload(detail, { ...draft, subject: ' ' })).toThrow()
  expect(() => mailPayload(detail, { ...draft, subject: 'x'.repeat(256) })).toThrow()
  expect(mailPayload(detail, draft)).toEqual({ name: 'verify', ...draft })
})
it('saves unchanged source markers and checks exact subject/content after readback', async () => {
  const calls: { path: string; body: unknown }[] = [],
    f = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ path: String(url), body: init?.body ? JSON.parse(String(init.body)) : null })
      return json(
        calls.length === 1
          ? raw
          : calls.length === 2
            ? true
            : { ...raw, ...draft, customized: true },
      )
    })
  expect((await saveMail(api(f), detail, draft)).content).toBe(draft.content)
  expect(calls[1].body).toEqual({ name: 'verify', ...draft })
  expect(calls).toHaveLength(3)
})
it('blocks stale templates and changed required-variable definitions before write', async () => {
  for (const changed of [{ content: 'changed {{code}}' }, { required_vars: ['code', 'new'] }]) {
    const f = vi.fn(async () => json({ ...raw, ...changed }))
    await expect(saveMail(api(f), detail, draft)).rejects.toThrow('其他操作更新')
    expect(f).toHaveBeenCalledTimes(1)
  }
})
it('detects silent body loss after a successful save and requires reload', async () => {
  let n = 0
  const f = vi.fn(async () =>
    json(++n === 1 ? raw : n === 2 ? true : { ...raw, subject: draft.subject, customized: true }),
  )
  const error = await saveMail(api(f), detail, draft).catch((e) => e)
  expect(requiresReview(error)).toBe(true)
  expect(f).toHaveBeenCalledTimes(3)
})
it('resets only customized templates and verifies the default state after readback', async () => {
  const custom = { ...detail, customized: true },
    responses = [{ ...raw, customized: true }, true, raw],
    f = vi.fn(async () => json(responses.shift()))
  expect((await resetMail(api(f), custom)).customized).toBe(false)
  await expect(resetMail(api(f), detail)).rejects.toThrow('默认模板')
  expect(f).toHaveBeenCalledTimes(3)
})
it('marks reset acknowledgements followed by stale customized data as requiring review', async () => {
  const custom = { ...raw, customized: true },
    responses = [custom, true, custom]
  const error = await resetMail(
    api(async () => json(responses.shift())),
    parseMail(custom),
  ).catch((e) => e)
  expect(requiresReview(error)).toBe(true)
})
it('does not retry interrupted saves or report success on false acknowledgements', async () => {
  let n = 0
  const f = vi.fn(async () => {
    if (++n === 1) return json(raw)
    throw Error('connection lost')
  })
  const err = await saveMail(api(f), detail, draft).catch((e) => e)
  expect(requiresReview(err)).toBe(true)
  expect(f).toHaveBeenCalledTimes(2)
  const seq = [raw, false]
  expect(
    requiresReview(
      await saveMail(
        api(async () => json(seq.shift())),
        detail,
        draft,
      ).catch((e) => e),
    ),
  ).toBe(true)
})
it('renders sample variables and fallback values without rewriting unknown placeholders', () => {
  expect(renderMailSample('{{ name }} {{unknown| 默认值 }} {{unknown}} {{code}}')).toBe(
    '示例站点 默认值 {{unknown}} 123456',
  )
  expect(renderMailSample('{{toString}}')).toBe('{{toString}}')
})
it('rejects invalid booleans and unsafe URLs while leaving subscription domains unmodified', () => {
  const s = {
    site: { stop_register: 0, app_url: 'https://example.invalid', subscribe_url: 'original' },
  }
  expect(() => configPayload(s, { stop_register: 'maybe' })).toThrow()
  expect(() => configPayload(s, { app_url: 'javascript:alert(1)' })).toThrow()
  expect(() => configPayload(s, { app_url: 'https://user:pass@example.invalid' })).toThrow()
  expect(
    configPayload(s, { subscribe_url: 'https://a.invalid,https://b.invalid' }).subscribe_url,
  ).toBe('https://a.invalid,https://b.invalid')
})
