import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil } from 'lucide-react'
import { toast } from 'sonner'
import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import {
  couponList,
  couponEnabled,
  couponAvailability,
  toggleCoupon,
  removeCoupon,
  type CouponFilters,
} from '@/domain/coupon'
import { money, date, text } from '@/domain/format'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { CouponEditor } from '@/features/coupon-editor'
import { CouponBatchDialog } from '@/features/coupon-batch'
import { OperationFeedback } from '@/components/editor-dialog'
import { ActionSelect } from '@/components/action-select'
import {
  PageTitle,
  Refresh,
  SearchBox,
  NativeSelect,
  Pager,
  Loading,
  ErrorBox,
  Empty,
} from '@/components/common'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
export function Coupons() {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation(),
    [filters, setFilters] = useState<CouponFilters>({
      current: 1,
      pageSize: 20,
      field: 'name',
      search: '',
      state: 'all',
    }),
    [search, setSearch] = useState(''),
    [batching, setBatching] = useState(false),
    [editing, setEditing] = useState<{ id: unknown | null } | null>(null),
    q = useQuery({
      queryKey: ['coupons', filters],
      queryFn: ({ signal }) => couponList(api, filters, signal),
    }),
    blocked = operation.busy || operation.reviewRequired
  useUnsaved(false, operation.busy)
  useEffect(() => {
    const data = q.data
    if (data && filters.current > data.last_page)
      setFilters((f) => ({ ...f, current: data.last_page }))
  }, [q.data, filters.current])
  const refresh = async () => {
      const r = await q.refetch()
      if (r.error) throw r.error
      operation.reset()
    },
    accept = () => {
      void cache.invalidateQueries({ queryKey: ['coupons'] })
    }
  function toggle(row: RecordData) {
    if (
      window.confirm(
        `${couponEnabled(row) ? '禁用' : '启用'}优惠券「${row.name}」？${couponEnabled(row) ? '后续使用会被拒绝。' : '符合时间、次数、套餐和周期限制的用户可以使用。'}`,
      )
    )
      operation.run(() => toggleCoupon(api, row), accept)
  }
  function drop(row: RecordData) {
    if (window.confirm('删除优惠券「' + row.name + '」？有关联订单时会停止；删除不可撤回。'))
      operation.run(
        () => removeCoupon(api, row),
        () => {
          accept()
          toast.success('优惠券删除已回读确认')
        },
      )
  }
  return (
    <>
      <PageTitle
        title="优惠券"
        description="管理固定减免、比例减免、有效期与使用限制。"
        actions={
          <>
            <Refresh
              busy={q.isFetching || operation.busy}
              onClick={() => {
                refresh().catch((e) => toast.error(e.message))
              }}
            />
            <Button disabled={blocked} onClick={() => setEditing({ id: null })}>
              <Plus size={16} />
              新增优惠券
            </Button>
            <Button variant="outline" disabled={blocked} onClick={() => setBatching(true)}>
              批量生成 / CSV
            </Button>
          </>
        }
      />
      <OperationFeedback operation={operation} />
      {batching && <CouponBatchDialog onClose={() => setBatching(false)} onChanged={accept} />}
      <section className="data-panel">
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault()
            setFilters({ ...filters, current: 1, search })
          }}
        >
          <NativeSelect
            label="搜索字段"
            value={filters.field}
            onChange={(v) =>
              setFilters({ ...filters, current: 1, field: v as CouponFilters['field'] })
            }
            options={[
              ['name', '按名称'],
              ['code', '按优惠码'],
            ]}
          />
          <SearchBox placeholder="搜索优惠券" value={search} onChange={setSearch} />
          <Button type="submit">查询</Button>
          <NativeSelect
            label="优惠券状态"
            value={filters.state}
            onChange={(v) =>
              setFilters({ ...filters, current: 1, state: v as CouponFilters['state'] })
            }
            options={[
              ['all', '全部状态'],
              ['0', '已禁用'],
              ['1', '已启用'],
            ]}
          />
          <p className="ml-auto text-xs text-muted-foreground">服务端筛选与分页</p>
        </form>
        {q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} />
        ) : !q.data.data.length ? (
          <Empty filtered={!!filters.search || filters.state !== 'all'} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {[
                  '名称/优惠码',
                  '减免规则',
                  '启用状态',
                  '当前可用性',
                  '次数',
                  '有效期',
                  '操作',
                ].map((t) => (
                  <TableHead key={t}>{t}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.data.map((r) => (
                <TableRow key={String(r.id)}>
                  <TableCell className="max-w-56 whitespace-normal break-all">
                    <strong className="font-medium">{text(r.name)}</strong>
                    <span className="cell-meta font-mono">{text(r.code)}</span>
                    <span className="cell-meta">ID {text(r.id)}</span>
                  </TableCell>
                  <TableCell>
                    {r.type === 1
                      ? '减免 ' + money(r.value, 'cent') + ' 元'
                      : '减免 ' + r.value + '%'}
                  </TableCell>
                  <TableCell>
                    <Badge variant={couponEnabled(r) ? 'secondary' : 'outline'}>
                      {couponEnabled(r) ? '已启用' : '已禁用'}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-44 whitespace-normal">
                    {couponAvailability(r)}
                  </TableCell>
                  <TableCell>
                    剩余 {r.limit_use == null ? '不限' : text(r.limit_use)}
                    <span className="cell-meta">
                      每用户 {r.limit_use_with_user == null ? '不限' : text(r.limit_use_with_user)}
                    </span>
                  </TableCell>
                  <TableCell className="text-xs whitespace-nowrap">
                    {date(r.started_at)}
                    <span className="cell-meta">至 {date(r.ended_at)}</span>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={blocked}
                        aria-label={'编辑优惠券 ' + r.name}
                        onClick={() => setEditing({ id: r.id })}
                      >
                        <Pencil size={14} />
                        规则
                      </Button>
                      <ActionSelect
                        label={'优惠券 ' + r.name + ' 更多操作'}
                        disabled={blocked}
                        actions={[
                          {
                            label: couponEnabled(r) ? '禁用优惠券' : '启用优惠券',
                            run: () => toggle(r),
                          },
                          { label: '删除优惠券', disabled: couponEnabled(r), run: () => drop(r) },
                        ]}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {q.data && !q.error && (
          <Pager
            page={filters.current}
            size={filters.pageSize}
            total={q.data.total}
            onPage={(v) => setFilters({ ...filters, current: v })}
            onSize={(v) => setFilters({ ...filters, current: 1, pageSize: v })}
          />
        )}
      </section>
      {editing && (
        <CouponEditor
          id={editing.id}
          onClose={() => setEditing(null)}
          onSaved={accept}
          onRefresh={refresh}
        />
      )}
    </>
  )
}
