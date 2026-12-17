import { useEffect, useRef, useState } from 'react'
import { ErrorBox } from '@/components/common'
import { toast } from 'sonner'

export function useEditorRead<T>(read: (id: unknown | null, signal: AbortSignal) => Promise<T>) {
  const current = useRef<AbortController | null>(null)
  const [record, setRecord] = useState<T | null>(null)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<{ id: unknown | null; error: unknown } | null>(null)

  useEffect(() => () => current.current?.abort(), [])

  async function open(id: unknown | null) {
    if (current.current && !current.current.signal.aborted) return
    const request = new AbortController()
    current.current = request
    setPending(true)
    setFailure(null)
    try {
      const result = await read(id, request.signal)
      if (!request.signal.aborted) setRecord(result)
    } catch (error) {
      if (!request.signal.aborted) setFailure({ id, error })
    } finally {
      if (current.current === request) {
        current.current = null
        if (!request.signal.aborted) setPending(false)
      }
    }
  }

  return {
    record,
    pending,
    open,
    close: () => {
      current.current?.abort()
      current.current = null
      setPending(false)
      setRecord(null)
      setFailure(null)
    },
    failure,
    retry: () => {
      if (failure) void open(failure.id)
    },
  }
}

export function useEditorLoadingNotice(pending: boolean, message = '正在读取编辑资料…') {
  useEffect(() => {
    if (!pending) return
    let notice: ReturnType<typeof toast.loading> | undefined
    const timer = window.setTimeout(() => {
      notice = toast.loading(message)
    }, 450)
    return () => {
      window.clearTimeout(timer)
      if (notice !== undefined) toast.dismiss(notice)
    }
  }, [message, pending])
}

export function EditorReadFeedback({
  pending,
  failure,
  retry,
}: {
  pending: boolean
  failure: { error: unknown } | null
  retry: () => void
}) {
  useEditorLoadingNotice(pending)
  if (!failure) return null
  return (
    <div className="mb-3">
      <ErrorBox error={failure.error} retry={retry} />
    </div>
  )
}
