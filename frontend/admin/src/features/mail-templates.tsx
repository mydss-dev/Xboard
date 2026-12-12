import { RowActions } from '@/components/row-actions'
import { confirmAction } from '@/components/confirm-action'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import {
  mailList,
  mailDetail,
  saveMail,
  resetMail,
  renderMailSample,
  type MailDetail,
} from '@/domain/mail'
import { mailPreviewDocument } from '@/domain/mail-preview'
import { date } from '@/domain/format'
import { useOperation } from '@/hooks/use-operation'
import { PageTitle, Refresh, ErrorBox, Loading, Empty } from '@/components/common'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { MailTestDialog } from '@/features/mail-test'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
function MailEditor({
  name,
  onClose,
  onSaved,
}: {
  name: string
  onClose: () => void
  onSaved: () => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState<MailDetail | null>(null),
    [draft, setDraft] = useState({ subject: '', content: '' }),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<unknown>(null),
    [tab, setTab] = useState('source'),
    bodyRef = useRef<HTMLTextAreaElement>(null)
  const accept = (d: MailDetail) => {
    setSource(d)
    setDraft({ subject: d.subject, content: d.content })
    setError(null)
  }
  const load = async (signal?: AbortSignal) => {
    setLoading(true)
    try {
      const d = await mailDetail(api, name, signal)
      if (!signal?.aborted) {
        accept(d)
        operation.reset()
      }
    } catch (e) {
      if (!signal?.aborted) setError(e)
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }
  useEffect(() => {
    const c = new AbortController()
    void load(c.signal)
    return () => c.abort()
  }, [api, name])
  const dirty =
      source !== null && (source.subject !== draft.subject || source.content !== draft.content),
    busy = loading || operation.busy
  return (
    <EditorDialog
      stableLayout
      size="wide"
      title={source?.label ?? '邮件模板'}
      description=""
      dirty={dirty}
      busy={busy}
      blocked={!source || error !== null || operation.reviewRequired}
      onClose={onClose}
      reloadNeeded={operation.reviewRequired || !!operation.error || error !== null}
      onReload={() => void load()}
      auxiliaryActions={
        source?.customized &&
        !loading &&
        error === null && (
          <div className="flex flex-wrap gap-2">
            {' '}
            <Button
              type="button"
              variant="outline"
              disabled={operation.busy || operation.reviewRequired}
              onClick={async () => {
                if (
                  await confirmAction({
                    title: '恢复默认模板？',
                    description: '重置为默认模板？已保存的自定义内容和当前草稿将被替换。',
                    confirmLabel: '恢复默认模板',
                    destructive: false,
                  })
                )
                  operation.run(
                    () => resetMail(api, source),
                    (d) => {
                      accept(d)
                      onSaved()
                    },
                  )
              }}
            >
              重置为默认
            </Button>
          </div>
        )
      }
      onSave={async () => {
        if (source)
          operation.run(
            () => saveMail(api, source, draft),
            (d) => {
              accept(d)
              onSaved()
              onClose()
              toast.success('已保存邮件模板')
            },
          )
      }}
    >
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : (
        source && (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <Badge variant="outline">{source.customized ? '自定义模板' : '默认模板'}</Badge>
            </div>
            <div className="field mb-5">
              <label htmlFor="mail-subject">邮件主题</label>
              <Input
                id="mail-subject"
                maxLength={255}
                value={draft.subject}
                disabled={operation.busy}
                onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
              />
            </div>
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList>
                <TabsTrigger value="source">HTML 源码</TabsTrigger>
                <TabsTrigger value="preview">预览</TabsTrigger>
              </TabsList>
              <TabsContent value="source">
                <div className="mail-variable-toolbar">
                  <span className="text-sm text-muted-foreground">插入变量</span>
                  <div className="flex flex-wrap gap-2">
                    {[...source.required, ...source.optional].map((v) => (
                      <Button
                        key={v}
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={operation.busy}
                        onClick={() => {
                          const el = bodyRef.current,
                            start = el?.selectionStart ?? draft.content.length,
                            end = el?.selectionEnd ?? start,
                            token = '{{' + v + '}}'
                          setDraft({
                            ...draft,
                            content:
                              draft.content.slice(0, start) + token + draft.content.slice(end),
                          })
                          requestAnimationFrame(() => {
                            el?.focus()
                            el?.setSelectionRange(start + token.length, start + token.length)
                          })
                        }}
                      >
                        {'{{' + v + '}}'}
                        {source.required.includes(v) ? ' · 必需' : ''}
                      </Button>
                    ))}
                  </div>
                </div>
                <label htmlFor="mail-content" className="sr-only">
                  邮件 HTML 源码
                </label>
                <textarea
                  ref={bodyRef}
                  id="mail-content"
                  className="text-area mail-source w-full font-mono text-xs"
                  style={{ minHeight: 'clamp(16rem, 38dvh, 24rem)' }}
                  spellCheck={false}
                  value={draft.content}
                  disabled={operation.busy}
                  onChange={(e) => setDraft({ ...draft, content: e.target.value })}
                />
              </TabsContent>
              <TabsContent value="preview">
                <p className="my-3 text-sm text-muted-foreground">
                  主题示例：{renderMailSample(draft.subject)}
                </p>
                <p className="mb-3 text-sm text-muted-foreground">
                  脚本、表单、外链跳转及远程资源均禁用；邮件客户端的最终排版可能不同。
                </p>
                <iframe
                  title="邮件模板隔离预览"
                  sandbox=""
                  referrerPolicy="no-referrer"
                  srcDoc={mailPreviewDocument(draft.content)}
                  className="h-[420px] w-full rounded-md border bg-white"
                />
              </TabsContent>
            </Tabs>
            <OperationFeedback operation={operation} />
          </>
        )
      )}
    </EditorDialog>
  )
}
export function MailTemplates() {
  const { api } = useSession(),
    cache = useQueryClient(),
    [editing, setEditing] = useState<string | null>(null),
    [testing, setTesting] = useState<{
      name: string
      label: string
    } | null>(null),
    q = useQuery({ queryKey: ['mail-templates'], queryFn: ({ signal }) => mailList(api, signal) })
  return (
    <>
      <PageTitle
        title="邮件模板"
        description=""
        actions={
          <Refresh errors={[q.error]} busy={q.isFetching} onClick={() => void q.refetch()} />
        }
      />
      <section className="data-panel">
        {q.isPending ? (
          <Loading />
        ) : q.isLoadingError ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !q.data.length ? (
          <Empty />
        ) : (
          <Table columns={['text', 'text', 'status', 'text', 'actions']}>
            <TableHeader>
              <TableRow>
                {['模板名称', '标识', '状态', '更新时间', '操作'].map((v) => (
                  <TableHead key={v}>{v}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.map((row) => (
                <TableRow key={row.name}>
                  <TableCell>
                    <span className="font-medium">{row.label}</span>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{row.name}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{row.customized ? '自定义' : '默认'}</Badge>
                  </TableCell>
                  <TableCell>{date(row.updatedAt)}</TableCell>
                  <TableCell className="row-actions-cell">
                    <RowActions
                      label={'编辑模板 ' + row.name}
                      actions={[
                        { label: '编辑信息', run: () => setEditing(row.name) },
                        {
                          label: '测试发送',
                          run: () => setTesting({ name: row.name, label: row.label }),
                        },
                      ]}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
      {editing && (
        <MailEditor
          key={editing}
          name={editing}
          onClose={() => setEditing(null)}
          onSaved={() => void cache.invalidateQueries({ queryKey: ['mail-templates'] })}
        />
      )}
      {testing && (
        <MailTestDialog
          kind="template"
          name={testing.name}
          label={testing.label}
          onClose={() => setTesting(null)}
        />
      )}
    </>
  )
}
