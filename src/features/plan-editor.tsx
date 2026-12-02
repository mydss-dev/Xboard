import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import { type FieldSpec, fieldsToDraft, parseDraft } from '@/domain/forms'
import { canonical } from '@/domain/records'
import {
  planList,
  planPeriods,
  resetMethods,
  priceDraft,
  changedPrices,
  savePlan,
  previewPlanSync,
  syncPlanUsers,
  type SyncPreview,
  syncExpected,
} from '@/domain/plan'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Field, ErrorBox } from '@/components/common'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { traffic, text } from '@/domain/format'
const basic: FieldSpec[] = [
  { key: 'name', label: '套餐名称', required: true },
  { key: 'group_id', label: '权限组', kind: 'number', integer: true },
  {
    key: 'transfer_enable',
    label: '流量配额（GiB）',
    kind: 'number',
    integer: true,
    min: 1,
    required: true,
  },
  { key: 'speed_limit', label: '限速（Mbps）', kind: 'number', integer: true, min: 0 },
  { key: 'device_limit', label: '设备数量限制', kind: 'number', integer: true, min: 0 },
  {
    key: 'capacity_limit',
    label: '购买人数限制',
    kind: 'number',
    integer: true,
    min: 0,
    hint: '留空不限人数；0 会阻止新购，不会移除已有用户。',
  },
  {
    key: 'reset_traffic_method',
    label: '流量重置方式',
    kind: 'number',
    integer: true,
    options: resetMethods,
  },
]
const content: FieldSpec[] = [
  {
    key: 'content',
    label: '套餐说明（HTML）',
    kind: 'textarea',
    hint: '保留原始 HTML；此处不执行预览脚本。',
  },
  { key: 'tags', label: '标签', kind: 'json', jsonShape: 'array' },
]
const all = [...basic, ...content]
export function PlanEditor({
  record,
  onClose,
  onSaved,
  onReloadList,
}: {
  record: RecordData
  onClose: () => void
  onSaved: (p: RecordData) => void
  onReloadList: () => Promise<unknown>
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [draft, setDraft] = useState(() => fieldsToDraft(record, all)),
    [prices, setPrices] = useState(() => priceDraft(record))
  const groups = useQuery({
    queryKey: ['resource', 'groups'],
    queryFn: ({ signal }) => api.list('server/group/fetch', signal),
  })
  const creating = source.id == null,
    dirty =
      creating ||
      canonical(draft) !== canonical(fieldsToDraft(source, all)) ||
      canonical(prices) !== canonical(priceDraft(source))
  function accept(saved: RecordData) {
    setSource(saved)
    setDraft(fieldsToDraft(saved, all))
    setPrices(priceDraft(saved))
    onSaved(saved)
  }
  const render = (fields: FieldSpec[]) => (
    <div className="form-grid">
      {fields.map((field) => {
        const spec = { ...field }
        if (field.key === 'group_id')
          spec.options = [
            ['', '不指定权限组'],
            ...(groups.data ?? []).map((g) => [String(g.id), String(g.name)] as [string, string]),
          ]
        return (
          <Field
            key={spec.key}
            spec={spec}
            value={draft[spec.key]}
            onChange={(value) => {
              setDraft({ ...draft, [spec.key]: value })
              operation.clearVerified()
            }}
          />
        )
      })}
    </div>
  )
  return (
    <EditorDialog
      title={creating ? '新增套餐' : '编辑套餐 · ' + source.name}
      description={
        creating
          ? '创建后核对隐藏、停售状态；续费开关遵循后端默认。'
          : '只更新套餐本身，已有用户额度及权限不会自动改变。'
      }
      dirty={dirty}
      busy={operation.busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      onSave={() =>
        operation.run(
          () =>
            savePlan(api, source, {
              ...parseDraft(draft, all),
              prices: changedPrices(source, prices),
            }),
          (saved) => {
            accept(saved)
            toast.success('套餐已保存，回读一致')
          },
        )
      }
      onReload={async () => {
        try {
          if (creating) {
            await onReloadList()
            onClose()
            return
          }
          const saved = (await planList(api)).find((p) => p.id === source.id)
          if (!saved) throw Error('套餐已不存在')
          accept(saved)
          operation.reset()
        } catch (e) {
          toast.error(e instanceof Error ? e.message : '加载失败')
        }
      }}
      saveLabel={creating ? '创建并核对' : '保存并核对'}
    >
      <Tabs defaultValue="basic">
        <TabsList className="mb-5">
          <TabsTrigger value="basic">基本与额度</TabsTrigger>
          <TabsTrigger value="prices">周期价格</TabsTrigger>
          <TabsTrigger value="content">说明与标签</TabsTrigger>
        </TabsList>
        <TabsContent value="basic">
          {groups.error && <ErrorBox error={groups.error} />} {render(basic)}
        </TabsContent>
        <TabsContent value="prices">
          <p className="mb-5 text-sm text-muted-foreground">
            金额单位为元。留空停用该周期，启用时须大于 0；未修改的原始零值或空值继续保留。
          </p>
          <div className="form-grid">
            {planPeriods.map(([key, label]) => (
              <Field
                key={key}
                spec={{ key, label: label + '（元）', kind: 'text' }}
                value={prices[key]}
                onChange={(value) => {
                  setPrices({ ...prices, [key]: value })
                  operation.clearVerified()
                }}
              />
            ))}
          </div>
        </TabsContent>
        <TabsContent value="content">{render(content)}</TabsContent>
      </Tabs>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
export function PlanSyncDialog({
  record,
  onClose,
  onSaved,
}: {
  record: RecordData
  onClose: () => void
  onSaved: (p: RecordData) => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [preview, setPreview] = useState<SyncPreview | null>(null),
    [confirmation, setConfirmation] = useState('')
  const [loading, setLoading] = useState(false),
    [error, setError] = useState<unknown>(null)
  async function load() {
    setLoading(true)
    setError(null)
    setPreview(null)
    setConfirmation('')
    try {
      const fresh = (await planList(api)).find((p) => p.id === record.id)
      if (!fresh) throw Error('套餐已不存在')
      setPreview(await previewPlanSync(api, fresh))
      operation.reset()
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }
  const expected = preview ? syncExpected(preview.plan) : null
  return (
    <EditorDialog
      title={'同步套餐到用户 · ' + record.name}
      description="覆盖该套餐下所有用户，包括过期和封禁用户。仅同步权限组、总流量额度、限速和设备限制；不重置已用流量，不延长到期时间。"
      dirty={!!confirmation}
      busy={loading || operation.busy}
      onClose={onClose}
      onReload={load}
    >
      <Button type="button" variant="outline" onClick={load} disabled={loading || operation.busy}>
        {loading ? '读取范围中…' : '预览影响范围'}
      </Button>
      {error != null && <ErrorBox error={error} />}{' '}
      {preview && expected && (
        <div className="mt-5 space-y-5">
          <p className="rounded-md border p-4 text-sm">
            将覆盖全部 <strong>{preview.users.length}</strong> 个用户。新权限组 #
            {text(expected.group_id)}，额度 {traffic(expected.transfer_enable)}，限速{' '}
            {text(expected.speed_limit)} Mbps，设备数 {text(expected.device_limit)}。
          </p>
          <p className="text-xs text-muted-foreground break-words">
            用户 ID：
            {preview.users
              .slice(0, 50)
              .map((u) => u.id)
              .join('、') || '无'}
            {preview.users.length > 50 ? ' 等（已完整读取，页面仅展示前 50 个 ID）' : ''}
          </p>
          <Field
            spec={{ key: 'confirmation', label: '输入完整套餐名称确认同步' }}
            value={confirmation}
            onChange={(value) => setConfirmation(String(value))}
          />
          <Button
            type="button"
            variant="destructive"
            disabled={
              !preview.users.length ||
              confirmation !== preview.plan.name ||
              loading ||
              operation.busy ||
              operation.reviewRequired
            }
            onClick={() => {
              if (
                window.confirm(
                  `确认覆盖「${preview.plan.name}」下全部 ${preview.users.length} 个用户的权限组、额度、限速和设备限制？`,
                )
              )
                operation.run(
                  () => syncPlanUsers(api, preview),
                  (saved) => {
                    onSaved(saved.plan!)
                    setConfirmation('')
                    setPreview(null)
                    toast.success('同步已完成，全部用户回读一致')
                  },
                )
            }}
          >
            同步并逐项核对
          </Button>
        </div>
      )}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
