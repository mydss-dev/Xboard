import { confirmAction } from '@/components/confirm-action'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { OperationFeedback } from '@/components/editor-dialog'
import {
  configGroups as names,
  configField,
  configValue,
  configDraftEqual,
  configKnown,
} from '@/domain/config-fields'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { Link } from '@tanstack/react-router'
import { isRecord, type RecordData } from '@/api/client'
import { saveConfig } from '@/domain/config'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { PageTitle, ErrorBox, Loading, Refresh, Field } from '@/components/common'
import { MailTestDialog } from '@/features/mail-test'
import { TelegramWebhookDialog } from '@/features/telegram-webhook'
import { FormActions } from '@/components/form-actions'
import { useQuery } from '@tanstack/react-query'
function SettingsForm({
  data,
  onDirtyChange,
  onBusyChange,
  onErrorChange,
}: {
  data: RecordData
  onDirtyChange: (dirty: boolean) => void
  onBusyChange: (busy: boolean) => void
  onErrorChange: (error: unknown) => void
}) {
  const { api, acceptSecurePath } = useSession()
  const [source, setSource] = useState(data)
  const [activeGroup, setActiveGroup] = useState(
    data.site
      ? 'site'
      : Object.entries(data).find(
          ([key, value]) => key !== 'subscribe_template' && isRecord(value),
        )?.[0],
  )
  const [changes, setChanges] = useState<RecordData>({})
  const [testing, setTesting] = useState(false),
    [registeringTelegram, setRegisteringTelegram] = useState(false),
    [testBusy, setTestBusy] = useState(false)
  const operation = useOperation(),
    busy = operation.busy || testBusy
  const groups = Object.entries(source).filter(
    (entry): entry is [string, RecordData] =>
      entry[0] !== 'subscribe_template' && isRecord(entry[1]),
  )
  const trialPlans = useQuery({
    queryKey: ['resource', 'plans'],
    queryFn: ({ signal }) => api.list('plan/fetch', signal),
    enabled: groups.some(([, values]) => Object.hasOwn(values, 'try_out_plan_id')),
  })
  useEffect(() => {
    onErrorChange(operation.error)
    return () => onErrorChange(null)
  }, [operation.error, onErrorChange])
  const dirty = Object.keys(changes).length > 0
  const activeValues = groups.find(([group]) => group === activeGroup)?.[1] ?? {}
  const currentChanges = Object.fromEntries(
    Object.entries(changes).filter(([key]) => Object.hasOwn(activeValues, key)),
  )
  const currentDirty = Object.keys(currentChanges).length > 0
  const trialBlocked =
    Object.hasOwn(currentChanges, 'try_out_plan_id') && (trialPlans.isPending || !!trialPlans.error)
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const list = tabs.current
    const active = list?.querySelector<HTMLElement>('[role="tab"][data-state="active"]')
    if (!list || !active || list.scrollWidth <= list.clientWidth) return
    // Move only the category strip, preserving page scroll and the active draft.
    list.scrollTo({
      left: active.offsetLeft - list.offsetLeft - (list.clientWidth - active.offsetWidth) / 2,
    })
  }, [activeGroup])
  useEffect(() => {
    onDirtyChange(dirty)
    return () => onDirtyChange(false)
  }, [dirty, onDirtyChange])
  useUnsaved(dirty && !testing && !registeringTelegram, operation.busy)
  useEffect(() => {
    onBusyChange(busy)
    return () => onBusyChange(false)
  }, [busy, onBusyChange])
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!currentDirty || busy || operation.reviewRequired || trialBlocked) return
    await operation.run(
      () => saveConfig(api, source, currentChanges),
      (saved) => {
        setSource(saved)
        if (typeof currentChanges.secure_path === 'string')
          acceptSecurePath(currentChanges.secure_path)
        setChanges((previous) =>
          Object.fromEntries(
            Object.entries(previous).filter(([key]) => !Object.hasOwn(currentChanges, key)),
          ),
        )
        toast.success('已保存' + (names[activeGroup ?? ''] ?? '设置'))
      },
    )
  }
  function renderField(key: string, value: unknown) {
    const spec = configField(key, value),
      current = Object.hasOwn(changes, key) ? changes[key] : configValue(key, value)
    const trial = key === 'try_out_plan_id'
    const trialOptions: [string, string][] = [
      ['0', '关闭试用'],
      ...(trialPlans.data ?? []).map((p) => [String(p.id), String(p.name)] as [string, string]),
    ]
    if (trial && !trialOptions.some(([id]) => id === String(current)))
      trialOptions.push([String(current), '当前套餐 #' + String(current)])
    return (
      <Field
        key={key}
        spec={{
          ...spec,
          ...(trial ? { label: '试用套餐', options: trialOptions, hint: undefined } : {}),
          disabled:
            spec.disabled ||
            busy ||
            operation.reviewRequired ||
            (trial && (trialPlans.isPending || !!trialPlans.error)),
        }}
        value={current}
        onChange={(v) => {
          const next = { ...changes }
          if (configDraftEqual(key, v, value)) delete next[key]
          else next[key] = v
          setChanges(next)
        }}
      />
    )
  }
  if (registeringTelegram)
    return (
      <TelegramWebhookDialog
        pendingDraft={dirty}
        onClose={() => setRegisteringTelegram(false)}
        onBusyChange={setTestBusy}
      />
    )
  if (testing)
    return (
      <MailTestDialog
        kind="smtp"
        returnLabel="返回系统设置"
        pendingDraft={dirty}
        onClose={() => setTesting(false)}
        onBusyChange={setTestBusy}
      />
    )
  return (
    <form onSubmit={save}>
      <Tabs value={activeGroup} onValueChange={setActiveGroup}>
        <TabsList ref={tabs} className="settings-tabs" aria-label="设置分类">
          {groups.map(([key]) => (
            <TabsTrigger key={key} value={key}>
              {names[key] ?? key}
            </TabsTrigger>
          ))}
        </TabsList>
        {groups.map(([group, values]) => {
          const entries = Object.entries(values).filter(
            ([key]) =>
              configKnown(key) &&
              !['device_limit_mode', 'recaptcha_enable', 'frontend_admin_path'].includes(key),
          )
          const switches = entries.filter(
            ([key, value]) => configField(key, value).kind === 'boolean',
          )
          const fields = entries.filter(
            ([key, value]) => configField(key, value).kind !== 'boolean',
          )
          return (
            <TabsContent key={group} value={group}>
              <section className="settings-panel">
                <div className="mb-6">
                  <h2 className="text-lg font-semibold">{names[group] ?? group}</h2>
                  {group === 'frontend' && (
                    <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
                      <Button variant="outline" asChild>
                        <Link to="/themes">管理内置主题</Link>
                      </Button>
                      <span className="text-muted-foreground">用于后端一体部署的用户端主题。</span>
                    </div>
                  )}
                </div>
                {Object.hasOwn(values, 'try_out_plan_id') && trialPlans.error && (
                  <ErrorBox error={trialPlans.error} retry={() => void trialPlans.refetch()} />
                )}
                {fields.length > 0 && (
                  <div className="form-grid settings-fields">
                    {fields.map(([key, value]) => renderField(key, value))}
                  </div>
                )}
                {switches.length > 0 && (
                  <section
                    className={fields.length ? 'mt-6 border-t pt-6' : undefined}
                    aria-label="开关设置"
                  >
                    {fields.length > 0 && <h3 className="mb-3 text-sm font-medium">开关设置</h3>}
                    <div className="form-grid settings-switches">
                      {switches.map(([key, value]) => renderField(key, value))}
                    </div>
                  </section>
                )}
              </section>
            </TabsContent>
          )
        })}
      </Tabs>
      <OperationFeedback operation={operation} />
      <div className="sticky-save">
        <FormActions
          auxiliary={
            (currentDirty || activeGroup === 'email' || activeGroup === 'telegram') && (
              <>
                {currentDirty && (
                  <span className="text-sm text-muted-foreground">
                    {Object.keys(currentChanges).length} 项未保存
                  </span>
                )}
                {activeGroup === 'email' && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy || operation.reviewRequired}
                    onClick={() => setTesting(true)}
                  >
                    测试发送
                  </Button>
                )}
                {activeGroup === 'telegram' && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy || operation.reviewRequired}
                    onClick={() => setRegisteringTelegram(true)}
                  >
                    注册 Webhook
                  </Button>
                )}
              </>
            )
          }
        >
          <Button
            type="button"
            variant="outline"
            disabled={!currentDirty || busy || operation.reviewRequired}
            onClick={() => {
              setChanges((previous) =>
                Object.fromEntries(
                  Object.entries(previous).filter(([key]) => !Object.hasOwn(currentChanges, key)),
                ),
              )
            }}
          >
            取消更改
          </Button>
          <Button
            type="submit"
            disabled={!currentDirty || busy || operation.reviewRequired || trialBlocked}
          >
            {busy ? '保存中…' : '保存当前分类'}
          </Button>
        </FormActions>
      </div>
    </form>
  )
}
export function Settings() {
  const { api } = useSession()
  const [dirty, setDirty] = useState(false)
  const [operationError, setOperationError] = useState<unknown>(null)
  const [saving, setSaving] = useState(false)
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState<RecordData | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<unknown>(null)
  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true)
      setError(null)
      try {
        const result = await api.admin('config/fetch', undefined, { signal })
        if (!isRecord(result)) throw Error('配置格式不匹配')
        if (signal?.aborted) return
        setData(result)
        setRevision((v) => v + 1)
      } catch (e) {
        if (!signal?.aborted) setError(e)
      } finally {
        if (!signal?.aborted) setLoading(false)
      }
    },
    [api],
  )
  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])
  return (
    <>
      <PageTitle
        title="系统设置"
        description=""
        actions={
          operationError ? (
            <Refresh
              manual
              onClick={async () => {
                if (
                  dirty &&
                  !(await confirmAction({
                    title: '重新加载？',
                    description: '重新加载将丢弃未保存的修改，继续？',
                    confirmLabel: '重新加载',
                    destructive: false,
                  }))
                )
                  return
                await load()
              }}
              busy={loading || saving}
            />
          ) : null
        }
      />
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} retry={() => void load()} />
      ) : data !== null ? (
        <SettingsForm
          key={revision}
          data={data}
          onDirtyChange={setDirty}
          onBusyChange={setSaving}
          onErrorChange={setOperationError}
        />
      ) : (
        <ErrorBox error={Error('配置格式不匹配')} />
      )}
    </>
  )
}
