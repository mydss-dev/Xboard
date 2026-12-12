import { it, expect, vi } from 'vitest'
import { deflateRawSync } from 'node:zlib'
import { XboardApi } from '../src/api/client'
import { inspectPluginPackage, newerRelease } from '../src/domain/plugin-package'
import {
  preparePluginUpload,
  uploadPlugin,
  upgradePlugin,
  removePlugin,
} from '../src/domain/plugin-lifecycle'
import { requiresReview } from '../src/domain/mutation'
const crc = (b: Uint8Array) => {
  let c = -1
  for (const n of b) {
    c ^= n
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0)
  }
  return (c ^ -1) >>> 0
}
const meta = {
  code: 'qa',
  name: 'QA',
  version: '1.0.0',
  type: 'feature',
  author: 'Fixture',
  description: 'Fixture',
}
function zip(
  config = meta,
  extra: { name: string; text: string; attrs?: number }[] = [],
  method = 0,
  root = 'root/',
  main = true,
) {
  const locals: Buffer[] = [],
    centrals: Buffer[] = []
  let at = 0
  const entries = [
    { name: root + 'config.json', text: JSON.stringify(config) },
    ...(main ? [{ name: root + 'Plugin.php', text: '<?php // fixture' }] : []),
    ...extra,
  ]
  for (const e of entries) {
    const n = Buffer.from(e.name),
      d = Buffer.from(e.text),
      packed = method === 8 ? deflateRawSync(d) : d,
      h = Buffer.alloc(30),
      c = Buffer.alloc(46)
    h.writeUInt32LE(0x04034b50)
    h.writeUInt16LE(method, 8)
    h.writeUInt32LE(crc(d), 14)
    h.writeUInt32LE(packed.length, 18)
    h.writeUInt32LE(d.length, 22)
    h.writeUInt16LE(n.length, 26)
    c.writeUInt32LE(0x02014b50)
    c.writeUInt16LE(method, 10)
    c.writeUInt32LE(crc(d), 16)
    c.writeUInt32LE(packed.length, 20)
    c.writeUInt32LE(d.length, 24)
    c.writeUInt16LE(n.length, 28)
    c.writeUInt32LE('attrs' in e ? (e.attrs ?? 0) : 0, 38)
    c.writeUInt32LE(at, 42)
    locals.push(h, n, packed)
    centrals.push(c, n)
    at += h.length + n.length + packed.length
  }
  const center = Buffer.concat(centrals),
    end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(center.length, 12)
  end.writeUInt32LE(at, 16)
  return new File([Buffer.concat([...locals, center, end])], 'fixture.zip', {
    type: 'application/zip',
  })
}
const plugin = {
    ...meta,
    is_installed: true,
    is_enabled: false,
    is_protected: false,
    can_be_deleted: true,
    need_upgrade: false,
    config: {
      secret: { type: 'password', value: 'preserved' },
      advanced: { type: 'object', value: { zero: 0, off: false, unset: null } },
    },
    readme: 'not cached',
  },
  other = { ...plugin, code: 'other' }
const envelope = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status }),
  response = (data: unknown) => envelope({ data }),
  api = (f: typeof fetch) =>
    new XboardApi(
      { apiOrigin: 'https://fixture.invalid', securePath: 'fixture' },
      'Bearer fixture-only',
      f,
    )
it('inspects root/nested stored/deflated archives without retaining source config or code', async () => {
  for (const root of ['', 'root/'])
    for (const method of [0, 8]) {
      const p = await inspectPluginPackage(zip(meta, [], method, root))
      expect(p.code).toBe('qa')
      expect(p.entryCount).toBe(2)
      expect(p.fileHash).toMatch(/^[a-f0-9]{64}$/)
      expect(p).not.toHaveProperty('config')
      expect(p).not.toHaveProperty('readme')
    }
})
it('rejects backend-incompatible metadata and unsafe archive paths without inventing a main-file upload requirement', async () => {
  for (const change of [
    { code: '../qa' },
    { code: 'qa-test' },
    { version: '1.0' },
    { version: '1.0.0-beta' },
    { description: '' },
    { type: 'unknown' },
  ])
    await expect(inspectPluginPackage(zip({ ...meta, ...change }))).rejects.toThrow()
  await expect(inspectPluginPackage(zip(meta, [], 0, 'a/b/'))).rejects.toThrow('一层')
  expect((await inspectPluginPackage(zip(meta, [], 0, 'root/', false))).entryCount).toBe(1)
  expect((await inspectPluginPackage(zip({ ...meta, code: '1_qa__demo' }))).code).toBe('1_qa__demo')
  for (const e of [
    { name: '../escape', text: '' },
    { name: 'root/CON.txt', text: '' },
    { name: 'root/tail.', text: '' },
    { name: 'root/config.JSON', text: '' },
    { name: 'root/link', text: '', attrs: 0xa0000000 },
    { name: 'root\\escape', text: '' },
  ])
    await expect(inspectPluginPackage(zip(meta, [e]))).rejects.toThrow()
})
it('compares formal releases numerically and rejects guessing prerelease ordering', () => {
  expect(newerRelease('1.10.0', '1.9.0')).toBe(true)
  expect(newerRelease('1.0.0', '1')).toBe(false)
  expect(() => newerRelease('1.0.0-beta', '1.0.0')).toThrow()
})
it('prepares a new file upload, sends multipart and confirms uninstalled disabled metadata', async () => {
  const file = zip(),
    seq = [[], [], { message: 'uploaded' }, [{ ...plugin, is_installed: false, config: {} }]],
    wrapped = vi.fn(async (_u: RequestInfo | URL, i?: RequestInit) => {
      const next = seq.shift()
      return next && 'message' in next ? envelope(next) : response(next)
    })
  const plan = await preparePluginUpload(api(wrapped), file)
  expect(plan.kind).toBe('new')
  const rows = await uploadPlugin(api(wrapped), file, plan)
  expect(rows[0].is_installed).toBe(false)
  expect(rows[0]).not.toHaveProperty('config')
  expect(rows[0]).not.toHaveProperty('readme')
  const init = wrapped.mock.calls[2][1]!
  expect(init.body).toBeInstanceOf(FormData)
  expect((init.headers as Record<string, string>)['Content-Type']).toBeUndefined()
  expect([...(init.body as FormData).keys()]).toEqual(['file'])
})
it('distinguishes replacing uninstalled files from upload-and-upgrade that enables the plugin', async () => {
  const file = zip({ ...meta, version: '2.0.0' })
  for (const installed of [false, true]) {
    const old = { ...plugin, is_installed: installed },
      saved = { ...plugin, version: '2.0.0', is_installed: installed, is_enabled: installed },
      seq = [{ data: [old] }, { data: [old] }, { message: 'ok' }, { data: [saved] }],
      f = vi.fn(async () => envelope(seq.shift()))
    const plan = await preparePluginUpload(api(f), file)
    expect(plan.kind).toBe(installed ? 'upgrade' : 'replace')
    await expect(uploadPlugin(api(f), file, plan)).resolves.toHaveLength(1)
  }
})
it('blocks protected/type conflicts, same/lower versions and directory aliases before upload', async () => {
  const file = zip()
  for (const p of [
    { ...plugin, is_protected: true },
    { ...plugin, can_be_deleted: false },
    { ...plugin, type: 'payment' },
    plugin,
    { ...plugin, version: '2.0.0' },
    { ...plugin, code: 'q_a' },
  ]) {
    const f = vi.fn(async () => response([p]))
    await expect(preparePluginUpload(api(f), file)).rejects.toThrow()
    expect(f).toHaveBeenCalledOnce()
  }
  const f = vi.fn(async () =>
    response([
      { ...plugin, code: 'qa_foo' },
      { ...plugin, code: 'qa__foo' },
    ]),
  )
  await expect(preparePluginUpload(api(f), zip())).rejects.toThrow()
})
it('invalidates a reviewed upload after any plugin configuration change and after changing the file', async () => {
  const file = zip({ ...meta, version: '2.0.0' }),
    seq = [[plugin], [{ ...plugin, config: { secret: { value: 'concurrent' } } }]],
    f = vi.fn(async () => response(seq.shift())),
    plan = await preparePluginUpload(api(f), file)
  await expect(uploadPlugin(api(f), file, plan)).rejects.toThrow('已变化')
  expect(f).toHaveBeenCalledTimes(2)
  await expect(uploadPlugin(api(f), zip({ ...meta, version: '3.0.0' }), plan)).rejects.toThrow(
    '文件已变化',
  )
  expect(f).toHaveBeenCalledTimes(2)
})
it('requires review if upload readback loses config, changes another plugin or auto-installs a new file', async () => {
  const file = zip({ ...meta, version: '2.0.0' })
  for (const after of [
    [{ ...plugin, version: '2.0.0', is_enabled: true, config: {} }],
    [
      { ...plugin, version: '2.0.0', is_enabled: true },
      { ...other, name: 'changed' },
    ],
  ]) {
    const before = after.length === 2 ? [plugin, other] : [plugin],
      seq = [{ data: before }, { data: before }, { message: 'ok' }, { data: after }],
      f = vi.fn(async () => envelope(seq.shift())),
      plan = await preparePluginUpload(api(f), file)
    expect(requiresReview(await uploadPlugin(api(f), file, plan).catch((e) => e))).toBe(true)
  }
})
it('upgrades via code only and verifies need_upgrade false with final enabled state, preserving config', async () => {
  const pending = { ...plugin, need_upgrade: true },
    seq = [
      { data: [pending, other] },
      { message: 'upgraded' },
      { data: [{ ...plugin, is_enabled: true }, other] },
    ],
    f = vi.fn(async () => envelope(seq.shift())),
    rows = await upgradePlugin(api(f), pending)
  expect(rows.find((p) => p.code === 'qa')?.need_upgrade).toBe(false)
  expect(rows.find((p) => p.code === 'qa')?.is_enabled).toBe(true)
  expect(JSON.parse(String(f.mock.calls[1][1]?.body))).toEqual({ code: 'qa' })
  expect(String(f.mock.calls[1][0])).toContain('/plugin/upgrade')
})
it('refuses missing/stale/nonpending upgrade without writes, and rejects incomplete readback', async () => {
  for (const p of [plugin, { ...plugin, need_upgrade: true, version: '9.0.0' }]) {
    const f = vi.fn(async () => response([p]))
    await expect(upgradePlugin(api(f), plugin)).rejects.toThrow()
    expect(f).toHaveBeenCalledOnce()
  }
  const pending = { ...plugin, need_upgrade: true },
    seq = [{ data: [pending] }, { message: 'ok' }, { data: [pending] }],
    f = vi.fn(async () => envelope(seq.shift()))
  expect(requiresReview(await upgradePlugin(api(f), pending).catch((e) => e))).toBe(true)
})
it('deletes nonprotected plugins through the original API, including installed plugins', async () => {
  const row = { ...plugin, is_installed: false },
    seq = [{ data: [row, other] }, { message: 'deleted' }, { data: [other] }],
    f = vi.fn(async () => envelope(seq.shift()))
  await expect(removePlugin(api(f), row)).resolves.toHaveLength(1)
  expect(JSON.parse(String(f.mock.calls[1][1]?.body))).toEqual({ code: 'qa' })
  const active = { ...plugin, is_enabled: true },
    activeSeq = [{ data: [active, other] }, { message: 'deleted' }, { data: [other] }],
    activeFetch = vi.fn(async () => envelope(activeSeq.shift()))
  await expect(removePlugin(api(activeFetch), active)).resolves.toHaveLength(1)
  expect(String(activeFetch.mock.calls[1][0])).toContain('/plugin/delete')
  for (const p of [
    { ...row, is_protected: true },
    { ...row, can_be_deleted: false },
  ]) {
    const f = vi.fn(async () => response([p]))
    await expect(removePlugin(api(f), p)).rejects.toThrow()
    expect(f).toHaveBeenCalledOnce()
  }
})
it('marks every post-dispatch failure including controller400 as uncertain, without automatic retry', async () => {
  const pending = { ...plugin, need_upgrade: true }
  for (const status of [400, 422, 500]) {
    const f = vi
      .fn()
      .mockResolvedValueOnce(response([pending]))
      .mockResolvedValueOnce(envelope({ message: 'partial migration' }, status))
    expect(requiresReview(await upgradePlugin(api(f), pending).catch((e) => e))).toBe(true)
    expect(f).toHaveBeenCalledTimes(2)
  }
  const f = vi
    .fn()
    .mockResolvedValueOnce(response([pending]))
    .mockResolvedValueOnce(envelope({ data: false }))
  expect(requiresReview(await upgradePlugin(api(f), pending).catch((e) => e))).toBe(true)
  expect(f).toHaveBeenCalledTimes(2)
})
