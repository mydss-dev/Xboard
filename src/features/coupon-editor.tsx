import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import { couponDetail, newCoupon, couponView, saveCoupon, couponEnabled } from '@/domain/coupon'
import { planPeriods } from '@/domain/plan'
import { canonical } from '@/domain/records'
import { fieldsToDraft, changedFields, type FieldSpec } from '@/domain/forms'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Loading, ErrorBox, Field } from '@/components/common'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
const basics: FieldSpec[] = [
    { key: 'name', label: '名称', required: true },
    {
      key: 'code',
      label: '优惠码',
      required: true,
      hint: '新券自动提供随机码，也可自定义；创建后固定。',
    },
    {
      key: 'type',
      label: '优惠类型',
      options: [
        ['1', '固定减免金额'],
        ['2', '按比例减免'],
      ],
    },
    { key: 'discount_input', label: '减免数值', kind: 'number', min: 0, required: true },
    { key: 'started_at', label: '开始时间', kind: 'datetime', required: true },
    { key: 'ended_at', label: '结束时间', kind: 'datetime', required: true },
  ],
  counts: FieldSpec[] = [
    {
      key: 'limit_use',
      label: '剩余总次数',
      kind: 'number',
      integer: true,
      min: 0,
      hint: '留空不限；0 为不可使用。使用优惠创建订单时会扣减，不是累计已用次数。',
    },
    {
      key: 'limit_use_with_user',
      label: '每用户次数上限',
      kind: 'number',
      integer: true,
      min: 0,
      hint: '留空不限；0 会阻止用户使用。后端按非待支付/非取消订单计数。',
    },
  ],
  allFields = [...basics, ...counts]
export function CouponEditor({
  id,
  onClose,
  onSaved,
  onRefresh,
}: {
  id: unknown | null
  onClose: () => void
  onSaved: (row: RecordData) => void
  onRefresh: () => Promise<unknown>
}) {
  const { api } = useSession(),
    [loaded, setLoaded] = useState<{ record: RecordData; plans: RecordData[] } | null>(null),
    [error, setError] = useState<unknown>(null),
    [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    setLoaded(null)
    setError(null)
    Promise.all([
      id == null ? Promise.resolve(newCoupon()) : couponDetail(api, id),
      api.list('plan/fetch'),
    ])
      .then(([record, plans]) => {
        if (active) setLoaded({ record, plans })
      })
      .catch((e) => {
        if (active) setError(e)
      })
    return () => {
      active = false
    }
  }, [api, id, revision])
  if (!loaded)
    return (
      <EditorDialog
        title="优惠券规则"
        description="读取完整规则与可选套餐。"
        dirty={false}
        busy={false}
        onClose={onClose}
      >
        {error ? <ErrorBox error={error} retry={() => setRevision((v) => v + 1)} /> : <Loading />}
      </EditorDialog>
    )
  return (
    <CouponForm
      key={revision}
      record={loaded.record}
      plans={loaded.plans}
      onClose={onClose}
      onSaved={onSaved}
      onRefresh={onRefresh}
    />
  )
}
function CouponForm({
  record,
  plans,
  onClose,
  onSaved,
  onRefresh,
}: {
  record: RecordData
  plans: RecordData[]
  onClose: () => void
  onSaved: (row: RecordData) => void
  onRefresh: () => Promise<unknown>
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [draft, setDraft] = useState(() => fieldsToDraft(couponView(record), allFields)),
    [planIds, setPlanIds] = useState<unknown[] | null>(() =>
      Array.isArray(record.limit_plan_ids) ? record.limit_plan_ids : null,
    ),
    [periods, setPeriods] = useState<unknown[] | null>(() =>
      Array.isArray(record.limit_period) ? record.limit_period : null,
    ),
    [loading, setLoading] = useState(false),
    active = couponEnabled(source),
    busy = loading || operation.busy,
    disabled = busy || active,
    dirty =
      canonical(draft) !== canonical(fieldsToDraft(couponView(source), allFields)) ||
      canonical(planIds) !== canonical(source.limit_plan_ids ?? null) ||
      canonical(periods) !== canonical(source.limit_period ?? null),
    type = Number(draft.type),
    amount = Number(draft.discount_input)
  function accept(row: RecordData) {
    setSource(row)
    setDraft(fieldsToDraft(couponView(row), allFields))
    setPlanIds(Array.isArray(row.limit_plan_ids) ? row.limit_plan_ids : null)
    setPeriods(Array.isArray(row.limit_period) ? row.limit_period : null)
    onSaved(row)
  }
  async function reload() {
    setLoading(true)
    try {
      if (source.id == null) {
        await onRefresh()
        onClose()
        return
      }
      accept(await couponDetail(api, source.id))
      operation.reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '重新加载失败')
    } finally {
      setLoading(false)
    }
  }
  function change(key: string, value: unknown) {
    if (key === 'type' && Number(value) !== type) {
      if (!window.confirm('切换类型会重置减免数值，请确认单位后重新填写。继续？')) return
      setDraft((d) => ({ ...d, type: value, discount_input: Number(value) === 1 ? 1 : 10 }))
    } else setDraft((d) => ({ ...d, [key]: value }))
    operation.clearVerified()
  }
  function save() {
    operation.run(
      () => {
        const delta = changedFields(couponView(source), draft, allFields)
        if (Object.hasOwn(delta, 'type')) delta.discount_input = draft.discount_input
        if (canonical(planIds) !== canonical(source.limit_plan_ids ?? null))
          delta.limit_plan_ids = planIds
        if (canonical(periods) !== canonical(source.limit_period ?? null))
          delta.limit_period = periods
        return saveCoupon(api, source, delta)
      },
      (r) => {
        accept(r)
        toast.success('优惠规则已保存，回读一致且保持禁用')
      },
    )
  }
  return (
    <EditorDialog
      title={source.id == null ? '新增优惠券' : '优惠券 · ' + source.name}
      description="单券默认禁用；保存核对规则后，在列表单独启用。"
      dirty={dirty || source.id == null}
      busy={busy}
      blocked={operation.reviewRequired || active}
      onClose={onClose}
      onReload={reload}
      onSave={active ? undefined : save}
    >
      {active && (
        <p className="mb-5 rounded-md border p-3 text-sm">
          当前优惠券已启用，仅查看规则。请先在列表禁用后再编辑。
        </p>
      )}
      <Tabs defaultValue="basic">
        <TabsList className="mb-5">
          <TabsTrigger value="basic">基本规则</TabsTrigger>
          <TabsTrigger value="limits">使用限制</TabsTrigger>
        </TabsList>
        <TabsContent value="basic">
          <div className="form-grid">
            {basics.map((f) => (
              <Field
                key={f.key}
                spec={{
                  ...f,
                  disabled: disabled || (f.key === 'code' && source.id != null),
                  ...(f.key === 'discount_input'
                    ? {
                        label: type === 1 ? '减免金额（元）' : '减免比例（%）',
                        step: type === 1 ? '0.01' : '1',
                        max: type === 2 ? 100 : undefined,
                        hint:
                          type === 1
                            ? '按元填写，提交为整数分。'
                            : '整数百分比；20 表示减免 20%，相当于八折。',
                      }
                    : {}),
                }}
                value={draft[f.key]}
                onChange={(v) => change(f.key, v)}
              />
            ))}
          </div>
          <p className="mt-5 rounded-md border p-3 text-sm text-muted-foreground">
            以 100 元订单为例：
            {Number.isFinite(amount) && amount >= 0
              ? `减免 ${Math.min(100, amount).toFixed(2)} 元，应付 ${(100 - Math.min(100, amount)).toFixed(2)} 元。`
              : '请填写有效数值。'}
            这只是本地示例，不创建或核销订单。时间使用浏览器本地时区（
            {Intl.DateTimeFormat().resolvedOptions().timeZone}）。
          </p>
        </TabsContent>
        <TabsContent value="limits">
          <div className="form-grid">
            {counts.map((f) => (
              <Field
                key={f.key}
                spec={{ ...f, disabled }}
                value={draft[f.key]}
                onChange={(v) => change(f.key, v)}
              />
            ))}
          </div>
          <fieldset className="mt-6 space-y-3" disabled={disabled}>
            <legend className="mb-3 font-medium">限定套餐</legend>
            <p className="text-xs text-muted-foreground">
              不勾选为不限；已失效的原套餐限制会保留，除非主动移除。
            </p>
            {[
              ...plans,
              ...(planIds ?? [])
                .filter((id) => !plans.some((p) => String(p.id) === String(id)))
                .map((id) => ({ id, name: '已失效套餐 #' + id })),
            ].map((p) => (
              <label key={String(p.id)} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  aria-label={'限定套餐 ' + p.name}
                  checked={(planIds ?? []).some((id) => String(id) === String(p.id))}
                  onChange={(e) => {
                    setPlanIds(
                      e.target.checked
                        ? [...(planIds ?? []), p.id]
                        : (planIds ?? []).filter((id) => String(id) !== String(p.id)),
                    )
                    operation.clearVerified()
                  }}
                />
                {String(p.name)} <span className="text-muted-foreground">#{String(p.id)}</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="mt-6 space-y-3" disabled={disabled}>
            <legend className="mb-3 font-medium">限定周期</legend>
            <p className="text-xs text-muted-foreground">
              不勾选为不限；周期使用后端返回的新格式键。
            </p>
            {[
              ...planPeriods,
              ...(periods ?? [])
                .filter((v) => !planPeriods.some(([key]) => key === v))
                .map((v) => [String(v), '未知周期 ' + v] as [string, string]),
            ].map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  aria-label={'限定周期 ' + label}
                  checked={(periods ?? []).includes(key)}
                  onChange={(e) => {
                    setPeriods(
                      e.target.checked
                        ? [...(periods ?? []), key]
                        : (periods ?? []).filter((v) => v !== key),
                    )
                    operation.clearVerified()
                  }}
                />
                {label}
              </label>
            ))}
          </fieldset>
        </TabsContent>
      </Tabs>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
