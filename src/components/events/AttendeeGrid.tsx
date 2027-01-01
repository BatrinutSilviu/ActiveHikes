// Taken in turn, so people next to each other never share a colour.
const AVATAR_COLORS = [
  'from-emerald-500 to-teal-600',
  'from-amber-400 to-orange-500',
  'from-sky-500 to-blue-600',
  'from-rose-400 to-pink-600',
  'from-violet-500 to-purple-600',
  'from-stone-500 to-stone-700',
]

export type AttendeeCard = {
  id: string
  name: string
  /** Under the name, e.g. whose friend they are. */
  note?: string | null
  /** Marks the viewer themselves, e.g. "you". */
  tag?: string | null
  /** In amber under the name, e.g. that they only need a ride one way. */
  trip?: string | null
}

const CARD = {
  grid: 'gap-2 sm:gap-3',
  item: 'sm:gap-3 rounded-2xl px-2 py-2.5 sm:p-3 ring-1',
  viewer: 'bg-emerald-50 ring-emerald-300',
  others: 'bg-white ring-stone-950/[0.04] shadow-sm',
  circle: 'sm:h-10 sm:w-10 sm:text-sm',
}
const STYLES = {
  cards: CARD,
  queue: { ...CARD, others: 'bg-stone-100/70 ring-stone-200' },
  plain: { grid: 'gap-x-2 gap-y-3', item: '', viewer: '', others: '', circle: '' },
}

const initial = (word: string | undefined) => [...(word ?? '')][0]?.toUpperCase() ?? ''

/**
 * People in equal columns (two on phones, three from `sm`): a circle, the first name, the surname.
 * - `cards` (default): a white card each, with their initials in colour
 * - `queue`: the waitlist, in order; quieter cards with their place in line instead of initials
 * - `plain`: no card around each person, for lists that are already inside one (a car, a room)
 */
export default function AttendeeGrid({ people, variant = 'cards' }: {
  people: AttendeeCard[]
  variant?: keyof typeof STYLES
}) {
  const List = variant === 'queue' ? 'ol' : 'ul'
  const style = STYLES[variant]

  return (
    <List className={`grid grid-cols-2 sm:grid-cols-3 ${style.grid}`}>
      {people.map((p, i) => {
        const words = p.name.trim().split(/\s+/)
        const surname = words.length > 1 ? words.pop() : undefined
        const firstNames = words.join(' ')
        return (
          <li key={p.id} className={`flex items-center gap-2 ${style.item} ${p.tag ? style.viewer : style.others}`}>
            {/* Initials only repeat the name; the place in line is read out, as the list has no other numbers. */}
            <span aria-hidden={variant !== 'queue'}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold tracking-wide ${style.circle} ${variant === 'queue' ? 'bg-white text-stone-500 ring-1 ring-stone-300' : `bg-gradient-to-br text-white ${AVATAR_COLORS[i % AVATAR_COLORS.length]}`}`}>
              {variant === 'queue' ? i + 1 : <>{initial(firstNames)}{initial(surname)}</>}
            </span>
            <span className="min-w-0 text-[13px] sm:text-sm leading-tight [overflow-wrap:anywhere]">
              <span className="font-semibold text-stone-900">{firstNames}</span>
              {p.tag && <span className="text-xs font-semibold text-emerald-700"> ({p.tag})</span>}
              {surname && <span className="block text-stone-500">{surname}</span>}
              {p.note && <span className="mt-0.5 block text-[11px] text-stone-500">{p.note}</span>}
              {p.trip && <span className="mt-0.5 block text-[11px] font-medium text-amber-700">{p.trip}</span>}
            </span>
          </li>
        )
      })}
    </List>
  )
}
