import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { isRecord, type RecordData } from '@/api/client'
import { fieldsToDraft, changedFields, parseDraft, type FieldSpec } from '@/domain/forms'
import { canonical } from '@/domain/records'
import { userDetail, userView, saveUser, generateUsers, resetUserSecret } from '@/domain/user'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Button } from '@/components/ui/button'
import { confirmAction } from '@/components/confirm-action'
import { Field, Loading, ErrorBox } from '@/components/common'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { date, traffic } from '@/domain/format'
import { UserPasswordDialog } from '@/features/user-password'
import { TrafficResetDialog } from '@/features/traffic-reset'

const main: FieldSpec[] = [
  { key: 'email', label: '邮箱', kind: 'email', required: true },
  {
    key: 'invite_user_email',
    label: '邀请人邮箱',
    kind: 'email',
    hint: '留空清除邀请关系，保存后生效。',
  },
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
    hint: '选择无套餐不会撤销现有节点访问权限。',
  },
  { key: 'transfer_gib', label: '流量上限（GiB）', kind: 'number', min: 0, required: true },
  { key: 'upload_gib', label: '已用上行（GiB）', kind: 'number', min: 0, required: true },
  { key: 'download_gib', label: '已用下行（GiB）', kind: 'number', min: 0, required: true },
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
  { key: 'banned', label: '封禁账号', kind: 'boolean' },
  { key: 'is_admin', label: '管理员权限', kind: 'boolean' },
  { key: 'is_staff', label: '员工身份', kind: 'boolean' },
]
const fields = [...main, ...wallet, ...subscription, ...roles]
export function UserEditor({
  id,
  onViewInvited,
  onClose,
  onChanged,
}: {
  id: unknown
  onViewInvited: (id: unknown) => void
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
        stableLayout
        size="wide"
        title="用户详情"
        description={'用户 ID ' + id}
        dirty={false}
        busy={false}
        onClose={onClose}
      >
        {q.error ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : <Loading />}
      </EditorDialog>
    )
  return (
    <UserForm
      key={String(id)}
      onViewInvited={onViewInvited}
      record={q.data}
      onClose={onClose}
      onChanged={onChanged}
    />
  )
}
function UserForm({
  record,
  onViewInvited,
  onClose,
  onChanged,
}: {
  record: RecordData
  onViewInvited: (id: unknown) => void
  onClose: () => void
  onChanged: () => void | Promise<unknown>
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [draft, setDraft] = useState(() => fieldsToDraft(userView(record), fields))
  const [activeTab, setActiveTab] = useState('account')
  const [action, setAction] = useState<'password' | 'traffic' | null>(null)
  const [copying, setCopying] = useState(false)
  const plans = useQuery({
    queryKey: ['resource', 'plans'],
    queryFn: ({ signal }) => api.list('plan/fetch', signal),
  })
  const view = userView(source),
    dirty = canonical(draft) !== canonical(fieldsToDraft(view, fields))
  const planChanged = canonical(draft.plan_id) !== canonical(fieldsToDraft(view, fields).plan_id)
  const planUnavailable = plans.isPending || plans.isError || plans.isFetching
  const missingPlan =
    draft.plan_id != null &&
    draft.plan_id !== '' &&
    plans.data &&
    !plans.data.some((p) => String(p.id) === String(draft.plan_id))
  async function accept(saved: RecordData) {
    setSource(saved)
    setDraft(fieldsToDraft(userView(saved), fields))
    await onChanged()
  }
  function render(specs: FieldSpec[], columns = '') {
    return (
      <div className={'grid gap-4 ' + columns}>
        {specs.map((field) => {
          const spec = { ...field }
          if (field.key === 'plan_id') {
            spec.options = [
              ['', '无套餐'],
              ...(plans.data ?? []).map((p) => [String(p.id), String(p.name)] as [string, string]),
              ...(missingPlan
                ? [
                    [String(draft.plan_id), '套餐 #' + draft.plan_id + '（未在列表中）'] as [
                      string,
                      string,
                    ],
                  ]
                : []),
            ]
            spec.disabled = planUnavailable
          }
          return (
            <div
              key={field.key}
              className={columns && field.key === 'expired_at' ? 'sm:col-span-2' : undefined}
            >
              <Field
                key={field.key}
                spec={spec}
                value={draft[field.key]}
                onChange={(value) => {
                  setDraft({ ...draft, [field.key]: value })
                  operation.clearVerified()
                }}
              />
            </div>
          )
        })}
      </div>
    )
  }
  async function save() {
    await operation.run(
      async () => {
        const changes = changedFields(view, draft, fields)
        return saveUser(api, source, changes)
      },
      async (saved) => {
        await accept(saved)
        onClose()
        toast.success('已保存更改')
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
  async function copySubscription() {
    setCopying(true)
    try {
      const result = await api.paged('user', {
        current: 1,
        pageSize: 10,
        filter: [{ id: 'id', value: 'eq:' + source.id }],
      })
      const row = result.data.find((r) => Number(r.id) === Number(source.id))
      if (typeof row?.subscribe_url !== 'string' || !row.subscribe_url)
        throw Error('未取得该用户的订阅链接')
      await navigator.clipboard.writeText(row.subscribe_url)
      toast.success('已复制订阅链接')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '复制失败')
    } finally {
      setCopying(false)
    }
  }
  async function resetSubscription() {
    if (
      !(await confirmAction({
        title: '重置订阅链接？',
        description: '旧订阅链接和设备密钥将失效。',
        confirmLabel: '确认重置',
        destructive: true,
      }))
    )
      return
    await operation.run(
      () => resetUserSecret(api, source.id),
      async () => {
        await onChanged()
        toast.success('已重置订阅链接')
      },
    )
  }
  async function viewInvited() {
    if (
      dirty &&
      !(await confirmAction({
        title: '放弃未保存的更改？',
        description: '离开后，未保存的用户资料更改将丢失。',
        confirmLabel: '放弃更改',
        destructive: true,
      }))
    )
      return
    onViewInvited(source.id)
  }
  return (
    <>
      <EditorDialog
        className="editor-dialog-fit"
        size="wide"
        title={'用户详情 · ' + source.email}
        description={'用户 ID ' + source.id + ' · 创建于 ' + date(source.created_at)}
        dirty={dirty}
        confirmDiscard
        busy={operation.busy}
        blocked={operation.reviewRequired || (planChanged && (planUnavailable || !!missingPlan))}
        onClose={onClose}
        onSave={save}
        saveLabel="保存更改"
        reloadNeeded={operation.reviewRequired || !!operation.error}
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
          <TabsList className="editor-section-tabs user-editor-tabs">
            <TabsTrigger value="account">账户</TabsTrigger>
            <TabsTrigger value="subscription">订阅</TabsTrigger>
            <TabsTrigger value="wallet">余额与佣金</TabsTrigger>
          </TabsList>
          <TabsContent value="account" className="space-y-4">
            {render(
              main.filter((field) => field.key !== 'remarks'),
              'sm:grid-cols-2',
            )}
            <section className="space-y-3 border-t pt-3" aria-label="账户安全与权限">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium">安全与权限</h3>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setAction('password')}
                >
                  修改密码
                </Button>
              </div>
              {render(roles, 'sm:grid-cols-3')}
            </section>
            {render(main.filter((field) => field.key === 'remarks'))}
          </TabsContent>
          <TabsContent value="subscription" className="space-y-4">
            {plans.error && <ErrorBox error={plans.error} retry={() => plans.refetch()} />}
            {!plans.error && planChanged && missingPlan && (
              <ErrorBox error={Error('所选套餐已不存在，请重新选择')} />
            )}
            <section className="space-y-3" aria-label="订阅链接">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium">订阅链接</h3>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={copying || operation.reviewRequired}
                    onClick={() => void copySubscription()}
                  >
                    复制订阅链接
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={copying || operation.reviewRequired}
                    onClick={() => void resetSubscription()}
                  >
                    重置订阅链接
                  </Button>
                </div>
              </div>
              {render(
                subscription.filter(({ key }) => key !== 'upload_gib' && key !== 'download_gib'),
                'sm:grid-cols-2',
              )}
            </section>
            <section className="space-y-3 border-t pt-3" aria-label="已用流量">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium">已用流量</h3>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setAction('traffic')}
                >
                  清零已用流量
                </Button>
              </div>
              {render(
                subscription.filter(({ key }) => key === 'upload_gib' || key === 'download_gib'),
                'sm:grid-cols-2',
              )}
            </section>
          </TabsContent>
          <TabsContent value="wallet" className="space-y-4">
            {render(wallet.slice(0, 2), 'sm:grid-cols-2')}
            <section className="space-y-3 border-t pt-3" aria-label="折扣与佣金">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium">折扣与佣金</h3>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void viewInvited()}
                >
                  查看邀请用户
                </Button>
              </div>
              {render(wallet.slice(2), 'sm:grid-cols-3')}
            </section>
          </TabsContent>
        </Tabs>
        <OperationFeedback operation={{ ...operation, verified: false }} />
      </EditorDialog>
      {action === 'password' && (
        <UserPasswordDialog record={source} pendingDraft={dirty} onClose={() => setAction(null)} />
      )}
      {action === 'traffic' && (
        <TrafficResetDialog
          id={String(source.id)}
          pendingDraft={dirty}
          backLabel="取消"
          onClose={() => setAction(null)}
          onReset={(saved) => {
            setSource((previous) => ({ ...previous, ...saved }))
            setDraft((previous) => ({
              ...previous,
              upload_gib: userView(saved).upload_gib,
              download_gib: userView(saved).download_gib,
            }))
            void onChanged()
          }}
        />
      )}
    </>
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
      email_prefix: '',
      email_suffix: '',
      generate_count: 1,
      password: '',
      plan_id: null,
      expired_at: '',
    })
  const plans = useQuery({
    queryKey: ['resource', 'plans'],
    queryFn: ({ signal }) => api.list('plan/fetch', signal),
  })
  const selectedPlan = draft.plan_id != null && draft.plan_id !== ''
  const missingPlan =
    selectedPlan && plans.data && !plans.data.some((p) => String(p.id) === String(draft.plan_id))
  const specs: FieldSpec[] = [
    { key: 'email_prefix', label: '邮箱账号', hint: '留空随机生成，批量创建时自动添加序号。' },
    { key: 'email_suffix', label: '邮箱域名', required: true },
    {
      key: 'generate_count',
      label: '生成数量',
      kind: 'number',
      min: 1,
      max: 500,
      integer: true,
      required: true,
    },
    {
      key: 'password',
      label: '初始密码',
      kind: 'password',
      hint: '留空则密码与邮箱相同。',
    },
    {
      key: 'plan_id',
      label: '套餐',
      kind: 'number',
      options: [
        ['', '按系统默认分配'],
        ...(plans.data ?? []).map((p) => [String(p.id), String(p.name)] as [string, string]),
        ...(missingPlan
          ? [[String(draft.plan_id), '套餐 #' + draft.plan_id + '（已不存在）'] as [string, string]]
          : []),
      ],
      disabled: plans.isPending || plans.isError || plans.isFetching,
      hint: '未选套餐时，按系统试用设置分配套餐与到期时间。',
    },
    {
      key: 'expired_at',
      label: '到期时间',
      kind: 'datetime',
      hint: '选择套餐后，留空为长期有效。',
    },
  ]
  return (
    <EditorDialog
      stableLayout
      title="新增用户"
      description=""
      dirty={Object.values(draft).some(Boolean)}
      busy={operation.busy}
      blocked={
        operation.reviewRequired ||
        !!missingPlan ||
        (selectedPlan && (plans.isPending || plans.isError || plans.isFetching))
      }
      onClose={onClose}
      onSave={() =>
        operation.run(
          () => generateUsers(api, parseDraft(draft, specs)),
          async () => {
            setDraft({ ...draft, password: '' })
            await onCreated()
            onClose()
            toast.success('已创建 ' + draft.generate_count + ' 个用户')
          },
        )
      }
      reloadNeeded={operation.reviewRequired}
      onReload={
        operation.reviewRequired
          ? async () => {
              try {
                const refreshed = await onCreated()
                if (isRecord(refreshed) && refreshed.error) throw refreshed.error
                onClose()
              } catch {
                toast.error('用户列表读取失败，请重新加载核对')
              }
            }
          : undefined
      }
      saveLabel="创建用户"
    >
      <fieldset disabled={operation.reviewRequired} className="grid gap-5 sm:grid-cols-2">
        {specs.map((spec) => (
          <Field
            key={spec.key}
            spec={spec}
            value={draft[spec.key]}
            onChange={(value) => setDraft({ ...draft, [spec.key]: value })}
          />
        ))}
      </fieldset>
      {plans.error && <ErrorBox error={plans.error} retry={() => plans.refetch()} />}
      {!plans.error && missingPlan && <ErrorBox error={Error('所选套餐已不存在，请重新选择')} />}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
