import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import {
  paymentDetail,
  paymentMethods,
  paymentForm,
  savePayment,
  paymentSummary,
} from '@/domain/payment'
import {
  configObject,
  schemaValues,
  dynamicDraft,
  dynamicChanges,
  type DynamicSpec,
} from '@/domain/dynamic'
import { fieldsToDraft, parseDraft, type FieldSpec } from '@/domain/forms'
import { canonical } from '@/domain/records'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { ErrorBox, Loading, Field } from '@/components/common'
import { DynamicFields } from '@/components/dynamic-fields'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
function gatewayDisplay(spec: DynamicSpec): DynamicSpec {
  if (!spec.supported || !spec.hint) return spec
  const normalize = (value: string) => value.replace(/[\s。！.!]/g, '').toLowerCase()
  const hint = normalize(spec.hint)
  const label = normalize(spec.label)
  if (hint === '请填写' + label || hint === '填写' + label) return { ...spec, hint: undefined }
  if (label === '支付网关地址' || label === '支付类型')
    return { ...spec, help: spec.hint, hint: undefined }
  return spec
}
const basic: FieldSpec[] = [
  { key: 'name', label: '名称', required: true },
  { key: 'icon', label: '图标地址' },
  {
    key: 'notify_domain',
    label: '自定义通知域名',
    placeholder: '留空使用默认通知域名',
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
        stableLayout
        className="payment-editor"
        size="wide"
        title={id == null ? '新增支付渠道' : '编辑支付渠道'}
        description=""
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
    [advanced, setAdvanced] = useState(!Object.keys(loaded.schema).length),
    [raw, setRaw] = useState(() => JSON.stringify(configObject(loaded.record.config), null, 2)),
    [loading, setLoading] = useState(false)
  const gatewayDrafts = useRef(
    new Map<
      string,
      { schema: RecordData; base: RecordData; draft: RecordData; advanced: boolean; raw: string }
    >(),
  )
  const creating = source.id == null,
    busy = operation.busy || loading,
    dirty =
      creating ||
      method !== source.payment ||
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
    gatewayDrafts.current.set(method, {
      schema,
      base: configBase,
      draft: configDraft,
      advanced,
      raw,
    })
    setLoading(true)
    setSchemaError(null)
    try {
      const cached = gatewayDrafts.current.get(next)
      const form = cached?.schema ?? (next ? await paymentForm(api, next) : {}),
        values = cached?.base ?? schemaValues(form)
      setMethod(next)
      setSchema(form)
      setConfigBase(values)
      setConfigDraft(cached?.draft ?? dynamicDraft(form, values))
      setAdvanced(cached?.advanced ?? !Object.keys(form).length)
      setRaw(cached?.raw ?? JSON.stringify(values, null, 2))
      operation.clearVerified()
    } catch (e) {
      setSchemaError(e)
    } finally {
      setLoading(false)
    }
  }
  function accept(saved: RecordData, form = schema) {
    gatewayDrafts.current.clear()
    setSource(saved)
    setDraft(fieldsToDraft(view(saved), basic))
    setMethod(String(saved.payment))
    setConfigBase(configObject(saved.config))
    setConfigDraft(dynamicDraft(form, configObject(saved.config)))
    setAdvanced(!Object.keys(form).length)
    setRaw(JSON.stringify(configObject(saved.config), null, 2))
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
  async function save() {
    operation.run(
      () =>
        savePayment(api, source, { ...parseDraft(draft, basic), payment: method }, finalConfig()),
      (saved) => {
        accept(saved)
        onClose()
        toast.success('已保存支付渠道')
      },
    )
  }
  async function retrySchema() {
    if (busy || !method) return
    setLoading(true)
    try {
      const form = await paymentForm(api, method, method === source.payment ? source.id : undefined)
      const values = finalConfig()
      setSchema(form)
      setConfigBase(values)
      setAdvanced(!Object.keys(form).length)
      setRaw(JSON.stringify(values, null, 2))
      // Loading definitions is read-only and must not erase any entered values.
      setConfigDraft((current) => ({ ...dynamicDraft(form, values), ...current }))
      setSchemaError(null)
    } catch (e) {
      setSchemaError(e)
    } finally {
      setLoading(false)
    }
  }
  return (
    <EditorDialog
      className="editor-dialog-fit payment-editor"
      size="wide"
      title={creating ? '新增支付渠道' : '编辑支付渠道 · ' + source.name}
      description=""
      dirty={dirty}
      busy={busy}
      blocked={operation.reviewRequired || (creating && (!method || !!schemaError))}
      onClose={onClose}
      onSave={save}
      reloadNeeded={operation.reviewRequired}
      onReload={reload}
      saveLabel={creating ? '创建渠道' : '保存更改'}
    >
      <Tabs defaultValue="basic">
        <TabsList className="editor-section-tabs">
          <TabsTrigger value="basic">渠道信息</TabsTrigger>
          <TabsTrigger value="config">网关配置</TabsTrigger>
        </TabsList>
        <TabsContent value="basic">
          <div className="form-grid">
            <Field
              spec={{
                key: 'payment',
                label: '支付网关',
                required: true,
                disabled: busy,
                options: [
                  ['', '请选择网关'],
                  ...[...new Set([...loaded.methods, ...(method ? [method] : [])])].map(
                    (m) => [m, m] as [string, string],
                  ),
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
          {schemaError != null && (
            <ErrorBox error={schemaError} retry={method ? () => void retrySchema() : undefined} />
          )}{' '}
          {!method ? (
            <p className="text-sm text-muted-foreground">请先在渠道信息中选择网关。</p>
          ) : (
            <>
              {advanced ? (
                <Field
                  spec={{
                    key: 'rawConfig',
                    label: '网关参数',
                    kind: 'json',
                    jsonShape: 'object',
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
                    editSecrets={true}
                    displaySpec={gatewayDisplay}
                    onChange={(key, value) => {
                      setConfigDraft({ ...configDraft, [key]: value })
                      operation.clearVerified()
                    }}
                  />
                </>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
