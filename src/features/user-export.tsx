import { useRef, useState } from 'react'
import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import { exportUserCsv, type UserExportScope } from '@/domain/user-operations'
import { EditorDialog } from '@/components/editor-dialog'
import { ErrorBox, NativeSelect } from '@/components/common'

export function UserExportDialog({
  filters,
  summary,
  selectedIds = [],
  onClose,
}: {
  filters: RecordData[]
  summary: string
  selectedIds?: number[]
  onClose: () => void
}) {
  const { api } = useSession(),
    running = useRef(false)
  const [scope, setScope] = useState<UserExportScope>(selectedIds.length ? 'selected' : 'filtered'),
    [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null),
    [count, setCount] = useState<number | null>(null)
  async function download() {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    setCount(null)
    try {
      const result = await exportUserCsv(api, scope, filters, selectedIds)
      const url = URL.createObjectURL(result.blob),
        link = document.createElement('a')
      link.href = url
      link.download = 'users_' + new Date().toISOString().replace(/[:.]/g, '-') + '.csv'
      document.body.append(link)
      try {
        link.click()
        setCount(result.count)
      } finally {
        link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
    } catch (error) {
      setError(error)
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return (
    <EditorDialog
      title="导出用户 CSV"
      description="导出范围内的全部记录，不受当前页和每页条数限制。"
      dirty={true}
      busy={busy}
      onClose={onClose}
      onSave={download}
      saveLabel="下载 CSV"
      busyLabel="生成文件中…"
      confirmDiscard={false}
    >
      <NativeSelect
        label="导出范围"
        value={scope}
        onChange={(v) => {
          if (!running.current) {
            setScope(v as UserExportScope)
            setCount(null)
            setError(null)
          }
        }}
        options={[
          ['filtered', '当前已应用筛选'],
          ['all', '全部用户'],
          ...(selectedIds.length
            ? [['selected', '仅选中用户（' + selectedIds.length + '位）'] as [string, string]]
            : []),
        ]}
      />
      <p className="my-4 text-sm">
        {scope === 'selected'
          ? '仅导出已选中的 ' + selectedIds.length + ' 位用户，忽略其他筛选。'
          : scope === 'filtered'
            ? summary
            : '全部用户，忽略列表筛选。'}
        按用户 ID 升序导出。
      </p>
      <p className="text-sm text-muted-foreground">
        文件含邮箱、余额、推广佣金、流量、到期时间、套餐和订阅地址。订阅地址可用于访问订阅，请妥善保管文件。
      </p>
      {error != null && <ErrorBox error={error} />}
      {count !== null && (
        <p role="status" className="mt-4 rounded-md border p-3 text-sm">
          已生成 {count} 条记录并发起下载，请在浏览器下载列表查看。
        </p>
      )}
    </EditorDialog>
  )
}
