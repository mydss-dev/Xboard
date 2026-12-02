import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { isRecord, type RecordData } from '@/api/client'
import { type FieldSpec, parseDraft } from '@/domain/forms'
import {
  orderDetail,
  orderPeriods,
  orderStatuses,
  changeOrderState,
  updateCommission,
  assignOrder,
} from '@/domain/order'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Loading, ErrorBox, Field } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { date, money, text } from '@/domain/format'
const commissionLabels = ['待确认', '发放中', '已结算', '无效']
export function OrderDetail({
  id,
  onClose,
  onChanged,
}: {
  id: unknown
  onClose: () => void
  onChanged: () => void | Promise<unknown>
}) {
  const { api } = useSession()
  const q = useQuery({
    queryKey: ['order-detail', id],
    queryFn: () => orderDetail(api, id),
    staleTime: 0,
  })
  if (!q.data || q.isFetching || q.error)
    return (
      <EditorDialog
        title="订单详情"
        description={'ID ' + id}
        dirty={false}
        busy={false}
        onClose={onClose}
      >
        {q.error ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : <Loading />}
      </EditorDialog>
    )
  return <OrderContent key={String(id)} record={q.data} onClose={onClose} onChanged={onChanged} />
}
function OrderContent({
  record,
  onClose,
  onChanged,
}: {
  record: RecordData
  onClose: () => void
  onChanged: () => void | Promise<unknown>
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [commission, setCommission] = useState(String(record.commission_status ?? 0))
  async function accept(saved: RecordData) {
    setSource(saved)
    setCommission(String(saved.commission_status ?? 0))
    await onChanged()
  }
  async function reload() {
    try {
      await accept(await orderDetail(api, source.id))
      operation.reset()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '重新加载失败')
    }
  }
  const summary: [string, string][] = [
    ['订单号', text(source.trade_no)],
    ['用户', isRecord(source.user) ? text(source.user.email) : text(source.user_id)],
    ['套餐', isRecord(source.plan) ? text(source.plan.name) : text(source.plan_id)],
    ['周期', orderPeriods.find(([key]) => key === source.period)?.[1] ?? text(source.period)],
    ['订单金额（元）', money(source.total_amount, 'cent')],
    ['余额支付（元）', money(source.balance_amount, 'cent')],
    ['折扣（元）', money(source.discount_amount, 'cent')],
    ['创建时间', date(source.created_at)],
    ['支付时间', date(source.paid_at)],
    ['支付渠道', text(source.payment_id)],
    ['佣金（元）', money(source.commission_balance, 'cent')],
    [
      '佣金状态',
      commissionLabels[Number(source.commission_status)] ?? text(source.commission_status),
    ],
  ]
  return (
    <EditorDialog
      title="订单详情"
      description={'ID ' + source.id + ' · 所有金额按后端分值换算。'}
      dirty={false}
      busy={operation.busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      onReload={reload}
    >
      <Badge variant="secondary">{orderStatuses[Number(source.status)] ?? '未知状态'}</Badge>
      <dl className="detail-grid mt-5">
        {summary.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {Number(source.status) === 1 && (
        <p className="mt-4 text-sm text-muted-foreground">
          支付已确认，套餐仍在开通处理中。可重新加载检查最终状态。
        </p>
      )}
      <OperationFeedback operation={operation} />
      <div className="mt-6 flex flex-wrap gap-2 border-t pt-5">
        {Number(source.status) === 0 && (
          <>
            <Button
              type="button"
              disabled={operation.busy || operation.reviewRequired}
              onClick={() => {
                if (
                  window.confirm(
                    '确认实际收款后，将此订单人工标记为已支付？该操作会触发套餐开通和可能的佣金。',
                  )
                )
                  operation.run(() => changeOrderState(api, source, 'paid'), accept)
              }}
            >
              人工确认已支付
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={operation.busy || operation.reviewRequired}
              onClick={() => {
                if (window.confirm('确定取消此待支付订单？'))
                  operation.run(() => changeOrderState(api, source, 'cancel'), accept)
              }}
            >
              取消订单
            </Button>
          </>
        )}
      </div>
      {Number(source.commission_balance) > 0 && (
        <section className="mt-5 rounded-lg border p-4">
          <h3 className="mb-3 font-medium">佣金处理</h3>
          <div className="flex flex-wrap items-end gap-3">
            <Field
              spec={{
                key: 'commission_status',
                label: '佣金状态',
                options: [
                  ['0', '待确认'],
                  ['1', '确认发放'],
                  ['3', '无效'],
                ],
                disabled: Number(source.commission_status) === 2,
              }}
              value={commission}
              onChange={(value) => setCommission(String(value))}
            />
            <Button
              type="button"
              variant="outline"
              disabled={
                operation.busy ||
                operation.reviewRequired ||
                Number(source.commission_status) === 2 ||
                Number(commission) === Number(source.commission_status)
              }
              onClick={() => {
                if (window.confirm('确认修改佣金状态？选择确认发放后，后端任务可能自动结算。'))
                  operation.run(() => updateCommission(api, source, Number(commission)), accept)
              }}
            >
              更新并核对
            </Button>
          </div>
          {Number(source.commission_status) === 2 && (
            <p className="mt-3 text-sm text-muted-foreground">该佣金已经结算，不能重复发放。</p>
          )}
        </section>
      )}
    </EditorDialog>
  )
}
export function OrderCreateDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: () => void | Promise<unknown>
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [draft, setDraft] = useState<RecordData>({
      email: '',
      plan_id: null,
      period: 'month_price',
      amount: null,
    })
  const plans = useQuery({
    queryKey: ['resource', 'plans'],
    queryFn: ({ signal }) => api.list('plan/fetch', signal),
  })
  const specs: FieldSpec[] = [
    { key: 'email', label: '用户邮箱', kind: 'email', required: true },
    {
      key: 'plan_id',
      label: '套餐',
      kind: 'number',
      required: true,
      options: [
        ['', '请选择'],
        ...(plans.data ?? []).map((p) => [String(p.id), String(p.name)] as [string, string]),
      ],
    },
    { key: 'period', label: '订阅周期', required: true, options: orderPeriods },
    {
      key: 'amount',
      label: '订单金额（元）',
      kind: 'number',
      required: true,
      min: 0,
      step: '0.01',
    },
  ]
  return (
    <EditorDialog
      title="创建订单"
      description="为已有用户生成待支付订单，不会自动确认收款。"
      dirty={Object.values(draft).some(Boolean)}
      busy={operation.busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      onReload={
        operation.reviewRequired
          ? async () => {
              await onCreated()
              onClose()
            }
          : undefined
      }
      onSave={() =>
        operation.run(
          () => assignOrder(api, parseDraft(draft, specs)),
          async () => {
            await onCreated()
            onClose()
            toast.success('待支付订单已创建并核对')
          },
        )
      }
      saveLabel="生成待支付订单"
    >
      <div className="form-grid">
        {specs.map((spec) => (
          <Field
            key={spec.key}
            spec={spec}
            value={draft[spec.key]}
            onChange={(value) => {
              const next = { ...draft, [spec.key]: value }
              if (['plan_id', 'period'].includes(spec.key)) {
                const plan = plans.data?.find((p) => Number(p.id) === Number(next.plan_id)),
                  modern = {
                    month_price: 'monthly',
                    quarter_price: 'quarterly',
                    half_year_price: 'half_yearly',
                    year_price: 'yearly',
                    two_year_price: 'two_yearly',
                    three_year_price: 'three_yearly',
                    onetime_price: 'onetime',
                    reset_price: 'reset_traffic',
                  }[String(next.period)]
                if (plan && isRecord(plan.prices) && modern && plan.prices[modern] != null)
                  next.amount = Number(plan.prices[modern]) / 100
              }
              setDraft(next)
            }}
          />
        ))}
      </div>
      {plans.error && <ErrorBox error={plans.error} />}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
