import { prisma } from '@/lib/db'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import RoomJoinButton from '@/components/hikes/RoomJoinButton'
import AttendeeGrid from '@/components/events/AttendeeGrid'
import LoginForNames from '@/components/events/LoginForNames'
import { ArrowLeft } from 'lucide-react'
import { getDictionary, hasLocale } from '@/lib/i18n'
import { advanceEventStatuses } from '@/lib/autoAdvanceStatus'
import { visibleName } from '@/lib/publicNames'

export default async function HikeRoomsPage({ params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params
  if (!hasLocale(lang)) notFound()

  await advanceEventStatuses()
  const [d, session, hike] = await Promise.all([
    getDictionary(lang),
    getServerSession(authOptions),
    prisma.hike.findFirst({
      where: { id, type: 'hike' },
      select: {
        id: true,
        title: true,
        status: true,
        rooms: {
          orderBy: [{ type: 'asc' }, { createdAt: 'asc' }],
          include: {
            occupants: {
              select: { id: true, friendName: true, hostParticipantId: true, host: { select: { user: { select: { name: true } } } }, user: { select: { name: true } } },
            },
          },
        },
      },
    }),
  ])

  if (!hike) notFound()
  if (hike.status === 'draft' && session?.user?.role !== 'admin') notFound()

  const rooms = hike.rooms.map(r => ({
    id: r.id,
    type: r.type,
    label: r.label,
    capacity: r.capacity,
    occupied: r.occupants.length,
    occupants: r.occupants,
  }))

  let userParticipation = null
  if (session?.user?.id) {
    userParticipation = await prisma.hikeParticipant.findUnique({
      where: { hikeId_userId: { hikeId: id, userId: session.user.id } },
      select: { id: true, status: true, roomId: true, friend: { select: { id: true, roomId: true, friendName: true } } },
    })
  }

  const dd = d.hikeDetail
  const roomTypeLabels = dd.roomTypes as Record<string, string>

  return (
    <div className="max-w-2xl mx-auto px-4 py-10">
      <Link href={`/${lang}/hikes/${hike.id}`} className="flex items-center gap-2 text-stone-500 hover:text-stone-700 mb-6">
        <ArrowLeft size={16} /> {hike.title}
      </Link>

      <h1 className="text-2xl font-bold text-stone-900 mb-4">{dd.roomsTitle}</h1>

      {rooms.length === 0 ? (
        <p className="text-stone-400">{d.admin.roomsPage.noRooms}</p>
      ) : (
        <div className="space-y-2">
          {rooms.map(room => {
            const isCurrent = userParticipation?.roomId === room.id
            const isFull = !isCurrent && room.occupied + 1 > room.capacity
            const friend = userParticipation?.friend ?? null
            const isFriendCurrent = friend?.roomId === room.id
            const isFriendFull = !isFriendCurrent && room.occupied + 1 > room.capacity
            return (
              <div key={room.id} className="bg-white border border-stone-100 rounded-xl p-4">
                <div className="flex items-center justify-between mb-4 gap-3">
                  <span className="font-semibold text-stone-800">
                    {roomTypeLabels[room.type] ?? room.type} {room.label}
                  </span>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs font-medium text-stone-400">{room.occupied}/{room.capacity}</span>
                    {userParticipation && userParticipation.status !== 'rejected' && (
                      friend ? (
                        <div className="flex flex-col items-end gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs text-stone-400">{dd.you}</span>
                            <RoomJoinButton hikeId={hike.id} roomId={room.id} isCurrent={isCurrent} isFull={isFull} dict={d.roomPicker} />
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs text-stone-400">{friend.friendName ?? '?'}</span>
                            <RoomJoinButton hikeId={hike.id} roomId={room.id} isCurrent={isFriendCurrent} isFull={isFriendFull} forFriend dict={d.roomPicker} />
                          </div>
                        </div>
                      ) : (
                        <RoomJoinButton hikeId={hike.id} roomId={room.id} isCurrent={isCurrent} isFull={isFull} dict={d.roomPicker} />
                      )
                    )}
                  </div>
                </div>
                {room.occupants.length === 0 ? (
                  <p className="text-stone-400 text-sm">{dd.roomEmpty}</p>
                ) : (
                  <AttendeeGrid variant="plain" people={room.occupants.map(o => ({
                    id: o.id,
                    name: visibleName(!!session, o.user?.name ?? o.friendName) ?? '?',
                    tag: o.id === userParticipation?.id ? dd.you : null,
                    note: o.hostParticipantId ? `${dd.carpool.friendOf} ${visibleName(!!session, o.host?.user?.name) ?? '?'}` : null,
                  }))} />
                )}
              </div>
            )
          })}
          {!session && <LoginForNames lang={lang} path={`/hikes/${hike.id}/rooms`} label={dd.loginForNames} />}
        </div>
      )}
    </div>
  )
}
