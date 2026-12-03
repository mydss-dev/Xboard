import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil } from 'lucide-react'
import { toast } from 'sonner'
import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import {
  contentList,
  contentSummary,
  removeContent,
  sortContent,
  toggleContent,
  shown,
  type ContentKind,
} from '@/domain/content'
import { upsertRecord } from '@/domain/records'
import { date, text } from '@/domain/format'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { ContentEditor } from '@/features/content-editor'
import {
  PageTitle,
  Refresh,
  SearchBox,
  NativeSelect,
  Pager,
  Loading,
  ErrorBox,
  Empty,
} from '@/components/common'
import { ActionSelect } from '@/components/action-select'
import { OperationFeedback } from '@/components/editor-dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
export function ContentPage({ kind }: { kind: ContentKind }) {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation(),
    [search, setSearch] = useState(''),
    [state, setState] = useState('all'),
    [category, setCategory] = useState('all'),
    [page, setPage] = useState(1),
    [size, setSize] = useState(20),
    [editing, setEditing] = useState<{ id: unknown | null } | null>(null),
    key = ['content', kind]
  useUnsaved(false, operation.busy)
  const q = useQuery({ queryKey: key, queryFn: () => contentList(api, kind) }),
    all = q.data ?? [],
    rows = all.filter(
      (r) =>
        (!search ||
          `${r.id} ${r.title} ${r.category ?? ''}`.toLowerCase().includes(search.toLowerCase())) &&
        (state === 'all' || shown(r.show) === (state === 'shown')) &&
        (category === 'all' || r.category === category),
    ),
    current = Math.min(page, Math.max(1, Math.ceil(rows.length / size))),
    blocked = operation.busy || operation.reviewRequired,
    popupSupported = all.some((r) => Object.hasOwn(r, 'popup')),
    filtered = !!search || state !== 'all' || category !== 'all',
    title = kind === 'notice' ? '公告' : '知识库'
  async function refresh() {
    const r = await q.refetch()
    if (r.error) throw r.error
    operation.reset()
  }
  const accept = (row: RecordData) => {
    cache.setQueryData<RecordData[]>(key, (old) => upsertRecord(old, contentSummary(row)))
    void q.refetch()
  }
  const acceptRows = (data: RecordData[]) => {
    cache.setQueryData(key, data)
  }
  function toggle(row: RecordData) {
    if (
      window.confirm(
        `${shown(row.show) ? '隐藏' : '发布'}「${row.title}」？${shown(row.show) ? '用户端将不再显示。' : '内容将对用户可见，请先核对正文。'}`,
      )
    )
      operation.run(() => toggleContent(api, kind, row), acceptRows)
  }
  function drop(row: RecordData) {
    if (window.confirm(`永久删除「${row.title}」？此操作不可撤回。`))
      operation.run(
        () => removeContent(api, kind, row),
        (data) => {
          acceptRows(data)
          toast.success('内容删除已回读确认')
        },
      )
  }
  function move(row: RecordData, delta: number) {
    const ids = all.map((r) => r.id),
      i = ids.indexOf(row.id)
    if (i + delta < 0 || i + delta >= ids.length) return
    ;[ids[i], ids[i + delta]] = [ids[i + delta], ids[i]]
    if (window.confirm('保存完整内容列表的顺序？这会影响用户端展示顺序。'))
      operation.run(() => sortContent(api, kind, all, ids), acceptRows)
  }
  return (
    <>
      <PageTitle
        title={title}
        description={
          kind === 'notice'
            ? '管理公告正文、封面、标签与发布状态。'
            : '管理完整文章、分类、语言与发布状态。'
        }
        actions={
          <>
            <Refresh
              busy={q.isFetching || operation.busy}
              onClick={() => refresh().catch((e) => toast.error(e.message))}
            />
            <Button disabled={blocked} onClick={() => setEditing({ id: null })}>
              <Plus size={16} />
              新增{kind === 'notice' ? '公告' : '文章'}
            </Button>
          </>
        }
      />
      <OperationFeedback operation={operation} />
      <section className="data-panel">
        <div className="toolbar">
          <SearchBox
            placeholder="搜索标题、分类或 ID"
            value={search}
            onChange={(v) => {
              setSearch(v)
              setPage(1)
            }}
          />
          <NativeSelect
            label="内容状态"
            value={state}
            onChange={(v) => {
              setState(v)
              setPage(1)
            }}
            options={[
              ['all', '全部状态'],
              ['shown', '已发布'],
              ['hidden', '已隐藏'],
            ]}
          />
          {kind === 'knowledge' && (
            <NativeSelect
              label="文章分类"
              value={category}
              onChange={(v) => {
                setCategory(v)
                setPage(1)
              }}
              options={[
                ['all', '全部分类'],
                ...[...new Set(all.map((r) => String(r.category ?? '')))]
                  .filter(Boolean)
                  .map((c) => [c, c] as [string, string]),
              ]}
            />
          )}
          <p className="ml-auto text-xs text-muted-foreground">全部结果内筛选；排序需清除筛选。</p>
        </div>
        {q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} />
        ) : !rows.length ? (
          <Empty filtered={!!search || state !== 'all' || category !== 'all'} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {['标题', kind === 'notice' ? '标签' : '分类', '状态', '更新于', '操作'].map(
                  (t) => (
                    <TableHead key={t}>{t}</TableHead>
                  ),
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice((current - 1) * size, current * size).map((r) => (
                <TableRow key={String(r.id)}>
                  <TableCell className="max-w-sm whitespace-normal">
                    <strong className="font-medium">{text(r.title)}</strong>
                    <span className="cell-meta">ID {text(r.id)}</span>
                  </TableCell>
                  <TableCell className="max-w-48 whitespace-normal">
                    {kind === 'notice'
                      ? Array.isArray(r.tags)
                        ? r.tags.map(String).join('、') || '—'
                        : '—'
                      : text(r.category)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={shown(r.show) ? 'secondary' : 'outline'}>
                      {shown(r.show) ? '已发布' : '已隐藏'}
                    </Badge>
                  </TableCell>
                  <TableCell>{date(r.updated_at)}</TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={blocked}
                        aria-label={'编辑内容 ' + r.title}
                        onClick={() => setEditing({ id: r.id })}
                      >
                        <Pencil size={14} />
                        编辑
                      </Button>
                      <ActionSelect
                        label={'内容 ' + r.title + ' 更多操作'}
                        disabled={blocked}
                        actions={[
                          { label: shown(r.show) ? '隐藏内容' : '发布内容', run: () => toggle(r) },
                          {
                            label: '上移',
                            disabled: filtered || r.id === all[0]?.id,
                            run: () => move(r, -1),
                          },
                          {
                            label: '下移',
                            disabled: filtered || r.id === all.at(-1)?.id,
                            run: () => move(r, 1),
                          },
                          { label: '删除内容', disabled: shown(r.show), run: () => drop(r) },
                        ]}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {!q.error && (
          <Pager
            page={current}
            size={size}
            total={rows.length}
            onPage={setPage}
            onSize={(v) => {
              setSize(v)
              setPage(1)
            }}
          />
        )}
      </section>
      {editing && (
        <ContentEditor
          kind={kind}
          id={editing.id}
          popupSupported={popupSupported}
          onClose={() => setEditing(null)}
          onSaved={accept}
          onRefresh={refresh}
        />
      )}
    </>
  )
}
