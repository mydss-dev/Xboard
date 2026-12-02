import { type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { ErrorBox } from '@/components/common'
import { useUnsaved } from '@/hooks/use-unsaved'
export function OperationFeedback({
  operation,
}: {
  operation: { error: unknown; reviewRequired: boolean; verified: boolean }
}) {
  return (
    <>
      {operation.error != null && <ErrorBox error={operation.error} />}{' '}
      {operation.reviewRequired && (
        <p className="mt-3 text-sm text-muted-foreground">
          操作可能已经生效。请重新加载核对后再继续，避免重复提交。新增记录请先在列表中查找，勿再次创建。
        </p>
      )}
      {operation.verified && (
        <p role="status" className="mt-4 rounded-md border p-3 text-sm">
          操作已完成，并已重新查询核对。
        </p>
      )}
    </>
  )
}
export function EditorDialog({
  title,
  description,
  dirty,
  busy,
  blocked,
  onClose,
  onSave,
  onReload,
  children,
  saveLabel = '保存并核对',
  busyLabel = '处理并核对中…',
  confirmDiscard = true,
  navigationDirty,
}: {
  title: string
  description: string
  dirty: boolean
  busy: boolean
  blocked?: boolean
  onClose: () => void
  onSave?: () => void
  onReload?: () => void
  children: ReactNode
  saveLabel?: string
  busyLabel?: string
  confirmDiscard?: boolean
  navigationDirty?: boolean
}) {
  useUnsaved((navigationDirty ?? dirty) && confirmDiscard, busy)
  function close() {
    if (busy) return
    if (dirty && confirmDiscard && !window.confirm('有未保存的修改，确定关闭？')) return
    onClose()
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <DialogContent className="editor-dialog" onInteractOutside={(e) => e.preventDefault()}>
        <form
          className="min-w-0"
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy && !blocked) onSave?.()
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="editor-scroll">{children}</div>
          <DialogFooter>
            {onReload && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  if (!dirty || window.confirm('重新加载将丢弃未保存的修改，继续？')) onReload()
                }}
              >
                重新加载
              </Button>
            )}
            <Button type="button" variant="outline" onClick={close} disabled={busy}>
              关闭
            </Button>
            {onSave && (
              <Button type="submit" disabled={busy || blocked || !dirty}>
                {busy ? busyLabel : saveLabel}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
