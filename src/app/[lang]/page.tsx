import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/seo'
import Link from 'next/link'
import { prisma } from '@/lib/db'
import AnyEventCard, { toAnyEventCardData, withPadel } from '@/components/events/AnyEventCard'
import { withDefaultCovers } from '@/lib/categoryCovers'
import { padelCards } from '@/lib/padelTournaments'
import { Mountain, ArrowRight } from 'lucide-react'
import { getDictionary, hasLocale } from '@/lib/i18n'
import { notFound } from 'next/navigation'
import { isPastEvent } from '@/lib/dates'
import { advanceEventStatuses } from '@/lib/autoAdvanceStatus'

const SHOWN = 6

// The next events of every kind: hikes, via ferratas, runs, workshops, padel tournaments…
async function getUpcomingEvents() {
  const [events, padel] = await Promise.all([
    prisma.hike.findMany({
      where: { status: { in: ['upcoming', 'ongoing'] } },
      orderBy: { date: 'asc' },
      include: { participants: { select: { status: true } } },
    }),
    padelCards(),
  ])
  const next = events.filter(e => !isPastEvent(e.status, e.date, e.endDate)).slice(0, SHOWN)
  return withPadel((await withDefaultCovers(next)).map(toAnyEventCardData), padel).slice(0, SHOWN)
}

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params
  if (!hasLocale(lang)) return {}
  const d = await getDictionary(lang)
  return pageMetadata(lang, '', { title: lang === 'ro' ? 'Evenimente sportive și drumeții în Timișoara' : 'Sports events and hikes in Timișoara', description: d.home.heroSubtitle })
}

export default async function HomePage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()

  await advanceEventStatuses()
  const [d, upcomingEvents] = await Promise.all([getDictionary(lang), getUpcomingEvents()])

  return (
    <div>
      {/* Hero */}
      <section className="relative min-h-[88vh] flex items-center justify-center bg-stone-950 text-white overflow-hidden px-4 py-20">
        {/* Background texture */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_-10%,rgba(16,185,129,0.15),transparent)]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_80%_80%,rgba(6,78,59,0.2),transparent)]" />

        {/* Subtle grid */}
        <div className="absolute inset-0 opacity-[0.03]"
          style={{ backgroundImage: 'linear-gradient(#fff 1px,transparent 1px),linear-gradient(90deg,#fff 1px,transparent 1px)', backgroundSize: '60px 60px' }} />

        <div className="relative max-w-4xl mx-auto text-center">
          {/* Label */}
          <div className="inline-flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-semibold px-4 py-2 rounded-full mb-8 tracking-widest uppercase">
            <Mountain size={12} /> {d.home.heroLabel}
          </div>

          <h1 className="text-5xl sm:text-7xl font-black tracking-tight mb-6 leading-[1.05]">
            {d.home.heroTitle}
          </h1>

          <p className="text-lg sm:text-xl text-stone-400 mb-12 max-w-xl mx-auto leading-relaxed">
            {d.home.heroSubtitle}
          </p>

          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link href={`/${lang}/events`}
              className="bg-emerald-500 hover:bg-emerald-400 text-white px-8 py-4 rounded-2xl font-bold text-base shadow-xl shadow-emerald-500/20 hover:shadow-emerald-500/30 transition-all flex items-center justify-center gap-2">
              {d.home.seeAllEvents} <ArrowRight size={18} />
            </Link>
            <Link href={`/${lang}/auth/signup`}
              className="bg-white/5 border border-white/10 text-white px-8 py-4 rounded-2xl font-semibold text-base hover:bg-white/10 transition-all backdrop-blur-sm">
              {d.home.createAccount}
            </Link>
          </div>

        </div>

        {/* Bottom fade */}
        <div className="absolute bottom-0 left-0 right-0 h-24 bg-gradient-to-t from-[#f7f6f3] to-transparent" />
      </section>

      {/* Upcoming events */}
      <section className="max-w-6xl mx-auto px-4 py-20">
        <div className="flex items-end justify-between mb-10">
          <div>
            <p className="text-emerald-600 text-sm font-semibold uppercase tracking-widest mb-2">{lang === 'ro' ? 'Planificate' : 'Scheduled'}</p>
            <h2 className="text-4xl font-black tracking-tight text-stone-900">{d.home.upcomingTitle}</h2>
          </div>
          <Link href={`/${lang}/events`}
            className="hidden sm:flex items-center gap-1.5 text-sm font-semibold text-stone-500 hover:text-emerald-600 transition-colors group">
            {d.home.viewAll}
            <ArrowRight size={15} className="group-hover:translate-x-0.5 transition-transform" />
          </Link>
        </div>

        {upcomingEvents.length === 0 ? (
          <div className="text-center py-24 text-stone-400">
            <Mountain size={48} className="mx-auto mb-4 opacity-20" />
            <p className="text-lg font-medium">{d.home.noEvents}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {upcomingEvents.map(event => <AnyEventCard key={event.id} event={event} lang={lang} dict={d} />)}
          </div>
        )}

        <div className="sm:hidden mt-8 text-center">
          <Link href={`/${lang}/events`}
            className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-600 hover:text-emerald-700 transition-colors">
            {d.home.viewAll} <ArrowRight size={15} />
          </Link>
        </div>
      </section>
    </div>
  )
}
