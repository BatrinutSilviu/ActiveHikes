import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/seo'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { HeartPulse } from 'lucide-react'
import { getDictionary, hasLocale } from '@/lib/i18n'
import LegalPage from '@/components/LegalPage'

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params
  if (!hasLocale(lang)) return {}
  const d = await getDictionary(lang)
  return pageMetadata(lang, '/terms', { title: d.terms.title, description: d.terms.intro })
}

// The terms everyone accepts, together with the self-declaration (/declaration), at every sign-up.
export default async function TermsPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()

  const t = (await getDictionary(lang)).terms

  return (
    <LegalPage lang={lang} title={t.title} updated={t.updated} intro={t.intro}>
      <Link href={`/${lang}/declaration`} className="inline-flex items-center gap-2 text-emerald-700 font-medium underline hover:text-emerald-800 mb-8">
        <HeartPulse size={16} /> {t.declarationLink}
      </Link>

      {t.sections.map((s, i) => (
        <section key={s.title} className="mb-7">
          <h2 className="text-lg font-bold text-stone-800 mb-2">{i + 1}. {s.title}</h2>
          {s.body.map(p => <p key={p} className="text-stone-600 leading-relaxed mb-2">{p}</p>)}
          {s.bullets && (
            <ul className="space-y-2 text-stone-600 list-disc pl-5 leading-relaxed">
              {s.bullets.map(b => <li key={b}>{b}</li>)}
            </ul>
          )}
        </section>
      ))}
    </LegalPage>
  )
}
