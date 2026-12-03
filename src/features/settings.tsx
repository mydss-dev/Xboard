import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { OperationFeedback } from '@/components/editor-dialog'
import {
  configGroups as names,
  configField,
  configValue,
  configSensitive,
  configDraftEqual,
  configKnown,
} from '@/domain/config-fields'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Save } from 'lucide-react'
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
function SettingsForm({
  data,
  onDirtyChange,
  onBusyChange,
}: {
  data: RecordData
  onDirtyChange: (dirty: boolean) => void
  onBusyChange: (busy: boolean) => void
}) {
  const { api } = useSession()
  const [source, setSource] = useState(data)
  const [activeGroup, setActiveGroup] = useState(
    data.site ? 'site' : Object.entries(data).find(([, value]) => isRecord(value))?.[0],
  )
  const [revealed, setRevealed] = useState<string[]>([])
  const [changes, setChanges] = useState<RecordData>({})
  const [testing, setTesting] = useState(false),
    [registeringTelegram, setRegisteringTelegram] = useState(false),
    [testBusy, setTestBusy] = useState(false)
  const operation = useOperation(),
    busy = operation.busy || testBusy
  const groups = Object.entries(source).filter((entry): entry is [string, RecordData] =>
    isRecord(entry[1]),
  )
  const dirty = Object.keys(changes).length > 0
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
    if (!dirty || busy || operation.reviewRequired) return
    if (
      !window.confirm(
        '保存这 ' + Object.keys(changes).length + ' 项配置？这些配置可能影响站点业务。',
      )
    )
      return
    await operation.run(
      () => saveConfig(api, source, changes),
      (saved) => {
        setSource(saved)
        setChanges({})
        setRevealed([])
        toast.success('配置已保存，回读一致')
      },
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
        {groups.map(([group, values]) => (
          <TabsContent key={group} value={group}>
            <section className="settings-panel">
              <div className="mb-6">
                <h2 className="text-lg font-semibold">{names[group] ?? group}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  仅提交修改项，其他配置保持原值。
                </p>
                {group === 'frontend' && (
                  <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
                    <Button variant="outline" asChild>
                      <Link to="/themes">管理内置主题</Link>
                    </Button>
                    <span className="text-muted-foreground">用于后端一体部署的用户端主题。</span>
                  </div>
                )}
              </div>
              <div className="form-grid">
                {Object.entries(values).map(([key, value]) => {
                  const spec = configField(key, value),
                    current = Object.hasOwn(changes, key) ? changes[key] : configValue(key, value)
                  if (!configKnown(key))
                    return (
                      <div className="field" key={key}>
                        <label>{key}</label>
                        <p className="text-sm text-muted-foreground">
                          未识别的扩展配置，只读保留；值未展示。
                        </p>
                      </div>
                    )
                  if (configSensitive(key) && !revealed.includes(key))
                    return (
                      <div className="field" key={key}>
                        <label>{spec.label}</label>
                        <p className="text-sm text-muted-foreground">
                          值未展示；不编辑会保留原值。
                        </p>
                        {spec.disabled ? (
                          <p>{spec.hint}</p>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={busy || operation.reviewRequired}
                            onClick={() => setRevealed((v) => [...v, key])}
                          >
                            编辑{spec.label}
                          </Button>
                        )}
                      </div>
                    )
                  return (
                    <Field
                      key={key}
                      spec={{
                        ...spec,
                        disabled: spec.disabled || busy || operation.reviewRequired,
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
                })}
              </div>
              {group === 'telegram' && (
                <div className="mt-6 border-t pt-5">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy || operation.reviewRequired}
                    onClick={() => setRegisteringTelegram(true)}
                  >
                    注册 Telegram Webhook
                  </Button>
                  <p className="mt-2 text-sm text-muted-foreground">
                    使用已保存配置，可能替换机器人现有回调；不会自动保存草稿。
                  </p>
                </div>
              )}
              {group === 'email' && (
                <div className="mt-6 border-t pt-5">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy || operation.reviewRequired}
                    onClick={() => setTesting(true)}
                  >
                    发送 SMTP 测试邮件
                  </Button>
                  <p className="mt-2 text-sm text-muted-foreground">
                    使用已保存配置，发送给当前管理员；不会保存当前修改。
                  </p>
                </div>
              )}
            </section>
          </TabsContent>
        ))}
      </Tabs>
      <OperationFeedback operation={operation} />
      <div className="sticky-save">
        <span className="text-sm text-muted-foreground">
          {dirty ? `${Object.keys(changes).length} 项未保存` : '配置已加载'}
        </span>
        <Button type="submit" disabled={!dirty || busy || operation.reviewRequired}>
          <Save size={16} />
          {busy ? '保存并核对中…' : '保存并核对'}
        </Button>
      </div>
    </form>
  )
}
export function Settings() {
  const { api } = useSession()
  const [dirty, setDirty] = useState(false)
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
        description="管理站点、订阅、安全与通信配置。"
        actions={
          <Refresh
            onClick={async () => {
              if (dirty && !window.confirm('重新加载将丢弃未保存的修改，继续？')) return
              await load()
            }}
            busy={loading || saving}
          />
        }
      />
      <p className="mb-4 text-sm text-muted-foreground">
        仅提交修改项；敏感值需显式编辑。未知扩展项只读，订阅域名不会自动改写。邮件正文请在邮件模板页面管理。
      </p>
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
        />
      ) : (
        <ErrorBox error={Error('配置格式不匹配')} />
      )}
    </>
  )
}
