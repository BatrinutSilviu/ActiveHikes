import 'server-only'
import type { GeneralEventCardData } from '@/components/generalEvents/GeneralEventCard'
import { allCategoryCovers, coverKey } from '@/lib/categoryCovers'
import { eventStartsAt } from '@/lib/dates'
import { logger } from '@/lib/logger'

// The padel tournaments coming up or being played now, listed among our events. They live in the padel
// app (padel.activetimisoara.ro): its public list is read here (tournament.upcoming, no token), and each
// card opens the tournament there, where people sign up. Nothing about them is stored in this app.
export const PADEL_CATEGORY = 'Padel'

const PADEL_APP_URL = (process.env.PADEL_APP_URL || 'https://padel.activetimisoara.ro').replace(/\/$/, '')
const TIMEOUT_MS = 3000
const FRESH_MS = 60_000
// While the padel app can't be reached, the last list read still stands in for this long.
const STALE_MS = 10 * 60_000

type PadelTournament = {
  id: string
  name: string
  date: string
  startTime: string | null
  location: string | null
  status: 'UPCOMING' | 'IN_PROGRESS'
  entryFee: number | null
  advanceFee: number | null
  maxPlayers: number | null
  registrationOpen: boolean
  confirmedCount: number
}

function isTournament(t: unknown): t is PadelTournament {
  const r = t as Record<string, unknown> | null
  const textOrNull = (v: unknown) => v === null || typeof v === 'string'
  const numberOrNull = (v: unknown) => v === null || typeof v === 'number'
  return !!r && typeof r.id === 'string' && typeof r.name === 'string'
    && typeof r.date === 'string' && !Number.isNaN(Date.parse(r.date))
    && (r.status === 'UPCOMING' || r.status === 'IN_PROGRESS')
    && textOrNull(r.startTime) && textOrNull(r.location)
    && numberOrNull(r.entryFee) && numberOrNull(r.advanceFee) && numberOrNull(r.maxPlayers)
    && typeof r.registrationOpen === 'boolean' && typeof r.confirmedCount === 'number'
}

async function readTournaments(): Promise<PadelTournament[]> {
  const res = await fetch(`${PADEL_APP_URL}/api/tournament.upcoming`, {
    cache: 'no-store', // kept below instead: Next's cache would show the first visitor in a while an old list
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`the padel app answered ${res.status}`)
  const body = (await res.json()) as { result?: { data?: unknown } }
  if (!Array.isArray(body.result?.data)) throw new Error('unexpected answer from the padel app')
  return body.result.data.filter(isTournament)
}

let lastGood: { at: number; tournaments: PadelTournament[] } | null = null
let lastTry: { at: number; tournaments: Promise<PadelTournament[]> } | null = null

/** At most one read a minute, shared by everyone; none when the padel app has been out of reach for a while. */
function tournaments(): Promise<PadelTournament[]> {
  if (lastTry && Date.now() - lastTry.at < FRESH_MS) return lastTry.tournaments
  const reading = readTournaments()
    .then(list => {
      lastGood = { at: Date.now(), tournaments: list }
      return list
    })
    .catch(err => {
      logger.warn('Could not read the tournaments from the padel app', { err })
      return lastGood && Date.now() - lastGood.at < STALE_MS ? lastGood.tournaments : []
    })
  lastTry = { at: Date.now(), tournaments: reading }
  return reading
}

/** The padel tournaments as event cards, soonest first. Never fails: without the padel app there are none. */
export async function padelCards(): Promise<GeneralEventCardData[]> {
  const list = await tournaments()
  if (list.length === 0) return []
  const cover = (await allCategoryCovers())[coverKey(PADEL_CATEGORY)] ?? null
  return list.map(t => ({
    id: `padel-${t.id}`,
    url: `${PADEL_APP_URL}/tournament/${encodeURIComponent(t.id)}`,
    title: t.name,
    location: t.location,
    category: PADEL_CATEGORY,
    date: t.date,
    endDate: null,
    startTime: t.startTime,
    price: t.entryFee,
    // Like our own events: what confirms a spot, with the full price under it.
    confirmationPrice: t.advanceFee || t.entryFee,
    // Closed sign-ups or already drawn: the spots left can't be taken any more.
    maxParticipants: t.registrationOpen ? t.maxPlayers : null,
    durationHours: null,
    // The padel app marks a tournament in progress as soon as its draw is made, even days ahead.
    status: t.status === 'IN_PROGRESS' && eventStartsAt(t.date, { meetingTime: t.startTime }).getTime() <= Date.now()
      ? 'ongoing' : 'upcoming',
    confirmedCount: t.confirmedCount,
    waitlistCount: 0,
    coverImageUrl: cover,
  }))
}
