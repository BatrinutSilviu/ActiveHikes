import type { Metadata } from 'next'
import Link from 'next/link'
import Navbar from '@/components/Navbar'
import { BRAND_NAME } from '@/components/BrandMark'
import Providers from '@/components/Providers'
import { getDictionary, hasLocale } from '@/lib/i18n'
import { SITE_URL } from '@/lib/seo'
import { notFound } from 'next/navigation'

// For pages without their own (sign-in, profile, admin): the site's; no address, so none claims to be another page.
export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params
  if (!hasLocale(lang)) return {}
  return {
    title: BRAND_NAME,
    description: (await getDictionary(lang)).home.heroSubtitle,
    metadataBase: new URL(SITE_URL),
    openGraph: { type: 'website', siteName: BRAND_NAME, images: ['/og.png'] },
    twitter: { card: 'summary_large_image' },
  }
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ lang: string }>
}) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()

  return (
    <Providers>
      <Navbar />
      <main className="flex-1">{children}</main>
      <footer className="border-t border-stone-200/60 py-8 text-center">
        <div className="text-sm text-stone-400">
          © {new Date().getFullYear()} <span className="font-semibold text-stone-600">{BRAND_NAME}</span>
          {' · '}
          {lang === 'ro' ? 'Sport, natură și oameni faini' : 'Sports, nature and good company'}
          {' · '}
          <Link href={`/${lang}/terms`} className="hover:text-stone-600 hover:underline">
            {lang === 'ro' ? 'Termeni și condiții' : 'Terms & Conditions'}
          </Link>
          {' · '}
          <Link href={`/${lang}/declaration`} className="hover:text-stone-600 hover:underline">
            {lang === 'ro' ? 'Declarație pe proprie răspundere' : 'Self-declaration'}
          </Link>
        </div>
      </footer>
    </Providers>
  )
}
