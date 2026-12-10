import { couponCopy } from '@/domain/business-copy'
import { RowActions } from '@/components/row-actions'
import { CodeValue } from '@/components/code-value'
import { navigationLabel } from '@/app/navigation'
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import {
  couponList,
  couponEnabled,
  couponAvailability,
  couponStatusLabel,
  toggleCoupon,
  removeCoupon,
  type CouponFilters,
} from '@/domain/coupon'
import { money, date, text } from '@/domain/format'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { SearchQuery } from '@/components/search-query'
import { CouponEditor } from '@/features/coupon-editor'
import { CouponGenerateDialog } from '@/features/coupon-generate'
import { CouponReports } from '@/features/coupon-reports'
import { CouponBulkDialog } from '@/features/coupon-bulk'
import { type CouponBulkAction } from '@/domain/coupon-selection'
import { exportSelectedCoupons } from '@/domain/coupon-export'
import { pageSelection, updateSelection } from '@/domain/selection'
import { SelectionToolbar } from '@/components/selection-toolbar'
import { ToolbarFilters } from '@/components/toolbar-filters'
import { Checkbox } from '@/components/ui/checkbox'
import { type CouponReportFilters } from '@/domain/coupon-reports'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { OperationFeedback } from '@/components/editor-dialog'

import { Refresh, NativeSelect, Pager, Loading, ErrorBox, Empty } from '@/components/common'
import { Button } from '@/components/ui/button'
import { confirmAction } from '@/components/confirm-action'
import { Badge } from '@/components/ui/badge'
import { PageLayout, PageActions } from '@/components/page-layout'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
export function Coupons() {
  const [tab, setTab] = useState('coupons'),
    [selected, setSelected] = useState('')
  const [reportFilters, setReportFilters] = useState<CouponReportFilters | undefined>()
  const [reportKey, setReportKey] = useState(0)
  function usage(id: string, filters?: CouponReportFilters) {
    setSelected(id)
    setReportFilters(filters)
    setReportKey((k) => k + 1)
    setTab('usages')
  }
  function applied(filters: CouponReportFilters) {
    setReportFilters(filters)
    setSelected(filters.couponId)
  }
  return (
    <PageLayout title={navigationLabel('/coupons')} description="">
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="coupons">优惠券</TabsTrigger>
          <TabsTrigger value="usages">使用记录</TabsTrigger>
          <TabsTrigger value="stats">统计</TabsTrigger>
        </TabsList>
        <TabsContent value="coupons">
          <CouponList onUsage={usage} />
        </TabsContent>
        <TabsContent value="usages">
          <CouponReports
            key={`usages-${reportKey}`}
            mode="usages"
            couponId={selected}
            initial={reportFilters}
            onUsage={usage}
            onApplied={applied}
          />
        </TabsContent>
        <TabsContent value="stats">
          <CouponReports
            key={`stats-${reportKey}`}
            mode="stats"
            couponId={selected}
            initial={reportFilters}
            onUsage={usage}
            onApplied={applied}
          />
        </TabsContent>
      </Tabs>
    </PageLayout>
  )
}
function CouponList({ onUsage }: { onUsage: (id: string) => void }) {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation(),
    [filters, setFilters] = useState<CouponFilters>({
      current: 1,
      pageSize: 20,
      field: 'name',
      search: '',
      state: 'all',
      type: 'all',
    }),
    [search, setSearch] = useState(''),
    [selectedIds, setSelectedIds] = useState<Set<number>>(new Set()),
    [exporting, setExporting] = useState(false),
    exportRequest = useRef<AbortController | null>(null),
    [bulk, setBulk] = useState<{ action: CouponBulkAction; ids: number[] } | null>(null),
    [generating, setGenerating] = useState(false),
    [editing, setEditing] = useState<{ id: unknown | null } | null>(null),
    q = useQuery({
      queryKey: ['coupons', filters],
      queryFn: ({ signal }) => couponList(api, filters, signal),
    }),
    blocked = operation.busy || operation.reviewRequired
  const [selectionAnchor, setSelectionAnchor] = useState<HTMLDivElement | null>(null)
  const [searchField, setSearchField] = useState<CouponFilters['field']>('name')
  useUnsaved(false, operation.busy)
  useEffect(
    () => setSelectedIds(new Set()),
    [filters.field, filters.search, filters.state, filters.type],
  )
  useEffect(() => () => exportRequest.current?.abort(), [])
  useEffect(() => {
    const data = q.data
    if (data && filters.current > data.last_page)
      setFilters((f) => ({ ...f, current: data.last_page }))
  }, [q.data, filters.current])
  const refresh = async () => {
      const r = await q.refetch()
      if (r.error) throw r.error
      operation.reset()
      setSelectedIds(new Set())
    },
    accept = () => {
      void cache.invalidateQueries({ queryKey: ['coupons'] })
      void cache.invalidateQueries({ queryKey: ['coupon-labels'] })
    }
  async function exportSelection() {
    if (exportRequest.current || !selectedIds.size) return
    const controller = new AbortController()
    exportRequest.current = controller
    setExporting(true)
    try {
      const result = await exportSelectedCoupons(api, [...selectedIds], controller.signal)
      if (controller.signal.aborted) return
      const url = URL.createObjectURL(result.blob),
        link = document.createElement('a')
      link.href = url
      link.download = 'selected-coupons.csv'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast.success(`已导出 ${result.count} 张优惠券`)
    } catch (error) {
      if (!controller.signal.aborted)
        toast.error(error instanceof Error ? error.message : '导出失败')
    } finally {
      exportRequest.current = null
      setExporting(false)
    }
  }
  async function toggle(row: RecordData) {
    operation.run(() => toggleCoupon(api, row), accept)
  }
  async function drop(row: RecordData) {
    if (
      await confirmAction({
        title: '删除优惠券？',
        description: `将删除「${row.name}」，无法恢复。`,
        confirmLabel: '删除优惠券',
        destructive: true,
      })
    )
      operation.run(
        () => removeCoupon(api, row),
        () => {
          accept()
          toast.success('已删除优惠券')
        },
      )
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
        <Button disabled={blocked} onClick={() => setGenerating(true)}>
          <Plus size={16} />
          生成优惠券
        </Button>
      </PageActions>
      <OperationFeedback operation={operation} />
      {generating && (
        <CouponGenerateDialog onClose={() => setGenerating(false)} onChanged={accept} />
      )}
      <section className="data-panel">
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault()
            setFilters({ ...filters, current: 1, field: searchField, search })
          }}
        >
          <SearchQuery
            field={searchField}
            onFieldChange={(v) => setSearchField(v as CouponFilters['field'])}
            options={[
              ['name', '名称'],
              ['code', '优惠码'],
            ]}
            value={search}
            onChange={setSearch}
            onClear={
              search || filters.search
                ? () => {
                    setSearch('')
                    setFilters({ ...filters, current: 1, search: '' })
                  }
                : undefined
            }
            placeholder={searchField === 'code' ? '输入优惠码' : '搜索优惠券'}
          />
          <Button variant="outline" type="submit">
            查询
          </Button>
          <ToolbarFilters
            active={Number(filters.state !== 'all') + Number((filters.type ?? 'all') !== 'all')}
          >
            {(filters.state !== 'all' || (filters.type ?? 'all') !== 'all') && (
              <Button
                variant="ghost"
                type="button"
                onClick={() => {
                  setSearch('')
                  setSearchField('name')
                  setFilters({
                    ...filters,
                    current: 1,
                    field: 'name',
                    search: '',
                    state: 'all',
                    type: 'all',
                  })
                  setSelectedIds(new Set())
                }}
              >
                清除筛选
              </Button>
            )}
            <NativeSelect
              label="优惠券状态"
              value={filters.state}
              onChange={(v) =>
                setFilters({ ...filters, current: 1, state: v as CouponFilters['state'] })
              }
              options={[
                ['all', '全部状态'],
                ['0', couponCopy.inactive],
                ['1', couponCopy.active],
              ]}
            />
            <NativeSelect
              label="优惠券类型"
              value={filters.type ?? 'all'}
              onChange={(value) =>
                setFilters({ ...filters, current: 1, type: value as CouponFilters['type'] })
              }
              options={[
                ['all', '全部类型'],
                ['1', '固定金额'],
                ['2', '按比例减免'],
              ]}
            />
          </ToolbarFilters>
          <div
            ref={setSelectionAnchor}
            className="selection-anchor ml-auto flex w-72 max-w-full shrink-0 items-center justify-end"
          />
        </form>
        <SelectionToolbar
          anchor={selectionAnchor}
          count={selectedIds.size}
          noun="优惠券"
          disabled={blocked || exporting || q.isFetching}
          onClear={() => setSelectedIds(new Set())}
          actions={[
            { label: exporting ? '正在导出…' : '导出优惠券', run: exportSelection },
            ...(['enable', 'disable', 'delete'] as const).map((action) => ({
              label:
                action === 'enable'
                  ? couponCopy.allow
                  : action === 'disable'
                    ? couponCopy.pause
                    : '删除优惠券',
              run: () => setBulk({ action, ids: [...selectedIds] }),
            })),
          ]}
        />
        {q.isPending ? (
          <Loading />
        ) : q.isLoadingError ? (
          <ErrorBox error={q.error} />
        ) : !q.data.data.length ? (
          <Empty
            filtered={
              !!filters.search ||
              filters.state !== 'all' ||
              (!!filters.type && filters.type !== 'all')
            }
          />
        ) : (
          <Table
            columns={[
              'selection',
              'text',
              'text',
              'text',
              'number',
              'status',
              'metric',
              'metric',
              'text',
              'text',
              'actions',
            ]}
          >
            <TableHeader>
              <TableRow>
                <TableHead className="w-12 px-4">
                  <Checkbox
                    aria-label="选择本页优惠券"
                    checked={pageSelection(
                      q.data.data.map((row) => Number(row.id)),
                      selectedIds,
                    )}
                    disabled={blocked || exporting || q.isFetching}
                    onCheckedChange={(checked) =>
                      setSelectedIds((old) =>
                        updateSelection(
                          old,
                          q.data.data.map((row) => Number(row.id)),
                          checked === true,
                          500,
                        ),
                      )
                    }
                  />
                </TableHead>
                {[
                  'ID',
                  '名称',
                  '优惠码',
                  '减免规则',
                  '状态',
                  '剩余次数',
                  '每人上限',
                  '开始时间',
                  '结束时间',
                  '操作',
                ].map((t) => (
                  <TableHead key={t}>{t}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.data.map((r) => (
                <TableRow
                  key={String(r.id)}
                  data-state={selectedIds.has(Number(r.id)) ? 'selected' : undefined}
                >
                  <TableCell className="px-4">
                    <Checkbox
                      aria-label={`选择优惠券 ${r.id}`}
                      checked={selectedIds.has(Number(r.id))}
                      disabled={blocked || exporting || q.isFetching}
                      onCheckedChange={(checked) =>
                        setSelectedIds((old) =>
                          updateSelection(old, [Number(r.id)], checked === true, 500),
                        )
                      }
                    />
                  </TableCell>
                  <TableCell className="w-20 text-muted-foreground">{text(r.id)}</TableCell>
                  <TableCell className="max-w-56 whitespace-normal break-all">
                    <strong className="font-medium">{text(r.name)}</strong>
                  </TableCell>
                  <TableCell>
                    <CodeValue value={r.code} label={'优惠码 #' + r.id} />
                  </TableCell>
                  <TableCell>
                    {r.type === 1
                      ? '减免 ' + money(r.value, 'cent') + ' 元'
                      : '减免 ' + r.value + '%'}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={couponStatusLabel(r) === '可用' ? 'secondary' : 'outline'}
                      title={couponAvailability(r)}
                    >
                      {couponStatusLabel(r)}
                    </Badge>
                  </TableCell>
                  <TableCell>{r.limit_use == null ? '不限' : text(r.limit_use)}</TableCell>
                  <TableCell>
                    {r.limit_use_with_user == null ? '不限' : text(r.limit_use_with_user)}
                  </TableCell>
                  <TableCell className="text-xs">{date(r.started_at)}</TableCell>
                  <TableCell className="text-xs">{date(r.ended_at)}</TableCell>
                  <TableCell className="row-actions-cell">
                    <RowActions
                      label={'优惠券 ' + r.name + ' 更多操作'}
                      disabled={blocked}
                      actions={[
                        {
                          label: '编辑信息',
                          run: () => setEditing({ id: r.id }),
                          disabled: blocked,
                        },
                        ...[
                          {
                            label: couponEnabled(r) ? couponCopy.pause : couponCopy.allow,
                            run: () => toggle(r),
                          },
                          { label: '删除优惠券', run: () => drop(r) },
                        ],
                      ]}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {q.data && !q.isLoadingError && (
          <Pager
            page={filters.current}
            size={filters.pageSize}
            total={q.data.total}
            onPage={(v) => setFilters({ ...filters, current: v })}
            onSize={(v) => setFilters({ ...filters, current: 1, pageSize: v })}
          />
        )}
      </section>
      {bulk && (
        <CouponBulkDialog
          ids={bulk.ids}
          action={bulk.action}
          onClose={() => setBulk(null)}
          onChanged={(confirmed) => {
            setSelectedIds((old) => updateSelection(old, confirmed, false))
            accept()
          }}
        />
      )}
      {editing && (
        <CouponEditor
          id={editing.id}
          onClose={() => setEditing(null)}
          onSaved={accept}
          onRefresh={refresh}
          onUsage={onUsage}
        />
      )}
    </>
  )
}
