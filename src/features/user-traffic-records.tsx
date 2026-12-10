import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { userTraffic } from '@/domain/statistics'
import { resetHistory, resetTypes, resetSourceLabel } from '@/domain/traffic-records'
import { date, text, traffic } from '@/domain/format'
import { Empty, ErrorBox, Loading, NativeSelect, Pager } from '@/components/common'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'

export function UserTrafficRecords({ id }: { id: string }) {
  return (
    <Tabs defaultValue="usage" aria-label="当前用户的流量记录">
      <TabsList>
        <TabsTrigger value="usage">使用记录</TabsTrigger>
        <TabsTrigger value="history">重置历史</TabsTrigger>
      </TabsList>
      <TabsContent value="usage">
        <UsageHistory id={id} />
      </TabsContent>
      <TabsContent value="history">
        <ResetHistory id={id} />
      </TabsContent>
    </Tabs>
  )
}

function UsageHistory({ id }: { id: string }) {
  const { api } = useSession(),
    [page, setPage] = useState(1),
    [size, setSize] = useState(10),
    q = useQuery({
      queryKey: ['user-traffic', { id, page, size }],
      queryFn: ({ signal }) => userTraffic(api, id, page, size, signal),
    })
  useEffect(() => {
    if (q.data && page > q.data.lastPage) setPage(q.data.lastPage)
  }, [q.data, page])
  if (q.isPending) return <Loading />
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />
  if (!q.data.rows.length) return <Empty />
  return (
    <>
      <Table
        className="min-w-[520px]"
        columns={['text', 'text', 'metric', 'metric', 'metric', 'metric']}
      >
        <TableHeader>
          <TableRow>
            {['记录时间', '统计周期', '倍率', '上传', '下载', '合计'].map((v) => (
              <TableHead key={v}>{v}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {q.data.rows.map((r, i) => (
            <TableRow key={r.id ?? i}>
              <TableCell>{date(r.recordAt)}</TableCell>
              <TableCell>
                {r.recordType === 'd' ? '日' : r.recordType === 'h' ? '小时' : r.recordType}
              </TableCell>
              <TableCell>{text(r.rate)}</TableCell>
              <TableCell>{traffic(r.upload)}</TableCell>
              <TableCell>{traffic(r.download)}</TableCell>
              <TableCell>
                {traffic(r.upload == null || r.download == null ? null : r.upload + r.download)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Pager
        page={page}
        size={size}
        total={q.data.total}
        onPage={setPage}
        onSize={(next) => {
          setPage(1)
          setSize(next)
        }}
      />
    </>
  )
}

function ResetHistory({ id }: { id: string }) {
  const { api } = useSession(),
    [limit, setLimit] = useState('10'),
    q = useQuery({
      queryKey: ['user-reset-history', { id, limit: Number(limit) }],
      queryFn: ({ signal }) => resetHistory(api, id, Number(limit), signal),
    })
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <NativeSelect
          label="历史记录条数"
          value={limit}
          onChange={setLimit}
          options={[
            ['10', '最近10条'],
            ['20', '最近20条'],
            ['50', '最近50条'],
          ]}
        />
      </div>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox error={q.error} retry={() => q.refetch()} />
      ) : (
        <>
          <dl className="detail-grid border-b pb-3">
            <div>
              <dt>累计重置次数</dt>
              <dd>{text(q.data.user.count)}</dd>
            </div>
            <div>
              <dt>最近重置</dt>
              <dd>{date(q.data.user.last)}</dd>
            </div>
            <div>
              <dt>下次重置</dt>
              <dd>{date(q.data.user.next)}</dd>
            </div>
          </dl>
          {!q.data.rows.length ? (
            <Empty />
          ) : (
            <Table className="min-w-[440px]" columns={['text', 'text', 'text', 'metric']}>
              <TableHeader>
                <TableRow>
                  {['时间', '类型', '来源', '重置前流量'].map((v) => (
                    <TableHead key={v}>{v}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {q.data.rows.map((r, i) => (
                  <TableRow key={r.id ?? i}>
                    <TableCell>{date(r.time)}</TableCell>
                    <TableCell>{resetTypes.find(([k]) => k === r.type)?.[1] ?? r.type}</TableCell>
                    <TableCell>{resetSourceLabel(r.source)}</TableCell>
                    <TableCell>{traffic(r.old.total)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </>
      )}
    </div>
  )
}
