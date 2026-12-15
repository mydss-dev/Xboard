import { useId, useRef, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { DateRangeCalendar } from '@/components/date-range-calendar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { localDateTime } from '@/domain/forms'
import { localDay } from '@/domain/statistics'

function validDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false
  const parsed = new Date(day + 'T12:00:00')
  return Number.isFinite(parsed.getTime()) && localDay(parsed) === day
}

export function ExpiryDateField({
  value,
  onChange,
}: {
  value: string
  onChange: (value: string) => void
}) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [day, setDay] = useState('')
  const [time, setTime] = useState('')
  const [calendarDay, setCalendarDay] = useState('')
  const [error, setError] = useState('')
  const today = localDay(new Date())

  function close() {
    setOpen(false)
    trigger.current?.focus()
  }

  function start() {
    const [datePart, timePart] = value.split('T')
    const initialDay = validDay(datePart) ? datePart : today
    setDay(initialDay)
    setTime(timePart || '00:00')
    setCalendarDay(initialDay)
    setError('')
    setOpen(true)
  }

  function apply() {
    const next = day + 'T' + time
    const timestamp = new Date(next).getTime() / 1000
    if (!validDay(day) || !/^\d{2}:\d{2}$/.test(time) || localDateTime(timestamp) !== next) {
      setError('请输入有效的日期和时间。')
      return
    }
    onChange(next)
    close()
  }

  return (
    <div className="field min-w-0">
      <label htmlFor={id}>到期时间</label>
      <Button
        ref={trigger}
        id={id}
        type="button"
        variant="outline"
        className="w-full justify-between tabular-nums"
        aria-label={'到期时间：' + (value ? value.replace('T', ' ') : '长期有效')}
        aria-expanded={open}
        aria-controls={open ? id + '-selection' : undefined}
        onClick={() => (open ? close() : start())}
      >
        {value ? value.replaceAll('-', '/').replace('T', ' ') : '长期有效'}
        <CalendarDays aria-hidden="true" />
      </Button>
      {open && (
        <div
          id={id + '-selection'}
          className="min-w-0 space-y-3 rounded-lg border bg-popover p-2 text-popover-foreground"
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return
            event.stopPropagation()
            close()
          }}
        >
          <DateRangeCalendar
            key={calendarDay}
            initialDate={calendarDay}
            selectedDay={day}
            onSelectDay={(value) => {
              setDay(value)
              setError('')
            }}
          />
          <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-2">
            <label className="grid min-w-0 gap-1 text-xs">
              日期
              <Input
                placeholder="YYYY-MM-DD"
                value={day}
                onChange={(event) => {
                  setDay(event.target.value)
                  setError('')
                }}
                onBlur={() => {
                  if (validDay(day) && day.slice(0, 7) !== calendarDay.slice(0, 7))
                    setCalendarDay(day)
                }}
              />
            </label>
            <label className="grid min-w-0 gap-1 text-xs">
              本地时间
              <Input
                placeholder="HH:mm"
                value={time}
                onChange={(event) => {
                  setTime(event.target.value)
                  setError('')
                }}
              />
            </label>
          </div>
          {error && (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setDay(today)
                setCalendarDay(today)
                setError('')
              }}
            >
              今天
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                onChange('')
                close()
              }}
            >
              长期有效
            </Button>
            <Button type="button" size="sm" onClick={apply}>
              确定
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
