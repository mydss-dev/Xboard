import fs from 'node:fs/promises'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
const root = path.resolve(import.meta.dirname, '..'),
  backend = process.argv[2],
  evidence = process.argv[3]
if (!backend) throw Error('Provide the read-only XBoard source directory')
const read = async (p) => JSON.parse((await fs.readFile(p, 'utf8')).replace(/^\uFEFF/, '')),
  inventory = await read(path.join(root, 'docs/api-inventory.json')),
  sha = execFileSync('git', ['-C', backend, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
if (sha !== inventory.backendCommit)
  throw Error('Backend reference changed; refresh and review inventory first')
const policies = new Map(),
  add = (prefix, actions, page, sources, report, note = '') => {
    for (const action of actions.split(' ')) {
      const key = prefix + '/' + action
      if (policies.has(key)) throw Error('Duplicate policy ' + key)
      policies.set(key, { implementation: 'connected', page, sources, report, note })
    }
  },
  other = (endpoint, implementation, note, sources = [], page = '—') =>
    policies.set(endpoint, { implementation, page, sources, report: null, note })
add(
  'config',
  'fetch save',
  '/settings',
  ['src/features/settings.tsx', 'src/domain/config.ts'],
  'phase-eleven.md',
  '10组设置代表字段完整Laravel实写/回读；模板首尾空白及singbox JSON按原API规范核对；SMTP/Webhook外部投递另行留档。',
)
add(
  'mail/template',
  'list get save reset',
  '/mail-templates',
  ['src/domain/mail.ts', 'src/features/mail-templates.tsx'],
  'phase-eleven.md',
  '保存/重置仅隔离写入；真实邮件发送不在此处。',
)
add(
  'config',
  'testSendMail',
  '/settings',
  ['src/domain/mail-test.ts', 'src/features/mail-test.tsx', 'src/features/settings.tsx'],
  'phase-twenty.md',
  '固定当前管理员，空POST；仅隔离模拟发送，真实SMTP与投递待验。',
)
add(
  'traffic-reset',
  'reset-user',
  '/users',
  ['src/domain/admin-actions.ts', 'src/features/traffic-reset.tsx', 'src/features/user-editor.tsx'],
  'phase-twenty-one.md',
  '单用户资格/旧状态确认、写后用户和新增手动日志核对；仅隔离实写，真实重置钩子待验。',
)
add(
  'user',
  'sendMail',
  '/users',
  ['src/domain/admin-actions.ts', 'src/features/bulk-mail.tsx', 'src/features/paged-list.tsx'],
  'phase-twenty-one.md',
  '筛选/全部/指定ID范围预览及重查；只确认入队，不代表送达，真实发送0。',
)
add(
  'config',
  'setTelegramWebhook',
  '/settings',
  ['src/domain/admin-actions.ts', 'src/features/telegram-webhook.tsx', 'src/features/settings.tsx'],
  'phase-twenty-one.md',
  '使用已保存配置、显式确认；仅隔离注册，真实Telegram回调/命令待验。',
)
add(
  'server/manage',
  'generateEchKey',
  '/nodes',
  ['src/domain/ech.ts', 'src/features/ech-generator.tsx', 'src/features/node-editor.tsx'],
  'phase-twenty-one.md',
  '显式GET生成、PEM结构/域名/配置匹配及下载；不自动保存节点，ECH路径差异和握手仍待验。',
)
add(
  'mail/template',
  'test',
  '/mail-templates',
  ['src/domain/mail-test.ts', 'src/features/mail-test.tsx', 'src/features/mail-templates.tsx'],
  'phase-twenty.md',
  '指定单邮箱、已保存模板与后端示例变量；仅隔离模拟，真实投递待验。',
)
add(
  'plan',
  'fetch save drop update sort',
  '/plans',
  ['src/domain/plan.ts', 'src/features/plans.tsx'],
  'phase-three.md',
  'v24完整Laravel105+用户跨页同步及全量排序通过；已用流量和到期保留，引用删除保护通过。',
)
add(
  'server/group',
  'fetch save drop',
  '/groups',
  ['src/features/resource-specs.tsx', 'src/domain/group.ts', 'src/domain/resource.ts'],
  'phase-three.md',
  '删除引用检查；后端并发引用约束另验。',
)
add(
  'server/route',
  'fetch save drop',
  '/routes',
  ['src/features/resource-specs.tsx', 'src/domain/resource.ts'],
  'phase-two.md',
  '原动作/标签；不含节点出口增强。',
)
add(
  'server/manage',
  'getNodes save sort batchDelete batchUpdate batchResetTraffic',
  '/nodes',
  ['src/domain/node.ts', 'src/domain/node-operations.ts', 'src/features/nodes.tsx'],
  'phase-two.md',
  'v24完整Laravel全部11协议创建/编辑/重开、批量显示/隐藏、非零节点流量重置及全量排序通过；实际Node握手另行留档。',
)
add(
  'server/machine',
  'fetch save drop resetToken getToken installCommand nodes history',
  '/machines',
  ['src/domain/machine.ts', 'src/features/machines.tsx'],
  'phase-four.md',
  '认证凭据显式查看；未进行真实安装/重连或现有启用节点跨机器迁移。',
)
add(
  'order',
  'fetch detail assign cancel paid update',
  '/orders',
  ['src/features/paged-list.tsx', 'src/domain/order.ts', 'src/api/client.ts'],
  'phase-two.md',
  'v24完整Laravel分元、创建/取消/人工收款、佣金状态与过期操作保护通过；真实财务/支付回调不属本轮写入。',
)
add('server/manage', 'copy', '/nodes', ['src/domain/node-operations.ts', 'src/features/nodes.tsx'], 'original-parity.md', '恢复原版copy接口，保留主机及enabled、关闭show并清零流量；模拟页面复制及回读通过，本次没有执行真实节点复制。')
add(
  'user',
  'fetch update getUserInfoById generate resetSecret setInviteUser destroy',
  '/users',
  ['src/features/paged-list.tsx', 'src/domain/user.ts', 'src/api/client.ts'],
  'phase-two.md',
  '单用户编辑/创建/邀请/凭据重置/删除有历史临时验证；改密与CSV另见第18轮，其他批量功能未实现。',
)
policies.set('user/update', {
  ...policies.get('user/update'),
  sources: [
    'src/domain/user.ts',
    'src/domain/user-operations.ts',
    'src/features/user-password.tsx',
    'src/features/user-editor.tsx',
  ],
  report: 'phase-eighteen.md',
  note: '常用资料保存有历史临时验证；改密独立提交并保留邀请关系，仅隔离模拟后端验证，成功只表示接口确认，未实改真实账号或验证Laravel登录。',
})
add(
  'user',
  'dumpCSV',
  '/users',
  ['src/domain/user-operations.ts', 'src/features/user-export.tsx', 'src/api/client.ts'],
  'phase-twenty-two.md',
  '筛选/全部/选中导出；8列含订阅地址，BOM/引号/公式文本化/行数核对。选中最多500，ID预查与CSV邮箱集合核对；跨页1/21、错人和401隔离验收通过。真实未下载，大数据/并发待验。',
)
add(
  'user',
  'ban',
  '/users',
  ['src/domain/user-ban.ts', 'src/features/user-ban.tsx', 'src/features/paged-list.tsx'],
  'phase-twenty-four.md',
  '选中/筛选/全部最多500；完整名单预览并冻结ID，禁止管理员/员工/自身；原Laravel封禁和令牌撤销回读，未知结果锁定。',
)
add('stat', 'getOverride', '/', ['src/features/dashboard.tsx'], 'phase-two.md', '概览读取。')
add(
  'stat',
  'getOrder getStats getTrafficRank',
  '/statistics',
  ['src/domain/statistics.ts', 'src/features/statistics.tsx'],
  'phase-thirteen.md',
  '部分接口也供概览；非零真实财务、更多走势图和导出未验。',
)
add(
  'stat',
  'getStatUser',
  '/traffic-records',
  ['src/domain/statistics.ts', 'src/features/traffic-records.tsx'],
  'phase-thirteen.md',
  '单用户流量真实分页。',
)
add(
  'notice',
  'fetch save drop show sort',
  '/notices',
  ['src/domain/content.ts', 'src/features/content.tsx'],
  'phase-six.md',
  '隐藏临时记录有历史验证；v24完整Laravel发布/隐藏及完整集合排序回读通过。',
)
add(
  'knowledge',
  'fetch getCategory save show drop sort',
  '/knowledge',
  ['src/domain/content.ts', 'src/features/content-editor.tsx', 'src/features/content.tsx'],
  'phase-six.md',
  '分类/详情和隐藏临时内容有历史验证；v24完整Laravel发布/隐藏及完整集合排序回读通过。',
)
add(
  'ticket',
  'fetch reply close',
  '/tickets',
  ['src/domain/ticket.ts', 'src/features/tickets.tsx'],
  'phase-seven.md',
  '线上只读；回复/关闭及通知路径只做隔离验证。',
)
add(
  'coupon',
  'fetch generate drop show',
  '/coupons',
  [
    'src/domain/coupon.ts',
    'src/features/coupons.tsx',
    'src/domain/coupon-batch.ts',
    'src/features/coupon-generate.tsx',
  ],
  'phase-twenty-two.md',
  '单张创建及编辑使用原generate；多张恢复一次generate_count，最多500，后端生成不同码并开启，按返回实际码回读。当前模拟50张一次请求通过；原版对照见original-parity.md，真实用户核销待验。',
)
add(
  'gift-card',
  'templates create-template update-template delete-template generate-codes codes toggle-code update-code delete-code usages statistics',
  '/gift-cards',
  ['src/domain/gift.ts', 'src/features/gift-cards.tsx'],
  'phase-nine.md',
  'v24完整Laravel三类模板/嵌套奖励、生成3码/批次TXT、非空使用记录及统计通过；用户兑换奖励发放未执行。',
)
add(
  'payment',
  'fetch getPaymentMethods getPaymentForm save drop show sort',
  '/payments',
  ['src/domain/payment.ts', 'src/features/payments.tsx'],
  'phase-five.md',
  'v24完整Laravel EPay动态表单/保存/高级字段/分元、启停与全量排序通过；无真实收款/回调。',
)
add(
  'system',
  'getSystemStatus getQueueStats getQueueWorkload',
  '/system',
  ['src/domain/system.ts', 'src/features/system.tsx'],
  'phase-ten.md',
  '只读心跳/指标/队列。',
)
add(
  'system',
  'getAuditLog',
  '/audit',
  ['src/domain/audit.ts', 'src/features/audit.tsx'],
  'phase-ten.md',
  '只读脱敏日志；记录不等于业务成功。',
)
add(
  'system',
  'getHorizonFailedJobs',
  '/system',
  ['src/domain/failed-jobs.ts', 'src/features/failed-jobs.tsx'],
  'phase-sixteen.md',
  '只读50条返回窗口，本地分页；真实为空，非空仅隔离。',
)
add(
  'system',
  'getQueueMasters',
  '/system',
  ['src/domain/queue-masters.ts', 'src/features/queue-masters.tsx', 'src/api/client.ts'],
  'phase-nineteen.md',
  'Horizon原生名称索引对象/空数组，只读主进程/监督进程及工作分布；真实403而普通管理200，需额外Horizon授权。403先复核管理权限；列表/详情/分页仅隔离非空验证。',
)
policies.set('stat/getStatRecord', {
  implementation: 'backend-range-uninitialized',
  page: '/statistics',
  sources: ['src/domain/statistics-records.ts', 'src/features/statistics.tsx'],
  report: 'phase-nineteen.md',
  note: '只有适配器与未启用说明，UI不发请求。参考控制器未初始化service startAt/endAt，且不读取日期参数；不能完成可靠范围统计。保留为后端限制，不计入已接入，不探测真实故障。',
})
add(
  'theme',
  'getThemes upload delete saveThemeConfig getThemeConfig',
  '/themes',
  ['src/domain/theme.ts', 'src/features/themes.tsx'],
  'phase-twelve.md',
  '可选后端主题兼容页，分离部署通常不适用；管理写入仅隔离。getThemeConfig为POST且可初始化默认值，不能当纯读取。',
)
add(
  'plugin',
  'getPlugins config install uninstall enable disable',
  '/plugins',
  ['src/domain/plugin.ts', 'src/features/plugins.tsx'],
  'phase-five.md',
  '同config路径GET/POST分列。v24完整Laravel合成插件配置/安装/启停/卸载通过；真实7核心只读。',
)
add(
  'plugin',
  'upload delete upgrade',
  '/plugins',
  ['src/domain/plugin-lifecycle.ts', 'src/features/plugin-upload.tsx'],
  'phase-fifteen.md',
  'v24完整Laravel合成PHP插件上传1.0/升级2.0/状态配置核对/文件删除通过；不推定任意第三方钩子兼容。',
)
add(
  'traffic-reset',
  'logs stats user/{userId}/history',
  '/traffic-records',
  ['src/domain/traffic-records.ts', 'src/features/traffic-records.tsx'],
  'phase-thirteen.md',
  '只读日志/统计/最近历史；孤立用户404明确提示，真实非空用户历史待验。',
)
for (const [p, n, s, page] of [
  [
    'config/getEmailTemplate',
    '旧模板选择接口未调用；现有模板管理使用mail/template/list/get。',
    ['src/domain/mail.ts'],
    '/mail-templates',
  ],
  [
    'config/getThemeTemplate',
    '旧主题选择接口未调用；可选主题管理使用theme/getThemes。',
    ['src/domain/theme.ts'],
    '/themes',
  ],
  [
    'server/manage/update',
    '旧单条更新端点未调用；状态更新使用batchUpdate，配置编辑使用save。',
    ['src/domain/node-operations.ts', 'src/domain/node.ts'],
    '/nodes',
  ],
  [
    'server/manage/drop',
    '旧单条删除端点未调用；单选/多选统一走batchDelete。',
    ['src/domain/node-operations.ts'],
    '/nodes',
  ],
  [
    'server/manage/resetTraffic',
    '单条重置端点未调用；选中重置使用batchResetTraffic。',
    ['src/domain/node-operations.ts'],
    '/nodes',
  ],
  [
    'stat/getServerLastRank',
    '旧排行未调用；新流量排行使用getTrafficRank，时间/聚合口径不宣称等同。',
    ['src/domain/statistics.ts'],
    '/statistics',
  ],
  [
    'stat/getServerYesterdayRank',
    '旧昨日排行未调用；新流量排行使用getTrafficRank，时间/聚合口径不宣称等同。',
    ['src/domain/statistics.ts'],
    '/statistics',
  ],
  [
    'notice/update',
    '路由指向update但参考NoticeController无该方法；内容编辑实际使用notice/save。',
    ['src/domain/content.ts'],
    '/notices',
  ],
  [
    'coupon/update',
    '专用update端点未调用；单张券编辑使用coupon/generate。',
    ['src/domain/coupon.ts'],
    '/coupons',
  ],
  [
    'gift-card/export-codes',
    '服务端导出未调用；按批次读codes后本地生成TXT，非通用服务端导出等价实现。',
    ['src/domain/gift.ts'],
    '/gift-cards',
  ],
  [
    'gift-card/types',
    '类型接口未调用；前端仅支持当前明确的三类类型。',
    ['src/features/gift-cards.tsx'],
    '/gift-cards',
  ],
  [
    'plugin/types',
    '类型接口未调用；前端筛选仅支持feature/payment。',
    ['src/features/plugins.tsx'],
    '/plugins',
  ],
])
  other(p, 'alternative', n, s, page)
for (const [p, n] of [['stat/getRanking', '路由存在但参考StatController未声明方法。']])
  other(p, 'not-connected', n)
const declarations = inventory.endpoints.filter((e) => e.protected === 'admin + log'),
  entries = []
let scans = []
if (evidence) {
  const observed = await read(path.resolve(evidence))
  scans = [...(observed.scans ?? []), ...(observed.interactions ?? [])]
}
for (const e of declarations) {
  const endpoint = e.path.replace(/^\/api\/v2\/\{secure_path\}\//, ''),
    policy = policies.get(endpoint)
  if (!policy) throw Error('Unreviewed declaration ' + endpoint)
  for (const source of policy.sources) await fs.access(path.join(root, source))
  const routeFile = e.source.replace(/:\d+$/, ''),
    routeSource = await fs.readFile(path.join(backend, routeFile), 'utf8'),
    handler = /\[([A-Za-z_\\][A-Za-z0-9_\\]*)::class,\s*'([^']+)'\]/.exec(e.handler)
  if (!handler) {
    const external = /^'([\\A-Za-z0-9_]+)@([A-Za-z0-9_]+)'$/.exec(e.handler)
    if (!external || !external[1].includes('Laravel'))
      throw Error('Unsupported handler ' + e.handler)
    entries.push({
      ...e,
      endpoint,
      ...policy,
      controller: external[1].replaceAll('\\\\', '\\').replace(/^\\/, ''),
      handlerMethod: external[2],
      methodDeclaredDirectly: null,
      controllerVerification: 'external-dependency',
      currentReadRequests: 0,
      validation: 'not-executed-in-phase17',
      historicalEvidence: policy.report ? 'docs/' + policy.report : null,
    })
    continue
  }
  const imports = [...routeSource.matchAll(/use\s+(App\\[^;]+);/g)].map((m) => m[1]),
    namespace = handler[1].includes('\\')
      ? handler[1].replace(/^\\/, '')
      : imports.find((n) => n.split('\\').at(-1) === handler[1])
  if (!namespace) throw Error('Unknown controller ' + handler[1])
  const controller = namespace.replace(/^App\\/, 'app/').replaceAll('\\', '/') + '.php',
    controllerText = await fs.readFile(path.join(backend, controller), 'utf8'),
    methodDeclared = new RegExp('function\\s+' + handler[2] + '\\s*\\(').test(controllerText)
  if (!methodDeclared && policy.implementation === 'connected')
    throw Error('Connected method absent ' + endpoint)
  const canonical = '/api/v2/{secure_path}/' + endpoint,
    matcher = new RegExp(
      '^' +
        canonical.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\\{userId\\}', '[0-9]+') +
        '$',
    ),
    observed = scans
      .flatMap((s) => s.requests ?? [])
      .filter(
        (r) =>
          matcher.test(r.path) && r.status === 200 && (e.method === 'ANY' || e.method === r.method),
      )
  entries.push({
    ...e,
    endpoint,
    ...policy,
    implementation: methodDeclared ? policy.implementation : 'backend-method-missing',
    controller,
    method: e.method,
    handlerMethod: handler[2],
    methodDeclaredDirectly: methodDeclared,
    currentReadRequests: observed.length,
    validation: observed.length ? 'phase17-live-read' : 'not-executed-in-phase17',
    historicalEvidence: policy.report ? 'docs/' + policy.report : null,
  })
}
if (entries.length !== 132) throw Error('Declaration count changed; review policy and summary')
const counts = {
  connected: 0,
  alternative: 0,
  'not-connected': 0,
  'backend-method-missing': 0,
  'backend-range-uninitialized': 0,
}
for (const e of entries) counts[e.implementation] = (counts[e.implementation] ?? 0) + 1
const result = {
  backendCommit: sha,
  note: 'Explicit source/UI mapping, not inferred test coverage. Alternative means endpoint unused with related behavior elsewhere, not exact semantic parity. Historical reports are module evidence, not proof every write or branch was executed. Phase17 is read-only. Dynamic plugin schemas are outside core132 declarations.',
  counts,
  adminDeclarations: entries.length,
  entries,
}
await fs.writeFile(
  path.join(root, 'docs/api-coverage.json'),
  JSON.stringify(result, null, 2) + '\n',
)
const labels = {
  connected: '已接入',
  alternative: '原端点未用/另有实现',
  'not-connected': '未接入',
  'backend-method-missing': '参考后端缺方法',
  'backend-range-uninitialized': '仅适配器/后端范围未初始化',
}
await fs.writeFile(
  path.join(root, 'docs/api-coverage.md'),
  '# 管理API覆盖与验证矩阵\n\n后端参考 `' +
    sha +
    '`，132个声明逐条列出。' +
    Object.entries(counts)
      .map(([k, v]) => labels[k] + ' ' + v)
      .join('；') +
    '。\n\n“已接入”只表示当前页面存在调用实现；不能据此认为已完成真实写入或全部业务分支。原端点未用并不等于相关功能缺失，也不代表替代实现语义完全相同。只读HTTP200次数保留第17轮页面回归证据；第18轮改密/CSV仅隔离模拟。第19轮队列真实返回403、普通管理200，非空列表仅隔离；统计记录只准备适配器，因后端范围问题未启用，不计为已接入。第20轮SMTP与模板测试仅隔离模拟发送，真实页面只打开关闭，实际SMTP与投递待验。第21轮重置/群发/Webhook/ECH生成仅隔离HTTP动作，真实仅范围查询和窗口打开关闭，外部副作用及ECH保存待验。历史验证按模块报告引用，不自动推导单接口全验证。动态插件自定义路由与登录/用户会话接口不计入132声明。后端缺方法和范围限制仅作静态核对，没有为确认故障而调用。\n\n| 方法/端点 | 实现 | 页面 | 第17轮只读200次数 | 源码/历史证据 | 范围与待验 |\n| --- | --- | --- | --- | --- | --- |\n' +
    entries
      .map(
        (e) =>
          '| ' +
          e.method +
          ' `' +
          e.endpoint +
          '` | ' +
          labels[e.implementation] +
          ' | ' +
          e.page +
          ' | ' +
          e.currentReadRequests +
          ' | ' +
          e.sources.map((s) => '[' + s + '](../' + s + ')').join('、') +
          (e.report ? ' / [' + e.report + '](' + e.report + ')' : '') +
          ' | ' +
          e.note +
          ' |',
      )
      .join('\n') +
    '\n',
)
console.log({
  declarations: entries.length,
  counts,
  liveReadEndpoints: entries.filter((e) => e.currentReadRequests > 0).length,
  missingMethods: entries.filter((e) => e.methodDeclaredDirectly === false).map((e) => e.endpoint),
})
