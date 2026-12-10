import { giftCopy } from '@/domain/business-copy'
import { RowActions } from '@/components/row-actions'
import { CodeValue } from '@/components/code-value'
import { confirmAction } from '@/components/confirm-action'
import { navigationLabel } from '@/app/navigation'
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import {
  giftList,
  giftAll,
  giftTemplate,
  giftCode,
  templateSummary,
  codeSummary,
  giftFlag,
  giftCodeStates,
  giftCodeControl,
  setGiftTemplateStatus,
  deleteGiftTemplate,
  setGiftCodeStatus,
  deleteGiftCode,
  exportGiftBatch,
  giftStatistics,
  type GiftResource,
} from '@/domain/gift'
import { canonical } from '@/domain/records'
import { date, text } from '@/domain/format'
import { giftRewardSummary } from '@/domain/gift-summary'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { GiftTemplateEditor, GiftCodeEditor, GiftGenerateDialog } from '@/features/gift-editors'
import { Refresh, NativeSelect, Pager, Loading, ErrorBox, Empty } from '@/components/common'
import { OperationFeedback, EditorDialog } from '@/components/editor-dialog'

import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import { ClearableInput } from '@/components/common'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { PageLayout, PageActions } from '@/components/page-layout'
import { useRecordSelection } from '@/hooks/use-record-selection'
import { ListSelectionActions, type SelectedAction } from '@/components/list-selection-actions'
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
  const [tab, setTab] = useState('codes'),
    [batch, setBatch] = useState('')
  return (
    <PageLayout title={navigationLabel('/gift-cards')} description="">
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="codes">兑换码</TabsTrigger>
          <TabsTrigger value="templates">模板</TabsTrigger>
          <TabsTrigger value="usages">使用记录</TabsTrigger>
          <TabsTrigger value="stats">统计</TabsTrigger>
        </TabsList>
        {(['codes', 'templates', 'usages'] as const).map((kind) => (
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
    </PageLayout>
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
    [editing, setEditing] = useState<{
      id: unknown | null
    } | null>(null),
    [code, setCode] = useState<RecordData | null>(null),
    [generate, setGenerate] = useState<{
      template?: RecordData
    } | null>(null),
    [usage, setUsage] = useState<RecordData | null>(null),
    q = useQuery({
      queryKey: ['gift', kind, page, size, filters],
      queryFn: ({ signal }) => giftList(api, kind, page, size, filters, signal),
    }),
    blocked = operation.busy || operation.reviewRequired
  const templateChoices = useQuery({
    queryKey: ['gift', 'filter-template-choices'],
    queryFn: async () => (await giftAll(api, 'templates')).map(templateSummary),
    enabled: kind !== 'templates',
  })
  const [selectionAnchor, setSelectionAnchor] = useState<HTMLDivElement | null>(null)
  const selection = useRecordSelection(
    JSON.stringify([kind, filters]),
    q.data?.data ?? [],
    kind === 'templates' ? '模板' : '兑换码',
    blocked || q.isFetching,
  )
  const selectionActions: SelectedAction[] =
    kind === 'templates'
      ? [
          {
            label: giftCopy.allowTemplate,
            eligible: (r) => !giftFlag(r.status),
            run: async (r) => setGiftTemplateStatus(api, await fullTemplate(r)),
            warning: '开启模板后，关联兑换码仍需符合有效期和使用次数。',
          },
          {
            label: giftCopy.pauseTemplate,
            eligible: (r) => giftFlag(r.status),
            run: async (r) => setGiftTemplateStatus(api, await fullTemplate(r)),
          },
          {
            label: '删除模板',
            run: async (r) => deleteGiftTemplate(api, await fullTemplate(r)),
            warning: '删除所选模板；有关联兑换码时不能删除，删除无法恢复。',
          },
        ]
      : [
          {
            label: giftCopy.allowCode,
            eligible: (r) => {
              const control = giftCodeControl(r)
              return control.canToggle && control.enabled === false
            },
            run: async (r) => setGiftCodeStatus(api, await toggleableCode(r)),
            warning: '将所选兑换码设为开启，使用时仍需满足模板、有效期和次数限制。',
          },
          {
            label: giftCopy.pauseCode,
            eligible: (r) => {
              const control = giftCodeControl(r)
              return control.canToggle && control.enabled === true
            },
            run: async (r) => setGiftCodeStatus(api, await toggleableCode(r)),
          },
          {
            label: '删除兑换码',
            eligible: (r) => Number(r.status) !== 1,
            run: async (r) => deleteGiftCode(api, await fullCode(r)),
            warning: '已使用或存在使用记录的兑换码不能删除，删除无法恢复。',
          },
        ]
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
    selection.clear()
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
  async function templateToggle(row: RecordData) {
    operation.run(async () => setGiftTemplateStatus(api, await fullTemplate(row)), accept)
  }
  async function templateDrop(row: RecordData) {
    if (
      await confirmAction({
        title: '删除模板？',
        description: '删除模板「' + row.name + '」？模板有兑换码时不能删除。',
        confirmLabel: '删除模板',
        destructive: true,
      })
    )
      operation.run(async () => deleteGiftTemplate(api, await fullTemplate(row)), accept)
  }
  async function toggleableCode(row: RecordData) {
    const fresh = await fullCode(row)
    if (!giftCodeControl(fresh).canToggle) throw Error('此兑换码已过期、用完或状态不可确认')
    return fresh
  }
  async function codeToggle(row: RecordData) {
    operation.run(async () => setGiftCodeStatus(api, await toggleableCode(row)), accept)
  }
  async function codeDrop(row: RecordData) {
    if (
      await confirmAction({
        title: '删除兑换码？',
        description: '删除兑换码 #' + row.id + '？已使用或存在使用记录时不能删除。',
        confirmLabel: '删除兑换码',
        destructive: true,
      })
    )
      operation.run(async () => deleteGiftCode(api, await fullCode(row)), accept)
  }
  async function exportBatch() {
    const targetBatch = String(filters.batch_id ?? '').trim()
    if (!targetBatch) {
      toast.error('请先按批次查询')
      return
    }
    if (
      !(await confirmAction({
        title: '导出完整兑换码？',
        description: '导出批次 ' + targetBatch + ' 的完整兑换码？文件可用于兑换，请妥善保管。',
        confirmLabel: '导出完整兑换码',
        destructive: false,
      }))
    )
      return
    operation.run(
      () => exportGiftBatch(api, targetBatch),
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
      <PageActions>
        <Refresh
          errors={[q.error]}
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
          <Button
            disabled={blocked}
            onClick={() => {
              setGenerate({})
            }}
          >
            <Plus size={16} />
            生成兑换码
          </Button>
        )}
      </PageActions>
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
            <NativeSelect
              label="礼品卡模板筛选"
              value={template}
              onChange={setTemplate}
              disabled={templateChoices.isPending || !!templateChoices.error}
              options={[
                ['', templateChoices.isPending ? '正在读取模板…' : '全部模板'],
                ...(templateChoices.data ?? []).map(
                  (row) => [String(row.id), String(row.name)] as [string, string],
                ),
                ...(template &&
                !(templateChoices.data ?? []).some((row) => String(row.id) === template)
                  ? [[template, '模板 #' + template] as [string, string]]
                  : []),
              ]}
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
                      ['0', giftCopy.inactiveTemplate],
                      ['1', giftCopy.activeTemplate],
                    ]
                  : [
                      ['all', '全部状态'],
                      ...giftCodeStates.map((l, i) => [String(i), l] as [string, string]),
                    ]
              }
            />
          )}
          {kind === 'codes' && (
            <ClearableInput
              wrapperClassName="max-w-xs"
              onClear={
                batch || filters.batch_id
                  ? () => {
                      setBatch('')
                      setFilters(({ batch_id: _batchId, ...rest }) => rest)
                      setPage(1)
                      if (initialBatch) onBatch('')
                    }
                  : undefined
              }
              aria-label="兑换批次筛选"
              placeholder="精确批次号"
              value={batch}
              onChange={(e) => setBatch(e.target.value)}
            />
          )}
          {kind === 'usages' && (
            <ClearableInput
              wrapperClassName="max-w-40"
              type="number"
              min="1"
              onClear={
                user || filters.user_id
                  ? () => {
                      setUser('')
                      setFilters(({ user_id: _userId, ...rest }) => rest)
                      setPage(1)
                    }
                  : undefined
              }
              aria-label="使用用户 ID 筛选"
              placeholder="用户 ID"
              value={user}
              onChange={(e) => setUser(e.target.value)}
            />
          )}
          <Button variant="outline" type="submit">
            查询
          </Button>
          {[filters.status, filters.type, filters.template_id].some(
            (value) => value != null && value !== '' && value !== 'all',
          ) && (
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
                if (kind === 'codes' && initialBatch) onBatch('')
              }}
            >
              清除筛选
            </Button>
          )}
          <div
            ref={setSelectionAnchor}
            className="selection-anchor ml-auto flex w-72 max-w-full shrink-0 items-center justify-end"
          />
        </form>
        {kind !== 'templates' && templateChoices.error && (
          <ErrorBox error={templateChoices.error} retry={() => void templateChoices.refetch()} />
        )}
        {kind !== 'usages' && (
          <ListSelectionActions
            allowExport={kind === 'codes'}
            anchor={selectionAnchor}
            scopeActions={
              kind === 'codes' && String(filters.batch_id ?? '').trim()
                ? [{ label: '导出当前批次 TXT', run: exportBatch }]
                : []
            }
            selection={selection}
            noun={kind === 'templates' ? '模板' : '兑换码'}
            disabled={blocked || q.isFetching}
            columns={
              kind === 'templates'
                ? [
                    ['id', 'ID'],
                    ['name', '模板'],
                    ['type', '类型'],
                    ['status', '状态'],
                  ]
                : [
                    ['id', 'ID'],
                    ['code', '兑换码'],
                    ['template_id', '模板ID'],
                    ['batch_id', '批次'],
                    ['status', '状态'],
                    ['expires_at', '到期时间'],
                  ]
            }
            load={async () =>
              (await giftAll(api, kind)).map(kind === 'templates' ? templateSummary : codeSummary)
            }
            resolveExportRows={
              kind === 'codes'
                ? async (rows) => {
                    const codes = await giftAll(api, 'codes')
                    return rows.map((row) => {
                      const matches = codes.filter((code) => code.id === row.id)
                      if (
                        matches.length !== 1 ||
                        canonical(codeSummary(matches[0])) !== canonical(row)
                      )
                        throw Error('兑换码状态已变化，请刷新后导出')
                      return matches[0]
                    })
                  }
                : undefined
            }
            onChanged={() => q.refetch()}
            actions={selectionActions}
          />
        )}
        {q.isPending ? (
          <Loading />
        ) : q.isLoadingError ? (
          <ErrorBox error={q.error} />
        ) : !q.data.data.length ? (
          <Empty
            filtered={Object.values(filters).some(
              (value) => value != null && value !== '' && value !== 'all',
            )}
          />
        ) : (
          <Table
            columns={
              kind === 'templates'
                ? ['text', 'text', 'text', 'status', 'metric', 'actions']
                : kind === 'codes'
                  ? [
                      'text',
                      'status',
                      'text',
                      'text',
                      'text',
                      'status',
                      'metric',
                      'text',
                      'actions',
                    ]
                  : ['text', 'text', 'text', 'text', 'text', 'text', 'actions']
            }
            selection={kind === 'usages' ? undefined : selection.table}
          >
            <TableHeader>
              <TableRow>
                {(kind === 'templates'
                  ? ['ID', '模板', '类型', '状态', '排序', '操作']
                  : kind === 'codes'
                    ? [
                        'ID',
                        '是否启用',
                        '兑换码',
                        '模板',
                        '批次',
                        '使用状态',
                        '已用/上限',
                        '到期时间',
                        '操作',
                      ]
                    : ['ID', '兑换码', '用户邮箱', '模板', '实际奖励', '时间', '操作']
                ).map((t) => (
                  <TableHead key={t}>{t}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.data.map((row) => (
                <TableRow
                  key={String(row.id)}
                  selectionKey={kind === 'usages' ? undefined : String(row.id)}
                >
                  {kind === 'templates' ? (
                    <>
                      <TableCell className="w-20 text-muted-foreground">{text(row.id)}</TableCell>
                      <TableCell className="max-w-sm whitespace-normal">
                        <strong>{text(row.name)}</strong>
                      </TableCell>
                      <TableCell>{types[Number(row.type)] ?? '未知类型'}</TableCell>
                      <TableCell>
                        <Badge variant={giftFlag(row.status) ? 'secondary' : 'outline'}>
                          {giftFlag(row.status)
                            ? giftCopy.activeTemplate
                            : giftCopy.inactiveTemplate}
                        </Badge>
                      </TableCell>
                      <TableCell>{text(row.sort)}</TableCell>
                      <TableCell className="row-actions-cell">
                        <RowActions
                          label={'模板 ' + row.name + ' 更多操作'}
                          disabled={blocked}
                          actions={[
                            {
                              label: '编辑信息',
                              run: () => setEditing({ id: row.id }),
                              disabled: blocked,
                            },
                            ...[
                              {
                                label: giftFlag(row.status)
                                  ? giftCopy.pauseTemplate
                                  : giftCopy.allowTemplate,
                                run: () => templateToggle(row),
                              },
                              {
                                label: '生成兑换码',
                                disabled: !giftFlag(row.status),
                                run: () => {
                                  operation.run(
                                    () => fullTemplate(row),
                                    (r) => {
                                      setGenerate({ template: r })
                                    },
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
                                run: () => templateDrop(row),
                              },
                            ],
                          ]}
                        />
                      </TableCell>
                    </>
                  ) : kind === 'codes' ? (
                    <>
                      <TableCell className="w-20 text-muted-foreground">{text(row.id)}</TableCell>
                      <TableCell>
                        {(() => {
                          const control = giftCodeControl(row)
                          return control.enabled === null ? (
                            <span title={control.usage} className="text-muted-foreground">
                              —
                            </span>
                          ) : (
                            <Switch
                              aria-label={'兑换码 #' + row.id + ' 是否启用'}
                              title={control.canToggle ? undefined : control.usage}
                              checked={control.enabled}
                              disabled={
                                blocked || q.isFetching || q.isRefetchError || !control.canToggle
                              }
                              onCheckedChange={() => void codeToggle(row)}
                            />
                          )
                        })()}
                      </TableCell>
                      <TableCell>
                        <CodeValue value={row.code} label={'兑换码 #' + row.id} />
                      </TableCell>
                      <TableCell>{text(row.template_name) || '—'}</TableCell>
                      <TableCell className="font-mono text-xs">{text(row.batch_id)}</TableCell>
                      <TableCell>
                        <Badge variant="outline">{giftCodeControl(row).usage}</Badge>
                      </TableCell>
                      <TableCell>
                        {text(row.usage_count)} / {text(row.max_usage)}
                      </TableCell>
                      <TableCell>
                        {row.expires_at == null ? '长期' : date(row.expires_at)}
                      </TableCell>
                      <TableCell className="row-actions-cell">
                        <RowActions
                          label={'兑换码 ' + row.id + ' 更多操作'}
                          disabled={blocked}
                          actions={[
                            { label: '编辑信息', run: () => setCode(row), disabled: blocked },
                            {
                              label: '删除兑换码',
                              disabled: Number(row.status) === 1,
                              run: () => codeDrop(row),
                            },
                          ]}
                        />
                      </TableCell>
                    </>
                  ) : (
                    <>
                      <TableCell className="w-20 text-muted-foreground">{text(row.id)}</TableCell>
                      <TableCell>
                        <CodeValue value={row.code} label={'兑换记录 #' + row.id} />
                      </TableCell>
                      <TableCell>{text(row.user_email)}</TableCell>
                      <TableCell>{text(row.template_name)}</TableCell>
                      <TableCell className="max-w-xs">
                        <span className="block truncate text-sm">
                          {giftRewardSummary(row.rewards_given)}
                        </span>
                      </TableCell>
                      <TableCell>{date(row.created_at)}</TableCell>
                      <TableCell className="row-actions-cell">
                        <RowActions
                          label={'兑换记录操作'}
                          actions={[{ label: '查看奖励', run: () => setUsage(row) }]}
                        />
                      </TableCell>
                    </>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {q.data && !q.isLoadingError && (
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
          template={generate.template}
          onClose={() => {
            setGenerate(null)
          }}
          onGenerated={(b) => {
            accept()
            setGenerate(null)
            onBatch(b)
          }}
        />
      )}
      {usage && (
        <EditorDialog
          title={'使用记录 #' + usage.id}
          description=""
          dirty={false}
          busy={false}
          onClose={() => setUsage(null)}
        >
          <dl className="detail-grid mb-5">
            <div>
              <dt>实际奖励</dt>
              <dd>{giftRewardSummary(usage.rewards_given)}</dd>
            </div>
            <div>
              <dt>邀请奖励</dt>
              <dd>{giftRewardSummary(usage.invite_rewards)}</dd>
            </div>
            <div>
              <dt>奖励倍率</dt>
              <dd>{text(usage.multiplier_applied)}</dd>
            </div>
            <div>
              <dt>兑换时间</dt>
              <dd>{date(usage.created_at)}</dd>
            </div>
          </dl>
          <details className="border-t pt-3 text-sm text-muted-foreground">
            <summary className="cursor-pointer">完整奖励明细</summary>
            <pre className="mt-3 whitespace-pre-wrap break-all text-xs">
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
          </details>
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
      <PageActions>
        <Refresh errors={[q.error]} busy={q.isFetching} onClick={() => void q.refetch()} />
      </PageActions>
      <form
        className="toolbar mb-5 rounded-lg border"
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
        <div className="field">
          <label htmlFor="gift-stat-start">开始日期</label>
          <Input
            id="gift-stat-start"
            type="date"
            aria-label="统计开始日期"
            value={dates.start}
            onChange={(e) => setDates({ ...dates, start: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="gift-stat-end">结束日期</label>
          <Input
            id="gift-stat-end"
            type="date"
            aria-label="统计结束日期"
            value={dates.end}
            onChange={(e) => setDates({ ...dates, end: e.target.value })}
          />
        </div>
        <Button variant="outline" type="submit">
          查询统计
        </Button>
        <p className="text-xs text-muted-foreground">
          日期仅筛选每日使用；总计和类型分布为全部历史。
        </p>
      </form>
      {error && <ErrorBox error={Error(error)} />}
      {q.isPending ? (
        <Loading />
      ) : q.isLoadingError ? (
        <ErrorBox error={q.error} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5 mb-6">
            {[
              ['templates_count', '模板数'],
              ['active_templates_count', '开启的模板'],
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
              <Table columns={['text', 'metric']}>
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
              <Table columns={['text', 'text', 'metric']}>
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
