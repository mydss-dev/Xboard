import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageSquare } from 'lucide-react'
import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import { ticketList, ticketQuery, type TicketFilters } from '@/domain/ticket'
import { date, text } from '@/domain/format'
import { TicketDialog } from '@/features/ticket-dialog'
import {
  PageTitle,
  Refresh,
  SearchBox,
  NativeSelect,
  Pager,
  Loading,
  ErrorBox,
  Empty,
} from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
export function Tickets() {
  const { api } = useSession(),
    cache = useQueryClient(),
    [filters, setFilters] = useState<TicketFilters>({
      current: 1,
      pageSize: 20,
      status: 'all',
      reply: 'all',
      subject: '',
      email: '',
    }),
    [subject, setSubject] = useState(''),
    [email, setEmail] = useState(''),
    [error, setError] = useState<unknown>(null),
    [id, setId] = useState<unknown | null>(null),
    q = useQuery({
      queryKey: ['tickets', filters],
      queryFn: ({ signal }) => ticketList(api, filters, signal),
    })
  useEffect(() => {
    const data = q.data
    if (data && filters.current > data.last_page)
      setFilters((f) => ({ ...f, current: data.last_page }))
  }, [q.data, filters.current])
  function search(e: React.FormEvent) {
    e.preventDefault()
    try {
      const next = { ...filters, current: 1, subject, email }
      ticketQuery(next)
      setError(null)
      setFilters(next)
    } catch (e) {
      setError(e)
    }
  }
  function accept(_row: RecordData) {
    void cache.invalidateQueries({ queryKey: ['tickets'] })
  }
  return (
    <>
      <PageTitle
        title="工单"
        description="查看用户对话、处理回复并结束工单。"
        actions={
          <Refresh
            busy={q.isFetching}
            onClick={() => {
              void q.refetch()
            }}
          />
        }
      />
      {error != null && <ErrorBox error={error} />}
      <section className="data-panel">
        <form className="toolbar" onSubmit={search}>
          <SearchBox placeholder="搜索工单主题" value={subject} onChange={setSubject} />
          <Input
            className="max-w-xs"
            type="email"
            placeholder="发起人邮箱（精确）"
            aria-label="发起人邮箱（精确）"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit">查询</Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setSubject('')
              setEmail('')
              setError(null)
              setFilters({
                ...filters,
                current: 1,
                status: 'all',
                reply: 'all',
                subject: '',
                email: '',
              })
            }}
          >
            重置
          </Button>
          <NativeSelect
            label="工单状态"
            value={filters.status}
            onChange={(v) =>
              setFilters({ ...filters, current: 1, status: v as TicketFilters['status'] })
            }
            options={[
              ['all', '全部工单'],
              ['0', '处理中'],
              ['1', '已关闭'],
            ]}
          />
          <NativeSelect
            label="回复状态"
            value={filters.reply}
            onChange={(v) =>
              setFilters({ ...filters, current: 1, reply: v as TicketFilters['reply'] })
            }
            options={[
              ['all', '全部回复状态'],
              ['0', '待回复'],
              ['1', '已回复'],
            ]}
          />
          <p className="text-xs text-muted-foreground">服务端筛选与分页</p>
        </form>
        {q.isPending ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} />
        ) : !q.data.data.length ? (
          <Empty
            filtered={
              !!filters.subject ||
              !!filters.email ||
              filters.status !== 'all' ||
              filters.reply !== 'all'
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {['主题', '发起人', '优先级', '状态', '回复状态', '更新于', '操作'].map((t) => (
                  <TableHead key={t}>{t}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.data.map((r) => (
                <TableRow key={String(r.id)}>
                  <TableCell className="max-w-sm whitespace-normal">
                    <strong className="font-medium">{text(r.subject)}</strong>
                    <span className="cell-meta">ID {text(r.id)}</span>
                  </TableCell>
                  <TableCell className="max-w-52 whitespace-normal break-all">
                    {text((r.user as RecordData | undefined)?.email)}
                    <span className="cell-meta">用户 #{text(r.user_id)}</span>
                  </TableCell>
                  <TableCell>
                    {r.level == null ? '未提供' : (['低', '中', '高'][Number(r.level)] ?? '未提供')}
                  </TableCell>
                  <TableCell>
                    <Badge variant={r.status === 0 ? 'secondary' : 'outline'}>
                      {r.status === 0 ? '处理中' : '已关闭'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {r.reply_status === 0 ? '待回复' : r.reply_status === 1 ? '已回复' : '未提供'}
                  </TableCell>
                  <TableCell>{date(r.updated_at)}</TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={'查看工单 ' + r.id}
                      onClick={() => setId(r.id)}
                    >
                      <MessageSquare size={14} />
                      对话
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {q.data && !q.error && (
          <Pager
            page={filters.current}
            size={filters.pageSize}
            total={q.data.total}
            onPage={(v) => setFilters({ ...filters, current: v })}
            onSize={(v) => setFilters({ ...filters, current: 1, pageSize: v })}
          />
        )}
      </section>
      {id != null && <TicketDialog id={id} onClose={() => setId(null)} onChanged={accept} />}
    </>
  )
}
