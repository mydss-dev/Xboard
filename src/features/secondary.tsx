import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { isRecord, pagination, type RecordData } from '@/api/client'
import { date, text } from '@/domain/format'
import { PageTitle, Refresh, ErrorBox, Loading, Empty, Pager } from '@/components/common'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
const specs: Record<
  string,
  { title: string; description: string; path: string; columns: [string, string][]; paged?: boolean }
> = {
  tickets: {
    title: '工单',
    description: '查询用户工单与处理状态。',
    path: 'ticket/fetch',
    paged: true,
    columns: [
      ['id', 'ID'],
      ['subject', '主题'],
      ['user_id', '用户 ID'],
      ['status', '状态'],
      ['created_at', '创建时间'],
    ],
  },
  coupons: {
    title: '优惠券',
    description: '查询优惠券及使用限制。',
    path: 'coupon/fetch',
    paged: true,
    columns: [
      ['id', 'ID'],
      ['name', '名称'],
      ['code', '优惠码'],
      ['type', '类型'],
      ['value', '面值'],
      ['limit_use', '使用限制'],
    ],
  },
  'gift-cards': {
    title: '礼品卡',
    description: '查询礼品卡模板。',
    path: 'gift-card/templates',
    paged: true,
    columns: [
      ['id', 'ID'],
      ['name', '名称'],
      ['type', '类型'],
      ['status', '启用状态'],
    ],
  },
  audit: {
    title: '审计日志',
    description: '查看后台操作记录。',
    path: 'system/getAuditLog',
    paged: true,
    columns: [
      ['id', 'ID'],
      ['admin_id', '管理员'],
      ['uri', '路径'],
      ['ip', 'IP'],
      ['created_at', '时间'],
    ],
  },
  system: {
    title: '运行状态',
    description: '查看后端服务与队列状态。',
    path: 'system/getSystemStatus',
    columns: [],
  },
}
export function SecondaryPage({ name }: { name: string }) {
  const spec = specs[name]
  const { api } = useSession()
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const q = useQuery({
    queryKey: ['secondary', name, page, size],
    queryFn: ({ signal }) =>
      api.admin(
        name === 'gift-cards' ? `${spec.path}?page=${page}&per_page=${size}` : spec.path,
        spec.paged && name !== 'gift-cards'
          ? name === 'audit'
            ? { current: page, page_size: size }
            : { current: page, pageSize: size }
          : undefined,
        {
          envelope: true,
          signal,
          mutating: false,
        },
      ),
  })
  let rows: RecordData[] = [],
    total = 0,
    error: unknown = q.error
  if (!q.isPending && !q.error) {
    try {
      if (spec.paged) {
        const body =
          ['audit', 'tickets'].includes(name) && isRecord(q.data)
            ? {
                ...q.data,
                current_page: page,
                per_page: size,
                last_page: Math.max(1, Math.ceil(Number(q.data.total) / size)),
              }
            : q.data
        const parsed = pagination(body)
        rows = parsed.data
        total = parsed.total
      } else {
        if (!isRecord(q.data)) throw Error('响应格式不匹配')
        const d = q.data.data
        if (Array.isArray(d)) rows = d.filter(isRecord)
        else if (isRecord(d) && Array.isArray(d.data)) {
          rows = d.data.filter(isRecord)
          total = Number(d.total ?? rows.length)
        } else if (isRecord(d))
          rows = Object.entries(d).map(([key, value]) => ({
            key,
            value: typeof value === 'object' ? JSON.stringify(value) : value,
          }))
        else throw Error('响应格式不匹配')
      }
    } catch (e) {
      error = e
    }
  }
  const cols = spec.columns.length
    ? spec.columns
    : [
        ['key', '项目'],
        ['value', '状态'],
      ]
  return (
    <>
      <PageTitle
        title={spec.title}
        description={spec.description}
        actions={<Refresh onClick={() => q.refetch()} busy={q.isFetching} />}
      />
      <section className="data-panel">
        {q.isPending ? (
          <Loading />
        ) : error ? (
          <ErrorBox error={error} retry={() => q.refetch()} />
        ) : rows.length === 0 ? (
          <Empty />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {cols.map(([k, l]) => (
                  <TableHead key={k}>{l}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r, i) => (
                <TableRow key={text(r.id ?? i)}>
                  {cols.map(([k]) => (
                    <TableCell key={k}>{k.endsWith('_at') ? date(r[k]) : text(r[k])}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {!error && spec.paged && (
          <Pager
            page={page}
            size={size}
            total={total}
            onPage={setPage}
            onSize={(v) => {
              setSize(v)
              setPage(1)
            }}
          />
        )}
      </section>
      <p className="mt-4 text-sm text-muted-foreground">
        本阶段提供查询；处理、生成与批量操作仍在迁移清单中。
      </p>
    </>
  )
}
