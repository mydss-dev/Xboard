import { useEffect, useState } from 'react'
import { ApiError, type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import { telegramSettings, registerTelegramWebhook } from '@/domain/admin-actions'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog } from '@/components/editor-dialog'
import { ErrorBox, Loading } from '@/components/common'
import { ActionFeedback } from '@/features/admin-action-feedback'
export function TelegramWebhookDialog({
  pendingDraft,
  onClose,
  onBusyChange,
}: {
  pendingDraft: boolean
  onClose: () => void
  onBusyChange: (busy: boolean) => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [settings, setSettings] = useState<RecordData | null>(null),
    [loading, setLoading] = useState(true),
    [consent, setConsent] = useState(false),
    [error, setError] = useState<unknown>(null)
  useEffect(() => {
    let active = true
    api
      .admin('config/fetch')
      .then((d) => {
        if (active) setSettings(telegramSettings(d))
      })
      .catch((e) => {
        if (active)
          setError(e instanceof ApiError ? Error('无法读取Telegram设置，请检查连接与权限') : e)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [api])
  useEffect(() => {
    onBusyChange(operation.busy)
    return () => onBusyChange(false)
  }, [operation.busy, onBusyChange])
  const frozen = loading || operation.busy || operation.reviewRequired || operation.verified
  return (
    <EditorDialog
      title="注册 Telegram Webhook"
      description="使用后端已保存的机器人Token和回调地址。"
      dirty={consent}
      navigationDirty={pendingDraft || consent}
      busy={operation.busy}
      blocked={frozen || !settings}
      onClose={onClose}
      onSave={async () => {
        if (!settings || !consent || frozen) return
        setConsent(false)
        await operation.run(() => registerTelegramWebhook(api, settings))
      }}
      saveLabel="注册 Webhook"
      busyLabel="注册中…"
    >
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : (
        <>
          <p className="mb-4 text-sm">
            会向 Telegram
            注册回调并尝试注册机器人命令，可能替换机器人原有的回调地址。使用已保存配置，不会保存当前草稿。Token及带验证参数的回调地址不在此展示。
          </p>
          {pendingDraft && (
            <p className="mb-4 text-sm">
              当前设置有未保存修改，返回后继续保留；需要使用新配置时，请先返回保存。
            </p>
          )}
          <label className="flex items-start gap-3 text-sm">
            <input
              aria-label="确认注册Webhook"
              type="checkbox"
              checked={consent}
              disabled={frozen}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>确认使用已保存配置注册或替换此机器人的 Webhook。</span>
          </label>
        </>
      )}
      <ActionFeedback
        operation={operation}
        success="后端报告Webhook注册成功；未获得Telegram独立查询回执或命令注册结果，请在Telegram核对实际回调。"
      />
    </EditorDialog>
  )
}
