import type { MetadataRoute } from 'next'
import { prisma } from '@/lib/db'
import { EVENT_PATH } from '@/lib/eventPaths'
import { locales } from '@/lib/i18n'
import { SITE_URL } from '@/lib/seo'

export const dynamic = 'force-dynamic' // from the database, which the build doesn't have

/** The public pages in both languages: every event except drafts and the ones members made (see eventMetadata). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const events = await prisma.hike.findMany({ where: { status: { not: 'draft' }, byMember: false }, select: { id: true, type: true }, orderBy: { date: 'desc' } })
  const paths = ['', '/events', '/terms', '/declaration', ...events.map(e => `/${EVENT_PATH[e.type]}/${e.id}`)]
  return paths.flatMap(path => locales.map(l => ({
    url: `${SITE_URL}/${l}${path}`,
    alternates: { languages: Object.fromEntries(locales.map(x => [x, `${SITE_URL}/${x}${path}`])) },
  })))
}
