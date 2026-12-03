import { useState } from 'react'
import { routeMatches, changeRouteMatch, routeMatchKind } from '@/domain/route-match'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
export function RouteMatchEditor({
  value,
  onChange,
}: {
  value: unknown
  onChange: (value: string) => void
}) {
  const [mode, setMode] = useState<'rows' | 'json'>('rows')
  let rows: string[] | null = null
  try {
    rows = routeMatches(JSON.parse(String(value)))
  } catch {}
  const commit = (next: string[]) => onChange(JSON.stringify(next, null, 2))
  return (
    <div className="col-span-full min-w-0 rounded-md border p-4">
      <div className="mb-4 flex flex-wrap gap-2">
        <Button
          type="button"
          variant={mode === 'rows' ? 'secondary' : 'outline'}
          onClick={() => setMode('rows')}
        >
          逐条编辑匹配
        </Button>
        <Button
          type="button"
          variant={mode === 'json' ? 'secondary' : 'outline'}
          onClick={() => setMode('json')}
        >
          完整匹配 JSON
        </Button>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        保留每条原文、顺序和重复项。支持直接维护原有域名、IP/CIDR、geoip:及geosite:规则；其他前缀继续按原文保留，实际匹配由节点内核决定。这里只迁移原路由，不生成节点出口。
      </p>
      {mode === 'json' ? (
        <label className="field">
          匹配规则JSON
          <textarea
            aria-label="匹配规则JSON"
            className="text-area min-h-48 font-mono text-xs"
            value={String(value ?? '')}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
      ) : rows ? (
        <div className="space-y-3">
          {rows.map((r, i) => (
            <div key={i} className="min-w-0 rounded-md border p-3">
              <label className="field">
                第{i + 1}条 · {routeMatchKind(r)}
                {r.includes('\n') ? (
                  <textarea
                    aria-label={'匹配规则 ' + (i + 1)}
                    className="text-area min-h-20"
                    value={r}
                    onChange={(e) => commit(changeRouteMatch(rows, i, 'edit', e.target.value))}
                  />
                ) : (
                  <Input
                    aria-label={'匹配规则 ' + (i + 1)}
                    value={r}
                    onChange={(e) => commit(changeRouteMatch(rows, i, 'edit', e.target.value))}
                  />
                )}
              </label>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={i === 0}
                  aria-label={'上移匹配 ' + (i + 1)}
                  onClick={() => commit(changeRouteMatch(rows, i, 'up'))}
                >
                  上移
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={i === rows.length - 1}
                  aria-label={'下移匹配 ' + (i + 1)}
                  onClick={() => commit(changeRouteMatch(rows, i, 'down'))}
                >
                  下移
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={'删除匹配 ' + (i + 1)}
                  onClick={() => commit(changeRouteMatch(rows, i, 'remove'))}
                >
                  删除此条
                </Button>
              </div>
            </div>
          ))}
          <Button type="button" variant="outline" onClick={() => commit([...rows, ''])}>
            添加匹配条件
          </Button>
          {!rows.length && <p className="text-sm">至少添加一条非空匹配才可保存。</p>}
        </div>
      ) : (
        <p role="alert" className="text-sm text-destructive">
          原值不是字符串数组，请切换JSON模式修正。当前原文仍完整保留。
        </p>
      )}
    </div>
  )
}
