import { useRef, useState } from 'react'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import { newCoupon, couponView } from '@/domain/coupon'
import { couponBatchSeeds, createCouponBatch, couponBatchCsv } from '@/domain/coupon-batch'
import { fieldsToDraft, parseDraft, type FieldSpec } from '@/domain/forms'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog } from '@/components/editor-dialog'
import { Field, ErrorBox } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
const fields: FieldSpec[] = [
  { key: 'name', label: '批次名称', required: true },
  {
    key: 'type',
    label: '优惠类型',
    kind: 'number',
    options: [
      ['1', '固定减免金额'],
      ['2', '按比例减免'],
    ],
  },
  { key: 'discount_input', label: '减免数值', kind: 'number', min: 0, required: true },
  { key: 'started_at', label: '开始时间', kind: 'datetime', required: true },
  { key: 'ended_at', label: '结束时间', kind: 'datetime', required: true },
  { key: 'limit_use', label: '每券剩余总次数', kind: 'number', min: 0, integer: true },
  { key: 'limit_use_with_user', label: '每用户使用次数', kind: 'number', min: 0, integer: true },
  { key: 'limit_plan_ids', label: '限制套餐ID（null为不限）', kind: 'json', jsonShape: 'array' },
  { key: 'limit_period', label: '限制周期（空数组为不限）', kind: 'json', jsonShape: 'array' },
]
export function CouponBatchDialog({
  onClose,
  onChanged,
}: {
  onClose: () => void
  onChanged: () => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    running = useRef(false),
    [source] = useState(() => newCoupon()),
    [draft, setDraft] = useState(() => fieldsToDraft(couponView(source), fields)),
    [count, setCount] = useState('5'),
    [consent, setConsent] = useState(''),
    [seeds, setSeeds] = useState<RecordData[]>([]),
    [verified, setVerified] = useState<RecordData[]>([]),
    [error, setError] = useState<unknown>(null)
  const frozen =
    operation.busy || operation.reviewRequired || operation.verified || seeds.length > 0
  function download(recovery: boolean) {
    const url = URL.createObjectURL(couponBatchCsv(seeds, verified, recovery)),
      a = document.createElement('a')
    a.href = url
    a.download = recovery ? 'coupon-batch-review.csv' : 'coupon-batch-verified.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <EditorDialog
      title="批量生成优惠券并导出"
      description="逐张创建、保持禁用并回读，完成后可下载CSV。"
      dirty={!frozen && consent === count && /^[1-9]\d?$/.test(count) && Number(count) <= 50}
      navigationDirty={!operation.verified}
      busy={operation.busy}
      blocked={frozen}
      onClose={() => {
        if (
          !seeds.length ||
          window.confirm(
            '关闭会清除本窗口批次清单，但不会删除已创建的券。请先下载核对清单，确认关闭？',
          )
        )
          onClose()
      }}
      onSave={async () => {
        if (running.current || frozen || consent !== count) return
        let list: RecordData[]
        try {
          list = couponBatchSeeds({ ...source, ...parseDraft(draft, fields) }, Number(count))
          setError(null)
        } catch (e) {
          setError(e)
          return
        }
        running.current = true
        setSeeds(list)
        setConsent('')
        await operation.run(() =>
          createCouponBatch(api, list, (row) => setVerified((old) => [...old, row])),
        )
        running.current = false
        onChanged()
      }}
      saveLabel="生成本批优惠券"
      busyLabel={'正在生成并回读（已确认 ' + verified.length + ' 张）…'}
    >
      <p className="mb-4 text-sm">
        每张券创建后保持禁用，核对CSV规则后再单独启用。此流程逐张调用原单券接口，单批最多50张，不调用会直接启用的旧批量接口。任一失败立即停止，不自动重试或删除已创建记录。
      </p>
      <fieldset disabled={frozen} className="form-grid">
        {fields.map((f) => (
          <Field
            key={f.key}
            spec={{
              ...f,
              ...(f.key === 'discount_input'
                ? {
                    label: Number(draft.type) === 1 ? '减免金额（元）' : '减免比例（%）',
                    max: Number(draft.type) === 2 ? 100 : undefined,
                    step: Number(draft.type) === 1 ? '0.01' : '1',
                  }
                : {}),
            }}
            value={draft[f.key]}
            onChange={(v) => {
              setDraft({ ...draft, [f.key]: v })
              setConsent('')
            }}
          />
        ))}
        <label className="field">
          生成数量（1–50）
          <Input
            aria-label="批量优惠券数量"
            type="number"
            min="1"
            max="50"
            value={count}
            onChange={(e) => {
              setCount(e.target.value)
              setConsent('')
            }}
          />
        </label>
        <label className="field">
          输入数量 {count} 确认创建
          <Input
            aria-label="确认批量优惠券数量"
            value={consent}
            onChange={(e) => setConsent(e.target.value)}
          />
        </label>
      </fieldset>
      {error != null && <ErrorBox error={error} />}
      {operation.error != null && <ErrorBox error={operation.error} />}
      {!!seeds.length && (
        <p className="my-4 text-sm">
          本批计划 {seeds.length} 张，已回读确认 {verified.length}{' '}
          张。清单含优惠码，请妥善保管；关闭窗口后不保留本地清单。
        </p>
      )}
      {operation.reviewRequired && (
        <p className="my-4 text-sm">
          结果需核对，已停止整批重试。未确认清单可能含尚未创建的码，请按码查询实际状态。
        </p>
      )}
      {operation.verified && (
        <p role="status" className="my-4 rounded-md border p-3 text-sm">
          本批全部已回读确认并保持禁用，可下载CSV后核对。
        </p>
      )}
      {!!seeds.length && !operation.busy && (
        <div className="flex flex-wrap gap-3">
          {!!verified.length && (
            <Button type="button" variant="outline" onClick={() => download(false)}>
              下载已确认券 CSV
            </Button>
          )}
          <Button type="button" variant="outline" onClick={() => download(true)}>
            下载整批核对清单
          </Button>
        </div>
      )}
    </EditorDialog>
  )
}
