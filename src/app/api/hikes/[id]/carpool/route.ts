import { NextRequest, NextResponse } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { prisma } from '@/lib/db'
import { LISTED_PARTICIPANTS, withVisibleNames } from '@/lib/publicNames'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  // Like the spot counts: drafts can't be discovered through the API.
  const hike = await prisma.hike.findUnique({ where: { id }, select: { status: true } })
  if (!hike || hike.status === 'draft') return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // Only whether they're logged in: open pages ask every few seconds, and a full session may query the database.
  const [token, participants] = await Promise.all([getToken({ req }), prisma.hikeParticipant.findMany({
    where: { hikeId: id, ...LISTED_PARTICIPANTS },
    select: {
      id: true,
      status: true,
      friendName: true,
      hostParticipantId: true,
      bringsCar: true,
      carSeats: true,
      carTrip: true,
      carDriverParticipantId: true,
      user: { select: { name: true } },
    },
    orderBy: { joinedAt: 'asc' },
  })])

  return NextResponse.json({ participants: withVisibleNames(!!token, participants) }, {
    headers: { 'Cache-Control': 'no-store' },
  })
}
