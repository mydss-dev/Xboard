import { nodeCopy } from '@/domain/business-copy'
import { useId, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { isRecord, type RecordData } from '@/api/client'
import { type FieldSpec, fieldsToDraft, parseDraft } from '@/domain/forms'
import { canonical } from '@/domain/records'
import { saveNode, nodeFormView, nodeFormChanges } from '@/domain/node'
import { createNode, nodeTypes, protocolDefaults } from '@/domain/node-operations'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Field, ErrorBox } from '@/components/common'
import { IdChoices } from '@/components/id-choices'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { ProtocolFields } from '@/features/node-protocol'
import { NodeCertificateFields } from '@/features/node-certificate'
import { EchGenerator } from '@/features/ech-generator'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
const basics: FieldSpec[] = [
  { key: 'name', label: '节点名称', placeholder: '例如：日本 01', required: true },
  { key: 'code', label: '自定义节点 ID', placeholder: '选填' },
  { key: 'host', label: '连接地址', placeholder: '例如：node.example.com', required: true },
  { key: 'port', label: '连接端口', placeholder: '例如：10016', required: true },
  { key: 'server_port', label: '服务端口', placeholder: '例如：10016', required: true },
  {
    key: 'relay_port',
    label: '转发端口',
    kind: 'number',
    integer: true,
    min: 1,
    max: 65535,
    placeholder: '选填',
    help: '用于接收其他节点转发的公网 TCP 端口。留空时，本节点不可作为转发出口。填写后，请确认其他节点能连通该端口。',
  },
  { key: 'rate', label: '流量倍率', placeholder: '例如：1.0', kind: 'number', required: true, min: 0 },
  {
    key: 'show',
    label: nodeCopy.visibility,
    help: '控制用户节点列表和新获取的订阅是否展示此节点。关掉展示不会停用或删除节点。',
    kind: 'boolean',
  },
  {
    key: 'enabled',
    label: nodeCopy.execution,
    help: '控制关联主机是否加载此节点配置，与订阅展示分开设置。',
    kind: 'boolean',
  },
]
const protocol: FieldSpec = {
  key: 'protocol_settings',
  label: '其他协议设置',
  kind: 'json',
  jsonShape: 'object',
  required: true,
}
const links: FieldSpec[] = [
  { key: 'parent_id', label: '父节点', kind: 'number', integer: true },
  { key: 'machine_id', label: '关联机器', kind: 'number', integer: true },
  { key: 'group_ids', label: '权限组', kind: 'json', jsonShape: 'array' },
  { key: 'route_ids', label: '引用路由', kind: 'json', jsonShape: 'array' },
]
const advanced: FieldSpec[] = [
  {
    key: 'tags',
    label: '标签',
    kind: 'json',
    jsonShape: 'array',
    itemKind: 'text',
    itemLabel: '标签',
  },
  { key: 'transfer_gib', label: '节点流量上限（GiB）', placeholder: '选填', kind: 'number', min: 0 },
  { key: 'rate_time_enable', label: '分时倍率', kind: 'boolean' },
  {
    key: 'rate_time_ranges',
    label: '分时倍率区间',
    kind: 'json',
    jsonShape: 'array',
    itemKind: 'object',
    itemLabel: '时段',
    itemFields: [
      { key: 'start', label: '开始时间', kind: 'time' },
      { key: 'end', label: '结束时间', kind: 'time' },
      { key: 'rate', label: '流量倍率', placeholder: '例如：1.0', kind: 'number', min: 0 },
    ],
  },
  {
    key: 'custom_outbounds',
    label: '自定义出站',
    kind: 'json',
    jsonShape: 'array',
    itemKind: 'object',
    itemLabel: '出站配置',
  },
  {
    key: 'custom_routes',
    label: '自定义规则',
    kind: 'json',
    jsonShape: 'array',
    itemKind: 'object',
    itemLabel: '规则',
  },
  { key: 'cert_config', label: '证书配置', kind: 'json' },
]
const all = [...basics, protocol, ...links, ...advanced]
export function NodeEditor({
  node,
  nodes,
  onClose,
  onSaved,
  onReloadList,
}: {
  node: RecordData
  nodes: RecordData[]
  onClose: () => void
  onSaved: (saved: RecordData) => void
  onReloadList: () => Promise<unknown>
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [reloading, setReloading] = useState(false),
    [source, setSource] = useState(node),
    [generatingEch, setGeneratingEch] = useState(false),
    [activeTab, setActiveTab] = useState('basic'),
    [draft, setDraft] = useState(() => fieldsToDraft(nodeFormView(node), all))
  const protocolDrafts = useRef<Record<string, string>>({})
  const rateTimeId = useId()
  const groups = useQuery({
    queryKey: ['resource', 'groups'],
    queryFn: ({ signal }) => api.list('server/group/fetch', signal),
  })
  const routes = useQuery({
    queryKey: ['resource', 'routes'],
    queryFn: ({ signal }) => api.list('server/route/fetch', signal),
  })
  const machines = useQuery({
    queryKey: ['resource', 'machines'],
    queryFn: ({ signal }) => api.list('server/machine/fetch', signal),
  })
  const creating = source.id == null,
    dirty = creating || canonical(draft) !== canonical(fieldsToDraft(nodeFormView(source), all))
  function change(key: string, value: unknown) {
    setDraft({ ...draft, [key]: value })
    operation.clearVerified()
  }
  function render(fields: FieldSpec[]) {
    return (
      <div className="form-grid">
        {fields.map((spec) =>
          spec.key === 'cert_config' ? (
            <NodeCertificateFields
              key={spec.key}
              value={draft.cert_config}
              onChange={(value) => change('cert_config', value)}
            />
          ) : (
            <Field
              key={spec.key}
              spec={{ ...spec, hideRaw: true }}
              value={draft[spec.key]}
              onChange={(value) => change(spec.key, value)}
            />
          ),
        )}
      </div>
    )
  }
  async function save() {
    await operation.run(
      async () => {
        const values = nodeFormChanges(source, parseDraft(draft, all))
        if (source.id != null && values.parent_id === source.id) throw Error('不能将自己设为父节点')
        const visited = new Set([source.id])
        let cursor = values.parent_id
        while (cursor != null) {
          if (visited.has(cursor)) throw Error('父节点引用会形成循环')
          visited.add(cursor)
          cursor = nodes.find((n) => Number(n.id) === Number(cursor))?.parent_id
        }
        return creating ? createNode(api, { ...source, ...values }) : saveNode(api, source, values)
      },
      (saved) => {
        setSource(saved)
        setDraft(fieldsToDraft(nodeFormView(saved), all))
        onSaved(saved)
        onClose()
        toast.success('已保存节点')
      },
    )
  }
  async function reload() {
    setReloading(true)
    try {
      if (source.id == null) {
        await onReloadList()
        onClose()
        return
      }
      const rows = await api.list('server/manage/getNodes')
      const saved = rows.find((n) => n.id === source.id)
      if (!saved) throw Error('节点已不存在')
      setSource(saved)
      setDraft(fieldsToDraft(nodeFormView(saved), all))
      operation.reset()
      onSaved(saved)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '重新加载失败')
    } finally {
      setReloading(false)
    }
  }
  let settings: RecordData | null = null
  try {
    const parsed = JSON.parse(String(draft.protocol_settings))
    if (isRecord(parsed)) settings = parsed
  } catch {}
  let groupIds: unknown[] = [],
    routeIds: unknown[] = []
  try {
    groupIds = JSON.parse(String(draft.group_ids)) ?? []
    routeIds = JSON.parse(String(draft.route_ids)) ?? []
  } catch {}
  const parentOptions: [string, string][] = [
    ['', '无父节点'],
    ...nodes
      .filter((n) => n.id !== source.id)
      .map((n) => [String(n.id), String(n.name)] as [string, string]),
  ]
  const machineOptions: [string, string][] = [
    ['', '不关联机器'],
    ...(machines.data ?? []).map((n) => [String(n.id), String(n.name)] as [string, string]),
  ]
  for (const [key, options] of [
    ['parent_id', parentOptions],
    ['machine_id', machineOptions],
  ] as const)
    if (draft[key] != null && !options.some(([value]) => value === String(draft[key])))
      options.push([String(draft[key]), `ID ${draft[key]}（当前未返回）`])
  if (generatingEch)
    return <EchGenerator pendingDraft={dirty} onClose={() => setGeneratingEch(false)} />
  return (
    <EditorDialog
      size="wide"
      className="editor-dialog-fit"
      title={
        (creating ? '新增节点' : '编辑节点') +
        ' · ' +
        (source.name || String(source.type).toUpperCase())
      }
      description=""
      dirty={dirty}
      busy={operation.busy || reloading}
      blocked={operation.reviewRequired}
      onClose={onClose}
      onSave={save}
      reloadNeeded={operation.reviewRequired || !!operation.error}
      onReload={reload}
      saveLabel={creating ? '创建节点' : '保存更改'}
    >
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="editor-section-tabs">
          <TabsTrigger value="basic">基本信息</TabsTrigger>
          <TabsTrigger value="protocol">协议配置</TabsTrigger>
          <TabsTrigger value="routing">路由与权限</TabsTrigger>
          <TabsTrigger value="advanced">其他设置</TabsTrigger>
          <TabsTrigger value="certificate">证书</TabsTrigger>
        </TabsList>
        <TabsContent value="basic">
          {creating && (
            <div className="mb-5">
              <Field
                spec={{
                  key: 'type',
                  label: '协议类型',
                  options: nodeTypes.map((n) => [n, n.toUpperCase()]),
                }}
                value={source.type}
                onChange={(value) => {
                  protocolDrafts.current[String(source.type)] = String(draft.protocol_settings)
                  const settings =
                    protocolDrafts.current[String(value)] ??
                    JSON.stringify(protocolDefaults(String(value)), null, 2)
                  const next = {
                    ...source,
                    type: value,
                  }
                  setSource(next)
                  setDraft({
                    ...draft,
                    protocol_settings: settings,
                  })
                }}
              />
            </div>
          )}
          {render(
            creating ? basics : basics.filter(({ key }) => key !== 'show' && key !== 'enabled'),
          )}
        </TabsContent>
        <TabsContent value="protocol">
          {settings ? (
            <ProtocolFields
              type={String(source.type)}
              settings={settings}
              echAction={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={operation.busy || operation.reviewRequired}
                  onClick={() => setGeneratingEch(true)}
                >
                  生成 ECH 材料
                </Button>
              }
              onChange={(settings) =>
                change('protocol_settings', JSON.stringify(settings, null, 2))
              }
            />
          ) : (
            <p className="mb-4 text-sm text-destructive">当前协议配置格式无法编辑，原值已保留。</p>
          )}
        </TabsContent>
        <TabsContent value="routing">
          {[groups, routes, machines].map((query, index) =>
            query.error ? (
              <ErrorBox key={index} error={query.error} retry={() => void query.refetch()} />
            ) : null,
          )}
          <div className="form-grid">
            <Field
              spec={{ ...links[0], options: parentOptions }}
              value={draft.parent_id}
              onChange={(value) => change('parent_id', value === '' ? null : Number(value))}
            />
            <Field
              spec={{
                ...links[1],
                options: machineOptions,
                disabled: machines.isPending || !!machines.error,
              }}
              value={draft.machine_id}
              onChange={(value) => change('machine_id', value === '' ? null : Number(value))}
            />
            <fieldset className="contents" disabled={groups.isPending || !!groups.error}>
              <IdChoices
                label="权限组"
                value={groupIds}
                rows={groups.data ?? []}
                stringIds
                onChange={(ids) => change('group_ids', JSON.stringify(ids, null, 2))}
              />
            </fieldset>
            <fieldset className="contents" disabled={routes.isPending || !!routes.error}>
              <IdChoices
                label="引用路由规则"
                value={routeIds}
                rows={routes.data ?? []}
                onChange={(ids) => change('route_ids', JSON.stringify(ids, null, 2))}
              />
            </fieldset>
          </div>
        </TabsContent>
        <TabsContent value="advanced">
          <div className="space-y-5">
            {render(advanced.filter((f) => f.key === 'tags'))}
            <div className="form-grid">
              <Field
                spec={advanced.find((f) => f.key === 'transfer_gib')!}
                value={draft.transfer_gib}
                onChange={(value) => change('transfer_gib', value)}
              />
              <div className="field">
                <Label htmlFor={rateTimeId}>分时倍率</Label>
                <div className="flex h-9 items-center justify-between rounded-md border px-3">
                  <span className="text-sm text-muted-foreground">
                    {draft.rate_time_enable ? '已开启' : '已关闭'}
                  </span>
                  <Switch
                    id={rateTimeId}
                    aria-label="分时倍率"
                    checked={Boolean(draft.rate_time_enable)}
                    disabled={operation.busy || reloading}
                    onCheckedChange={(value) => change('rate_time_enable', value)}
                  />
                </div>
              </div>
            </div>
            {Boolean(draft.rate_time_enable) &&
              render(advanced.filter((f) => f.key === 'rate_time_ranges'))}
            {['custom_outbounds', 'custom_routes']
              .filter(
                (key) =>
                  source[key] != null && (!Array.isArray(source[key]) || source[key].length > 0),
              )
              .map((key) => {
                const field = advanced.find((f) => f.key === key)!
                return (
                  <details key={key} className="rounded-lg border p-4">
                    <summary className="text-sm font-medium">{field.label}</summary>
                    <div className="mt-4">{render([field])}</div>
                  </details>
                )
              })}
          </div>
        </TabsContent>
        <TabsContent value="certificate">
          {render(advanced.filter((f) => f.key === 'cert_config'))}
        </TabsContent>
      </Tabs>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
