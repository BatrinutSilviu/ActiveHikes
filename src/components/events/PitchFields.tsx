'use client'

import { Check } from 'lucide-react'
import { useDict } from '@/hooks/useDict'
import { PITCH_SIZES, PITCH_SURFACES } from '@/lib/sportCategories'

/** A little pitch drawing: the big one fills its box, the small one sits inside it. */
function PitchIcon({ big }: { big: boolean }) {
  const w = big ? 36 : 24, h = big ? 24 : 16, x = (40 - w) / 2, y = (28 - h) / 2
  return (
    <svg width="40" height="28" viewBox="0 0 40 28" aria-hidden="true" className="shrink-0">
      <rect x={x} y={y} width={w} height={h} rx="2" className="fill-emerald-500/15 stroke-emerald-600" strokeWidth="1.5" />
      <line x1="20" y1={y} x2="20" y2={y + h} className="stroke-emerald-600" strokeWidth="1.2" />
      <circle cx="20" cy="14" r={big ? 4 : 2.6} fill="none" className="stroke-emerald-600" strokeWidth="1.2" />
    </svg>
  )
}

/** A grass swatch: even stripes for synthetic turf, uneven blades for natural grass. */
function SurfaceIcon({ synthetic }: { synthetic: boolean }) {
  return (
    <svg width="40" height="28" viewBox="0 0 40 28" aria-hidden="true" className="shrink-0">
      <rect x="2" y="2" width="36" height="24" rx="4" className={synthetic ? 'fill-lime-400' : 'fill-green-600'} />
      {synthetic
        ? [8, 16, 24, 32].map(x => <rect key={x} x={x - 2} y="2" width="4" height="24" className="fill-lime-500" />)
        : [7, 12, 17, 22, 27, 32].map((x, i) => (
          <path key={x} d={`M${x} 24 Q${x + (i % 2 ? 2 : -2)} ${15 + (i % 3) * 2} ${x + (i % 2 ? 1 : -1)} ${9 + (i % 3) * 2}`}
            className="stroke-green-300" strokeWidth="1.4" fill="none" strokeLinecap="round" />
        ))}
    </svg>
  )
}

/** One question as two big tappable tiles (native radios underneath, so the form's required check still works). */
function Choice<T extends string>({ name, title, value, options, names, icon, onChange, star }: {
  name: string
  title: string
  value: string
  options: readonly T[]
  names: Record<T, string>
  icon: (option: T) => React.ReactNode
  onChange: (value: string) => void
  star: React.ReactNode
}) {
  return (
    <fieldset>
      <legend className="block text-sm font-medium text-stone-700 mb-1.5">{title}{star}</legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map(option => (
          <label key={option} className="relative cursor-pointer">
            <input type="radio" name={name} value={option} checked={value === option} onChange={() => onChange(option)}
              required className="peer sr-only" />
            <span className="flex flex-col items-center justify-center gap-1.5 text-center min-h-14 h-full rounded-xl border border-stone-200 bg-white px-2 py-2.5 text-base sm:text-sm font-medium text-stone-700 transition
              hover:border-emerald-300 peer-checked:border-emerald-500 peer-checked:bg-emerald-50 peer-checked:text-emerald-800 peer-checked:ring-1 peer-checked:ring-emerald-500
              peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-500">
              {icon(option)}
              <span className="min-w-0 break-words">{names[option]}</span>
            </span>
            <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-emerald-600 text-white hidden peer-checked:flex items-center justify-center shadow-sm">
              <Check size={12} strokeWidth={3} />
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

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
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-2xl border border-emerald-100 bg-emerald-50/40 p-3 sm:p-4">
      <Choice name="pitch-size" title={t.size} value={size} options={PITCH_SIZES} names={t.sizes} star={star}
        icon={o => <PitchIcon big={o === 'big'} />} onChange={onSize} />
      <Choice name="pitch-surface" title={t.surface} value={surface} options={PITCH_SURFACES} names={t.surfaces} star={star}
        icon={o => <SurfaceIcon synthetic={o === 'synthetic'} />} onChange={onSurface} />
    </div>
  )
}
