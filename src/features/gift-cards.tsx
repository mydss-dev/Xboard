import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import {
  giftList,
  giftTemplate,
  giftCode,
  templateSummary,
  codeSummary,
  giftFlag,
  giftCodeStates,
  setGiftTemplateStatus,
  deleteGiftTemplate,
  setGiftCodeStatus,
  deleteGiftCode,
  exportGiftBatch,
  giftStatistics,
  unusedCode,
  type GiftResource,
} from '@/domain/gift'
import { canonical } from '@/domain/records'
import { date, text } from '@/domain/format'
import { giftRewardSummary } from '@/domain/gift-summary'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { GiftTemplateEditor, GiftCodeEditor, GiftGenerateDialog } from '@/features/gift-editors'
import {
  PageTitle,
  Refresh,
  NativeSelect,
  Pager,
  Loading,
  ErrorBox,
  Empty,
} from '@/components/common'
import { OperationFeedback, EditorDialog } from '@/components/editor-dialog'
import { ActionSelect } from '@/components/action-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
const types = ['', '通用礼品卡', '套餐礼品卡', '盲盒礼品卡']
export function GiftCards() {
  const [tab, setTab] = useState('templates'),
    [batch, setBatch] = useState('')
  return (
    <>
      <PageTitle title="礼品卡" description="管理模板、兑换码与使用记录。真实兑换由用户端完成。" />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-5">
          <TabsTrigger value="templates">模板</TabsTrigger>
          <TabsTrigger value="codes">兑换码</TabsTrigger>
          <TabsTrigger value="usages">使用记录</TabsTrigger>
          <TabsTrigger value="stats">统计</TabsTrigger>
        </TabsList>
        {(['templates', 'codes', 'usages'] as const).map((kind) => (
          <TabsContent key={kind} value={kind}>
            <GiftTable
              key={kind + batch}
              kind={kind}
              initialBatch={kind === 'codes' ? batch : ''}
              onBatch={(b) => {
                setBatch(b)
                setTab('codes')
              }}
            />
          </TabsContent>
        ))}
        <TabsContent value="stats">
          <GiftStats />
        </TabsContent>
      </Tabs>
    </>
  )
}
function GiftTable({
  kind,
  initialBatch,
  onBatch,
}: {
  kind: GiftResource
  initialBatch: string
  onBatch: (b: string) => void
}) {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation(),
    [page, setPage] = useState(1),
    [size, setSize] = useState(20),
    [state, setState] = useState('all'),
    [template, setTemplate] = useState(''),
    [batch, setBatch] = useState(initialBatch),
    [user, setUser] = useState(''),
    [type, setType] = useState('all'),
    [filters, setFilters] = useState<RecordData>(initialBatch ? { batch_id: initialBatch } : {}),
    [editing, setEditing] = useState<{ id: unknown | null } | null>(null),
    [code, setCode] = useState<RecordData | null>(null),
    [generate, setGenerate] = useState<RecordData | null>(null),
    [generatedBatch, setGeneratedBatch] = useState(''),
    [usage, setUsage] = useState<RecordData | null>(null),
    q = useQuery({
      queryKey: ['gift', kind, page, size, filters],
      queryFn: ({ signal }) => giftList(api, kind, page, size, filters, signal),
    }),
    blocked = operation.busy || operation.reviewRequired
  useUnsaved(false, operation.busy)
  useEffect(() => {
    const r = q.data
    if (r && page > r.last_page) setPage(r.last_page)
  }, [q.data, page])
  const accept = async () => {
    await cache.invalidateQueries({ queryKey: ['gift'] })
  }
  async function refresh() {
    const r = await q.refetch()
    if (r.error) throw r.error
    operation.reset()
  }
  async function fullTemplate(row: RecordData) {
    const r = await giftTemplate(api, row.id)
    if (canonical(templateSummary(r)) !== canonical(row)) throw Error('模板摘要已变化，请刷新')
    return r
  }
  async function fullCode(row: RecordData) {
    const r = await giftCode(api, row)
    if (canonical(codeSummary(r)) !== canonical(row)) throw Error('兑换码已变化，请刷新')
    return r
  }
  function templateToggle(row: RecordData) {
    if (
      window.confirm(
        `${giftFlag(row.status) ? '禁用' : '启用'}模板「${row.name}」？已生成兑换码的可用性和奖励规则也受此模板影响。`,
      )
    )
      operation.run(async () => setGiftTemplateStatus(api, await fullTemplate(row)), accept)
  }
  function templateDrop(row: RecordData) {
    if (window.confirm('删除模板「' + row.name + '」？模板有兑换码或使用记录时会停止。'))
      operation.run(async () => deleteGiftTemplate(api, await fullTemplate(row)), accept)
  }
  function codeToggle(row: RecordData) {
    if (
      window.confirm(
        `${row.status === 3 ? '恢复' : '禁用'}兑换码 #${row.id}？仅未使用且未过期的禁用码可恢复。`,
      )
    )
      operation.run(async () => setGiftCodeStatus(api, await fullCode(row)), accept)
  }
  function codeDrop(row: RecordData) {
    if (window.confirm('删除禁用兑换码 #' + row.id + '？已使用或存在使用记录时会停止。'))
      operation.run(async () => deleteGiftCode(api, await fullCode(row)), accept)
  }
  function exportBatch() {
    if (!batch.trim()) {
      toast.error('请先填写批次号')
      return
    }
    if (!window.confirm('导出批次 ' + batch.trim() + ' 的完整兑换码？文件可用于兑换，请妥善保管。'))
      return
    operation.run(
      () => exportGiftBatch(api, batch.trim()),
      (result) => {
        const blob = new Blob([result.text], { type: 'text/plain;charset=utf-8' }),
          url = URL.createObjectURL(blob),
          a = document.createElement('a')
        a.href = url
        a.download = 'gift_cards_' + result.batch.replace(/[^A-Za-z0-9_-]/g, '_') + '.txt'
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
        toast.success('已导出 ' + result.count + ' 个经过完整分页核对的码')
      },
    )
  }
  function query(e: React.FormEvent) {
    e.preventDefault()
    const f: RecordData =
      kind === 'templates'
        ? { status: state, type }
        : kind === 'codes'
          ? { status: state, template_id: template, batch_id: batch.trim() }
          : { template_id: template, user_id: user }
    setFilters(f)
    setPage(1)
  }
  return (
    <>
      <div className="mb-4 flex flex-wrap justify-end gap-2">
        <Refresh
          busy={q.isFetching || operation.busy}
          onClick={() => {
            refresh().catch((e) => toast.error(e.message))
          }}
        />
        {kind === 'templates' && (
          <Button disabled={blocked} onClick={() => setEditing({ id: null })}>
            <Plus size={16} />
            新增模板
          </Button>
        )}
        {kind === 'codes' && (
          <Button variant="outline" disabled={blocked || !batch.trim()} onClick={exportBatch}>
            导出此批次 TXT
          </Button>
        )}
      </div>
      <OperationFeedback operation={operation} />
      <section className="data-panel">
        <form className="toolbar" onSubmit={query}>
          {kind === 'templates' ? (
            <NativeSelect
              label="礼品卡类型"
              value={type}
              onChange={setType}
              options={[
                ['all', '全部类型'],
                ['1', '通用礼品卡'],
                ['2', '套餐礼品卡'],
                ['3', '盲盒礼品卡'],
              ]}
            />
          ) : (
            <Input
              className="max-w-40"
              type="number"
              min="1"
              aria-label="模板 ID 筛选"
              placeholder="模板 ID"
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
            />
          )}
          {kind !== 'usages' && (
            <NativeSelect
              label={kind === 'templates' ? '模板状态' : '兑换码状态'}
              value={state}
              onChange={setState}
              options={
                kind === 'templates'
                  ? [
                      ['all', '全部状态'],
                      ['0', '已禁用'],
                      ['1', '已启用'],
                    ]
                  : [
                      ['all', '全部状态'],
                      ...giftCodeStates.map((l, i) => [String(i), l] as [string, string]),
                    ]
              }
            />
          )}
          {kind === 'codes' && (
            <Input
              className="max-w-xs"
              aria-label="兑换批次筛选"
              placeholder="精确批次号"
              value={batch}
              onChange={(e) => setBatch(e.target.value)}
            />
          )}
          {kind === 'usages' && (
            <Input
              className="max-w-40"
              type="number"
              min="1"
              aria-label="使用用户 ID 筛选"
              placeholder="用户 ID"
              value={user}
              onChange={(e) => setUser(e.target.value)}
            />
          )}
          <Button type="submit">查询</Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setState('all')
              setType('all')
              setTemplate('')
              setBatch('')
              setUser('')
              setFilters({})
              setPage(1)
            }}
          >
            重置
          </Button>
          <span className="ml-auto text-xs text-muted-foreground">
            服务端筛选与分页；完整码默认隐藏
          </span>
        </form>
        {q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} />
        ) : !q.data.data.length ? (
          <Empty
            filtered={Object.values(filters).some(
              (value) => value != null && value !== '' && value !== 'all',
            )}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {(kind === 'templates'
                  ? ['模板', '类型', '状态', '排序', '操作']
                  : kind === 'codes'
                    ? ['兑换码', '模板/批次', '状态', '已用/上限', '到期时间', '操作']
                    : ['记录', '模板', '用户', '实际奖励', '时间', '操作']
                ).map((t) => (
                  <TableHead key={t}>{t}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.data.map((row) => (
                <TableRow key={String(row.id)}>
                  {kind === 'templates' ? (
                    <>
                      <TableCell className="max-w-sm whitespace-normal">
                        <strong>{text(row.name)}</strong>
                        <span className="cell-meta">ID {text(row.id)}</span>
                      </TableCell>
                      <TableCell>{types[Number(row.type)] ?? '未知类型'}</TableCell>
                      <TableCell>{giftFlag(row.status) ? '已启用' : '已禁用'}</TableCell>
                      <TableCell>{text(row.sort)}</TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={blocked}
                            aria-label={'编辑模板 ' + row.name}
                            onClick={() => setEditing({ id: row.id })}
                          >
                            编辑
                          </Button>
                          <ActionSelect
                            label={'模板 ' + row.name + ' 更多操作'}
                            disabled={blocked}
                            actions={[
                              {
                                label: giftFlag(row.status) ? '禁用模板' : '启用模板',
                                run: () => templateToggle(row),
                              },
                              {
                                label: '生成兑换码',
                                disabled: !giftFlag(row.status),
                                run: () => {
                                  operation.run(
                                    () => fullTemplate(row),
                                    (r) => setGenerate(r),
                                  )
                                },
                              },
                              {
                                label: '查看全部兑换码',
                                run: () => {
                                  onBatch('')
                                },
                              },
                              {
                                label: '删除模板',
                                disabled: giftFlag(row.status),
                                run: () => templateDrop(row),
                              },
                            ]}
                          />
                        </div>
                      </TableCell>
                    </>
                  ) : kind === 'codes' ? (
                    <>
                      <TableCell className="font-mono">
                        {text(row.masked_code)}
                        <span className="cell-meta">ID {text(row.id)}</span>
                      </TableCell>
                      <TableCell className="max-w-52 whitespace-normal break-all">
                        {text(row.template_name)}
                        <span className="cell-meta">
                          模板 #{text(row.template_id)} · {text(row.batch_id)}
                        </span>
                      </TableCell>
                      <TableCell>
                        {giftCodeStates[Number(row.status)] ?? '未知'}
                        {row.expires_at != null && Number(row.expires_at) < Date.now() / 1000 && (
                          <span className="cell-meta">时间已过期</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {text(row.usage_count)} / {text(row.max_usage)}
                      </TableCell>
                      <TableCell>
                        {row.expires_at == null ? '长期' : date(row.expires_at)}
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={blocked}
                            aria-label={'查看兑换码 ' + row.id}
                            onClick={() => setCode(row)}
                          >
                            详情
                          </Button>
                          <ActionSelect
                            label={'兑换码 ' + row.id + ' 更多操作'}
                            disabled={blocked}
                            actions={[
                              {
                                label: row.status === 3 ? '恢复兑换码' : '禁用兑换码',
                                disabled:
                                  row.status === 3 &&
                                  (!unusedCode(row) ||
                                    (row.expires_at != null &&
                                      Number(row.expires_at) < Date.now() / 1000)),
                                run: () => codeToggle(row),
                              },
                              {
                                label: '删除兑换码',
                                disabled: row.status !== 3 || !unusedCode(row),
                                run: () => codeDrop(row),
                              },
                            ]}
                          />
                        </div>
                      </TableCell>
                    </>
                  ) : (
                    <>
                      <TableCell>
                        #{text(row.id)}
                        <span className="cell-meta font-mono">{text(row.masked_code)}</span>
                      </TableCell>
                      <TableCell>{text(row.template_name)}</TableCell>
                      <TableCell>
                        {text(row.user_email)}
                        {row.user_id != null && row.user_id !== '' && (
                          <span className="cell-meta">用户 #{text(row.user_id)}</span>
                        )}
                      </TableCell>
                      <TableCell className="max-w-xs">
                        <span className="block truncate text-sm">
                          {giftRewardSummary(row.rewards_given)}
                        </span>
                        <span className="cell-meta truncate font-mono">
                          {JSON.stringify(row.rewards_given)}
                        </span>
                      </TableCell>
                      <TableCell>{date(row.created_at)}</TableCell>
                      <TableCell>
                        <Button size="sm" variant="ghost" onClick={() => setUsage(row)}>
                          查看奖励
                        </Button>
                      </TableCell>
                    </>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {q.data && !q.error && (
          <Pager
            page={page}
            size={size}
            total={q.data.total}
            onPage={setPage}
            onSize={(v) => {
              setSize(v)
              setPage(1)
            }}
          />
        )}
      </section>
      {editing && (
        <GiftTemplateEditor id={editing.id} onClose={() => setEditing(null)} onSaved={accept} />
      )}{' '}
      {code && <GiftCodeEditor row={code} onClose={() => setCode(null)} onSaved={accept} />}{' '}
      {generate && (
        <GiftGenerateDialog
          template={generate}
          onClose={() => {
            setGenerate(null)
            if (generatedBatch) onBatch(generatedBatch)
          }}
          onGenerated={(b) => {
            accept()
            setGeneratedBatch(b)
          }}
        />
      )}
      {usage && (
        <EditorDialog
          title={'使用记录 #' + usage.id}
          description="以下为后端记录的实际发放值，余额单位分、流量单位字节。"
          dirty={false}
          busy={false}
          onClose={() => setUsage(null)}
        >
          <pre className="whitespace-pre-wrap break-all text-xs">
            {JSON.stringify(
              {
                rewards_given: usage.rewards_given,
                invite_rewards: usage.invite_rewards,
                multiplier_applied: usage.multiplier_applied,
                created_at: usage.created_at,
              },
              null,
              2,
            )}
          </pre>
        </EditorDialog>
      )}
    </>
  )
}
function GiftStats() {
  const { api } = useSession(),
    [dates, setDates] = useState({ start: '', end: '' }),
    [applied, setApplied] = useState({ start: '', end: '' }),
    [error, setError] = useState(''),
    q = useQuery({
      queryKey: ['gift', 'statistics', applied],
      queryFn: () => giftStatistics(api, applied),
    })
  const data = q.data as RecordData | undefined,
    total = data?.total_stats as RecordData | undefined,
    daily = Array.isArray(data?.daily_usages) ? (data.daily_usages as RecordData[]) : [],
    typesData = Array.isArray(data?.type_stats) ? (data.type_stats as RecordData[]) : []
  return (
    <>
      <form
        className="toolbar mb-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (dates.start && dates.end && dates.end < dates.start) {
            setError('结束日期不能早于开始日期')
            return
          }
          setError('')
          setApplied(dates)
        }}
      >
        <label className="text-sm">
          开始日期
          <Input
            type="date"
            aria-label="统计开始日期"
            value={dates.start}
            onChange={(e) => setDates({ ...dates, start: e.target.value })}
          />
        </label>
        <label className="text-sm">
          结束日期
          <Input
            type="date"
            aria-label="统计结束日期"
            value={dates.end}
            onChange={(e) => setDates({ ...dates, end: e.target.value })}
          />
        </label>
        <Button type="submit">查询统计</Button>
        <p className="text-xs text-muted-foreground">
          日期仅筛选每日使用；总计和类型分布为全部历史。
        </p>
      </form>
      {error && <ErrorBox error={Error(error)} />}
      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5 mb-6">
            {[
              ['templates_count', '模板数'],
              ['active_templates_count', '启用模板'],
              ['codes_count', '兑换码数'],
              ['used_codes_count', '已使用码'],
              ['usages_count', '使用记录'],
            ].map(([key, label]) => (
              <div key={key} className="rounded-lg border p-5">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="mt-2 text-2xl font-semibold">{text(total?.[key])}</p>
              </div>
            ))}
          </div>
          <section className="data-panel mb-6">
            <h2 className="p-4 font-medium">每日使用次数</h2>
            {daily.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>日期</TableHead>
                    <TableHead>次数</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {daily.map((r) => (
                    <TableRow key={String(r.date)}>
                      <TableCell>{text(r.date)}</TableCell>
                      <TableCell>{text(r.count)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <Empty />
            )}
          </section>
          <section className="data-panel">
            <h2 className="p-4 font-medium">历史模板使用分布</h2>
            {typesData.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>模板</TableHead>
                    <TableHead>类型</TableHead>
                    <TableHead>次数</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {typesData.map((r, i) => (
                    <TableRow key={i}>
                      <TableCell>{text(r.template_name)}</TableCell>
                      <TableCell>{text(r.type_name)}</TableCell>
                      <TableCell>{text(r.count)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <Empty />
            )}
          </section>
        </>
      )}
    </>
  )
}
