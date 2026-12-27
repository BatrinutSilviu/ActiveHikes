import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/lib/seo'

// Private pages aren't blocked here: they answer with noindex (src/proxy.ts), which search engines must be able to read.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: '/' }, sitemap: `${SITE_URL}/sitemap.xml` }
}
