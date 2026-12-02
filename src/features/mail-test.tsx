import { useEffect, useState } from 'react'
import { useSession } from '@/app/session'
import { mailTestEmail, sendMailTest } from '@/domain/mail-test'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog } from '@/components/editor-dialog'
import { ErrorBox } from '@/components/common'
import { Input } from '@/components/ui/input'

export function MailTestDialog({
  kind,
  name,
  label,
  pendingDraft = false,
  onClose,
  onBusyChange,
}: {
  kind: 'smtp' | 'template'
  name?: string
  label?: string
  pendingDraft?: boolean
  onClose: () => void
  onBusyChange?: (busy: boolean) => void
}) {
  const { api, profile } = useSession(),
    operation = useOperation()
  const [email, setEmail] = useState(kind === 'smtp' ? (profile?.email ?? '') : '')
  const [consent, setConsent] = useState(false),
    [error, setError] = useState<unknown>(null)
  useEffect(() => {
    onBusyChange?.(operation.busy)
    return () => onBusyChange?.(false)
  }, [operation.busy, onBusyChange])
  const frozen = operation.busy || operation.reviewRequired || operation.verified
  async function send() {
    if (!consent || frozen) return
    let recipient: string
    try {
      recipient = mailTestEmail(kind === 'smtp' ? (profile?.email ?? '') : email)
      setError(null)
    } catch (error) {
      setError(error)
      return
    }
    setConsent(false)
    await operation.run(() =>
      kind === 'smtp'
        ? sendMailTest(api, { kind, email: recipient })
        : sendMailTest(api, { kind, name: name ?? '', email: recipient }),
    )
  }
  return (
    <EditorDialog
      title={kind === 'smtp' ? '发送 SMTP 测试邮件' : '发送模板测试邮件'}
      description={
        kind === 'smtp'
          ? '使用后端已保存的邮件配置，发送给当前管理员。'
          : '模板：' + (label ?? name)
      }
      dirty={consent}
      navigationDirty={pendingDraft || (kind === 'template' && !!email)}
      busy={operation.busy}
      blocked={frozen}
      onClose={onClose}
      onSave={send}
      saveLabel="发送 1 封测试邮件"
      busyLabel="发送中…"
    >
      <p className="mb-4 text-sm text-muted-foreground">
        使用已保存的配置、模板及后端示例变量。当前未保存的修改不会提交，也不会用于本次邮件。
      </p>
      {pendingDraft && (
        <p className="mb-4 rounded-md border p-3 text-sm">
          当前有未保存的草稿，返回后继续保留。测试不会自动保存它。
        </p>
      )}
      <label className="field mb-4">
        {kind === 'smtp' ? '收件邮箱（当前管理员）' : '收件邮箱'}
        <Input
          aria-label="测试收件邮箱"
          type="email"
          value={email}
          readOnly={kind === 'smtp'}
          disabled={frozen}
          autoComplete="off"
          onChange={(e) => {
            setEmail(e.target.value)
            setConsent(false)
            setError(null)
          }}
        />
      </label>
      {kind === 'smtp' && (
        <p className="mb-4 text-sm text-muted-foreground">
          此接口固定使用当前登录管理员的邮箱，不支持指定其他收件人。
        </p>
      )}
      <label className="flex items-start gap-3 text-sm">
        <input
          aria-label="确认发送测试邮件"
          type="checkbox"
          checked={consent}
          disabled={frozen}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-1 shrink-0"
        />
        <span>确认向以上邮箱发送 1 封真实测试邮件。</span>
      </label>
      {error != null && <ErrorBox error={error} />}
      {operation.error != null && <ErrorBox error={operation.error} />}
      {operation.reviewRequired && (
        <p className="mt-4 text-sm">
          已停止本窗口再次发送。请先核对收件箱（含垃圾邮件）和邮件服务日志；重新打开窗口并不代表此前发送失败。
        </p>
      )}
      {operation.verified && (
        <p role="status" className="mt-4 rounded-md border p-3 text-sm">
          后端报告发送成功，请检查收件箱（含垃圾邮件）。此响应不代表邮件已送达。
        </p>
      )}
    </EditorDialog>
  )
}
