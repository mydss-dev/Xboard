import { CalendarDays, Layers3 } from 'lucide-react'
import { type RecordData } from '@/api/client'
import { planPeriods } from '@/domain/plan'
import { Button } from '@/components/ui/button'
import { ChoiceCard } from '@/components/choice-card'

export function CouponScopeChoices({
  plans,
  planIds,
  periods,
  onPlans,
  onPeriods,
  disabled = false,
}: {
  plans: RecordData[]
  planIds: unknown[] | null
  periods: unknown[] | null
  onPlans: (value: unknown[] | null) => void
  onPeriods: (value: unknown[] | null) => void
  disabled?: boolean
}) {
  const selectedPlans = planIds ?? [],
    selectedPeriods = periods ?? []
  const planChoices = [
    ...plans,
    ...selectedPlans
      .filter((id) => !plans.some((p) => String(p.id) === String(id)))
      .map((id) => ({ id, name: `已保存套餐 #${id}（未返回）` })),
  ]
  const periodChoices = [
    ...planPeriods,
    ...selectedPeriods
      .filter((v) => !planPeriods.some(([key]) => key === v))
      .map((v) => [String(v), `已保存周期 ${v}`] as [string, string]),
  ]
  return (
    <fieldset disabled={disabled} className="col-span-full min-w-0 space-y-4">
      <section className="min-w-0 rounded-xl border p-4" aria-label="适用套餐选择">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <Layers3 className="size-4 text-muted-foreground" aria-hidden="true" />
            适用套餐
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-normal text-muted-foreground">
              {selectedPlans.length ? `已选 ${selectedPlans.length} 项` : '全部套餐'}
            </span>
          </h3>
          {!!selectedPlans.length && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground"
              onClick={() => onPlans(null)}
            >
              取消套餐限制
            </Button>
          )}
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          不选择则适用全部套餐，选择后仅限所选套餐。
        </p>
        <div className="grid max-h-56 gap-2 overflow-y-auto p-0.5 sm:grid-cols-2">
          {planChoices.map((p) => (
            <ChoiceCard
              key={String(p.id)}
              label={'适用套餐 ' + p.name}
              displayLabel={String(p.name)}
              checked={selectedPlans.some((id) => String(id) === String(p.id))}
              onChange={(checked) =>
                onPlans(
                  checked
                    ? [...selectedPlans, p.id]
                    : selectedPlans.filter((id) => String(id) !== String(p.id)),
                )
              }
            />
          ))}
          {!planChoices.length && (
            <p className="py-3 text-sm text-muted-foreground">暂无可选套餐</p>
          )}
        </div>
      </section>
      <section className="min-w-0 rounded-xl border p-4" aria-label="适用周期选择">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />
            适用周期
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-normal text-muted-foreground">
              {selectedPeriods.length ? `已选 ${selectedPeriods.length} 项` : '全部周期'}
            </span>
          </h3>
          {!!selectedPeriods.length && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground"
              onClick={() => onPeriods([])}
            >
              取消周期限制
            </Button>
          )}
        </div>
        <p className="mb-3 text-xs text-muted-foreground">可多选，不选择则适用全部周期。</p>
        <div className="grid grid-cols-2 gap-2 p-0.5 sm:grid-cols-4">
          {periodChoices.map(([key, name]) => (
            <ChoiceCard
              key={key}
              label={'适用周期 ' + name}
              displayLabel={name}
              compact
              checked={selectedPeriods.some((v) => String(v) === key)}
              onChange={(checked) =>
                onPeriods(
                  checked
                    ? [...selectedPeriods, key]
                    : selectedPeriods.filter((v) => String(v) !== key),
                )
              }
            />
          ))}
        </div>
      </section>
    </fieldset>
  )
}
