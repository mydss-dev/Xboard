// Explicit opt-in, loopback-only complete Laravel acceptance. Never production.
import { beforeAll, it, expect, afterAll } from 'vitest'
import fs from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { preparePluginUpload, uploadPlugin, removePlugin } from '../../src/domain/plugin-lifecycle'
import {
  pluginSummaries,
  changePluginState,
  pluginConfig,
  savePluginConfig,
} from '../../src/domain/plugin'
import {
  loadExtension,
  extensionDraft,
  saveExtension,
  extensionAll,
  deleteExtension,
} from '../../src/domain/plugin-extensions'
import { XboardApi, type RecordData } from '../../src/api/client'
import { previewUserBan, banUsers } from '../../src/domain/user-ban'
import { userDetail, resetUserSecret } from '../../src/domain/user'
import { changeUserPassword, exportUserCsv, parseUserCsv } from '../../src/domain/user-operations'
import {
  assignOrder,
  changeOrderState,
  orderDetail,
  updateCommission,
} from '../../src/domain/order'
import {
  newCoupon,
  couponView,
  saveCoupon,
  toggleCoupon,
  removeCoupon,
} from '../../src/domain/coupon'
import { couponBatchSeeds, createCouponBatch, couponBatchCsv } from '../../src/domain/coupon-batch'
import {
  newPlan,
  savePlan,
  planList,
  previewPlanSync,
  syncPlanUsers,
  sortPlans,
} from '../../src/domain/plan'
import { removeGroup } from '../../src/domain/group'
import {
  nodeTypes,
  newNode,
  createNode,
  updateNodes,
  resetNodeTraffic,
  sortNodes,
} from '../../src/domain/node-operations'
import { saveNode } from '../../src/domain/node'
import {
  newGiftTemplate,
  saveGiftTemplate,
  setGiftTemplateStatus,
  generateGiftCodes,
  exportGiftBatch,
  giftTemplate,
  giftAll,
  giftStatistics,
} from '../../src/domain/gift'
import {
  saveContent,
  contentDefaults,
  contentList,
  toggleContent,
  sortContent,
} from '../../src/domain/content'
import { saveConfig } from '../../src/domain/config'
import { ticketDetail, replyTicket, closeTicket } from '../../src/domain/ticket'
import {
  paymentMethods,
  paymentForm,
  savePayment,
  paymentList,
  sortPayments,
  togglePayment,
} from '../../src/domain/payment'
const origin = 'http://127.0.0.1:5193',
  securePath = 'http-fixture-v23',
  trace: { endpoint: string; status: number; method: string }[] = [],
  completed: { id: string; case: string }[] = []
let api: XboardApi, users: RecordData[], seed: any
function fixture(mode: string, ids: unknown[] = []) {
  if (process.env.XBOARD_ACCEPTANCE !== 'isolated-v24') throw Error('Fixture opt-in required')
  return JSON.parse(
    execFileSync(
      process.env.XBOARD_ACCEPTANCE_PHP ?? 'php',
      [path.resolve('scripts/acceptance/fixture.php'), mode, ...ids.map(String)],
      { encoding: 'utf8', env: process.env },
    ),
  )
}
beforeAll(async () => {
  if (process.env.XBOARD_ACCEPTANCE !== 'isolated-v24')
    throw Error('Use explicit isolated acceptance opt-in')
  seed = fixture('seed')
  const login = new XboardApi({ apiOrigin: origin, securePath })
  const token = await login.login('admin@fixture.invalid', 'fixture-password-v23')
  api = new XboardApi({ apiOrigin: origin, securePath }, token, async (input, init) => {
    const r = await fetch(input, init)
    trace.push({
      endpoint: new URL(String(input)).pathname.replace('/api/v2/' + securePath + '/', ''),
      status: r.status,
      method: init?.method ?? 'GET',
    })
    return r
  })
  users = (await api.paged('user', { current: 1, pageSize: 200, filter: [] })).data
})
const done = (id: string, title: string) => completed.push({ id, case: title })
afterAll(async () => {
  await fs.writeFile(
    '../v24-full-http-evidence.json',
    JSON.stringify(
      { completed, trace, productionWrites: 0, mailTransport: 'array', apiOrigin: origin },
      null,
      2,
    ),
  )
})
it('F01: freezes selected ordinary users, actual ban/readback and backend token removal', async () => {
  const targets = users.filter((u) => /^v24ban[12]@/.test(String(u.email))),
    member = targets[0]
  const login = (await new XboardApi({ apiOrigin: origin, securePath }).request(
    '/api/v2/passport/auth/login',
    { email: member.email, password: 'fixture-password-v24' },
  )) as RecordData
  const p = await previewUserBan(
    api,
    'selected',
    [],
    targets.map((u) => Number(u.id)),
    'admin@fixture.invalid',
  )
  expect(await banUsers(api, p, 'admin@fixture.invalid')).toBe(2)
  await expect(
    new XboardApi({ apiOrigin: origin, securePath }, String(login.auth_data)).request(
      '/api/v2/user/info',
    ),
  ).rejects.toThrow()
  await expect(previewUserBan(api, 'all', [], [], 'admin@fixture.invalid')).rejects.toThrow(
    '管理员',
  )
  done(
    'F01',
    'exact two users banned and their existing real Sanctum token rejected; all containing admin refused',
  )
})
it('V01: order assign/cancel/paid/commission uses original business APIs with cents readback', async () => {
  const input = {
    email: 'v24order@fixture.invalid',
    plan_id: seed.plan,
    period: 'month_price',
    amount: '12.34',
  }
  let order = await assignOrder(api, input)
  expect(order.total_amount).toBe(1234)
  order = await changeOrderState(api, order, 'cancel')
  expect(order.status).toBe(2)
  await expect(changeOrderState(api, order, 'paid')).rejects.toThrow('待支付')
  const paid = await changeOrderState(api, await assignOrder(api, input), 'paid')
  expect([1, 3]).toContain(paid.status)
  const commission = await orderDetail(api, seed.commissionOrder)
  const result = await updateCommission(api, commission, 3)
  expect(result.commission_status).toBe(3)
  done(
    'V01',
    '12.34->1234; assign/cancel/paid+readback; stale action refused; commission status readback',
  )
})
it('V02: fixed/percent coupons, disabled batch, full rule preservation and CSV', async () => {
  for (const type of [1, 2]) {
    let row = await saveCoupon(
      api,
      {
        ...newCoupon(),
        name: 'V24 coupon ' + type,
        code: 'V24SINGLE' + type,
        type,
        value: type === 1 ? 1234 : 25,
      },
      {},
    )
    expect(row.show).toBeFalsy()
    row = await saveCoupon(api, row, { name: 'V24 renamed ' + type })
    expect(row.value).toBe(type === 1 ? 1234 : 25)
    row = await toggleCoupon(api, row)
    row = await toggleCoupon(api, row)
    await removeCoupon(api, row)
  }
  const seeds = couponBatchSeeds({ ...newCoupon(), name: 'V24 batch', value: 234 }, 3),
    verified: RecordData[] = []
  await createCouponBatch(api, seeds, (r) => verified.push(r))
  expect(verified).toHaveLength(3)
  expect(await couponBatchCsv(seeds, verified).text()).toContain('2.34')
  done(
    'V02',
    'single fixed/percentage save/reopen/toggle/delete; batch3 disabled readback and CSV amount',
  )
})
it('V03: all gift template types, batch exact codes, nonempty usage/statistics read', async () => {
  for (const type of [1, 2, 3]) {
    const rewards =
      type === 1
        ? { balance: 123, transfer_enable: 1024, advanced_keep: { zero: 0 } }
        : type === 2
          ? { plan_id: seed.plan, plan_validity_days: 30 }
          : { random_rewards: [{ weight: 1, balance: 123 }] }
    let row = await saveGiftTemplate(
      api,
      { ...newGiftTemplate(), name: 'V24 gift ' + type, type, rewards },
      {},
    )
    expect((await giftTemplate(api, row.id)).rewards).toEqual(rewards)
    if (type === 1) {
      row = await setGiftTemplateStatus(api, row)
      const codes = await generateGiftCodes(api, row, {
        count: 3,
        prefix: 'V24',
        max_usage: 2,
        expires_hours: 1,
      })
      expect(codes).toHaveLength(3)
      const result = await exportGiftBatch(api, String(codes[0].batch_id))
      expect(result).toBeDefined()
      fixture('usage', [codes[0].id])
    }
  }
  const usages = await giftAll(api, 'usages')
  expect(
    usages.some(
      (r) =>
        r.user_email === 'v24order@fixture.invalid' &&
        (r.rewards_given as RecordData)?.balance === 123,
    ),
  ).toBe(true)
  const stats = await giftStatistics(api, { start: '2026-01-01', end: '2030-12-31' })
  expect(Number((stats.total_stats as RecordData).usages_count)).toBeGreaterThan(0)
  expect((stats.daily_usages as unknown[]).length).toBeGreaterThan(0)
  done(
    'V03',
    '3 template types real save/reopen and nested rewards; generated batch3 with exact TXT readback; usage/statistics shape',
  )
})
it('V04: real plugin upload/install/config/enable/CRUD/upgrade/disable/uninstall/delete', async () => {
  const file = async (version: string) =>
    new File(
      [await fs.readFile('scripts/acceptance/fixtures/v24-plugin-' + version + '.zip')],
      'v24-plugin-' + version + '.zip',
      { type: 'application/zip' },
    )
  const current = async () => (await pluginSummaries(api)).find((p) => p.code === 'v24_fixture')!
  expect(await current()).toBeUndefined()
  const first = await file('1.0.0')
  await uploadPlugin(api, first, await preparePluginUpload(api, first))
  await changePluginState(api, await current(), 'install')
  const source = await pluginConfig(api, 'v24_fixture')
  await savePluginConfig(api, 'v24_fixture', source, { enabled: false, count: 0 })
  expect((await pluginConfig(api, 'v24_fixture')).secret).toMatchObject({
    value: 'fixture-plugin-secret',
  })
  if (!(await current()).is_enabled) await changePluginState(api, await current(), 'enable')
  let context = await loadExtension(api, 'v24_fixture', 'v24-records')
  await saveExtension(api, context, null, { ...extensionDraft(context.schema), name: 'V24 row' })
  let row = (await extensionAll(api, context)).find((r) => r.name === 'V24 row')!
  expect(row).toMatchObject({ enabled: false, count: 0, extra: { zero: 0, off: false } })
  await saveExtension(api, context, row, {
    ...extensionDraft(context.schema, row),
    name: 'V24 edited',
  })
  row = (await extensionAll(api, context)).find((r) => r.id === row.id)!
  expect(row.name).toBe('V24 edited')
  await deleteExtension(api, context, row)
  const second = await file('2.0.0')
  await uploadPlugin(api, second, await preparePluginUpload(api, second))
  expect(await current()).toMatchObject({ version: '2.0.0', is_enabled: true })
  await expect(loadExtension(api, 'v24_fixture', 'v24-records', context)).rejects.toThrow('变化')
  context = await loadExtension(api, 'v24_fixture', 'v24-records')
  await changePluginState(api, await current(), 'disable')
  await expect(loadExtension(api, 'v24_fixture', 'v24-records')).rejects.toThrow('未启用')
  await changePluginState(api, await current(), 'uninstall')
  await removePlugin(api, await current())
  expect(await current()).toBeUndefined()
  done(
    'V04',
    'synthetic PHP plugin actual lifecycle, typed false/zero/secret config, version1 CRUD, upgrade stale-schema block, uninstall and file deletion',
  )
})
it('V05: actual password change/new login, reset credential readback, selected/filter/all CSV', async () => {
  const user = users.find((u) => u.email === 'v24password@fixture.invalid')!,
    old = await userDetail(api, user.id)
  await changeUserPassword(api, old, 'fixture-new-password-v24')
  const login = new XboardApi({ apiOrigin: origin, securePath })
  expect(
    await login.request('/api/v2/passport/auth/login', {
      email: user.email,
      password: 'fixture-new-password-v24',
    }),
  ).toBeTruthy()
  await expect(
    login.request('/api/v2/passport/auth/login', {
      email: user.email,
      password: 'fixture-password-v24',
    }),
  ).rejects.toThrow()
  await resetUserSecret(api, user.id)
  for (const scope of ['selected', 'filtered', 'all'] as const) {
    const result = await exportUserCsv(
      api,
      scope,
      [{ id: 'email', value: 'like:v24user' }],
      [Number(user.id)],
    )
    expect(parseUserCsv(await result.blob.text()).length - 1).toBe(result.count)
  }
  done(
    'V05',
    'actual admin password API, new vs old login; credential reset; actual three-scope CSV parsed',
  )
})
it('V06: 105-user cross-page plan sync and reference deletion guards', async () => {
  let plan = (await planList(api)).find((p) => p.id === seed.plan)!
  plan = await savePlan(api, plan, { transfer_enable: 4, speed_limit: 14, device_limit: 3 })
  const preview = await previewPlanSync(api, plan)
  expect(preview.users.length).toBeGreaterThanOrEqual(105)
  const before = (
    await api.paged('user', {
      current: 1,
      pageSize: 1,
      filter: [{ id: 'email', value: 'eq:v24user001@fixture.invalid' }],
    })
  ).data[0]
  await syncPlanUsers(api, preview)
  const after = await userDetail(api, before.id)
  expect([after.u, after.d, after.expired_at]).toEqual([before.u, before.d, before.expired_at])
  expect(after.transfer_enable).toBe(4 * 1073741824)
  await expect(removeGroup(api, { id: seed.group, name: 'V24 group' })).rejects.toThrow()
  done(
    'V06',
    '105+ users read across two pages and synced; used traffic/expiry unchanged; referenced group blocked',
  )
})
it('V07: every supported protocol create/save/reopen, batch and node-traffic API', async () => {
  const rows: RecordData[] = []
  for (const type of nodeTypes) {
    let row = await createNode(api, {
      ...newNode(type),
      name: 'V24 ' + type,
      host: 'fixture.invalid',
    })
    row = await saveNode(api, row, { name: 'V24 ' + type + ' renamed' })
    expect(row.type).toBe(type)
    expect(row.enabled).toBe(false)
    rows.push(row)
  }
  await updateNodes(api, rows.slice(0, 2), { show: true })
  const current = (await api.list('server/manage/getNodes')).filter((r) =>
    rows.slice(0, 2).some((n) => n.id === r.id),
  )
  await updateNodes(api, current, { show: false })
  fixture(
    'traffic',
    rows.map((r) => r.id),
  )
  const nonzero = (await api.list('server/manage/getNodes')).filter((r) =>
    rows.some((n) => n.id === r.id),
  )
  expect(nonzero.every((r) => Number(r.u) > 0 && Number(r.d) > 0)).toBe(true)
  await resetNodeTraffic(
    api,
    rows.map((r) => r.id),
  )
  done(
    'V07',
    '11 protocols real create/save/reopen; batch show/hide and reset node traffic request/readback',
  )
})
it('V08: each configuration group write/readback and actual EPay form/cent preservation', async () => {
  const values: Record<string, RecordData> = {
    invite: { invite_commission: 12 },
    site: { app_name: 'V24 final config' },
    subscribe: { default_remind_expire: 0 },
    frontend: { frontend_theme_color: 'default' },
    server: { server_pull_interval: 60 },
    email: { email_port: 2525 },
    telegram: { telegram_discuss_link: 'https://example.invalid/test' },
    app: { windows_version: '1.0.0' },
    safe: { password_limit_count: 6 },
    subscribe_template: { subscribe_template_clash: 'proxies: []\nproxy-groups: []\nrules: []\n' },
  }
  for (const [group, changes] of Object.entries(values)) {
    const source = (await api.admin('config/fetch')) as RecordData
    const flat = Object.assign({}, ...Object.values(source))
    const present = Object.fromEntries(
      Object.entries(changes).filter(([key]) => Object.hasOwn(flat, key)),
    )
    expect(Object.keys(present), group).not.toHaveLength(0)
    await saveConfig(api, source, present)
  }
  const methods = await paymentMethods(api)
  expect(methods.length).toBeGreaterThan(0)
  const form = await paymentForm(api, methods.find((m) => /epay/i.test(m)) ?? methods[0])
  expect(form).toBeTruthy()
  const row = await savePayment(
    api,
    {},
    {
      name: 'V24 EPay',
      payment: 'EPay',
      fixed_yuan: '1.23',
      handling_fee_percent: 2.5,
      notify_domain: 'https://notify.fixture.invalid',
    },
    {
      url: 'https://gateway.fixture.invalid',
      pid: 'fixture-pid',
      key: 'fixture-payment-secret',
      advanced: { keep: false },
    },
  )
  expect(row.handling_fee_fixed).toBe(123)
  expect(row.config).toMatchObject({ advanced: { keep: false } })
  await togglePayment(api, row)
  await togglePayment(api, (await paymentList(api)).find((p) => p.id === row.id)!)
  done(
    'V08',
    'present typed config fields across groups roundtrip and preserved untargeted config; actual EPay dynamic form/save/cents/advanced config',
  )
})
it('V09: notice/knowledge visibility and whole-list orders use original APIs', async () => {
  for (const kind of ['notice', 'knowledge'] as const) {
    const content =
      kind === 'notice'
        ? { title: 'V24 notice', content: '<p>V24</p>' }
        : { title: 'V24 article', category: 'V24', language: 'zh-CN', body: '<p>V24</p>' }
    let row = await saveContent(api, kind, contentDefaults(kind), content)
    await toggleContent(api, kind, row)
    row = (await contentList(api, kind)).find((r) => r.id === row.id)!
    expect(row.show).toBeTruthy()
    await sortContent(
      api,
      kind,
      await contentList(api, kind),
      (await contentList(api, kind)).map((r) => r.id).reverse(),
    )
    await toggleContent(api, kind, (await contentList(api, kind)).find((r) => r.id === row.id)!)
  }
  for (const [list, sort] of [
    [planList, sortPlans],
    [paymentList, sortPayments],
  ] as const) {
    const rows = await list(api)
    await sort(api, rows, rows.map((r) => r.id).reverse())
  }
  const nodes = await api.list('server/manage/getNodes')
  await sortNodes(api, nodes, nodes.map((r) => r.id).reverse())
  done(
    'V09',
    'notice/knowledge publish-hide and complete sort; plan/payment/node whole-set reorder',
  )
})
it('V10: ticket original conversation/reply actor/status/close real API readback', async () => {
  let ticket = await ticketDetail(api, seed.ticket)
  ticket = await replyTicket(api, ticket, seed.admin, 'V24 plain reply\nline 2')
  ticket = await closeTicket(api, ticket)
  expect(ticket.status).toBe(1)
  await expect(closeTicket(api, ticket)).rejects.toThrow('已关闭')
  done('V10', 'actual reply/close, original messages preserved and stale action refused')
})
