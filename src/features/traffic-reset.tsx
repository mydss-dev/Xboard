import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { ApiError, type RecordData } from '@/api/client'
import { resetSnapshot, resetSingleUser, type ResetSnapshot } from '@/domain/admin-actions'
import { maskedUser } from '@/domain/statistics'
import { date, traffic } from '@/domain/format'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog } from '@/components/editor-dialog'
import { Loading, ErrorBox } from '@/components/common'
import { Input } from '@/components/ui/input'
import { ActionFeedback } from '@/features/admin-action-feedback'
export function TrafficResetDialog({
  id,
  pendingDraft,
  onClose,
  onReset,
}: {
  id: string
  pendingDraft: boolean
  onClose: () => void
  onReset: (user: RecordData) => void
}) {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation()
  const [snapshot, setSnapshot] = useState<ResetSnapshot | null>(null),
    [error, setError] = useState<unknown>(null),
    [loading, setLoading] = useState(true),
    [confirm, setConfirm] = useState('')
  useEffect(() => {
    let active = true
    resetSnapshot(api, id)
      .then((v) => {
        if (active) setSnapshot(v)
      })
      .catch((e) => {
        if (active)
          setError(e instanceof ApiError ? Error('无法读取用户重置资料，请检查连接与权限') : e)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [api, id])
  const frozen = loading || operation.busy || operation.reviewRequired || operation.verified
  return (
    <EditorDialog
      title="手动重置用户流量"
      description={'用户 #' + id}
      dirty={confirm === id}
      navigationDirty={pendingDraft || !!confirm}
      busy={operation.busy}
      blocked={frozen || !snapshot}
      onClose={onClose}
      onSave={async () => {
        if (!snapshot || confirm !== id || frozen) return
        setConfirm('')
        const result = await operation.run(() => resetSingleUser(api, snapshot))
        // Cache refresh failures must not turn a verified reset into a retryable reset.
        if (result) {
          setSnapshot((current) => (current ? { ...current, user: result } : current))
          onReset(result)
          cache.removeQueries({
            queryKey: ['user-detail', Number(id)],
            exact: true,
            type: 'inactive',
          })
          for (const key of [
            'user',
            'reset-logs',
            'reset-counts',
            'user-reset-history',
            'user-traffic',
          ])
            void cache.invalidateQueries({ queryKey: [key] })
        }
      }}
      saveLabel="确认重置此用户流量"
      busyLabel="重置并核对中…"
    >
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : (
        snapshot && (
          <>
            <div className="mb-4 rounded-md border p-4 text-sm">
              <p>
                用户 #{id} · {maskedUser(snapshot.user.email)}
              </p>
              <p>
                上传 {traffic(Number(snapshot.user.u))} / 下载 {traffic(Number(snapshot.user.d))}
              </p>
              <p>
                额度 {traffic(Number(snapshot.user.transfer_enable))} · 到期{' '}
                {snapshot.user.expired_at === null ? '长期有效' : date(snapshot.user.expired_at)}
              </p>
              <p>累计重置 {String(snapshot.user.reset_count)} 次</p>
            </div>
            <p className="mb-4 text-sm">
              将当前上传、下载用量清零，增加重置次数并重新计算下次重置时间；会触发后端重置钩子，不会增加套餐额度。实际资格由后端校验。
            </p>
            {pendingDraft && (
              <p className="mb-4 text-sm">当前未保存资料不会提交，返回后继续保留。</p>
            )}
            <label className="field">
              输入用户 ID {id} 确认
              <Input
                aria-label="重置确认用户ID"
                value={confirm}
                disabled={frozen}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </label>
          </>
        )
      )}
      <ActionFeedback
        operation={operation}
        success="已重新读取用户和新增手动重置日志，用量、重置次数及下次时间核对通过。"
      />
    </EditorDialog>
  )
}
