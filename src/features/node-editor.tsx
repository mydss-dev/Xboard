import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { isRecord, type RecordData } from '@/api/client'
import { type FieldSpec, fieldsToDraft, parseDraft } from '@/domain/forms'
import { canonical, pick } from '@/domain/records'
import { saveNode, nodeKeys } from '@/domain/node'
import { createNode, nodeTypes, protocolDefaults } from '@/domain/node-operations'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Field, ErrorBox } from '@/components/common'
import { IdChoices } from '@/components/id-choices'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { ProtocolFields } from '@/features/node-protocol'
import { EchGenerator } from '@/features/ech-generator'
import { Button } from '@/components/ui/button'
const basics: FieldSpec[] = [
  { key: 'name', label: '节点名称', required: true },
  { key: 'host', label: '连接地址', required: true },
  { key: 'port', label: '连接端口', required: true, hint: '可保留后端支持的端口范围格式。' },
  { key: 'server_port', label: '服务端口', required: true },
  { key: 'rate', label: '流量倍率', kind: 'number', required: true, min: 0 },
  { key: 'show', label: '对用户显示', kind: 'boolean' },
  { key: 'enabled', label: '节点启用', kind: 'boolean' },
]
const protocol: FieldSpec = {
  key: 'protocol_settings',
  label: '完整协议 JSON',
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
  { key: 'tags', label: '标签', kind: 'json', jsonShape: 'array' },
  { key: 'transfer_enable', label: '节点流量上限（字节）', kind: 'number', min: 0, integer: true },
  { key: 'rate_time_enable', label: '分时倍率', kind: 'boolean' },
  { key: 'rate_time_ranges', label: '分时倍率区间', kind: 'json', jsonShape: 'array' },
  { key: 'custom_outbounds', label: '自定义出站', kind: 'json', jsonShape: 'array' },
  { key: 'custom_routes', label: '自定义规则', kind: 'json', jsonShape: 'array' },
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
    [source, setSource] = useState(node),
    [generatingEch, setGeneratingEch] = useState(false),
    [activeTab, setActiveTab] = useState('basic'),
    [draft, setDraft] = useState(() => fieldsToDraft(node, all))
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
    dirty = creating || canonical(draft) !== canonical(fieldsToDraft(source, all))
  function change(key: string, value: unknown) {
    setDraft({ ...draft, [key]: value })
    operation.clearVerified()
  }
  function render(fields: FieldSpec[]) {
    return (
      <div className="form-grid">
        {fields.map((spec) => (
          <Field
            key={spec.key}
            spec={spec}
            value={draft[spec.key]}
            onChange={(value) => change(spec.key, value)}
          />
        ))}
      </div>
    )
  }
  async function save() {
    await operation.run(
      async () => {
        const values = parseDraft(draft, all)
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
        setDraft(fieldsToDraft(saved, all))
        onSaved(saved)
        toast.success('节点已保存，回读一致')
      },
    )
  }
  async function reload() {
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
      setDraft(fieldsToDraft(saved, all))
      operation.reset()
      onSaved(saved)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '重新加载失败')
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
      title={
        (creating ? '新增节点' : '编辑节点') +
        ' · ' +
        (source.name || String(source.type).toUpperCase())
      }
      description={
        creating
          ? '新节点默认禁用、隐藏，不关联机器；保存后重新查询核对。'
          : 'ID ' + source.id + ' · ' + String(source.type).toUpperCase() + ' · 保留完整高级配置。'
      }
      dirty={dirty}
      busy={operation.busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      onSave={save}
      onReload={reload}
      saveLabel={creating ? '创建并核对' : '保存并核对'}
    >
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="mb-5">
          <TabsTrigger value="basic">基本信息</TabsTrigger>
          <TabsTrigger value="protocol">协议配置</TabsTrigger>
          <TabsTrigger value="routing">路由与权限</TabsTrigger>
          <TabsTrigger value="advanced">高级配置</TabsTrigger>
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
                  if (window.confirm('切换协议会替换当前协议配置，其他设置保留。继续？')) {
                    const next = {
                      ...source,
                      type: value,
                      protocol_settings: protocolDefaults(String(value)),
                    }
                    setSource(next)
                    setDraft({
                      ...draft,
                      protocol_settings: JSON.stringify(next.protocol_settings, null, 2),
                    })
                  }
                }}
              />
            </div>
          )}
          {render(basics)}
        </TabsContent>
        <TabsContent value="protocol">
          <Button
            type="button"
            variant="outline"
            className="mb-4"
            disabled={operation.busy || operation.reviewRequired}
            onClick={() => setGeneratingEch(true)}
          >
            生成 ECH 材料
          </Button>
          {settings ? (
            <ProtocolFields
              type={String(source.type)}
              settings={settings}
              onChange={(settings) =>
                change('protocol_settings', JSON.stringify(settings, null, 2))
              }
            />
          ) : (
            <p className="mb-4 text-sm text-destructive">协议 JSON 无效，请在下方修正。</p>
          )}
          <details className="mt-6 rounded-lg border p-4">
            <summary className="text-sm font-medium">完整协议 JSON</summary>
            <div className="mt-4">
              <Field
                spec={protocol}
                value={draft.protocol_settings}
                onChange={(value) => change('protocol_settings', value)}
              />
            </div>
          </details>
        </TabsContent>
        <TabsContent value="routing">
          {[groups.error, routes.error, machines.error].filter(Boolean).map((error, index) => (
            <ErrorBox key={index} error={error} />
          ))}
          <div className="form-grid">
            <Field
              spec={{ ...links[0], options: parentOptions }}
              value={draft.parent_id}
              onChange={(value) => change('parent_id', value === '' ? null : Number(value))}
            />
            <Field
              spec={{ ...links[1], options: machineOptions }}
              value={draft.machine_id}
              onChange={(value) => change('machine_id', value === '' ? null : Number(value))}
            />
            <IdChoices
              label="权限组"
              value={groupIds}
              rows={groups.data ?? []}
              stringIds
              onChange={(ids) => change('group_ids', JSON.stringify(ids, null, 2))}
            />
            <IdChoices
              label="引用路由规则"
              value={routeIds}
              rows={routes.data ?? []}
              onChange={(ids) => change('route_ids', JSON.stringify(ids, null, 2))}
            />
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            沿用现有规则引用，不在此自动生成出口配置。
          </p>
        </TabsContent>
        <TabsContent value="advanced">
          {render(advanced)}
          <p className="mt-5 text-sm text-muted-foreground">
            其他保留字段：
            {Object.keys(pick(source, nodeKeys))
              .filter((k) => !all.some((f) => f.key === k))
              .join('、')}
          </p>
        </TabsContent>
      </Tabs>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
