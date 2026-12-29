import 'server-only'
import { cache } from 'react'
import type { Metadata } from 'next'
import type { HikeType } from '@prisma/client'
import { prisma } from '@/lib/db'
import { withDefaultCovers } from '@/lib/categoryCovers'
import { DATE_LONG, dateLocaleFor, eventEndsAt, eventStartsAt, formatHikeDate, parseTimeOfDay } from '@/lib/dates'
import { EVENT_PATH } from '@/lib/eventPaths'
import { BRAND_NAME } from '@/components/BrandMark'

export const SITE_URL = 'https://events.activetimisoara.ro'

/** A public page's title, description, address in both languages and link preview. `path` comes after the language. */
export function pageMetadata(lang: string, path: string, page: { title: string; description: string; image?: string | null; index?: boolean }): Metadata {
  const title = `${page.title} · ${BRAND_NAME}`
  const url = `/${lang}${path}`
  return {
    title,
    description: page.description,
    alternates: { canonical: url, languages: { ro: `/ro${path}`, en: `/en${path}`, 'x-default': `/ro${path}` } },
    openGraph: { type: 'website', siteName: BRAND_NAME, locale: lang === 'ro' ? 'ro_RO' : 'en_US', url, title, description: page.description, images: [page.image || '/og.png'] },
    twitter: { card: 'summary_large_image' },
    ...(page.index === false && { robots: { index: false } }),
  }
}

// Read once per request, for the event's metadata and its structured data. Drafts are only for admins: never described.
const publicEvent = cache(async (type: HikeType, id: string) => {
  const found = await prisma.hike.findFirst({
    where: { id, type, status: { not: 'draft' } },
    select: { id: true, type: true, title: true, destination: true, description: true, date: true, endDate: true, meetingTime: true, durationHours: true,
      meetingPoint: true, entryFee: true, hasAccommodation: true, accommodationPrice: true, category: true, status: true, coverImageUrl: true, byMember: true },
  })
  return found && (await withDefaultCovers([found]))[0]
})
type PublicEvent = NonNullable<Awaited<ReturnType<typeof publicEvent>>>

/** What and where it is, then its own description, cut at a word to about what search results show. */
function describe(e: PublicEvent, lang: string) {
  const kind = e.type === 'hike' ? (lang === 'ro' ? 'Drumeție' : 'Hike') : e.type === 'via_ferrata' ? 'Via ferrata' : e.category
  const text = [[kind, e.destination, formatHikeDate(e.date, e.endDate, dateLocaleFor(lang), DATE_LONG)].filter(Boolean).join(' · '), e.description]
    .filter(Boolean).join('. ').replace(/\s+/g, ' ').trim()
  return text.length <= 160 ? text : `${text.slice(0, 157).replace(/\s+\S*$/, '')}…`
}

/** An event page's metadata. Events members make (a game among a few people) stay out of search results. */
export async function eventMetadata(type: HikeType, lang: string, id: string): Promise<Metadata> {
  const e = await publicEvent(type, id)
  if (!e) return { robots: { index: false } }
  return pageMetadata(lang, `/${EVENT_PATH[type]}/${e.id}`, {
    title: `${e.title} – ${formatHikeDate(e.date, null, dateLocaleFor(lang), DATE_LONG)}`, description: describe(e, lang), image: e.coverImageUrl, index: !e.byMember,
  })
}

/** An event's structured data (schema.org), or null when it isn't one for search engines. */
export async function eventJsonLd(type: HikeType, lang: string, id: string): Promise<object | null> {
  const e = await publicEvent(type, id)
  if (!e || e.byMember) return null
  const day = (d: Date) => d.toISOString().slice(0, 10)
  // The whole price, as on the event's page: a hike's accommodation is added to its entry fee; a via ferrata's total is kept there.
  const price = Number(e.entryFee) + (e.hasAccommodation || e.type === 'via_ferrata' ? Number(e.accommodationPrice ?? 0) : 0)
  // A hike's meeting time is free text: without an hour in it, only the day is given.
  const timed = parseTimeOfDay(e.meetingTime) != null
  const multiDay = !!e.endDate && e.endDate > e.date
  // On a day with a start time, a bare day would read as ending before it starts: the end is given only when it's known.
  const endDate = multiDay ? day(e.endDate!) : !timed ? day(e.date) : Number(e.durationHours ?? 0) > 0 ? eventEndsAt(e.date, null, e).toISOString() : undefined
  const url = `${SITE_URL}/${lang}/${EVENT_PATH[type]}/${e.id}`
  return {
    '@context': 'https://schema.org',
    '@type': 'SportsEvent',
    name: e.title,
    description: describe(e, lang),
    url,
    startDate: timed ? eventStartsAt(e.date, e).toISOString() : day(e.date),
    endDate,
    eventStatus: `https://schema.org/${e.status === 'cancelled' ? 'EventCancelled' : 'EventScheduled'}`,
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: { '@type': 'Place', name: e.destination, address: [e.meetingPoint, e.destination].filter(Boolean).join(', ') },
    image: [new URL(e.coverImageUrl || '/og.png', SITE_URL).href],
    organizer: { '@type': 'Organization', name: 'Active Timișoara', url: 'https://activetimisoara.ro/' },
    ...(price > 0 && { offers: { '@type': 'Offer', price, priceCurrency: 'RON', url } }),
  }
}
