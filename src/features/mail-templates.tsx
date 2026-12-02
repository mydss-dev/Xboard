import { useEffect, useRef, useState } from 'react'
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
    [testing, setTesting] = useState(false),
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
  if (testing && source)
    return (
      <MailTestDialog
        kind="template"
        name={source.name}
        label={source.label}
        pendingDraft={dirty}
        onClose={() => setTesting(false)}
      />
    )
  return (
    <EditorDialog
      title={source?.label ?? '邮件模板'}
      description="修改保存后会影响此类型的真实邮件。预览只使用示例变量，不发送邮件。"
      dirty={dirty}
      busy={busy}
      blocked={!source || error !== null || operation.reviewRequired}
      onClose={onClose}
      onReload={() => void load()}
      onSave={() => {
        if (source && window.confirm('保存此邮件模板？后续该类型邮件会使用新主题与正文。'))
          operation.run(
            () => saveMail(api, source, draft),
            (d) => {
              accept(d)
              onSaved()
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
              <Button
                type="button"
                variant="outline"
                disabled={operation.busy || operation.reviewRequired}
                onClick={() => setTesting(true)}
              >
                测试发送
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!source.customized || operation.busy || operation.reviewRequired}
                onClick={() => {
                  if (window.confirm('重置为默认模板？已保存的自定义内容和当前草稿将被替换。'))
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
                <TabsTrigger value="preview">隔离预览</TabsTrigger>
              </TabsList>
              <TabsContent value="source">
                <div className="my-3 rounded-md border p-3 text-sm">
                  <p className="mb-2 font-medium">变量（点击插入正文）</p>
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
                  <p className="mt-2 text-muted-foreground">
                    必需变量需原样包含在正文中；保留 HTML 与未知标记，不会用预览内容覆盖源码。
                  </p>
                </div>
                <label htmlFor="mail-content" className="sr-only">
                  邮件 HTML 源码
                </label>
                <textarea
                  ref={bodyRef}
                  id="mail-content"
                  className="text-area min-h-80 w-full font-mono text-xs"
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
    [testing, setTesting] = useState<{ name: string; label: string } | null>(null),
    q = useQuery({ queryKey: ['mail-templates'], queryFn: ({ signal }) => mailList(api, signal) })
  return (
    <>
      <PageTitle
        title="邮件模板"
        description="管理验证码、通知、到期、流量与邮件登录模板。正文只在编辑窗口加载。"
        actions={<Refresh busy={q.isFetching} onClick={() => void q.refetch()} />}
      />
      <section className="data-panel">
        {q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} retry={() => q.refetch()} />
        ) : !q.data.length ? (
          <Empty />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {['模板', '状态', '更新时间', '操作'].map((v) => (
                  <TableHead key={v}>{v}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.map((row) => (
                <TableRow key={row.name}>
                  <TableCell>
                    <p className="font-medium">{row.label}</p>
                    <p className="text-xs text-muted-foreground">{row.name}</p>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{row.customized ? '自定义' : '默认'}</Badge>
                  </TableCell>
                  <TableCell>{date(row.updatedAt)}</TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setEditing(row.name)}
                      aria-label={'编辑模板 ' + row.name}
                    >
                      编辑
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setTesting({ name: row.name, label: row.label })}
                      aria-label={'测试模板 ' + row.name}
                    >
                      测试发送
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
      <p className="mt-4 text-sm text-muted-foreground">
        重置会删除自定义覆盖并回退默认模板。测试发送使用已保存的模板及后端示例变量。
      </p>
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
