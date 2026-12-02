import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { isRecord, type RecordData } from '@/api/client'
import { fieldsToDraft, changedFields, parseDraft, type FieldSpec } from '@/domain/forms'
import { canonical } from '@/domain/records'
import {
  userDetail,
  userView,
  saveUser,
  createUser,
  removeUser,
  resetUserSecret,
  setUserInviter,
  findUser,
} from '@/domain/user'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Field, Loading, ErrorBox, SearchBox } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { date, text, traffic } from '@/domain/format'
import { UserPasswordDialog } from '@/features/user-password'
import { TrafficResetDialog } from '@/features/traffic-reset'

const main: FieldSpec[] = [
  { key: 'email', label: '邮箱', kind: 'email', required: true },
  { key: 'banned', label: '封禁账号', kind: 'boolean' },
  { key: 'remarks', label: '备注', kind: 'textarea' },
]
const wallet: FieldSpec[] = [
  { key: 'balance', label: '账户余额（元）', kind: 'number', step: '0.01', required: true },
  {
    key: 'commission_balance',
    label: '佣金余额（元）',
    kind: 'number',
    step: '0.01',
    required: true,
  },
  { key: 'discount', label: '专属折扣（%）', kind: 'number', min: 0, max: 100, integer: true },
  {
    key: 'commission_rate',
    label: '邀请佣金（%）',
    kind: 'number',
    min: 0,
    max: 100,
    integer: true,
  },
  {
    key: 'commission_type',
    label: '佣金类型',
    kind: 'number',
    options: [
      ['0', '跟随系统'],
      ['1', '循环佣金'],
      ['2', '一次性佣金'],
    ],
  },
]
const subscription: FieldSpec[] = [
  {
    key: 'plan_id',
    label: '套餐',
    kind: 'number',
    hint: '更换套餐会同步权限组；选择无套餐时，后端仍保留原权限组，不会自动撤销节点访问。',
  },
  { key: 'transfer_gib', label: '流量上限（GiB）', kind: 'number', min: 0, required: true },
  {
    key: 'expired_at',
    label: '到期时间',
    kind: 'datetime',
    hint: '留空为长期有效；日期按当前浏览器时区。',
  },
  { key: 'speed_limit', label: '限速（Mbps）', kind: 'number', min: 0, integer: true },
  { key: 'device_limit', label: '设备数量限制', kind: 'number', min: 0, integer: true },
]
const roles: FieldSpec[] = [
  { key: 'is_admin', label: '管理员权限', kind: 'boolean' },
  { key: 'is_staff', label: '员工身份', kind: 'boolean' },
]
const fields = [...main, ...wallet, ...subscription, ...roles]
export function UserEditor({
  id,
  onClose,
  onChanged,
}: {
  id: unknown
  onClose: () => void
  onChanged: () => void | Promise<unknown>
}) {
  const { api } = useSession(),
    q = useQuery({
      queryKey: ['user-detail', id],
      queryFn: () => userDetail(api, id),
      staleTime: 0,
    })
  if (!q.data || q.isFetching || q.error)
    return (
      <EditorDialog
        title="用户详情"
        description={'ID ' + id}
        dirty={false}
        busy={false}
        onClose={onClose}
      >
        {q.error ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : <Loading />}
      </EditorDialog>
    )
  return <UserForm key={String(id)} record={q.data} onClose={onClose} onChanged={onChanged} />
}
function UserForm({
  record,
  onClose,
  onChanged,
}: {
  record: RecordData
  onClose: () => void
  onChanged: () => void | Promise<unknown>
}) {
  const { api, profile } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [draft, setDraft] = useState(() => fieldsToDraft(userView(record), fields))
  const [inviterSearch, setInviterSearch] = useState(''),
    [changingPassword, setChangingPassword] = useState(false),
    [resettingTraffic, setResettingTraffic] = useState(false),
    [activeTab, setActiveTab] = useState('account'),
    [inviter, setInviter] = useState<RecordData | null>(null),
    [searchError, setSearchError] = useState<unknown>(null)
  const plans = useQuery({
    queryKey: ['resource', 'plans'],
    queryFn: ({ signal }) => api.list('plan/fetch', signal),
  })
  const view = userView(source),
    dirty = canonical(draft) !== canonical(fieldsToDraft(view, fields)),
    self = String(source.email).toLowerCase() === profile?.email.toLowerCase()
  async function accept(saved: RecordData) {
    setSource(saved)
    setDraft(fieldsToDraft(userView(saved), fields))
    await onChanged()
  }
  function render(specs: FieldSpec[]) {
    return (
      <div className="form-grid">
        {specs.map((field) => {
          const spec = { ...field }
          if (self && ['banned', 'is_admin', 'is_staff'].includes(field.key)) spec.disabled = true
          if (field.key === 'plan_id')
            spec.options = [
              ['', '无套餐'],
              ...(plans.data ?? []).map((p) => [String(p.id), String(p.name)] as [string, string]),
            ]
          return (
            <Field
              key={field.key}
              spec={spec}
              value={draft[field.key]}
              onChange={(value) => {
                setDraft({ ...draft, [field.key]: value })
                operation.clearVerified()
              }}
            />
          )
        })}
      </div>
    )
  }
  async function save() {
    const before = fieldsToDraft(view, fields)
    if (
      ['is_admin', 'is_staff', 'balance', 'commission_balance'].some(
        (key) => canonical(before[key]) !== canonical(draft[key]),
      ) &&
      !window.confirm('本次修改包含余额或身份权限，确认按表单值保存？')
    )
      return
    await operation.run(
      async () => {
        const changes = changedFields(view, draft, fields)
        if (self && ['banned', 'is_admin', 'is_staff'].some((key) => Object.hasOwn(changes, key)))
          throw Error('当前账号的身份和封禁状态需由其他管理员修改')
        return saveUser(api, source, changes)
      },
      async (saved) => {
        await accept(saved)
        toast.success('用户资料已保存，回读一致')
      },
    )
  }
  async function reload() {
    try {
      const fresh = await userDetail(api, source.id)
      await accept(fresh)
      operation.reset()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '重新加载失败')
    }
  }
  async function searchInviter() {
    setSearchError(null)
    try {
      const row = await findUser(api, inviterSearch)
      if (!row) throw Error('未找到该邮箱对应的用户')
      if (row.id === source.id) throw Error('不能选择自己')
      setInviter(row)
    } catch (error) {
      setSearchError(error)
      setInviter(null)
    }
  }
  if (changingPassword)
    return (
      <UserPasswordDialog
        record={source}
        pendingDraft={dirty}
        onClose={() => setChangingPassword(false)}
      />
    )
  if (resettingTraffic)
    return (
      <TrafficResetDialog
        id={String(source.id)}
        pendingDraft={dirty}
        onClose={() => setResettingTraffic(false)}
        onReset={(saved) => setSource((previous) => ({ ...previous, ...saved }))}
      />
    )
  return (
    <EditorDialog
      title={'用户详情 · ' + source.email}
      description={'ID ' + source.id + ' · 创建于 ' + date(source.created_at)}
      dirty={dirty}
      busy={operation.busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      onSave={save}
      onReload={reload}
    >
      <div className="mb-5 grid grid-cols-2 gap-4 rounded-lg border p-4 text-sm">
        <div>
          <span className="text-muted-foreground">已用流量</span>
          <p className="mt-1 font-medium">{traffic(Number(source.u) + Number(source.d))}</p>
        </div>
        <div>
          <span className="text-muted-foreground">最近登录</span>
          <p className="mt-1">{date(source.last_login_at)}</p>
        </div>
      </div>
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="mb-5">
          <TabsTrigger value="account">账户</TabsTrigger>
          <TabsTrigger value="subscription">订阅</TabsTrigger>
          <TabsTrigger value="wallet">余额与佣金</TabsTrigger>
          <TabsTrigger value="access">权限与邀请</TabsTrigger>
        </TabsList>
        <TabsContent value="account">{render(main)}</TabsContent>
        <TabsContent value="subscription">
          <Button
            type="button"
            variant="outline"
            className="mb-4"
            disabled={operation.busy || operation.reviewRequired}
            onClick={() => setResettingTraffic(true)}
          >
            手动重置流量
          </Button>
          {plans.error && <ErrorBox error={plans.error} />}
          <p className="mb-5 text-sm text-muted-foreground">
            更换套餐会同步权限组；流量、限速和到期时间按此表单单独设置。
          </p>
          {render(subscription)}
        </TabsContent>
        <TabsContent value="wallet">{render(wallet)}</TabsContent>
        <TabsContent value="access">
          {render(roles)}
          {self && (
            <p className="mt-3 text-sm text-muted-foreground">
              当前账号的身份和封禁状态由其他管理员修改。
            </p>
          )}
          <div className="mt-6 border-t pt-5">
            <h3 className="font-medium">邀请关系</h3>
            <p className="my-3 text-sm text-muted-foreground">
              当前邀请人：{isRecord(source.invite_user) ? text(source.invite_user.email) : '无'}
            </p>
            <div className="flex gap-2">
              <SearchBox
                value={inviterSearch}
                onChange={setInviterSearch}
                placeholder="精确搜索邀请人邮箱"
              />
              <Button
                type="button"
                variant="outline"
                onClick={searchInviter}
                disabled={operation.busy}
              >
                查找
              </Button>
            </div>
            {searchError != null && <ErrorBox error={searchError} />}
            <div className="mt-3 flex flex-wrap gap-2">
              {inviter && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={operation.busy || operation.reviewRequired}
                  onClick={() => {
                    if (
                      window.confirm(
                        '将邀请人改为 ' + inviter.email + '？未保存的资料修改将被重新加载。',
                      )
                    )
                      operation.run(
                        () => setUserInviter(api, source.id, inviter.id),
                        async (saved) => {
                          await accept(saved)
                          setInviter(null)
                        },
                      )
                  }}
                >
                  设置为 {String(inviter.email)}
                </Button>
              )}
              {source.invite_user_id != null && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={operation.busy || operation.reviewRequired}
                  onClick={() => {
                    if (window.confirm('确定清除当前邀请关系？未保存的资料修改将被重新加载。'))
                      operation.run(() => setUserInviter(api, source.id, null), accept)
                  }}
                >
                  清除邀请关系
                </Button>
              )}
            </div>
          </div>
        </TabsContent>
      </Tabs>
      <OperationFeedback operation={operation} />
      <div className="mt-6 flex flex-wrap gap-2 border-t pt-5">
        <Button
          type="button"
          variant="outline"
          disabled={operation.busy || operation.reviewRequired}
          onClick={() => setChangingPassword(true)}
        >
          修改密码
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={operation.busy || operation.reviewRequired}
          onClick={() => {
            if (
              window.confirm(
                '重置后，该用户的订阅链接与设备认证凭据会失效，需要重新导入。确认继续？未保存的资料修改将被重新加载。',
              )
            )
              operation.run(
                () => resetUserSecret(api, source.id),
                async (saved) => {
                  await accept(saved)
                  toast.success('凭据已重置并核对')
                },
              )
          }}
        >
          重置订阅凭据
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={self || operation.busy || operation.reviewRequired}
          onClick={() => {
            const value = window.prompt(
              '此操作会删除用户及其相关订单、工单等数据。输入完整邮箱以确认：',
              '',
            )
            if (value === source.email)
              operation.run(
                () => removeUser(api, source),
                async () => {
                  await onChanged()
                  onClose()
                  toast.success('用户已删除并回读确认')
                },
              )
          }}
        >
          删除用户
        </Button>
      </div>
    </EditorDialog>
  )
}
export function UserCreateDialog({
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
      password: '',
      plan_id: null,
      expired_at: '',
    })
  const plans = useQuery({
    queryKey: ['resource', 'plans'],
    queryFn: ({ signal }) => api.list('plan/fetch', signal),
  })
  const specs: FieldSpec[] = [
    { key: 'email', label: '邮箱', kind: 'email', required: true },
    {
      key: 'password',
      label: '初始密码',
      kind: 'password',
      required: true,
      hint: '至少 8 位；不会保存到本地文件。',
    },
    {
      key: 'plan_id',
      label: '套餐',
      kind: 'number',
      options: [
        ['', '按后端默认规则'],
        ...(plans.data ?? []).map((p) => [String(p.id), String(p.name)] as [string, string]),
      ],
    },
    { key: 'expired_at', label: '到期时间', kind: 'datetime' },
  ]
  return (
    <EditorDialog
      title="新增用户"
      description="创建单个账号；不发送邮件。未指定套餐时遵循后端试用配置。"
      dirty={Object.values(draft).some(Boolean)}
      busy={operation.busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      onSave={() =>
        operation.run(
          () => createUser(api, parseDraft(draft, specs)),
          async () => {
            setDraft({ ...draft, password: '' })
            await onCreated()
            onClose()
            toast.success('用户已创建并回读确认')
          },
        )
      }
      onReload={
        operation.reviewRequired
          ? async () => {
              await onCreated()
              onClose()
            }
          : undefined
      }
      saveLabel="创建并核对"
    >
      <div className="form-grid">
        {specs.map((spec) => (
          <Field
            key={spec.key}
            spec={spec}
            value={draft[spec.key]}
            onChange={(value) => setDraft({ ...draft, [spec.key]: value })}
          />
        ))}
      </div>
      {plans.error && <ErrorBox error={plans.error} />}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
