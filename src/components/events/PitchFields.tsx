'use client'

import { useDict } from '@/hooks/useDict'
import { PITCH_SIZES, PITCH_SURFACES } from '@/lib/sportCategories'

const cls = 'w-full border border-stone-200 rounded-xl px-4 py-3 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white'
const label = 'block text-sm font-medium text-stone-700 mb-1'

/** Football events: the pitch's size and surface, both required (lib/sportCategories cleanPitch checks them on save). */
export default function PitchFields({ size, surface, onSize, onSurface, markRequired }: {
  size: string
  surface: string
  onSize: (value: string) => void
  onSurface: (value: string) => void
  /** Show the red asterisk the admin new-event form puts on every required field. */
  markRequired?: boolean
}) {
  const t = useDict().events.pitch
  const star = markRequired && <span className="text-red-500"> *</span>
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div>
        <label htmlFor="pitch-size" className={label}>{t.size}{star}</label>
        <select id="pitch-size" value={size} onChange={e => onSize(e.target.value)} required className={cls}>
          <option value="" disabled>{t.pick}</option>
          {PITCH_SIZES.map(v => <option key={v} value={v}>{t.sizes[v]}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="pitch-surface" className={label}>{t.surface}{star}</label>
        <select id="pitch-surface" value={surface} onChange={e => onSurface(e.target.value)} required className={cls}>
          <option value="" disabled>{t.pick}</option>
          {PITCH_SURFACES.map(v => <option key={v} value={v}>{t.surfaces[v]}</option>)}
        </select>
      </div>
    </div>
  )
}
