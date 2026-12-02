import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import {
  ticketDetail,
  ticketActor,
  ticketSummary,
  replyTicket,
  closeTicket,
  matchingReply,
} from '@/domain/ticket'
import { date, text } from '@/domain/format'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Loading, ErrorBox } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
export function TicketDialog({
  id,
  onClose,
  onChanged,
}: {
  id: unknown
  onClose: () => void
  onChanged: (row: RecordData) => void
}) {
  const { api } = useSession(),
    [loaded, setLoaded] = useState<{ record: RecordData; actor: number } | null>(null),
    [error, setError] = useState<unknown>(null),
    [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    setLoaded(null)
    setError(null)
    Promise.all([ticketDetail(api, id), ticketActor(api)])
      .then(([record, actor]) => {
        if (active) setLoaded({ record, actor })
      })
      .catch((e) => {
        if (active) setError(e)
      })
    return () => {
      active = false
    }
  }, [api, id, revision])
  if (!loaded)
    return (
      <EditorDialog
        title={'工单 #' + id}
        description="读取完整会话和当前回复账号。"
        dirty={false}
        busy={false}
        onClose={onClose}
      >
        {error ? <ErrorBox error={error} retry={() => setRevision((v) => v + 1)} /> : <Loading />}
      </EditorDialog>
    )
  return (
    <Conversation
      key={revision}
      initial={loaded.record}
      actor={loaded.actor}
      onClose={onClose}
      onChanged={onChanged}
    />
  )
}
function Conversation({
  initial,
  actor,
  onClose,
  onChanged,
}: {
  initial: RecordData
  actor: number
  onClose: () => void
  onChanged: (row: RecordData) => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [record, setRecord] = useState(initial),
    [draft, setDraft] = useState(''),
    [loading, setLoading] = useState(false),
    [notice, setNotice] = useState(''),
    busy = loading || operation.busy,
    open = record.status === 0,
    messages = record.messages as RecordData[],
    user = record.user as RecordData | undefined
  function accept(fresh: RecordData) {
    setRecord(fresh)
    onChanged(ticketSummary(fresh))
  }
  async function reload() {
    setLoading(true)
    try {
      const fresh = await ticketDetail(api, record.id),
        found = draft.trim() ? matchingReply(record, fresh, actor, draft) : []
      setNotice(
        found.length > 1
          ? '发现多条相同的新回复，请核对重复消息，不要重发原文。'
          : found.length === 1
            ? '刚才的回复已在会话中找到，请勿再次发送。'
            : operation.reviewRequired
              ? '已重新读取，请先核对消息内容与状态再继续。'
              : '',
      )
      accept(fresh)
      setDraft('')
      operation.reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '重新读取失败')
    } finally {
      setLoading(false)
    }
  }
  function reply() {
    if (!draft.trim()) {
      toast.error('回复不能为空')
      return
    }
    if (
      !window.confirm(`向工单 #${record.id} 的发起人发送这条回复？后端可能同时发送邮件和插件通知。`)
    )
      return
    operation.run(
      () => replyTicket(api, record, actor, draft),
      (fresh) => {
        accept(fresh)
        setDraft('')
        setNotice('')
        toast.success('回复已发送，消息与状态回读一致')
      },
    )
  }
  function close() {
    if (draft.trim()) {
      toast.error('请先发送或清空回复草稿，再结束工单')
      return
    }
    if (!window.confirm('结束工单 #' + record.id + '？当前接口未提供重新开启操作。')) return
    operation.run(
      () => closeTicket(api, record),
      (fresh) => {
        accept(fresh)
        setDraft('')
        setNotice('')
        toast.success('工单已结束，关闭状态和对话已核对')
      },
    )
  }
  return (
    <EditorDialog
      title={'工单 #' + record.id + ' · ' + record.subject}
      description="查看完整对话；发送后重新读取消息与状态，结果未知时先核对。"
      dirty={!!draft}
      busy={busy}
      blocked={operation.reviewRequired || !open}
      onClose={onClose}
      onReload={reload}
      onSave={open ? reply : undefined}
      saveLabel="发送回复并核对"
    >
      <div className="mb-5 flex flex-wrap items-center gap-3 text-sm">
        <Badge variant={open ? 'secondary' : 'outline'}>{open ? '处理中' : '已关闭'}</Badge>
        <span>
          用户 #{text(record.user_id)} · {text(user?.email)}
        </span>
        <span className="text-muted-foreground">更新于 {date(record.updated_at)}</span>
        <Button
          type="button"
          className="ml-auto"
          size="sm"
          variant="outline"
          disabled={!open || busy || operation.reviewRequired || !!draft.trim()}
          onClick={close}
        >
          结束工单
        </Button>
      </div>
      <ol className="ticket-thread" aria-label="工单对话">
        {messages.map((m) => {
          const fromUser = m.user_id === record.user_id
          return (
            <li
              key={String(m.id)}
              className={fromUser ? 'ticket-message' : 'ticket-message ticket-admin'}
            >
              <div className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <strong className="text-foreground">
                  {fromUser ? '发起人' : '客服'}
                  {m.user_id === actor ? '（当前账号）' : ''}
                </strong>
                <span>#{text(m.id)}</span>
                <time>{date(m.created_at)}</time>
              </div>
              <p className="whitespace-pre-wrap break-words text-sm leading-7">
                {String(m.message)}
              </p>
            </li>
          )
        })}
      </ol>
      {!messages.length && <p className="mb-5 text-sm text-muted-foreground">当前没有对话消息。</p>}
      {open ? (
        <div className="field mt-6">
          <label className="font-medium" htmlFor="ticket-reply-draft">
            回复内容
          </label>
          <textarea
            id="ticket-reply-draft"
            className="text-area"
            rows={5}
            disabled={busy || operation.reviewRequired}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value)
              setNotice('')
              operation.clearVerified()
            }}
          />
          <p>
            发送给工单发起人；消息按纯文本展示，保留换行。
            {actor === record.user_id ? '当前账号也是发起人，后端会将回复记作用户消息。' : ''}
          </p>
        </div>
      ) : (
        <p className="mt-5 rounded-md border p-3 text-sm text-muted-foreground">
          此工单已关闭，回复与结束操作已停用。当前管理 API 没有重新开启接口。
        </p>
      )}
      {notice && (
        <p role="status" className="mt-4 text-sm">
          {notice}
        </p>
      )}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
