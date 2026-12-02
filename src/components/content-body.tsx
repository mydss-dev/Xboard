import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { editableHtml, hasContentMarkers, previewHtml, wrapHtml } from '@/domain/html'
import { Button } from '@/components/ui/button'
function VisualBody({
  value,
  onChange,
  disabled,
}: {
  value: string
  onChange: (v: string) => void
  disabled: boolean
}) {
  const editor = useRef<HTMLDivElement>(null),
    last = useRef<string | null>(null)
  useEffect(() => {
    if (editor.current && last.current !== value) {
      editor.current.innerHTML = editableHtml(value)
      last.current = value
    }
  }, [value])
  const emit = () => {
    const html = editor.current?.innerHTML ?? ''
    last.current = html
    onChange(html)
  }
  function command(action: string, arg?: string) {
    editor.current?.focus()
    document.execCommand(action, false, arg)
    emit()
  }
  function link() {
    const url = window.prompt('链接地址（https:// 或 http://）')
    if (url === null) return
    try {
      const parsed = new URL(url)
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password)
        throw Error()
      command('createLink', parsed.href)
    } catch {
      toast.error('请输入完整 HTTP/HTTPS 链接')
    }
  }
  return (
    <>
      <div role="toolbar" aria-label="正文格式" className="flex flex-wrap gap-1">
        {(
          [
            ['粗体', 'bold'],
            ['斜体', 'italic'],
            ['无序列表', 'insertUnorderedList'],
            ['有序列表', 'insertOrderedList'],
          ] as const
        ).map(([label, action]) => (
          <Button
            key={action}
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => command(action)}
          >
            {label}
          </Button>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => command('formatBlock', 'h2')}
        >
          二级标题
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={link}
        >
          插入链接
        </Button>
      </div>
      <div
        ref={editor}
        className="visual-body"
        role="textbox"
        aria-label="可视正文"
        aria-multiline="true"
        contentEditable={!disabled}
        suppressContentEditableWarning
        onInput={emit}
        onPaste={(e) => {
          e.preventDefault()
          document.execCommand('insertText', false, e.clipboardData.getData('text/plain'))
          emit()
        }}
        onDrop={(e) => e.preventDefault()}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a')) e.preventDefault()
        }}
      />
    </>
  )
}
export function ContentBody({
  value,
  onChange,
  disabled,
}: {
  value: string
  onChange: (v: string) => void
  disabled: boolean
}) {
  const [mode, setMode] = useState<'source' | 'visual' | 'preview'>('source'),
    area = useRef<HTMLTextAreaElement>(null),
    markers = hasContentMarkers(value)
  function visual() {
    if (
      value &&
      !window.confirm(
        '可视编辑仅支持基础 HTML，编辑后会规范化格式并去除不支持的样式、图片等。需要保留完整原文时请使用 HTML 源码。继续？',
      )
    )
      return
    setMode('visual')
  }
  function wrap(tag: string) {
    const node = area.current
    if (!node) return
    const next = wrapHtml(value, node.selectionStart, node.selectionEnd, tag)
    onChange(next.value)
    requestAnimationFrame(() => {
      node.focus()
      node.setSelectionRange(next.start, next.end)
    })
  }
  return (
    <div className="space-y-3 min-w-0">
      <div className="flex flex-wrap gap-2" role="group" aria-label="正文编辑模式">
        <Button
          type="button"
          variant={mode === 'source' ? 'secondary' : 'outline'}
          size="sm"
          onClick={() => setMode('source')}
        >
          HTML 源码
        </Button>
        <Button
          type="button"
          variant={mode === 'visual' ? 'secondary' : 'outline'}
          size="sm"
          disabled={disabled || markers}
          onClick={visual}
        >
          可视编辑
        </Button>
        <Button
          type="button"
          variant={mode === 'preview' ? 'secondary' : 'outline'}
          size="sm"
          onClick={() => setMode('preview')}
        >
          隔离预览
        </Button>
      </div>
      {markers && (
        <p className="text-xs text-muted-foreground">
          包含注释或占位符，请使用源码编辑以保留访问标记与模板内容。
        </p>
      )}
      {mode === 'source' && (
        <>
          <div className="flex flex-wrap gap-1" role="toolbar" aria-label="源码插入格式">
            {(
              [
                ['粗体', 'strong'],
                ['斜体', 'em'],
                ['标题', 'h2'],
                ['段落', 'p'],
                ['代码', 'code'],
              ] as const
            ).map(([label, tag]) => (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                key={tag}
                disabled={disabled}
                onClick={() => wrap(tag)}
              >
                {label}
              </Button>
            ))}
          </div>
          <label className="sr-only" htmlFor="content-html-source">
            正文 HTML 源码
          </label>
          <textarea
            ref={area}
            id="content-html-source"
            className="text-area font-mono"
            rows={12}
            spellCheck={false}
            disabled={disabled}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            按原文保存 HTML、注释及占位符；不会自动替换订阅变量。
          </p>
        </>
      )}
      {mode === 'visual' && <VisualBody value={value} onChange={onChange} disabled={disabled} />}
      {mode === 'preview' && (
        <>
          <iframe
            title="正文隔离预览"
            sandbox=""
            referrerPolicy="no-referrer"
            className="content-preview"
            srcDoc={previewHtml(value)}
          />
          <p className="text-xs text-muted-foreground">
            仅预览基础排版，脚本、表单、链接跳转和远程图片不加载；不会改写保存原文或模拟用户订阅权限。
          </p>
        </>
      )}
    </div>
  )
}
