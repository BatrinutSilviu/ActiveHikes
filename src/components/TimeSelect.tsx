'use client'

import { parseTimeOfDay } from '@/lib/dates'

// An optional 24-hour time picker ("HH:MM", or "" for none) made of two selects, hours and minutes,
// so the time looks the same (Romanian, 24h) on every phone and browser, whatever the device language.

const STEP = 5
const pad = (n: number) => String(n).padStart(2, '0')
const HOURS = Array.from({ length: 24 }, (_, h) => pad(h))
const MINUTES = Array.from({ length: 60 / STEP }, (_, i) => pad(i * STEP))
const SELECT = 'min-w-0 flex-1 border border-stone-200 rounded-xl px-2 sm:px-3 py-3 text-base sm:text-sm text-center focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent bg-white disabled:text-stone-300'

export default function TimeSelect({ value, onChange, label }: {
  value: string
  onChange: (value: string) => void
  /** Read out for the pair of selects (the visible label isn't tied to them). */
  label: string
}) {
  // Also reads older free-text times such as "8.30" or "8h30".
  const parsed = parseTimeOfDay(value)
  const hour = parsed == null ? '' : pad(Math.floor(parsed / 60))
  const minute = parsed == null ? '' : pad(parsed % 60)
  // A time saved off the step (e.g. 08:07) stays selectable, so opening the form doesn't change it.
  const minutes = minute && !MINUTES.includes(minute) ? [...MINUTES, minute].sort() : MINUTES

  return (
    <div role="group" aria-label={label} className="flex items-center gap-1">
      <select aria-label={`${label} (h)`} value={hour}
        onChange={e => onChange(e.target.value ? `${e.target.value}:${minute || '00'}` : '')} className={SELECT}>
        <option value="">—</option>
        {HOURS.map(h => <option key={h} value={h}>{h}</option>)}
      </select>
      <span className="text-stone-400 font-semibold" aria-hidden>:</span>
      <select aria-label={`${label} (min)`} value={minute} disabled={!hour}
        onChange={e => onChange(`${hour}:${e.target.value}`)} className={SELECT}>
        {!hour && <option value="">—</option>}
        {minutes.map(mm => <option key={mm} value={mm}>{mm}</option>)}
      </select>
    </div>
  )
}
