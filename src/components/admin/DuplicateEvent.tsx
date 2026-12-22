'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { HikeType } from '@prisma/client'
import { Copy, Loader2 } from 'lucide-react'
import { duplicateHike } from '@/app/actions/hikes'
import { useDict, useLocale } from '@/hooks/useDict'
import { eventDay } from '@/lib/dates'
import { EVENT_PATH } from '@/lib/eventPaths'
import { isNetworkError } from '@/lib/net'

/** Copies an event to a new date: asks for the date, makes a draft and opens its admin page. */
export default function DuplicateEvent({ eventId, type }: { eventId: string; type: HikeType }) {
  const router = useRouter()
  const lang = useLocale()
  const dict = useDict()
  const d = dict.admin.duplicate
  const [open, setOpen] = useState(false)
  const [date, setDate] = useState('')
  const [error, setError] = useState('')
  const [isPending, startTransition] = useTransition()

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    startTransition(async () => {
      try {
        const id = await duplicateHike(eventId, date)
        router.push(`/${lang}/admin/${EVENT_PATH[type]}/${id}`)
      } catch (err) {
        setError(isNetworkError(err) ? dict.network.error : d.error)
      }
    })
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50">
        <Copy size={15} /> {d.button}
      </button>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="w-full sm:w-80 rounded-2xl border border-stone-200 bg-white p-4 space-y-3">
      <label className="block">
        <span className="block text-sm font-medium text-stone-700 mb-1">{d.newDate}</span>
        <input type="date" value={date} onChange={e => setDate(e.target.value)} required autoFocus
          min={eventDay(new Date())} max="2099-12-31"
          className="w-full border border-stone-200 rounded-xl px-4 py-3 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white" />
      </label>
      <p className="text-xs text-stone-500">{d.hint}</p>
      {error && <p className="text-red-600 text-sm font-medium">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={isPending}
          className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60">
          {isPending && <Loader2 size={15} className="animate-spin" />} {d.create}
        </button>
        <button type="button" onClick={() => { setOpen(false); setError('') }} disabled={isPending}
          className="rounded-xl border border-stone-200 px-4 py-2.5 text-sm font-medium text-stone-600 transition-colors hover:bg-stone-50 disabled:opacity-60">
          {d.cancel}
        </button>
      </div>
    </form>
  )
}
