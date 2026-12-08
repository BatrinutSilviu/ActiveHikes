import type { PitchSize, PitchSurface } from '@prisma/client'

// Sports sessions (a match, a run, a training): players just show up at the place, so the event
// form leaves out the address / meeting point, the "what to bring" list and the WhatsApp group link.
const SPORTS = new Set([
  'football',
  'hyrox',
  'volleyball',
  'basketball',
  'biking',
  'foot tennis',
  'tennis',
  'handball',
  'running',
])

export function isSportCategory(category: string | null | undefined): boolean {
  return !!category && SPORTS.has(category.trim().toLowerCase())
}

// Football events say what pitch it is: big or small, synthetic or natural (both required there).
export const PITCH_SIZES = ['big', 'small'] as const satisfies readonly PitchSize[]
export const PITCH_SURFACES = ['synthetic', 'natural'] as const satisfies readonly PitchSurface[]

export function isFootball(category: string | null | undefined): boolean {
  return category?.trim().toLowerCase() === 'football'
}

/**
 * Events where a sign-up is confirmed at once (while there are spots), with no payment to wait for:
 * a member's free event, and any football match (its price is paid by transfer or on the day).
 * Confirmed people there can drop out themselves, and the waitlist then moves up on its own.
 */
export function confirmsAtOnce(event: { byMember: boolean; category: string | null }): boolean {
  return event.byMember || isFootball(event.category)
}

/** The pitch fields to save for an event of this kind: both required for football, empty for any other kind. */
export function cleanPitch(category: string | null | undefined, size: string | null | undefined, surface: string | null | undefined) {
  if (!isFootball(category)) return { pitchSize: null, pitchSurface: null }
  if (!PITCH_SIZES.includes(size as PitchSize) || !PITCH_SURFACES.includes(surface as PitchSurface)) {
    throw new Error('Pick the pitch size and surface')
  }
  return { pitchSize: size as PitchSize, pitchSurface: surface as PitchSurface }
}
