import 'server-only'
import type { Prisma } from '@prisma/client'
import { nameLetters } from './initials'

// Full names are for logged-in members only; everyone else gets initials. The names are shortened here,
// on the server, so the full ones never reach a visitor's browser (page data and API answers included).

/** A member's name as this viewer may see it: visitors get "A.P." for "Ana Maria Pop". */
export function visibleName(loggedIn: boolean, name: string | null | undefined): string | null {
  if (!name) return null
  return loggedIn ? name : nameLetters(name).map(letter => `${letter}.`).join('') || null
}

/** Who a list sent to the browser may hold: nobody rejected, unless a friend they brought is still on it ("friend of …"). */
export const LISTED_PARTICIPANTS = {
  OR: [{ status: { not: 'rejected' } }, { friend: { status: { not: 'rejected' } } }],
} satisfies Prisma.HikeParticipantWhereInput

/** Participants with their names (their own, or the friend's someone brought) as this viewer may see them. */
export function withVisibleNames<T extends { friendName: string | null; user: { name: string | null } | null }>(
  loggedIn: boolean,
  participants: T[],
): T[] {
  if (loggedIn) return participants
  return participants.map(p => ({
    ...p,
    friendName: visibleName(false, p.friendName),
    user: p.user && { ...p.user, name: visibleName(false, p.user.name) },
  }))
}
