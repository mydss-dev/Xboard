import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil } from 'lucide-react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import { paymentList, togglePayment, sortPayments, removePayment, flag } from '@/domain/payment'
import { upsertRecord } from '@/domain/records'
import { PaymentEditor } from '@/features/payment-editor'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { OperationFeedback } from '@/components/editor-dialog'
import { ActionSelect } from '@/components/action-select'
import {
  PageTitle,
  Refresh,
  SearchBox,
  NativeSelect,
  Pager,
  ErrorBox,
  Loading,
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
import { money, text } from '@/domain/format'
export function Payments() {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation(),
    [search, setSearch] = useState(''),
    [state, setState] = useState('all'),
    [page, setPage] = useState(1),
    [size, setSize] = useState(20),
    [editing, setEditing] = useState<{ id: unknown | null } | null>(null)
  useUnsaved(false, operation.busy)
  const q = useQuery({ queryKey: ['payment-summaries'], queryFn: () => paymentList(api) }),
    all = q.data ?? [],
    rows = all.filter(
      (r) =>
        (!search ||
          `${r.name} ${r.payment} ${r.id}`.toLowerCase().includes(search.toLowerCase())) &&
        (state === 'all' || flag(r.enable) === (state === 'on')),
    ),
    current = Math.min(page, Math.max(1, Math.ceil(rows.length / size))),
    blocked = operation.busy || operation.reviewRequired
  const accept = (r: RecordData) => {
    cache.setQueryData<RecordData[]>(['payment-summaries'], (old) => upsertRecord(old, r))
  }
  async function refresh() {
    const result = await q.refetch()
    if (result.error) throw result.error
    operation.reset()
  }
  function toggle(row: RecordData) {
    if (
      window.confirm(
        `${flag(row.enable) ? '禁用' : '启用'}渠道「${row.name}」？启用后会出现在可用支付渠道中。`,
      )
    )
      operation.run(() => togglePayment(api, row), accept)
  }
  function drop(row: RecordData) {
    if (window.confirm('删除「' + row.name + '」？已启用或存在关联订单时会停止删除。'))
      operation.run(
        () => removePayment(api, row),
        (rows) => {
          cache.setQueryData(['payment-summaries'], rows)
          toast.success('渠道删除已回读确认')
        },
      )
  }
  function move(row: RecordData, delta: number) {
    const ids = all.map((p) => p.id),
      i = ids.indexOf(row.id)
    if (i + delta < 0 || i + delta >= ids.length) return
    ;[ids[i], ids[i + delta]] = [ids[i + delta], ids[i]]
    operation.run(
      () => sortPayments(api, all, ids),
      (rows) => {
        cache.setQueryData(['payment-summaries'], rows)
      },
    )
  }
  return (
    <>
      <PageTitle
        title="支付渠道"
        description="管理支付网关、配置、手续费及启用状态。"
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
              新增支付渠道
            </Button>
          </>
        }
      />
      <OperationFeedback operation={operation} />
      <section className="data-panel">
        <div className="toolbar">
          <SearchBox
            value={search}
            onChange={(v) => {
              setSearch(v)
              setPage(1)
            }}
            placeholder="搜索渠道名称、网关或 ID"
          />
          <NativeSelect
            label="渠道状态"
            value={state}
            onChange={(v) => {
              setState(v)
              setPage(1)
            }}
            options={[
              ['all', '全部状态'],
              ['on', '已启用'],
              ['off', '已禁用'],
            ]}
          />
          <p className="ml-auto text-xs text-muted-foreground">
            全部结果内筛选；排序需清除筛选条件。
          </p>
        </div>
        {q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} />
        ) : !rows.length ? (
          <Empty filtered={!!search || state !== 'all'} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {['渠道', '支付网关', '启用状态', '手续费', '通知地址', '操作'].map((t) => (
                  <TableHead key={t}>{t}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice((current - 1) * size, current * size).map((r) => (
                <TableRow key={String(r.id)}>
                  <TableCell>
                    <strong className="font-medium">{text(r.name)}</strong>
                    <span className="cell-meta">ID {text(r.id)}</span>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{text(r.payment)}</Badge>
                  </TableCell>
                  <TableCell>{flag(r.enable) ? '已启用' : '已禁用'}</TableCell>
                  <TableCell>
                    {money(r.handling_fee_fixed, 'cent')} 元
                    <span className="cell-meta">{text(r.handling_fee_percent)}%</span>
                  </TableCell>
                  <TableCell className="max-w-64 whitespace-normal break-all text-xs">
                    {text(r.notify_url)}
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={blocked}
                        aria-label={'编辑渠道 ' + r.name}
                        onClick={() => setEditing({ id: r.id })}
                      >
                        <Pencil size={14} />
                        编辑
                      </Button>
                      <ActionSelect
                        label={'渠道 ' + r.name + ' 更多操作'}
                        disabled={blocked}
                        actions={[
                          { label: flag(r.enable) ? '禁用渠道' : '启用渠道', run: () => toggle(r) },
                          {
                            label: '上移',
                            disabled: !!search || state !== 'all' || r.id === all[0]?.id,
                            run: () => move(r, -1),
                          },
                          {
                            label: '下移',
                            disabled: !!search || state !== 'all' || r.id === all.at(-1)?.id,
                            run: () => move(r, 1),
                          },
                          { label: '删除渠道', disabled: flag(r.enable), run: () => drop(r) },
                        ]}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {!q.error && (
          <Pager
            page={current}
            size={size}
            total={rows.length}
            onPage={setPage}
            onSize={(v) => {
              setSize(v)
              setPage(1)
            }}
          />
        )}
      </section>
      {editing && (
        <PaymentEditor
          id={editing.id}
          onClose={() => setEditing(null)}
          onSaved={accept}
          onRefresh={refresh}
        />
      )}
    </>
  )
}
