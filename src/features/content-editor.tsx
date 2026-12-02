import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import {
  contentDefaults,
  contentDetail,
  contentSummary,
  saveContent,
  shown,
  type ContentKind,
} from '@/domain/content'
import { canonical } from '@/domain/records'
import { fieldsToDraft, changedFields, type FieldSpec } from '@/domain/forms'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { ContentBody } from '@/components/content-body'
import { ErrorBox, Loading, Field } from '@/components/common'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
function basicFields(kind: ContentKind): FieldSpec[] {
  return kind === 'notice'
    ? [
        { key: 'title', label: '标题', required: true },
        { key: 'img_url', label: '封面图片地址', hint: '可留空；仅接受完整 HTTP/HTTPS 地址。' },
        {
          key: 'tags',
          label: '标签（JSON）',
          kind: 'json',
          jsonShape: 'array',
          hint: '字符串数组，例如 ["服务通知"]；允许 null。',
        },
      ]
    : [
        { key: 'title', label: '标题', required: true },
        { key: 'category', label: '分类', required: true },
        {
          key: 'language',
          label: '语言标识',
          required: true,
          hint: '例如 zh-CN、en-US；最多 5 个字符。',
        },
      ]
}
export function ContentEditor({
  kind,
  id,
  popupSupported,
  onClose,
  onSaved,
  onRefresh,
}: {
  kind: ContentKind
  id: unknown | null
  popupSupported: boolean
  onClose: () => void
  onSaved: (row: RecordData) => void
  onRefresh: () => Promise<unknown>
}) {
  const { api } = useSession(),
    [record, setRecord] = useState<RecordData | null>(null),
    [categories, setCategories] = useState<string[]>([]),
    [error, setError] = useState<unknown>(null),
    [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    setRecord(null)
    setError(null)
    ;(async () => {
      try {
        const row =
          id == null ? contentDefaults(kind, popupSupported) : await contentDetail(api, kind, id)
        let options: string[] = []
        if (kind === 'knowledge') {
          try {
            const raw = await api.admin('knowledge/getCategory')
            if (Array.isArray(raw)) options = raw.filter((v): v is string => typeof v === 'string')
          } catch {
            /* 分类可自由输入，不阻止读取文章。 */
          }
        }
        if (active) {
          setRecord(row)
          setCategories(options)
        }
      } catch (e) {
        if (active) setError(e)
      }
    })()
    return () => {
      active = false
    }
  }, [api, kind, id, popupSupported, revision])
  if (!record)
    return (
      <EditorDialog
        title={kind === 'notice' ? '公告编辑' : '文章编辑'}
        description="读取完整内容。"
        dirty={false}
        busy={false}
        onClose={onClose}
      >
        {error ? <ErrorBox error={error} retry={() => setRevision((v) => v + 1)} /> : <Loading />}
      </EditorDialog>
    )
  return (
    <ContentForm
      key={revision}
      kind={kind}
      record={record}
      categories={categories}
      onClose={onClose}
      onSaved={onSaved}
      onRefresh={onRefresh}
    />
  )
}
function ContentForm({
  kind,
  record,
  categories,
  onClose,
  onSaved,
  onRefresh,
}: {
  kind: ContentKind
  record: RecordData
  categories: string[]
  onClose: () => void
  onSaved: (row: RecordData) => void
  onRefresh: () => Promise<unknown>
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [loading, setLoading] = useState(false),
    [reset, setReset] = useState(0)
  const bodyKey = kind === 'notice' ? 'content' : 'body',
    fields = [
      ...basicFields(kind),
      { key: 'show', label: '向用户显示', kind: 'boolean' as const },
      ...(Object.hasOwn(source, 'popup')
        ? [{ key: 'popup', label: '公告弹窗', kind: 'boolean' as const }]
        : []),
      { key: bodyKey, label: '正文', kind: 'textarea' as const, required: true },
    ],
    [draft, setDraft] = useState(() => fieldsToDraft(record, fields)),
    dirty = canonical(draft) !== canonical(fieldsToDraft(source, fields)),
    busy = loading || operation.busy
  function accept(row: RecordData) {
    setSource(row)
    setDraft(fieldsToDraft(row, fields))
    setReset((v) => v + 1)
    onSaved(contentSummary(row))
  }
  async function reload() {
    setLoading(true)
    try {
      if (source.id == null) {
        await onRefresh()
        onClose()
        return
      }
      accept(await contentDetail(api, kind, source.id))
      operation.reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '重新加载失败')
    } finally {
      setLoading(false)
    }
  }
  function save() {
    if (
      (shown(draft.show) || shown(source.show)) &&
      !window.confirm('这次保存涉及向用户显示的内容，请确认正文和发布状态后继续。')
    )
      return
    operation.run(
      () => saveContent(api, kind, source, changedFields(source, draft, fields)),
      (row) => {
        accept(row)
        toast.success('内容已保存，完整原文回读一致')
      },
    )
  }
  function change(key: string, value: unknown) {
    setDraft((d) => ({ ...d, [key]: value }))
    operation.clearVerified()
  }
  return (
    <EditorDialog
      title={(source.id == null ? '新增' : '编辑') + (kind === 'notice' ? '公告' : '文章')}
      description="新建默认隐藏；保存后核对完整内容，发布操作需要确认。"
      dirty={dirty || source.id == null}
      busy={busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      onReload={reload}
      onSave={save}
    >
      <Tabs defaultValue="basic">
        <TabsList className="mb-5">
          <TabsTrigger value="basic">基本信息</TabsTrigger>
          <TabsTrigger value="body">正文</TabsTrigger>
          <TabsTrigger value="publish">发布选项</TabsTrigger>
        </TabsList>
        <TabsContent value="basic">
          <div className="form-grid">
            {basicFields(kind).map((f) =>
              f.key === 'category' ? (
                <div key={f.key} className="field">
                  <Label htmlFor="content-category">分类 *</Label>
                  <Input
                    id="content-category"
                    list="content-categories"
                    value={String(draft.category ?? '')}
                    disabled={busy}
                    onChange={(e) => change('category', e.target.value)}
                  />
                  <datalist id="content-categories">
                    {categories.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                  <p>选择已有分类或输入新分类。</p>
                </div>
              ) : (
                <Field
                  key={f.key}
                  spec={{ ...f, disabled: busy }}
                  value={draft[f.key]}
                  onChange={(v) => change(f.key, v)}
                />
              ),
            )}
          </div>
        </TabsContent>
        <TabsContent value="body">
          <ContentBody
            key={reset}
            value={String(draft[bodyKey] ?? '')}
            disabled={busy}
            onChange={(v) => change(bodyKey, v)}
          />
        </TabsContent>
        <TabsContent value="publish">
          <div className="form-grid">
            <Field
              spec={{ key: 'show', label: '向用户显示', kind: 'boolean', disabled: busy }}
              value={draft.show}
              onChange={(v) => change('show', v)}
            />
            {Object.hasOwn(source, 'popup') && (
              <Field
                spec={{ key: 'popup', label: '公告弹窗', kind: 'boolean', disabled: busy }}
                value={draft.popup}
                onChange={(v) => change('popup', v)}
              />
            )}
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            隐藏内容不出现在用户端。
            {kind === 'notice' && !Object.hasOwn(source, 'popup')
              ? '当前后端未返回弹窗字段，此处不提交弹窗配置。'
              : ''}
          </p>
        </TabsContent>
      </Tabs>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
