import { useRef, useState } from 'react'
import { ApiError, type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import {
  bulkMailScope,
  bulkMailPreview,
  queueBulkMail,
  type MailScope,
} from '@/domain/admin-actions'
import { canonical } from '@/domain/records'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog } from '@/components/editor-dialog'
import { ErrorBox, NativeSelect } from '@/components/common'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { ActionFeedback } from '@/features/admin-action-feedback'
export function BulkMailDialog({
  filters,
  summary,
  onClose,
}: {
  filters: RecordData[]
  summary: string
  onClose: () => void
}) {
  const { api } = useSession(),
    loadingRef = useRef(false),
    operation = useOperation(),
    [scope, setScope] = useState<MailScope>('filtered'),
    [ids, setIds] = useState(''),
    [subject, setSubject] = useState(''),
    [content, setContent] = useState(''),
    [confirmation, setConfirmation] = useState('')
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof bulkMailPreview>> | null>(null),
    [previewScope, setPreviewScope] = useState<RecordData | null>(null),
    [loading, setLoading] = useState(false),
    [error, setError] = useState<unknown>(null)
  const frozen = loading || operation.busy || operation.reviewRequired || operation.verified
  function clear() {
    setPreview(null)
    setPreviewScope(null)
    setConfirmation('')
    setError(null)
  }
  async function load() {
    if (frozen || loadingRef.current) return
    loadingRef.current = true
    setLoading(true)
    clear()
    try {
      const payload = bulkMailScope(scope, filters, ids),
        result = await bulkMailPreview(api, payload)
      setPreview(result)
      setPreviewScope(payload)
    } catch (e) {
      setError(e instanceof ApiError ? Error('无法读取邮件收件范围，请检查连接与权限') : e)
    } finally {
      setLoading(false)
      loadingRef.current = false
    }
  }
  return (
    <EditorDialog
      title="用户批量邮件"
      description="向明确范围内的用户排队发送邮件，不受当前列表分页限制。"
      dirty={
        !!preview &&
        preview.count > 0 &&
        confirmation === String(preview.count) &&
        !!subject.trim() &&
        !!content.trim()
      }
      navigationDirty={!!subject || !!content || !!ids}
      busy={loading || operation.busy}
      blocked={operation.reviewRequired || operation.verified}
      onClose={onClose}
      onSave={async () => {
        if (frozen || !preview || !previewScope || confirmation !== String(preview.count)) return
        if (canonical(bulkMailScope(scope, filters, ids)) !== canonical(previewScope)) {
          clear()
          return
        }
        setConfirmation('')
        await operation.run(() => queueBulkMail(api, previewScope, preview, subject, content))
      }}
      saveLabel="提交邮件发送任务"
      busyLabel={loading ? '查询收件范围…' : '提交中…'}
    >
      <fieldset disabled={frozen} className="space-y-4">
        <NativeSelect
          label="邮件收件范围"
          value={scope}
          onChange={(v) => {
            setScope(v as MailScope)
            clear()
          }}
          options={[
            ['filtered', '当前已应用筛选'],
            ['selected', '指定用户ID'],
            ['all', '全部用户'],
          ]}
        />
        <p className="text-sm">
          {scope === 'filtered'
            ? summary
            : scope === 'all'
              ? '全部用户，包括封禁和到期用户；忽略列表筛选。'
              : '指定1–50个用户ID，用逗号或空格分隔；不会自动扩大范围。'}
        </p>
        {scope === 'filtered' && !filters.length && (
          <p className="text-sm">当前没有应用筛选，此范围包含全部用户（含封禁和到期用户）。</p>
        )}
        {scope === 'selected' && (
          <label className="field">
            用户ID
            <Input
              aria-label="邮件用户ID"
              value={ids}
              onChange={(e) => {
                setIds(e.target.value)
                clear()
              }}
            />
          </label>
        )}
        <Button type="button" variant="outline" onClick={() => void load()}>
          预览收件范围
        </Button>
        {preview && (
          <div className="rounded-md border p-3 text-sm">
            <p>
              当前匹配 {preview.count} 位用户
              {preview.count > preview.rows.length ? '，仅展示前20位' : ''}。
            </p>
            <p className="mt-2 break-words">
              {preview.rows.map((r) => '#' + r.id + ' ' + r.email).join('；')}
            </p>
          </div>
        )}
        <label className="field">
          邮件主题
          <Input
            aria-label="批量邮件主题"
            maxLength={255}
            value={subject}
            onChange={(e) => {
              setSubject(e.target.value)
              setConfirmation('')
            }}
          />
        </label>
        <label className="field">
          纯文本正文
          <textarea
            aria-label="批量邮件正文"
            className="text-area min-h-40"
            maxLength={100000}
            value={content}
            onChange={(e) => {
              setContent(e.target.value)
              setConfirmation('')
            }}
          />
        </label>
        <p className="text-sm text-muted-foreground">
          使用后端 notify
          模板，正文按纯文本处理。提交前重查范围；范围并非事务快照，筛选/全部用户可能在提交时发生变化。接口不返回逐人投递结果，超时也可能已有部分任务入队，不能盲目重发。
        </p>
        {preview && (
          <label className="field">
            确认向此范围发送，输入人数 {preview.count}
            <Input
              aria-label="群发确认人数"
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
            />
          </label>
        )}
      </fieldset>
      {error != null && <ErrorBox error={error} />}
      <ActionFeedback
        operation={operation}
        success="后端已确认邮件任务入队；这不代表全部发出或送达，请查看队列与邮件服务日志。"
      />
    </EditorDialog>
  )
}
