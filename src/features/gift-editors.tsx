import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import {
  giftTemplate,
  giftCode,
  newGiftTemplate,
  giftFlag,
  giftObject,
  saveGiftTemplate,
  saveGiftCode,
  generateGiftCodes,
  type GenerateGift,
} from '@/domain/gift'
import { fieldsToDraft, changedFields, type FieldSpec } from '@/domain/forms'
import { canonical } from '@/domain/records'
import { toCents } from '@/domain/user'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Field, Loading, ErrorBox } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
const basic: FieldSpec[] = [
    { key: 'name', label: '模板名称', required: true },
    { key: 'description', label: '描述', kind: 'textarea' },
    {
      key: 'type',
      label: '类型',
      options: [
        ['1', '通用礼品卡'],
        ['2', '套餐礼品卡'],
        ['3', '盲盒礼品卡'],
      ],
    },
    { key: 'sort', label: '排序值', kind: 'number', min: 0, integer: true },
    { key: 'icon', label: '图标标识' },
    { key: 'background_image', label: '背景图片地址' },
    { key: 'theme_color', label: '主题色', hint: '#RRGGBB，例如 #6b7280' },
  ],
  configs: FieldSpec[] = [
    {
      key: 'rewards',
      label: '完整奖励（JSON）',
      kind: 'json',
      jsonShape: 'object',
      required: true,
      hint: 'balance=整数分，transfer_enable=字节，expire_days=天；套餐使用 plan_id/plan_validity_days，盲盒使用 random_rewards/weight。',
    },
    {
      key: 'conditions',
      label: '使用条件（JSON）',
      kind: 'json',
      jsonShape: 'object',
      hint: '例如 new_user_only、new_user_max_days、paid_user_only、allowed_plans、require_invite。留空对象或 null 按原类型保留。',
    },
    {
      key: 'limits',
      label: '使用限制（JSON）',
      kind: 'json',
      jsonShape: 'object',
      hint: 'max_use_per_user=每用户次数（0禁止），cooldown_hours=间隔小时；null或不设置为不限制。',
    },
    {
      key: 'special_config',
      label: '特殊配置（JSON）',
      kind: 'json',
      jsonShape: 'object',
      hint: '完整保留未知字段。节日配置可影响数字奖励，正式启用前单独验证实际发放。',
    },
  ],
  all = [...basic, ...configs]
export function GiftTemplateEditor({
  id,
  onClose,
  onSaved,
}: {
  id: unknown | null
  onClose: () => void
  onSaved: () => void
}) {
  const { api } = useSession(),
    [record, setRecord] = useState<RecordData | null>(null),
    [error, setError] = useState<unknown>(null),
    [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    setRecord(null)
    setError(null)
    ;(id == null ? Promise.resolve(newGiftTemplate()) : giftTemplate(api, id))
      .then((r) => {
        if (active) setRecord(r)
      })
      .catch((e) => {
        if (active) setError(e)
      })
    return () => {
      active = false
    }
  }, [api, id, revision])
  if (!record)
    return (
      <EditorDialog
        title="礼品卡模板"
        description="读取完整模板。"
        dirty={false}
        busy={false}
        onClose={onClose}
      >
        {error ? <ErrorBox error={error} retry={() => setRevision((v) => v + 1)} /> : <Loading />}
      </EditorDialog>
    )
  return <TemplateForm key={revision} record={record} onClose={onClose} onSaved={onSaved} />
}
function TemplateForm({
  record,
  onClose,
  onSaved,
}: {
  record: RecordData
  onClose: () => void
  onSaved: () => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [draft, setDraft] = useState(() => fieldsToDraft(record, all)),
    [loading, setLoading] = useState(false),
    busy = loading || operation.busy,
    active = giftFlag(source.status),
    dirty = canonical(draft) !== canonical(fieldsToDraft(source, all))
  function accept(r: RecordData) {
    setSource(r)
    setDraft(fieldsToDraft(r, all))
    onSaved()
  }
  async function reload() {
    setLoading(true)
    try {
      if (source.id == null) {
        onClose()
        return
      }
      accept(await giftTemplate(api, source.id))
      operation.reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '重新加载失败')
    } finally {
      setLoading(false)
    }
  }
  function change(key: string, v: unknown) {
    setDraft((d) => ({ ...d, [key]: v }))
    operation.clearVerified()
  }
  function balance(v: unknown) {
    try {
      const rewards = giftObject(JSON.parse(String(draft.rewards)), '奖励')
      change(
        'rewards',
        JSON.stringify({ ...rewards, balance: v == null ? 0 : toCents(v) }, null, 2),
      )
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '先修复奖励JSON')
    }
  }
  let balanceYuan: unknown = null
  try {
    const r = JSON.parse(String(draft.rewards))
    balanceYuan = r?.balance == null ? null : Number(r.balance) / 100
  } catch {
    /* JSON 错误在保存前显示。 */
  }
  return (
    <EditorDialog
      title={source.id == null ? '新增礼品卡模板' : '模板 · ' + source.name}
      description="新模板默认禁用；未展示的高级字段与空值随完整配置保留。"
      dirty={dirty || source.id == null}
      busy={busy}
      blocked={operation.reviewRequired || active}
      onClose={onClose}
      onReload={reload}
      onSave={
        active
          ? undefined
          : () =>
              operation.run(
                () => saveGiftTemplate(api, source, changedFields(source, draft, all)),
                (r) => {
                  accept(r)
                  toast.success('模板已保存，完整配置回读一致')
                },
              )
      }
    >
      {active && (
        <p className="mb-5 rounded-md border p-3 text-sm">
          模板已启用，仅查看。请先禁用后修改，已有兑换码会受模板规则影响。
        </p>
      )}
      <Tabs defaultValue="basic">
        <TabsList className="mb-5">
          <TabsTrigger value="basic">模板信息</TabsTrigger>
          <TabsTrigger value="config">奖励与限制</TabsTrigger>
        </TabsList>
        <TabsContent value="basic">
          <div className="form-grid">
            {basic.map((f) => (
              <Field
                key={f.key}
                spec={{ ...f, disabled: busy || active || (f.key === 'type' && source.id != null) }}
                value={draft[f.key]}
                onChange={(v) => change(f.key, v)}
              />
            ))}
          </div>
        </TabsContent>
        <TabsContent value="config">
          <div className="space-y-6">
            {Number(draft.type) === 1 && (
              <Field
                spec={{
                  key: 'balance_yuan',
                  label: '余额奖励（元）',
                  kind: 'number',
                  min: 0,
                  step: '0.01',
                  disabled: busy || active,
                  hint: '此快捷项只修改 rewards.balance，其他奖励字段保留。',
                }}
                value={balanceYuan}
                onChange={balance}
              />
            )}
            {configs.map((f) => (
              <Field
                key={f.key}
                spec={{ ...f, disabled: busy || active }}
                value={draft[f.key]}
                onChange={(v) => change(f.key, v)}
              />
            ))}
          </div>
        </TabsContent>
      </Tabs>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
const codeFields: FieldSpec[] = [
  {
    key: 'expires_at',
    label: '兑换码到期时间',
    kind: 'datetime',
    hint: '留空为长期；按浏览器本地时区保存。',
  },
  {
    key: 'max_usage',
    label: '最大使用次数',
    kind: 'number',
    required: true,
    integer: true,
    min: 1,
    max: 1000,
  },
]
export function GiftCodeEditor({
  row,
  onClose,
  onSaved,
}: {
  row: RecordData
  onClose: () => void
  onSaved: () => void
}) {
  const { api } = useSession(),
    [record, setRecord] = useState<RecordData | null>(null),
    [error, setError] = useState<unknown>(null),
    [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    setRecord(null)
    setError(null)
    giftCode(api, row)
      .then((r) => {
        if (active) setRecord(r)
      })
      .catch((e) => {
        if (active) setError(e)
      })
    return () => {
      active = false
    }
  }, [api, row, revision])
  if (!record)
    return (
      <EditorDialog
        title="兑换码详情"
        description="按批次读取并核对身份。"
        dirty={false}
        busy={false}
        onClose={onClose}
      >
        {error ? <ErrorBox error={error} retry={() => setRevision((v) => v + 1)} /> : <Loading />}
      </EditorDialog>
    )
  return <CodeForm key={revision} record={record} onClose={onClose} onSaved={onSaved} />
}
function CodeForm({
  record,
  onClose,
  onSaved,
}: {
  record: RecordData
  onClose: () => void
  onSaved: () => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [draft, setDraft] = useState(() => fieldsToDraft(record, codeFields)),
    [reveal, setReveal] = useState(false),
    [loading, setLoading] = useState(false),
    busy = loading || operation.busy,
    canEdit =
      source.status === 3 &&
      Number(source.usage_count) === 0 &&
      source.user_id == null &&
      source.used_at == null,
    dirty = canonical(draft) !== canonical(fieldsToDraft(source, codeFields))
  function accept(r: RecordData) {
    setSource(r)
    setDraft(fieldsToDraft(r, codeFields))
    setReveal(false)
    onSaved()
  }
  async function reload() {
    setLoading(true)
    try {
      accept(await giftCode(api, source))
      operation.reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '读取失败')
    } finally {
      setLoading(false)
    }
  }
  return (
    <EditorDialog
      title={'兑换码 #' + source.id}
      description="完整码仅在此窗口显式显示，不进入列表缓存。"
      dirty={dirty}
      busy={busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      onReload={reload}
      onSave={
        canEdit
          ? () =>
              operation.run(
                () => saveGiftCode(api, source, changedFields(source, draft, codeFields)),
                (r) => {
                  accept(r)
                  toast.success('兑换码规则已保存并回读')
                },
              )
          : undefined
      }
    >
      <div className="mb-5 rounded-md border p-4">
        <Button type="button" size="sm" variant="outline" onClick={() => setReveal(!reveal)}>
          {reveal ? '隐藏完整码' : '显示完整码'}
        </Button>
        <p className="mt-3 break-all font-mono text-sm" aria-label="当前兑换码">
          {reveal ? String(source.code) : '••••' + String(source.code).slice(-4)}
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          批次 {String(source.batch_id)} · 已使用 {String(source.usage_count)} 次
        </p>
      </div>
      {!canEdit && (
        <p className="mb-5 text-sm text-muted-foreground">
          仅可修改未使用且禁用的码；已使用、已过期或正在启用时先核对状态。
        </p>
      )}
      <div className="form-grid">
        {codeFields.map((f) => (
          <Field
            key={f.key}
            spec={{ ...f, disabled: busy || !canEdit }}
            value={draft[f.key]}
            onChange={(v) => {
              setDraft({ ...draft, [f.key]: v })
              operation.clearVerified()
            }}
          />
        ))}
      </div>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
export function GiftGenerateDialog({
  template,
  onClose,
  onGenerated,
}: {
  template: RecordData
  onClose: () => void
  onGenerated: (batch: string) => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [draft, setDraft] = useState<RecordData>({
      count: 1,
      prefix: 'GC',
      expires_hours: 24,
      max_usage: 1,
    }),
    [batch, setBatch] = useState(''),
    fields: FieldSpec[] = [
      {
        key: 'count',
        label: '生成数量',
        kind: 'number',
        required: true,
        integer: true,
        min: 1,
        max: 10000,
      },
      { key: 'prefix', label: '兑换码前缀', hint: '0–10 位大写字母和数字。' },
      {
        key: 'expires_hours',
        label: '有效小时数',
        kind: 'number',
        integer: true,
        min: 1,
        hint: '留空长期；生成后开始计时。',
      },
      {
        key: 'max_usage',
        label: '每码最大使用次数',
        kind: 'number',
        integer: true,
        required: true,
        min: 1,
        max: 1000,
      },
    ]
  return (
    <EditorDialog
      title={'生成兑换码 · ' + template.name}
      description="新码立即处于未使用状态，可按启用模板的规则兑换。"
      dirty={!batch}
      busy={operation.busy}
      blocked={operation.reviewRequired || !!batch}
      onClose={onClose}
      onSave={
        batch
          ? undefined
          : () => {
              if (
                window.confirm(
                  '确认按此模板生成 ' +
                    draft.count +
                    ' 个兑换码？结果未知时请查询最新批次，勿重复生成。',
                )
              )
                operation.run(
                  () => generateGiftCodes(api, template, draft as unknown as GenerateGift),
                  (rows) => {
                    const b = String(rows[0].batch_id)
                    setBatch(b)
                    onGenerated(b)
                    toast.success('批次已生成，数量和规则回读一致')
                  },
                )
            }
      }
      saveLabel="生成并核对"
    >
      <div className="form-grid">
        {fields.map((f) => (
          <Field
            key={f.key}
            spec={{ ...f, disabled: operation.busy || !!batch }}
            value={draft[f.key]}
            onChange={(v) => setDraft({ ...draft, [f.key]: v })}
          />
        ))}
      </div>
      {batch && (
        <p role="status" className="mt-5 break-all rounded-md border p-3 text-sm">
          已生成批次 {batch}。请在兑换码页筛选该批次后查看或导出。
        </p>
      )}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
