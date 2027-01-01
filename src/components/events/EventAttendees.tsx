import { Users } from 'lucide-react'
import type { ParticipantStatus } from '@prisma/client'
import AttendeeGrid from './AttendeeGrid'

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
  noConfirmedYet: string
  pendingCount: string
  friendOf: string
  you: string
}

/** "Who's coming" on a general event's page: confirmed people by name, then the waitlist in order. */
export default function EventAttendees({ participants, viewerId, loginLink, dict }: {
  /** In sign-up order, with their names as the viewer may see them (see lib/publicNames.ts). */
  participants: Attendee[]
  viewerId: string | null
  /** For viewers who only see initials. */
  loginLink?: React.ReactNode
  dict: Dict
}) {
  const byId = new Map(participants.map(p => [p.id, p]))
  const describe = (p: Attendee) => ({
    id: p.id,
    name: p.user?.name ?? p.friendName ?? '?',
    tag: viewerId && p.userId === viewerId ? dict.you : null,
    note: p.hostParticipantId ? `${dict.friendOf} ${byId.get(p.hostParticipantId)?.user?.name ?? '?'}` : null,
  })
  const confirmed = participants.filter(p => p.status === 'confirmed').map(describe)
  const waitlist = participants.filter(p => p.status === 'waitlist').map(describe)
  const pendingCount = participants.filter(p => p.status === 'pending').length

  return (
    <div className="space-y-3">
      <h3 className="font-bold text-stone-800 flex items-center gap-2">
        <Users size={18} /> {dict.title}
      </h3>
      {confirmed.length === 0 ? (
        <p className="text-stone-400 text-sm">{dict.noConfirmedYet}</p>
      ) : (
        <AttendeeGrid people={confirmed} />
      )}
      {pendingCount > 0 && <p className="text-stone-400 text-xs">{pendingCount} {dict.pendingCount}</p>}
      {waitlist.length > 0 && (
        <div className="pt-3">
          <p className="text-xs text-stone-400 font-medium uppercase tracking-wide mb-2">{dict.waitlistTitle}</p>
          <AttendeeGrid people={waitlist} variant="queue" />
        </div>
      )}
      {loginLink}
    </div>
  )
}
