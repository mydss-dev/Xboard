import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import {
  paymentDetail,
  paymentMethods,
  paymentForm,
  savePayment,
  paymentSummary,
  flag,
} from '@/domain/payment'
import {
  configObject,
  schemaValues,
  dynamicDraft,
  dynamicChanges,
  dynamicSpecs,
} from '@/domain/dynamic'
import { fieldsToDraft, parseDraft, type FieldSpec } from '@/domain/forms'
import { canonical } from '@/domain/records'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { ErrorBox, Loading, Field } from '@/components/common'
import { DynamicFields } from '@/components/dynamic-fields'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
const basic: FieldSpec[] = [
  { key: 'name', label: '显示名称', required: true },
  { key: 'icon', label: '图标地址' },
  {
    key: 'notify_domain',
    label: '自定义通知域名',
    hint: '可留空；填写完整 HTTP/HTTPS 域名，不带路径。',
  },
  { key: 'fixed_yuan', label: '固定手续费（元）', kind: 'number', min: 0, step: '0.01' },
  {
    key: 'handling_fee_percent',
    label: '手续费比例（%）',
    kind: 'number',
    min: 0,
    max: 100,
    step: '0.01',
  },
]
const view = (row: RecordData) => ({
  ...row,
  fixed_yuan: row.handling_fee_fixed == null ? null : Number(row.handling_fee_fixed) / 100,
})
interface Loaded {
  record: RecordData
  schema: RecordData
  methods: string[]
  schemaError: unknown
}
export function PaymentEditor({
  id,
  onClose,
  onSaved,
  onRefresh,
}: {
  id: unknown | null
  onClose: () => void
  onSaved: (r: RecordData) => void
  onRefresh: () => Promise<unknown>
}) {
  const { api } = useSession(),
    [loaded, setLoaded] = useState<Loaded | null>(null),
    [error, setError] = useState<unknown>(null),
    [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    setLoaded(null)
    setError(null)
    ;(async () => {
      try {
        const record =
            id == null
              ? {
                  name: '',
                  payment: '',
                  config: {},
                  icon: null,
                  notify_domain: null,
                  handling_fee_fixed: 0,
                  handling_fee_percent: 0,
                }
              : await paymentDetail(api, id),
          methods = await paymentMethods(api)
        let schema = {},
          schemaError: unknown = null
        if (record.payment) {
          try {
            schema = await paymentForm(api, String(record.payment), record.id)
          } catch (e) {
            schemaError = e
          }
        }
        if (active) setLoaded({ record, schema, methods, schemaError })
      } catch (e) {
        if (active) setError(e)
      }
    })()
    return () => {
      active = false
    }
  }, [api, id, revision])
  if (!loaded)
    return (
      <EditorDialog
        title={id == null ? '新增支付渠道' : '编辑支付渠道'}
        description="加载网关定义和当前配置。"
        dirty={false}
        busy={false}
        onClose={onClose}
      >
        {error ? <ErrorBox error={error} retry={() => setRevision((v) => v + 1)} /> : <Loading />}
      </EditorDialog>
    )
  return (
    <PaymentForm
      key={revision}
      loaded={loaded}
      onClose={onClose}
      onSaved={onSaved}
      onRefresh={onRefresh}
    />
  )
}
function PaymentForm({
  loaded,
  onClose,
  onSaved,
  onRefresh,
}: {
  loaded: Loaded
  onClose: () => void
  onSaved: (r: RecordData) => void
  onRefresh: () => Promise<unknown>
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(loaded.record),
    [schema, setSchema] = useState(loaded.schema),
    [schemaError, setSchemaError] = useState<unknown>(loaded.schemaError),
    [draft, setDraft] = useState(() => fieldsToDraft(view(loaded.record), basic)),
    [method, setMethod] = useState(String(loaded.record.payment ?? '')),
    [configBase, setConfigBase] = useState(() => configObject(loaded.record.config)),
    [configDraft, setConfigDraft] = useState(() =>
      dynamicDraft(loaded.schema, configObject(loaded.record.config)),
    ),
    [editingSecrets, setEditingSecrets] = useState(false),
    [advanced, setAdvanced] = useState(false),
    [raw, setRaw] = useState(''),
    [loading, setLoading] = useState(false)
  const creating = source.id == null,
    busy = operation.busy || loading,
    dirty =
      creating ||
      canonical(draft) !== canonical(fieldsToDraft(view(source), basic)) ||
      canonical(configBase) !== canonical(configObject(source.config)) ||
      canonical(configDraft) !== canonical(dynamicDraft(schema, configBase)) ||
      (advanced && raw !== JSON.stringify(configBase, null, 2))
  function finalConfig() {
    return advanced
      ? configObject(JSON.parse(raw))
      : { ...configBase, ...dynamicChanges(schema, configBase, configDraft) }
  }
  async function changeMethod(next: string) {
    if (next === method) return
    if ((method || advanced) && !window.confirm('切换网关会替换当前网关配置，继续？')) return
    setLoading(true)
    setSchemaError(null)
    try {
      const form = await paymentForm(api, next),
        values = schemaValues(form)
      setMethod(next)
      setSchema(form)
      setConfigBase(values)
      setConfigDraft(dynamicDraft(form, values))
      setAdvanced(false)
      setEditingSecrets(false)
      operation.clearVerified()
    } catch (e) {
      setSchemaError(e)
    } finally {
      setLoading(false)
    }
  }
  function accept(saved: RecordData, form = schema) {
    setSource(saved)
    setDraft(fieldsToDraft(view(saved), basic))
    setMethod(String(saved.payment))
    setConfigBase(configObject(saved.config))
    setConfigDraft(dynamicDraft(form, configObject(saved.config)))
    setAdvanced(false)
    setEditingSecrets(false)
    onSaved(paymentSummary(saved))
  }
  async function reload() {
    setLoading(true)
    try {
      if (creating) {
        await onRefresh()
        onClose()
        return
      }
      const saved = await paymentDetail(api, source.id)
      let form = {}
      try {
        form = await paymentForm(api, String(saved.payment), saved.id)
        setSchemaError(null)
      } catch (e) {
        setSchemaError(e)
      }
      setSchema(form)
      accept(saved, form)
      operation.reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '重新读取失败')
    } finally {
      setLoading(false)
    }
  }
  function save() {
    if (
      !creating &&
      flag(source.enable) &&
      !window.confirm('此渠道正在启用，保存网关配置可能影响收款。确认继续？')
    )
      return
    operation.run(
      () =>
        savePayment(
          api,
          { ...source, payment: creating ? method : source.payment },
          { ...parseDraft(draft, basic), payment: method },
          finalConfig(),
        ),
      (saved) => {
        accept(saved)
        toast.success('支付渠道已保存，完整配置回读一致')
      },
    )
  }
  function changeAdvanced() {
    try {
      if (!advanced) {
        setRaw(JSON.stringify(finalConfig(), null, 2))
        setAdvanced(true)
      } else {
        const values = configObject(JSON.parse(raw))
        setConfigBase(values)
        setConfigDraft(dynamicDraft(schema, values))
        setAdvanced(false)
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '配置格式错误')
    }
  }
  const hasSecrets = dynamicSpecs(schema).some((f) => f.sensitive)
  return (
    <EditorDialog
      title={creating ? '新增支付渠道' : '编辑支付渠道 · ' + source.name}
      description={
        creating
          ? '新渠道默认禁用。保存仅核对配置，不验证真实收款或回调。'
          : '保留未修改的密钥、空值及额外配置；网关类型固定。'
      }
      dirty={dirty}
      busy={busy}
      blocked={operation.reviewRequired || (creating && (!method || !!schemaError))}
      onClose={onClose}
      onSave={save}
      onReload={reload}
      saveLabel={creating ? '创建并核对' : '保存并核对'}
    >
      <Tabs defaultValue="basic">
        <TabsList className="mb-5">
          <TabsTrigger value="basic">渠道信息</TabsTrigger>
          <TabsTrigger value="config">网关配置</TabsTrigger>
          <TabsTrigger value="notify">通知地址</TabsTrigger>
        </TabsList>
        <TabsContent value="basic">
          <div className="form-grid">
            <Field
              spec={{
                key: 'payment',
                label: '支付网关',
                required: true,
                disabled: !creating || busy,
                options: [
                  ['', '请选择网关'],
                  ...loaded.methods.map((m) => [m, m] as [string, string]),
                ],
              }}
              value={method}
              onChange={(v) => changeMethod(String(v))}
            />
            {basic.map((f) => (
              <Field
                key={f.key}
                spec={f}
                value={draft[f.key]}
                onChange={(v) => {
                  setDraft({ ...draft, [f.key]: v })
                  operation.clearVerified()
                }}
              />
            ))}
          </div>
        </TabsContent>
        <TabsContent value="config">
          {schemaError != null && <ErrorBox error={schemaError} />}{' '}
          {!method ? (
            <p className="text-sm text-muted-foreground">请先在渠道信息中选择网关。</p>
          ) : (
            <>
              <div className="mb-5 flex flex-wrap gap-2">
                {hasSecrets && !advanced && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => setEditingSecrets(!editingSecrets)}
                  >
                    {editingSecrets ? '收起敏感字段' : '编辑敏感字段（含密钥）'}
                  </Button>
                )}
                <Button type="button" variant="outline" disabled={busy} onClick={changeAdvanced}>
                  {advanced ? '返回动态表单' : '编辑完整配置 JSON（含密钥）'}
                </Button>
              </div>
              {advanced ? (
                <Field
                  spec={{
                    key: 'rawConfig',
                    label: '完整网关配置',
                    kind: 'json',
                    jsonShape: 'object',
                    hint: '包含密钥。额外字段、0、false 和 null 会按原类型保留。',
                  }}
                  value={raw}
                  onChange={(v) => {
                    setRaw(String(v))
                    operation.clearVerified()
                  }}
                />
              ) : (
                <>
                  <DynamicFields
                    schema={schema}
                    draft={configDraft}
                    editSecrets={editingSecrets}
                    onChange={(key, value) => {
                      setConfigDraft({ ...configDraft, [key]: value })
                      operation.clearVerified()
                    }}
                  />
                  {!Object.keys(schema).length && (
                    <p className="text-sm text-muted-foreground">
                      网关未返回动态字段；已有完整配置仍保留，可通过 JSON 编辑。
                    </p>
                  )}
                </>
              )}
            </>
          )}
        </TabsContent>
        <TabsContent value="notify">
          <p className="mb-3 text-sm text-muted-foreground">
            保存后的实际通知地址由后端返回。展示地址不代表签名校验或回调已验证。
          </p>
          <p className="rounded-md border p-4 font-mono text-xs break-all">
            {String(source.notify_url ?? '创建保存后显示')}
          </p>
        </TabsContent>
      </Tabs>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
