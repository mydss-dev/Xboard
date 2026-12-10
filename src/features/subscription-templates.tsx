import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { isRecord, type RecordData, type XboardApi } from '@/api/client'
import { useSession } from '@/app/session'
import { Empty, ErrorBox, Loading, PageTitle, Refresh } from '@/components/common'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { saveConfig } from '@/domain/config'
import { configKnown } from '@/domain/config-fields'
import { useOperation } from '@/hooks/use-operation'

const prefix = 'subscribe_template_'
const names: Record<string, string> = {
  singbox: 'sing-box',
  clash: 'Clash',
  clashmeta: 'Clash Meta',
  stash: 'Stash',
  surge: 'Surge',
  surfboard: 'Surfboard',
}
const queryKey = ['subscription-templates'] as const

function templateRows(source: RecordData) {
  const group = source.subscribe_template
  if (!isRecord(group)) throw Error('后端未返回订阅模板')
  return Object.entries(group)
    .filter(([key]) => key.startsWith(prefix) && configKnown(key))
    .map(([key, value]) => {
      if (value != null && typeof value !== 'string') throw Error('订阅模板内容格式不匹配')
      const name = names[key.slice(prefix.length)] ?? key.slice(prefix.length)
      return { key, name, value: value ?? '', json: key === prefix + 'singbox' }
    })
}
type Template = ReturnType<typeof templateRows>[number]

async function loadTemplates(api: XboardApi, signal?: AbortSignal) {
  const source = await api.admin('config/fetch', undefined, { signal })
  if (!isRecord(source)) throw Error('配置格式不匹配')
  return { source, rows: templateRows(source) }
}
type TemplateData = Awaited<ReturnType<typeof loadTemplates>>

function TemplateEditor({
  record,
  source,
  onClose,
  onLoaded,
}: {
  record: Template
  source: RecordData
  onClose: () => void
  onLoaded: (data: TemplateData) => void
}) {
  const { api } = useSession()
  const [origin, setOrigin] = useState({ record, source })
  const [draft, setDraft] = useState(record.value)
  const [reloading, setReloading] = useState(false)
  const [reloadError, setReloadError] = useState<unknown>(null)
  const operation = useOperation()
  const stale =
    operation.error instanceof Error &&
    operation.error.message === '配置已被其他操作更新，请重新加载'
  async function reload() {
    setReloading(true)
    setReloadError(null)
    try {
      const fresh = await loadTemplates(api)
      const current = fresh.rows.find((row) => row.key === record.key)
      if (!current) throw Error('该模板已不存在')
      onLoaded(fresh)
      setOrigin({ record: current, source: fresh.source })
      setDraft(current.value)
      operation.reset()
    } catch (error) {
      setReloadError(error)
    } finally {
      setReloading(false)
    }
  }

  return (
    <EditorDialog
      title={`编辑 ${record.name} 模板`}
      description={record.json ? '填写有效的 JSON 对象。' : '按原文本保存，不替换变量。'}
      size="wide"
      confirmDiscard
      dirty={draft !== origin.record.value}
      busy={operation.busy || reloading}
      blocked={operation.reviewRequired || stale}
      reloadNeeded={operation.reviewRequired || stale}
      onReload={() => void reload()}
      onClose={onClose}
      saveLabel="保存模板"
      onSave={() =>
        void operation.run(
          () => saveConfig(api, origin.source, { [record.key]: draft }),
          (saved) => {
            onLoaded({ source: saved, rows: templateRows(saved) })
            onClose()
            toast.success('已保存订阅模板')
          },
        )
      }
    >
      <label className="grid gap-2 text-sm font-medium">
        模板内容
        <Textarea
          aria-label="模板内容"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          wrap="off"
          className="h-[46dvh] min-h-40 max-w-full resize-y overflow-auto font-mono text-sm leading-6"
        />
      </label>
      <OperationFeedback operation={operation} />
      {reloadError != null && <ErrorBox error={reloadError} />}
    </EditorDialog>
  )
}

export function SubscriptionTemplates() {
  const { api } = useSession()
  const cache = useQueryClient()
  const [editing, setEditing] = useState<{ record: Template; source: RecordData } | null>(null)
  const q = useQuery({ queryKey, queryFn: ({ signal }) => loadTemplates(api, signal) })
  return (
    <>
      <PageTitle
        title="订阅模板"
        description=""
        actions={
          <Refresh errors={[q.error]} busy={q.isFetching} onClick={() => void q.refetch()} />
        }
      />
      <section className="data-panel">
        {q.isPending ? (
          <Loading />
        ) : q.isError ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !q.data.rows.length ? (
          <Empty />
        ) : (
          <Table columns={['text', 'actions']} className="min-w-0">
            <TableHeader>
              <TableRow>
                <TableHead>模板名称</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.rows.map((record) => (
                <TableRow key={record.key}>
                  <TableCell className="font-medium">{record.name}</TableCell>
                  <TableCell className="row-actions-cell">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`编辑 ${record.name} 模板`}
                      onClick={() => setEditing({ record, source: q.data.source })}
                    >
                      编辑
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
      {editing && (
        <TemplateEditor
          key={editing.record.key}
          {...editing}
          onClose={() => setEditing(null)}
          onLoaded={(data) => cache.setQueryData(queryKey, data)}
        />
      )}
    </>
  )
}
