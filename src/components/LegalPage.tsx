import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { BRAND_NAME } from '@/components/BrandMark'

/** The shell of the terms and self-declaration pages: back link, title, date in force and intro. */
export default function LegalPage({ lang, title, updated, intro, children }: {
  lang: string
  title: string
  updated: string
  intro: string
  children: React.ReactNode
}) {
  return (
    <div className="max-w-2xl mx-auto px-4 py-10">
      <Link href={`/${lang}`} className="flex items-center gap-2 text-stone-500 hover:text-stone-700 mb-6">
        <ArrowLeft size={16} /> {BRAND_NAME}
      </Link>
      <h1 className="text-3xl font-bold text-stone-900 mb-1">{title}</h1>
      <p className="text-xs text-stone-400 mb-4">{updated}</p>
      <p className="text-stone-600 leading-relaxed mb-4">{intro}</p>
      {children}
    </div>
  )
}
