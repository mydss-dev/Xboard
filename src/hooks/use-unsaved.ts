import { useBlocker } from '@tanstack/react-router'
export function useUnsaved(dirty: boolean, busy = false) {
  useBlocker({
    shouldBlockFn: () => {
      if (busy) {
        window.alert('正在处理并核对结果，请稍候再离开。')
        return true
      }
      return dirty && !window.confirm('有未保存的修改，确定离开此页面？')
    },
    enableBeforeUnload: dirty || busy,
    disabled: !dirty && !busy,
  })
}
