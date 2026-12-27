import type { HikeType } from '@prisma/client'
import { eventJsonLd } from '@/lib/seo'

/** The event for search engines. It's data, not a script that runs, so the page's CSP doesn't apply to it; `<` is
 *  escaped so no event title or description can close the tag. */
export default async function EventJsonLd({ type, lang, id }: { type: HikeType; lang: string; id: string }) {
  const data = await eventJsonLd(type, lang, id)
  return data && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />
}
