'use server'

import { prisma } from '@/lib/db'
import { ParticipantStatus } from '@prisma/client'
import { PAYMENT_WINDOW_MS } from '@/lib/expireParticipants'
import { groupIntoUnits } from '@/lib/participantPairs'
import { revalidateParticipantCountPaths } from '@/lib/revalidateHike'
import { confirmParticipant } from '@/lib/participantConfirm'
import { requireAdmin, requireEventManager } from '@/lib/session'
import { confirmsAtOnce } from '@/lib/sportCategories'
import { adminActor, logged, managerActor, snapshotParticipants, writeParticipantLog } from '@/lib/participantLog'

export async function updateParticipantStatus(
  participantId: string,
  newStatus: ParticipantStatus,
  hikeId: string
) {
  const session = await requireEventManager(hikeId)
  // An event's organiser only manages that event's sign-ups.
  await assertParticipantOf(participantId, hikeId)

  if (newStatus === 'confirmed') {
    await confirmParticipant(participantId, hikeId, { action: 'status', actor: managerActor(session) })
    return
  }

  // Just this person: a friend someone brought is confirmed, waitlisted or rejected on their own.
  const ids = [participantId]
  const before = await snapshotParticipants(ids)
  // Member events and football matches have no payment to wait for, so nothing to expire.
  const deadline = newStatus === 'pending' && !(await confirmsAtOnceById(hikeId))

  await prisma.hikeParticipant.updateMany({
    where: { id: { in: ids } },
    data: {
      status: newStatus,
      paymentDeadline: deadline ? new Date(Date.now() + PAYMENT_WINDOW_MS) : null,
      // No longer confirmed → free up the car seat they were occupying, so it
      // doesn't keep counting against the driver's capacity.
      carDriverParticipantId: null,
    },
  })
  await writeParticipantLog(before, { action: 'status', actor: managerActor(session), toStatus: newStatus })

  revalidateParticipantCountPaths(hikeId)
}

export async function removeFriend(hikeId: string, hostParticipantId: string) {
  const session = await requireEventManager(hikeId)

  const host = await prisma.hikeParticipant.findUnique({
    where: { id: hostParticipantId },
    select: { hikeId: true },
  })
  if (!host || host.hikeId !== hikeId) throw new Error('Invalid participant')

  const friend = await prisma.hikeParticipant.findUnique({ where: { hostParticipantId }, select: { id: true } })
  await logged([friend?.id], { action: 'removed', actor: managerActor(session) },
    () => prisma.hikeParticipant.delete({ where: { hostParticipantId } }))

  revalidateParticipantCountPaths(hikeId)
}

export async function adminAddParticipant(hikeId: string, email: string): Promise<{ status: ParticipantStatus }> {
  const session = await requireAdmin()

  const user = await prisma.user.findFirst({ where: { email: { equals: email.trim(), mode: 'insensitive' } } })
  if (!user) throw new Error('No account found with that email')

  const existing = await prisma.hikeParticipant.findUnique({
    where: { hikeId_userId: { hikeId, userId: user.id } },
  })
  if (existing) throw new Error('This user is already registered for this hike')

  const hike = await prisma.hike.findUnique({ where: { id: hikeId }, select: { maxParticipants: true } })
  if (!hike) throw new Error('Hike not found')

  const confirmedCount = await prisma.hikeParticipant.count({ where: { hikeId, status: 'confirmed' } })
  const status: ParticipantStatus = confirmedCount < hike.maxParticipants ? 'confirmed' : 'waitlist'

  const created = await prisma.hikeParticipant.create({
    data: {
      hikeId,
      userId: user.id,
      status,
      confirmedAt: status === 'confirmed' ? new Date() : undefined,
    },
  })
  await writeParticipantLog(await snapshotParticipants([created.id]), { action: 'added', actor: adminActor(session), fresh: true })

  revalidateParticipantCountPaths(hikeId)

  return { status }
}

export async function adminImportParticipant(hikeId: string, name: string): Promise<{ id: string }> {
  const session = await requireAdmin()

  const trimmedName = name.trim()
  if (!trimmedName) throw new Error('Name is required')

  const hike = await prisma.hike.findUnique({ where: { id: hikeId }, select: { id: true } })
  if (!hike) throw new Error('Hike not found')

  const participant = await prisma.hikeParticipant.create({
    data: {
      hikeId,
      userId: null,
      friendName: trimmedName,
      status: 'confirmed',
      confirmedAt: new Date(),
    },
  })
  await writeParticipantLog(await snapshotParticipants([participant.id]), { action: 'imported', actor: adminActor(session), fresh: true })

  revalidateParticipantCountPaths(hikeId)

  return { id: participant.id }
}

export async function confirmAllPending(hikeId: string): Promise<{ confirmed: number }> {
  const session = await requireEventManager(hikeId)

  const [hike, alreadyConfirmed, pending] = await Promise.all([
    prisma.hike.findUnique({ where: { id: hikeId }, select: { maxParticipants: true } }),
    prisma.hikeParticipant.count({ where: { hikeId, status: 'confirmed' } }),
    prisma.hikeParticipant.findMany({
      where: { hikeId, status: 'pending' },
      orderBy: { joinedAt: 'asc' },
      select: { id: true, hostParticipantId: true },
    }),
  ])

  if (!hike) throw new Error('Hike not found')

  // A host and their friend who are both pending go in together; anyone else on their own.
  const spotsLeft = hike.maxParticipants - alreadyConfirmed
  const idsToConfirm: string[] = []
  for (const unit of groupIntoUnits(pending)) {
    if (idsToConfirm.length + unit.length > spotsLeft) break
    idsToConfirm.push(...unit)
  }

  if (idsToConfirm.length === 0) return { confirmed: 0 }

  await logged(idsToConfirm, { action: 'status', actor: managerActor(session), toStatus: 'confirmed', details: { all: true } },
    () => prisma.hikeParticipant.updateMany({
      where: { id: { in: idsToConfirm } },
      data: { status: 'confirmed', confirmedAt: new Date() },
    }))

  revalidateParticipantCountPaths(hikeId)
  return { confirmed: idsToConfirm.length }
}

async function assertParticipantOf(participantId: string, hikeId: string) {
  const p = await prisma.hikeParticipant.findUnique({ where: { id: participantId }, select: { hikeId: true } })
  if (!p || p.hikeId !== hikeId) throw new Error('Invalid participant')
}

async function confirmsAtOnceById(hikeId: string) {
  const event = await prisma.hike.findUnique({ where: { id: hikeId }, select: { byMember: true, category: true } })
  return !!event && confirmsAtOnce(event)
}
