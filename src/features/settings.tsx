import { useEffect, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Save } from 'lucide-react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { isRecord, type RecordData } from '@/api/client'
import { canonical, ReadbackError } from '@/domain/node'
import { assertConfigFresh, configPayload, verifyConfig } from '@/domain/config'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { PageTitle, ErrorBox, Loading, Refresh, Field, type FieldSpec } from '@/components/common'
const names: Record<string, string> = {
  site: '站点',
  invite: '邀请与佣金',
  subscribe: '订阅',
  frontend: '用户端主题',
  server: '节点通信',
  email: '邮件',
  telegram: 'Telegram',
  app: '客户端',
  safe: '安全',
  subscribe_template: '订阅模板',
}
const labels: Record<string, string> = {
  app_name: '站点名称',
  app_description: '站点描述',
  app_url: '站点地址',
  subscribe_url: '订阅地址',
  currency: '货币',
  currency_symbol: '货币符号',
  logo: 'Logo 地址',
  tos_url: '服务条款地址',
  stop_register: '停止注册',
  force_https: '强制 HTTPS',
  email_host: '邮件服务器',
  email_port: '邮件端口',
  email_username: '邮件账号',
  email_password: '邮件密码',
  email_from_address: '发信地址',
  email_encryption: '加密方式',
  server_token: '节点通信密钥',
  server_pull_interval: '节点拉取间隔（秒）',
  server_push_interval: '节点推送间隔（秒）',
  telegram_bot_token: '机器人 Token',
  telegram_webhook_url: 'Webhook 地址',
  email_whitelist_enable: '启用邮箱白名单',
  email_whitelist_suffix: '邮箱后缀白名单',
  captcha_enable: '启用验证码',
  captcha_type: '验证码类型',
  secure_path: '管理安全路径',
  frontend_admin_path: '后台入口路径',
  invite_commission: '邀请佣金比例（%）',
  invite_force: '强制邀请注册',
  try_out_enable: '启用试用',
  try_out_plan_id: '试用套餐 ID',
  try_out_hour: '试用时长（小时）',
}
function SettingsForm({
  data,
  onRefresh,
  onDirtyChange,
}: {
  data: RecordData
  onRefresh: () => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const { api } = useSession()
  const [source, setSource] = useState(data)
  const [changes, setChanges] = useState<RecordData>({})
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const groups = Object.entries(source).filter((entry): entry is [string, RecordData] =>
    isRecord(entry[1]),
  )
  const dirty = Object.keys(changes).length > 0
  useEffect(() => {
    onDirtyChange(dirty)
    return () => onDirtyChange(false)
  }, [dirty, onDirtyChange])
  useEffect(() => {
    if (!dirty) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])
  async function save(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const payload = configPayload(source, changes)
      const latest = await api.admin('config/fetch')
      if (!isRecord(latest)) throw Error('配置响应格式错误')
      assertConfigFresh(source, latest, Object.keys(payload))
      await api.admin('config/save', payload)
      const saved = await api.admin('config/fetch')
      if (!isRecord(saved)) throw new ReadbackError(['配置格式'])
      verifyConfig(payload, saved)
      setSource(saved)
      setChanges({})
      toast.success('配置已保存，回读一致')
      onRefresh()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={save}>
      <Tabs defaultValue={groups[0]?.[0]}>
        <TabsList className="settings-tabs">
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
              </div>
              <div className="form-grid">
                {Object.entries(values).map(([key, value]) => {
                  const complex = Array.isArray(value) || isRecord(value)
                  const kind: FieldSpec['kind'] = complex
                    ? 'json'
                    : group === 'subscribe_template'
                      ? 'textarea'
                      : typeof value === 'boolean'
                        ? 'boolean'
                        : typeof value === 'number'
                          ? 'number'
                          : /password|token|secret|key/.test(key)
                            ? 'password'
                            : 'text'
                  const current = Object.hasOwn(changes, key)
                    ? changes[key]
                    : complex
                      ? JSON.stringify(value, null, 2)
                      : value
                  if (['secure_path', 'frontend_admin_path'].includes(key))
                    return (
                      <div className="field" key={key}>
                        <label>{labels[key] ?? key}</label>
                        <p className="rounded-md border p-3">{String(value)}</p>
                        <p>安全路径需与连接设置同步，本预览仅显示。</p>
                      </div>
                    )
                  return (
                    <Field
                      key={key}
                      spec={{ key, label: labels[key] ?? key, kind }}
                      value={current}
                      onChange={(v) => {
                        const next = { ...changes }
                        const baseline = complex ? JSON.stringify(value, null, 2) : value
                        if (canonical(v) === canonical(baseline)) delete next[key]
                        else next[key] = v
                        setChanges(next)
                      }}
                    />
                  )
                })}
              </div>
            </section>
          </TabsContent>
        ))}
      </Tabs>
      {error != null && <ErrorBox error={error} />}
      <div className="sticky-save">
        <span className="text-sm text-muted-foreground">
          {dirty ? `${Object.keys(changes).length} 项未保存` : '配置已加载'}
        </span>
        <Button type="submit" disabled={!dirty || busy}>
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
  const [revision, setRevision] = useState(0)
  const q = useQuery({
    queryKey: ['settings'],
    queryFn: ({ signal }) => api.admin('config/fetch', undefined, { signal }),
    staleTime: 0,
  })
  return (
    <>
      <PageTitle
        title="系统设置"
        description="管理站点、订阅、安全与通信配置。"
        actions={
          <Refresh
            onClick={async () => {
              if (dirty && !window.confirm('重新加载将丢弃未保存的修改，继续？')) return
              const result = await q.refetch()
              if (!result.error) setRevision((v) => v + 1)
            }}
            busy={q.isFetching}
          />
        }
      />
      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} retry={() => q.refetch()} />
      ) : isRecord(q.data) ? (
        <SettingsForm
          key={revision}
          data={q.data}
          onRefresh={() => q.refetch()}
          onDirtyChange={setDirty}
        />
      ) : (
        <ErrorBox error={Error('配置格式不匹配')} />
      )}
    </>
  )
}
