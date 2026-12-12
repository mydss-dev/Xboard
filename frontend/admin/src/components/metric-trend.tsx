import { money } from '@/domain/format'
export function MetricTrend({
  dates,
  values,
  amount,
}: {
  dates: string[]
  values: number[]
  amount: boolean
}) {
  const max = Math.max(1, ...values),
    format = (value: number) => (amount ? money(value, 'cent') : String(value))
  return (
    <>
      <div className="mb-1 text-xs text-muted-foreground">
        {format(max)} {amount ? '元' : '笔'}
      </div>
      <svg
        viewBox="0 0 800 200"
        preserveAspectRatio="none"
        role="img"
        aria-label={'每日趋势，单位：' + (amount ? '元' : '笔')}
        className="h-48 w-full"
      >
        <line x1="8" y1="180" x2="792" y2="180" stroke="currentColor" opacity=".2" />
        <polyline
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          points={values
            .map(
              (v, i) =>
                `${values.length === 1 ? 400 : 8 + (i * 784) / (values.length - 1)},${180 - (v / max) * 150}`,
            )
            .join(' ')}
        />
        {values.map((v, i) => (
          <circle
            key={dates[i]}
            cx={values.length === 1 ? 400 : 8 + (i * 784) / (values.length - 1)}
            cy={180 - (v / max) * 150}
            r={values.length === 1 ? 3 : 2}
            fill="currentColor"
          >
            <title>
              {dates[i]}：{format(v)}
              {amount ? ' 元' : ' 笔'}
            </title>
          </circle>
        ))}
      </svg>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{dates[0]}</span>
        <span>{dates.at(-1)}</span>
      </div>
    </>
  )
}
