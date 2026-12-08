import Link from 'next/link'
import { Users } from 'lucide-react'
import type { ParticipantStatus } from '@prisma/client'

type Attendee = {
  id: string
  userId: string | null
  status: ParticipantStatus
  friendName: string | null
  hostParticipantId: string | null
  user: { name: string | null } | null
}

type Dict = {
  title: string
  waitlistTitle: string
  loginToSee: string
  noConfirmedYet: string
  pendingCount: string
  friendOf: string
  you: string
}

/**
 * "Who's coming" on a general event's page: confirmed people by name, then the waitlist in order.
 * Names are for logged-in members only: without `participants` (logged out) it shows a login link.
 */
export default function EventAttendees({ participants, viewerId, loginHref, dict }: {
  /** In sign-up order; null when the viewer isn't logged in. */
  participants: Attendee[] | null
  viewerId: string | null
  loginHref: string
  dict: Dict
}) {
  return (
    <div className="space-y-3">
      <h3 className="font-bold text-stone-800 flex items-center gap-2">
        <Users size={18} /> {dict.title}
      </h3>
      {participants ? <AttendeeList participants={participants} viewerId={viewerId} dict={dict} /> : (
        <Link href={loginHref} className="inline-block py-2.5 text-sm font-medium text-emerald-700 hover:text-emerald-800 underline underline-offset-2">
          {dict.loginToSee}
        </Link>
      )}
    </div>
  )
}

function AttendeeList({ participants, viewerId, dict }: { participants: Attendee[]; viewerId: string | null; dict: Dict }) {
  const byId = new Map(participants.map(p => [p.id, p]))
  const label = (p: Attendee) => {
    const name = p.user?.name ?? p.friendName ?? '?'
    const host = p.hostParticipantId ? byId.get(p.hostParticipantId)?.user?.name ?? '?' : null
    return (
      <>
        {viewerId && p.userId === viewerId ? `${name} (${dict.you})` : name}
        {host && <span className="font-normal opacity-75"> ({dict.friendOf} {host})</span>}
      </>
    )
  }
  const confirmed = participants.filter(p => p.status === 'confirmed')
  const waitlist = participants.filter(p => p.status === 'waitlist')
  const pendingCount = participants.filter(p => p.status === 'pending').length

  return (
    <>
      {confirmed.length === 0 ? (
        <p className="text-stone-400 text-sm">{dict.noConfirmedYet}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {confirmed.map(p => (
            <li key={p.id} className="bg-emerald-50 border border-emerald-100 text-emerald-800 text-sm font-medium px-3 py-1.5 rounded-full break-words max-w-full">
              {label(p)}
            </li>
          ))}
        </ul>
      )}
      {pendingCount > 0 && <p className="text-stone-400 text-xs">{pendingCount} {dict.pendingCount}</p>}
      {waitlist.length > 0 && (
        <div>
          <p className="text-xs text-stone-400 font-medium uppercase tracking-wide mb-1.5">{dict.waitlistTitle}</p>
          <ol className="list-decimal list-inside space-y-1 text-sm text-stone-600">
            {waitlist.map(p => <li key={p.id}>{label(p)}</li>)}
          </ol>
        </div>
      )}
    </>
  )
}
