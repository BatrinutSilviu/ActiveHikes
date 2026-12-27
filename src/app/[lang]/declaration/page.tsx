import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/seo'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { getDictionary, hasLocale } from '@/lib/i18n'
import LegalPage from '@/components/LegalPage'

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params
  if (!hasLocale(lang)) return {}
  const d = await getDictionary(lang)
  return pageMetadata(lang, '/declaration', { title: d.declaration.title, description: d.declaration.intro })
}

// The self-declaration ("declarație pe proprie răspundere", health included) ticked at every sign-up;
// the tick's time is kept on the sign-up (HikeParticipant.agreedToTermsAt).
export default async function DeclarationPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()

  const t = (await getDictionary(lang)).declaration

  return (
    <LegalPage lang={lang} title={t.title} updated={t.updated} intro={t.intro}>
      <ol className="space-y-4 mt-6 mb-8">
        {t.items.map((item, i) => (
          <li key={item.title} className="flex gap-3">
            <span className="shrink-0 w-7 h-7 rounded-full bg-emerald-50 text-emerald-700 text-sm font-bold flex items-center justify-center">{i + 1}</span>
            <div className="min-w-0 break-words">
              <h2 className="font-semibold text-stone-800">{item.title}</h2>
              <p className="text-stone-600 leading-relaxed">{item.text}</p>
            </div>
          </li>
        ))}
      </ol>

      <p className="text-sm text-stone-500 mb-4">{t.closing}</p>
      <Link href={`/${lang}/terms`} className="text-emerald-700 font-medium underline hover:text-emerald-800">{t.termsLink}</Link>
    </LegalPage>
  )
}
