import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import { previewUserBan, banUsers, banPreviewRows, type BanPreview } from '@/domain/user-ban'
import { type UserExportScope } from '@/domain/user-operations'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog } from '@/components/editor-dialog'
import { NativeSelect, ErrorBox } from '@/components/common'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { ActionFeedback } from '@/features/admin-action-feedback'
export function UserBanDialog({
  filters,
  ids,
  onClose,
  onBanned,
}: {
  filters: RecordData[]
  ids: number[]
  onClose: () => void
  onBanned: () => void
}) {
  const { api, profile } = useSession(),
    cache = useQueryClient(),
    operation = useOperation()
  const [scope, setScope] = useState<UserExportScope>(ids.length ? 'selected' : 'filtered'),
    [preview, setPreview] = useState<BanPreview | null>(null),
    [confirmation, setConfirmation] = useState('')
  const frozen = operation.busy || operation.reviewRequired || operation.verified
  const ready = !!preview && preview.eligible > 0 && confirmation === String(preview.count)
  return (
    <EditorDialog
      title="批量封禁用户"
      description="封禁普通用户并撤销其登录令牌；解封需在用户详情单独处理。"
      dirty={ready}
      busy={operation.busy}
      blocked={operation.reviewRequired || operation.verified}
      onClose={onClose}
      saveLabel="确认封禁本批用户"
      onSave={async () => {
        if (!ready || !preview || frozen) return
        setConfirmation('')
        const result = await operation.run(() => banUsers(api, preview, profile?.email ?? ''))
        if (result) {
          onBanned()
          void cache.invalidateQueries({ queryKey: ['user'] })
        }
      }}
    >
      <fieldset disabled={frozen} className="min-w-0 space-y-4">
        <NativeSelect
          label="封禁范围"
          value={scope}
          onChange={(v) => {
            setScope(v as UserExportScope)
            setPreview(null)
            setConfirmation('')
            operation.reset()
          }}
          options={[
            ['filtered', '当前已应用筛选'],
            ...(ids.length
              ? [['selected', '仅选中用户（' + ids.length + '位）'] as [string, string]]
              : []),
            ['all', '全部用户'],
          ]}
        />
        <p className="text-sm">
          最多500位；会读取完整范围并逐项核对。包含管理员、员工或当前账号时停止，不会自动排除后继续执行。无筛选时范围等于全部用户。
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={async () => {
            setPreview(null)
            setConfirmation('')
            await operation.run(async () => {
              setPreview(await previewUserBan(api, scope, filters, ids, profile?.email ?? ''))
            })
            operation.clearVerified()
          }}
        >
          预览封禁范围
        </Button>
        {preview && (
          <div className="rounded-md border p-3 text-sm">
            <p>
              本批 {preview.count} 位，新增封禁 {preview.eligible} 位；已封禁{' '}
              {preview.count - preview.eligible} 位。
            </p>
            <p className="mt-2 break-words">
              {banPreviewRows(preview)
                .slice(0, 20)
                .map((r) => '#' + r.id + ' ' + r.email)
                .join('；')}
              {preview.count > 20 ? '；仅展示前20位，核对覆盖全部' : ''}
            </p>
          </div>
        )}
        <label className="field">
          输入本批人数确认
          <Input
            aria-label="封禁确认人数"
            value={confirmation}
            disabled={!preview}
            onChange={(e) => setConfirmation(e.target.value)}
          />
        </label>
      </fieldset>
      {operation.error != null && <ErrorBox error={operation.error} />}
      <ActionFeedback
        operation={{ ...operation, error: null }}
        success="已逐项回读确认本批用户均已封禁。后端按原规则撤销登录令牌；此处不承诺现有节点连接立即断开。"
      />
    </EditorDialog>
  )
}
