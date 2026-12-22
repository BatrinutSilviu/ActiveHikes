'use server'

import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { revalidatePath } from 'next/cache'
import { Difficulty, HikeStatus, HikeType } from '@prisma/client'
import { cleanPitch, confirmsAtOnce } from '@/lib/sportCategories'
import { revalidateLocalePaths } from '@/lib/i18n'
import { PAYMENT_WINDOW_MS } from '@/lib/expireParticipants'
import { syncHikeRooms } from '@/lib/rooms'
import { revalidateParticipantCountPaths } from '@/lib/revalidateHike'
import { requireAdmin } from '@/lib/session'
import { notifyManagement } from '@/lib/managementSync'
import { adminActor, logged, selfActor, snapshotParticipants, writeParticipantLog } from '@/lib/participantLog'
import { promoteFromWaitlist } from '@/lib/memberWaitlist'
import { canonicalCategory } from '@/lib/eventCategories'
import { isPastEvent } from '@/lib/dates'
import { type CarTrip, isCarTrip, tripCompatible, fitsInCar, goesThere, goesBack } from '@/lib/carTrip'

const DRIVER_SELECT = {
  hikeId: true,
  bringsCar: true,
  carSeats: true,
  carTrip: true,
  hostParticipantId: true,
  carPassengers: { where: { status: 'confirmed' }, select: { id: true, carTrip: true } },
} as const

/**
 * Validates that the given riders (id + trip) can sit in the driver's car.
 * Returns an error message, or null when the move is allowed.
 */
// Car details as a client may send them: seats 1–8, a pickup point only with both coordinates in range.
function sanitizeSeats(seats: number | undefined): number | undefined {
  return typeof seats === 'number' && Number.isInteger(seats) && seats >= 1 && seats <= 8 ? seats : undefined
}
function sanitizePickup(lat: number | null | undefined, lng: number | null | undefined): [number | undefined, number | undefined] {
  const ok = typeof lat === 'number' && typeof lng === 'number' && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
  return ok ? [lat, lng] : [undefined, undefined]
}

// Names for the participant history: who's driving the car someone rides in, and which room they got.
async function driverName(driverParticipantId: string | null) {
  if (!driverParticipantId) return null
  return (await snapshotParticipants([driverParticipantId]))[0]?.personName ?? null
}
async function roomLabel(roomId: string | null) {
  if (!roomId) return null
  return (await prisma.hikeRoom.findUnique({ where: { id: roomId }, select: { label: true } }))?.label ?? null
}

async function checkDriverCanTake(
  hikeId: string,
  driverParticipantId: string,
  riders: { id: string; carTrip: CarTrip }[],
): Promise<string | null> {
  const driver = await prisma.hikeParticipant.findUnique({ where: { id: driverParticipantId }, select: DRIVER_SELECT })
  if (!driver || driver.hikeId !== hikeId || !driver.bringsCar || driver.hostParticipantId !== null) return 'Invalid driver'
  if (riders.some(r => !tripCompatible(driver.carTrip, r.carTrip))) return 'This car does not cover that direction'
  const riderIds = riders.map(r => r.id)
  const existing = driver.carPassengers.filter(p => !riderIds.includes(p.id)).map(p => p.carTrip)
  if (driver.carSeats !== null && !fitsInCar(driver.carSeats, existing, riders.map(r => r.carTrip))) return 'Car is full'
  return null
}

export async function joinHike(
  hikeId: string,
  friendName?: string,
  bringsCar?: boolean,
  carSeats?: number,
  pickupLat?: number,
  pickupLng?: number,
  agreedToTerms?: boolean,
  carTrip?: CarTrip,
  friendDeclared?: boolean,
) {
  const session = await getServerSession(authOptions)
  if (!session) throw new Error('Not authenticated')

  const trip: CarTrip = isCarTrip(carTrip) ? carTrip : 'both'
  const trimmedFriendName = friendName?.trim().slice(0, 100) || null
  carSeats = sanitizeSeats(carSeats)
  ;[pickupLat, pickupLng] = sanitizePickup(pickupLat, pickupLng)

  const isAdmin = session.user.role === 'admin'
  // Everyone ticks the terms and the self-declaration (health included) at every sign-up, and whoever
  // brings a friend confirms they showed it to them. Admins adding themselves are exempt.
  if (!isAdmin && (agreedToTerms !== true || (trimmedFriendName && friendDeclared !== true))) {
    throw new Error('Please accept the terms and the self-declaration')
  }
  const agreedAt = new Date()

  await prisma.$transaction(async (tx) => {
    // Lock the hike row so concurrent joins are serialized
    const hikes = await tx.$queryRaw<{ maxParticipants: number; status: string; date: Date; endDate: Date | null; meetingTime: string | null; durationHours: string | null; byMember: boolean; category: string | null }[]>`
      SELECT "maxParticipants", "status", "date", "endDate", "meetingTime", "durationHours"::text AS "durationHours", "byMember", "category" FROM "Hike" WHERE id = ${hikeId} FOR UPDATE
    `
    if (!hikes.length) throw new Error('Hike not found')
    if (hikes[0].status === 'draft' && !isAdmin) throw new Error('Hike not found')
    // Nobody signs up for a cancelled or finished event (admins add people from the admin page).
    if (!isAdmin && (hikes[0].status === 'cancelled' || isPastEvent(hikes[0].status, hikes[0].date, hikes[0].endDate, hikes[0]))) {
      throw new Error('Registration is closed')
    }

    const confirmed = await tx.hikeParticipant.count({
      where: { hikeId, status: 'confirmed' },
    })

    const neededSpots = trimmedFriendName ? 2 : 1
    const isFull = confirmed + neededSpots > hikes[0].maxParticipants
    // A member's event or a football match: a spot is yours as soon as you sign up, no payment to wait for.
    const status = isAdmin ? 'confirmed' : isFull ? 'waitlist' : confirmsAtOnce(hikes[0]) ? 'confirmed' : 'pending'
    const confirmedAt = status === 'confirmed' ? new Date() : undefined
    const paymentDeadline = status === 'pending' ? new Date(Date.now() + PAYMENT_WINDOW_MS) : null

    const host = await tx.hikeParticipant.create({
      data: {
        hikeId,
        userId: session.user.id,
        status,
        confirmedAt,
        paymentDeadline,
        agreedToTermsAt: agreedToTerms === true ? agreedAt : null,
        bringsCar: bringsCar ?? false,
        carSeats: bringsCar && carSeats && carSeats > 0 ? carSeats : null,
        carTrip: trip,
        pickupLat: pickupLat ?? null,
        pickupLng: pickupLng ?? null,
      },
    })

    let friendId: string | null = null
    if (trimmedFriendName) {
      friendId = (await tx.hikeParticipant.create({
        data: {
          hikeId,
          userId: null,
          status,
          confirmedAt,
          paymentDeadline,
          friendName: trimmedFriendName,
          hostParticipantId: host.id,
          agreedToTermsAt: friendDeclared === true ? agreedAt : null,
          bringsCar: false,
          carTrip: trip,
          carDriverParticipantId: bringsCar ? host.id : null,
        },
      })).id
    }

    await writeParticipantLog(await snapshotParticipants([host.id, friendId], tx), {
      action: 'joined', actor: selfActor, fresh: true,
      details: p => p.id === host.id && bringsCar ? { bringsCar: true, carSeats: carSeats ?? null } : undefined,
    }, tx)
  })

  revalidateParticipantCountPaths(hikeId)
}

export async function cancelRegistration(hikeId: string) {
  const session = await getServerSession(authOptions)
  if (!session) throw new Error('Not authenticated')

  const participation = await prisma.hikeParticipant.findUnique({
    where: { hikeId_userId: { hikeId, userId: session.user.id } },
    select: { id: true, status: true, friend: { select: { id: true } }, hike: { select: { byMember: true, category: true, createdById: true, status: true, date: true, endDate: true, meetingTime: true, durationHours: true } } },
  })

  if (!participation) throw new Error('Registration not found')
  if (participation.hike.byMember && participation.hike.createdById === session.user.id) {
    throw new Error('You organise this event — cancel it instead')
  }
  // A paid spot can't just be dropped; where spots are confirmed at once (a member's event, football),
  // anyone can drop out and the waitlist moves up.
  const canLeave = confirmsAtOnce(participation.hike)
  if (participation.status === 'confirmed' && !canLeave) throw new Error('Confirmed registrations cannot be cancelled')
  // Once it has happened (or was cancelled), the list of who went stays as it is: no dropping out, no one moved up.
  const { hike } = participation
  if (participation.status === 'confirmed' && isPastEvent(hike.status, hike.date, hike.endDate, hike)) throw new Error('Registration is closed')

  // Their friend goes with them (deleted along with the sign-up).
  await logged([participation.id, participation.friend?.id], { action: 'cancelled', actor: selfActor },
    () => prisma.hikeParticipant.delete({ where: { id: participation.id } }))
  if (canLeave && participation.status === 'confirmed') await promoteFromWaitlist(hikeId)

  revalidateParticipantCountPaths(hikeId)
}

export async function updateCarPreference(hikeId: string, bringsCar: boolean, carSeats?: number, pickupLat?: number | null, pickupLng?: number | null, carTrip?: CarTrip) {
  const session = await getServerSession(authOptions)
  if (!session) throw new Error('Not authenticated')

  const trip: CarTrip | undefined = isCarTrip(carTrip) ? carTrip : undefined
  carSeats = sanitizeSeats(carSeats)
  // null clears the pickup point; numbers must be real coordinates.
  if (typeof pickupLat === 'number' && typeof pickupLng === 'number') {
    ;[pickupLat, pickupLng] = sanitizePickup(pickupLat, pickupLng)
  }

  const participation = await prisma.hikeParticipant.findUnique({
    where: { hikeId_userId: { hikeId, userId: session.user.id } },
    select: { id: true, driverLocked: true, carDriverParticipantId: true, friend: { select: { id: true, carDriverParticipantId: true } } },
  })
  if (!participation) throw new Error('Registration not found')
  if (bringsCar && participation.driverLocked) throw new Error('The organiser has taken you off the drivers')

  // Friend only rides along automatically if they were already riding with
  // whichever driver the host had (or nobody) — i.e. not separately assigned.
  const wasLinked = participation.friend
    ? participation.friend.carDriverParticipantId === participation.carDriverParticipantId
    : false
  const before = await snapshotParticipants([participation.id])

  await prisma.$transaction(async (tx) => {
    await tx.hikeParticipant.update({
      where: { id: participation.id },
      data: {
        bringsCar,
        carSeats: bringsCar && carSeats && carSeats > 0 ? carSeats : null,
        ...(trip ? { carTrip: trip } : {}),
        ...(pickupLat !== undefined ? { pickupLat } : {}),
        ...(pickupLng !== undefined ? { pickupLng } : {}),
      },
    })

    // The friend travels the same way as their host.
    if (participation.friend && trip) {
      await tx.hikeParticipant.update({ where: { id: participation.friend.id }, data: { carTrip: trip } })
    }

    if (participation.friend) {
      if (bringsCar && wasLinked) {
        await tx.hikeParticipant.update({
          where: { id: participation.friend.id },
          data: { carDriverParticipantId: participation.id },
        })
      } else if (!bringsCar && participation.friend.carDriverParticipantId === participation.id) {
        await tx.hikeParticipant.update({
          where: { id: participation.friend.id },
          data: { carDriverParticipantId: null },
        })
      }
    }

    if (!trip) return

    // A changed direction may no longer match the car people are in:
    if (bringsCar) {
      // Drop passengers this driver no longer covers (e.g. driver now only goes there).
      const passengers = await tx.hikeParticipant.findMany({
        where: { carDriverParticipantId: participation.id },
        select: { id: true, carTrip: true },
      })
      const dropIds = passengers.filter(p => !tripCompatible(trip, p.carTrip)).map(p => p.id)
      if (dropIds.length) {
        await tx.hikeParticipant.updateMany({ where: { id: { in: dropIds } }, data: { carDriverParticipantId: null } })
      }
    }

    // Leave any car (own or friend's) that doesn't cover the new direction or is now over capacity.
    const riderIds = [participation.id, ...(participation.friend ? [participation.friend.id] : [])]
    const riders = await tx.hikeParticipant.findMany({
      where: { id: { in: riderIds }, carDriverParticipantId: { not: null } },
      select: {
        id: true,
        carTrip: true,
        carDriver: { select: { carTrip: true, carSeats: true, carPassengers: { where: { status: 'confirmed' }, select: { carTrip: true } } } },
      },
    })
    for (const r of riders) {
      const d = r.carDriver
      if (!d) continue
      const ok = tripCompatible(d.carTrip, r.carTrip) &&
        (d.carSeats === null || fitsInCar(d.carSeats, d.carPassengers.map(p => p.carTrip), []))
      if (!ok) {
        await tx.hikeParticipant.update({ where: { id: r.id }, data: { carDriverParticipantId: null } })
      }
    }
  })

  await writeParticipantLog(before, {
    action: 'car', actor: selfActor,
    details: { bringsCar, carSeats: bringsCar && carSeats ? carSeats : null, ...(trip ? { carTrip: trip } : {}) },
  })

  revalidateParticipantCountPaths(hikeId)
}

export async function assignCarDriver(hikeId: string, driverParticipantId: string | null) {
  const session = await getServerSession(authOptions)
  if (!session) throw new Error('Not authenticated')

  const participation = await prisma.hikeParticipant.findUnique({
    where: { hikeId_userId: { hikeId, userId: session.user.id } },
    select: { id: true, bringsCar: true, carTrip: true, carDriverParticipantId: true, friend: { select: { id: true, carTrip: true, carDriverParticipantId: true } } },
  })
  if (!participation) throw new Error('Not registered for this hike')
  if (participation.bringsCar) throw new Error('Drivers cannot join another car')

  // Move the friend along only while they're still linked (riding with the
  // same driver, or both unassigned) — once separately assigned, they stay put.
  const linked = participation.friend
    ? participation.friend.carDriverParticipantId === participation.carDriverParticipantId
    : false
  const moving = linked && participation.friend ? [participation, participation.friend] : [participation]
  const movingIds = moving.map(m => m.id)

  if (driverParticipantId !== null) {
    const error = await checkDriverCanTake(hikeId, driverParticipantId, moving)
    if (error) throw new Error(error)
  }

  await logged(movingIds, { action: 'ride', actor: selfActor, details: { driver: await driverName(driverParticipantId) } }, () =>
    prisma.$transaction(
      movingIds.map(id => prisma.hikeParticipant.update({ where: { id }, data: { carDriverParticipantId: driverParticipantId } }))
    ))

  revalidateParticipantCountPaths(hikeId)
}

export async function assignFriendCarDriver(hikeId: string, driverParticipantId: string | null) {
  const session = await getServerSession(authOptions)
  if (!session) throw new Error('Not authenticated')

  const participation = await prisma.hikeParticipant.findUnique({
    where: { hikeId_userId: { hikeId, userId: session.user.id } },
    select: { friend: { select: { id: true, carTrip: true } } },
  })
  if (!participation?.friend) throw new Error('No friend registered')
  const friendId = participation.friend.id

  if (driverParticipantId !== null) {
    const error = await checkDriverCanTake(hikeId, driverParticipantId, [participation.friend])
    if (error) throw new Error(error)
  }

  await logged([friendId], { action: 'ride', actor: selfActor, details: { driver: await driverName(driverParticipantId) } },
    () => prisma.hikeParticipant.update({ where: { id: friendId }, data: { carDriverParticipantId: driverParticipantId } }))

  revalidateParticipantCountPaths(hikeId)
}

export async function adminAssignCarDriver(hikeId: string, participantId: string, driverParticipantId: string | null): Promise<{ error: string } | { success: true }> {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'admin') return { error: 'Unauthorized' }

  const participant = await prisma.hikeParticipant.findUnique({
    where: { id: participantId },
    select: { hikeId: true, bringsCar: true, carTrip: true },
  })
  if (!participant || participant.hikeId !== hikeId) return { error: 'Invalid participant' }
  if (participant.bringsCar) return { error: 'Drivers cannot be assigned as a passenger' }

  if (driverParticipantId !== null) {
    const error = await checkDriverCanTake(hikeId, driverParticipantId, [{ id: participantId, carTrip: participant.carTrip }])
    if (error) return { error }
  }

  await logged([participantId], { action: 'ride', actor: adminActor(session), details: { driver: await driverName(driverParticipantId) } },
    () => prisma.hikeParticipant.update({ where: { id: participantId }, data: { carDriverParticipantId: driverParticipantId } }))

  revalidateParticipantCountPaths(hikeId)
  return { success: true }
}

/**
 * Take away a participant's "I'm driving" choice: they become a passenger without a car, everyone riding with them is
 * taken out of their car, and they can't pick "I'm driving" again until an admin allows it (adminAllowDriving).
 */
export async function adminRevokeDriver(hikeId: string, participantId: string): Promise<{ error: string } | { success: true; releasedIds: string[] }> {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'admin') return { error: 'Unauthorized' }

  const participant = await prisma.hikeParticipant.findUnique({
    where: { id: participantId },
    select: { hikeId: true, bringsCar: true, carPassengers: { select: { id: true } } },
  })
  if (!participant || participant.hikeId !== hikeId) return { error: 'Invalid participant' }
  if (!participant.bringsCar) {
    await prisma.hikeParticipant.update({ where: { id: participantId }, data: { driverLocked: true } })
    return { success: true, releasedIds: [] }
  }

  const releasedIds = participant.carPassengers.map(p => p.id)
  const [driverBefore, passengersBefore] = await Promise.all([
    snapshotParticipants([participantId]),
    snapshotParticipants(releasedIds),
  ])

  await prisma.$transaction([
    prisma.hikeParticipant.update({ where: { id: participantId }, data: { bringsCar: false, carSeats: null, driverLocked: true } }),
    prisma.hikeParticipant.updateMany({ where: { carDriverParticipantId: participantId }, data: { carDriverParticipantId: null } }),
  ])

  await writeParticipantLog(driverBefore, { action: 'car', actor: adminActor(session), details: { bringsCar: false } })
  await writeParticipantLog(passengersBefore, { action: 'ride', actor: adminActor(session), details: { driver: null } })

  revalidateParticipantCountPaths(hikeId)
  return { success: true, releasedIds }
}

/**
 * Set which way a driver goes (e.g. "there" when they stay at the destination). A friend riding in their car travels
 * the same way; passengers the car no longer covers (they need the other leg) are taken out of it.
 */
export async function adminSetDriverTrip(hikeId: string, participantId: string, trip: CarTrip): Promise<{ error: string } | { success: true; releasedIds: string[] }> {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'admin') return { error: 'Unauthorized' }
  if (!isCarTrip(trip)) return { error: 'Invalid direction' }

  const driver = await prisma.hikeParticipant.findUnique({
    where: { id: participantId },
    select: {
      hikeId: true, bringsCar: true, carSeats: true, carTrip: true,
      friend: { select: { id: true, carDriverParticipantId: true } },
      carPassengers: { select: { id: true, carTrip: true } },
    },
  })
  if (!driver || driver.hikeId !== hikeId) return { error: 'Invalid participant' }
  if (!driver.bringsCar) return { error: 'Not a driver' }
  if (driver.carTrip === trip) return { success: true, releasedIds: [] }

  const friendInCar = driver.friend && driver.friend.carDriverParticipantId === participantId ? driver.friend.id : null
  const releasedIds = driver.carPassengers
    .filter(p => p.id !== friendInCar && !tripCompatible(trip, p.carTrip))
    .map(p => p.id)
  const [driverBefore, releasedBefore] = await Promise.all([
    snapshotParticipants([participantId]),
    snapshotParticipants(releasedIds),
  ])

  await prisma.$transaction([
    prisma.hikeParticipant.update({ where: { id: participantId }, data: { carTrip: trip } }),
    ...(friendInCar ? [prisma.hikeParticipant.update({ where: { id: friendInCar }, data: { carTrip: trip } })] : []),
    ...(releasedIds.length ? [prisma.hikeParticipant.updateMany({ where: { id: { in: releasedIds } }, data: { carDriverParticipantId: null } })] : []),
  ])

  await writeParticipantLog(driverBefore, { action: 'car', actor: adminActor(session), details: { bringsCar: true, carSeats: driver.carSeats, carTrip: trip } })
  await writeParticipantLog(releasedBefore, { action: 'ride', actor: adminActor(session), details: { driver: null } })

  revalidateParticipantCountPaths(hikeId)
  return { success: true, releasedIds }
}

/** Make a passenger a driver with `seats` seats for passengers (1–8). They leave the car they were riding in. */
export async function adminMakeDriver(hikeId: string, participantId: string, seats: number): Promise<{ error: string } | { success: true; seats: number }> {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'admin') return { error: 'Unauthorized' }

  const carSeats = sanitizeSeats(seats)
  if (!carSeats) return { error: 'Seats must be between 1 and 8' }

  const participant = await prisma.hikeParticipant.findUnique({
    where: { id: participantId },
    select: { hikeId: true, bringsCar: true, hostParticipantId: true },
  })
  if (!participant || participant.hikeId !== hikeId) return { error: 'Invalid participant' }
  if (participant.hostParticipantId !== null) return { error: "A friend someone brought can't be a driver" }

  await logged([participantId], { action: 'car', actor: adminActor(session), details: { bringsCar: true, carSeats } },
    () => prisma.hikeParticipant.update({
      where: { id: participantId },
      data: { bringsCar: true, carSeats, driverLocked: false, carDriverParticipantId: null },
    }))

  revalidateParticipantCountPaths(hikeId)
  return { success: true, seats: carSeats }
}

/** Let a participant removed as a driver pick "I'm driving" again (they turn it on themselves). */
export async function adminAllowDriving(hikeId: string, participantId: string): Promise<{ error: string } | { success: true }> {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'admin') return { error: 'Unauthorized' }

  const participant = await prisma.hikeParticipant.findUnique({ where: { id: participantId }, select: { hikeId: true } })
  if (!participant || participant.hikeId !== hikeId) return { error: 'Invalid participant' }

  await prisma.hikeParticipant.update({ where: { id: participantId }, data: { driverLocked: false } })
  revalidateParticipantCountPaths(hikeId)
  return { success: true }
}

/** Mark a participant as not paying for gas (or paying again). Exempt people are left out of the gas split. */
export async function adminSetGasExempt(hikeId: string, participantId: string, exempt: boolean): Promise<{ error: string } | { success: true }> {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'admin') return { error: 'Unauthorized' }

  const participant = await prisma.hikeParticipant.findUnique({ where: { id: participantId }, select: { hikeId: true, gasExempt: true } })
  if (!participant || participant.hikeId !== hikeId) return { error: 'Invalid participant' }
  if (participant.gasExempt === exempt) return { success: true }

  await logged([participantId], { action: 'gas', actor: adminActor(session), details: { exempt } },
    () => prisma.hikeParticipant.update({ where: { id: participantId }, data: { gasExempt: exempt } }))

  revalidateLocalePaths(`/admin/hikes/${hikeId}/cars`, revalidatePath)
  return { success: true }
}

/** Tick (or untick) a participant's share of the gas money as paid. */
export async function adminSetGasPaid(hikeId: string, participantId: string, paid: boolean): Promise<{ error: string } | { success: true }> {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'admin') return { error: 'Unauthorized' }

  const participant = await prisma.hikeParticipant.findUnique({ where: { id: participantId }, select: { hikeId: true, gasPaidAt: true } })
  if (!participant || participant.hikeId !== hikeId) return { error: 'Invalid participant' }
  if ((participant.gasPaidAt !== null) === paid) return { success: true }

  await logged([participantId], { action: 'gas', actor: adminActor(session), details: { paid } },
    () => prisma.hikeParticipant.update({ where: { id: participantId }, data: { gasPaidAt: paid ? new Date() : null } }))

  revalidateLocalePaths(`/admin/hikes/${hikeId}/cars`, revalidatePath)
  return { success: true }
}

export async function assignRoom(hikeId: string, roomId: string | null) {
  const session = await getServerSession(authOptions)
  if (!session) throw new Error('Not authenticated')

  const participation = await prisma.hikeParticipant.findUnique({
    where: { hikeId_userId: { hikeId, userId: session.user.id } },
    select: { id: true, roomId: true, friend: { select: { id: true, roomId: true } } },
  })
  if (!participation) throw new Error('Not registered for this hike')

  // Move the friend along only while they're still linked (same room, or both
  // unassigned) — once separately assigned, they stay put.
  const linked = participation.friend ? participation.friend.roomId === participation.roomId : false
  const movingIds = linked && participation.friend ? [participation.id, participation.friend.id] : [participation.id]
  const neededSeats = movingIds.length

  if (roomId !== null) {
    const room = await prisma.hikeRoom.findUnique({
      where: { id: roomId },
      select: { hikeId: true, capacity: true, occupants: { select: { id: true } } },
    })
    if (!room || room.hikeId !== hikeId) throw new Error('Invalid room')
    const taken = room.occupants.filter(o => !movingIds.includes(o.id)).length
    if (taken + neededSeats > room.capacity) throw new Error('Room is full')
  }

  await logged(movingIds, { action: 'room', actor: selfActor, details: { room: await roomLabel(roomId) } }, () =>
    prisma.$transaction(
      movingIds.map(id => prisma.hikeParticipant.update({ where: { id }, data: { roomId } }))
    ))

  revalidateLocalePaths(`/hikes/${hikeId}`, revalidatePath)
}

export async function assignFriendRoom(hikeId: string, roomId: string | null) {
  const session = await getServerSession(authOptions)
  if (!session) throw new Error('Not authenticated')

  const participation = await prisma.hikeParticipant.findUnique({
    where: { hikeId_userId: { hikeId, userId: session.user.id } },
    select: { friend: { select: { id: true } } },
  })
  if (!participation?.friend) throw new Error('No friend registered')
  const friendId = participation.friend.id

  if (roomId !== null) {
    const room = await prisma.hikeRoom.findUnique({
      where: { id: roomId },
      select: { hikeId: true, capacity: true, occupants: { select: { id: true } } },
    })
    if (!room || room.hikeId !== hikeId) throw new Error('Invalid room')
    const taken = room.occupants.filter(o => o.id !== friendId).length
    if (taken + 1 > room.capacity) throw new Error('Room is full')
  }

  await logged([friendId], { action: 'room', actor: selfActor, details: { room: await roomLabel(roomId) } },
    () => prisma.hikeParticipant.update({ where: { id: friendId }, data: { roomId } }))

  revalidateLocalePaths(`/hikes/${hikeId}`, revalidatePath)
}

export async function adminAssignRoom(hikeId: string, participantId: string, roomId: string | null) {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'admin') throw new Error('Unauthorized')

  const participant = await prisma.hikeParticipant.findUnique({
    where: { id: participantId },
    select: { hikeId: true },
  })
  if (!participant || participant.hikeId !== hikeId) throw new Error('Invalid participant')

  if (roomId !== null) {
    const room = await prisma.hikeRoom.findUnique({
      where: { id: roomId },
      select: { hikeId: true, capacity: true, occupants: { select: { id: true } } },
    })
    if (!room || room.hikeId !== hikeId) throw new Error('Invalid room')
    const taken = room.occupants.filter(o => o.id !== participantId).length
    if (taken + 1 > room.capacity) throw new Error('Room is full')
  }

  await logged([participantId], { action: 'room', actor: adminActor(session), details: { room: await roomLabel(roomId) } },
    () => prisma.hikeParticipant.update({ where: { id: participantId }, data: { roomId } }))

  revalidateLocalePaths(`/admin/hikes/${hikeId}`, revalidatePath)
  revalidateLocalePaths(`/hikes/${hikeId}`, revalidatePath)
}

// A half-typed year in a date picker (e.g. "26" → year 0026) silently produces a
// date in the distant past, which drops the event straight into History.
function assertSaneDate(value: string | null | undefined) {
  if (!value) return
  const year = new Date(value).getUTCFullYear()
  if (!(year >= 2020 && year <= 2099)) throw new Error(`Invalid date: ${value}`)
}

// A clock time as the forms send it ("18:30"); empty means not set.
function assertTime(value: string | null | undefined) {
  if (value && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error(`Invalid time: ${value}`)
}

// A general event's advance can't be more than its price.
function assertAdvance(advanceFee: number | null | undefined, entryFee: number | null | undefined) {
  if (advanceFee == null) return
  if (advanceFee < 0) throw new Error('The advance cannot be negative')
  if (entryFee != null && advanceFee > entryFee) throw new Error('The advance cannot be more than the price')
}

export async function createHike(data: {
  type?: HikeType
  // Payment methods to show; left out = every active one.
  bankAccountIds?: string[]
  title: string
  destination: string
  description?: string
  date: string
  endDate?: string
  meetingTime?: string
  groupCount?: number
  entryFee: number
  maxParticipants: number
  mountainRange?: string
  startingPoint?: string
  meetingPoint?: string
  durationHours?: number
  hasCamping: boolean
  campingDetails?: string
  campingUrl?: string
  campingPrice?: number
  hasAccommodation: boolean
  peoplePerCar?: number
  carsNeeded?: number
  accommodationDetails?: string
  accommodationUrl?: string
  accommodationPrice?: number
  accommodationDeposit?: number
  doubleRoomCount?: number
  tripleRoomCount?: number
  quadrupleRoomCount?: number
  breakfastTime?: string
  dinnerTime?: string
  checkInTime?: string
  checkOutTime?: string
  difficulty?: string
  coverImageUrl?: string
  coverImageUrl2?: string
  gpxApproximateUrl?: string
  essentials?: string[]
  externalPhotosUrl?: string
  whatsappGroupUrl?: string
  // General events only.
  category?: string
  endTime?: string
  advanceFee?: number
  pitchSize?: string | null
  pitchSurface?: string | null
}) {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'admin') throw new Error('Unauthorized')

  const type = data.type ?? 'hike'
  // Via Ferrata events don't support camping/accommodation/rooms/difficulty —
  // ignore those fields server-side even if the client sent stale values.
  const isHike = type === 'hike'
  assertSaneDate(data.date)
  assertSaneDate(data.endDate)
  if (isHike && data.endDate && data.endDate < data.date) throw new Error('End date cannot be before the start date')
  const isEvent = type === 'event'
  if (isEvent) {
    assertTime(data.meetingTime)
    assertTime(data.endTime)
    assertAdvance(data.advanceFee, data.entryFee)
  }
  // One of the management app's event types, spelled as it spells it.
  const category = isEvent && data.category?.trim() ? await canonicalCategory(data.category.trim()) : null
  const pitch = cleanPitch(category, data.pitchSize, data.pitchSurface)

  const hike = await prisma.hike.create({
    data: {
      type,
      title: data.title,
      destination: data.destination,
      description: data.description || null,
      date: new Date(data.date),
      endDate: (isHike || isEvent) && data.endDate ? new Date(data.endDate) : null,
      meetingTime: data.meetingTime || null,
      groupCount: data.groupCount ?? null,
      entryFee: data.entryFee,
      maxParticipants: data.maxParticipants,
      mountainRange: isHike ? (data.mountainRange || null) : null,
      startingPoint: data.startingPoint || null,
      meetingPoint: data.meetingPoint || null,
      durationHours: data.durationHours ?? null,
      hasCamping: isHike ? data.hasCamping : false,
      campingDetails: isHike ? (data.campingDetails || null) : null,
      campingUrl: isHike ? (data.campingUrl || null) : null,
      campingPrice: isHike ? (data.campingPrice ?? null) : null,
      hasAccommodation: isHike ? data.hasAccommodation : false,
      peoplePerCar: data.peoplePerCar ?? 5,
      carsNeeded: data.carsNeeded ?? null,
      accommodationDetails: isHike ? (data.accommodationDetails || null) : null,
      accommodationUrl: isHike ? (data.accommodationUrl || null) : null,
      // Reused for Via Ferrata as the total price / advance fee, not accommodation.
      accommodationPrice: data.accommodationPrice ?? null,
      accommodationDeposit: data.accommodationDeposit ?? null,
      doubleRoomCount: isHike ? (data.doubleRoomCount ?? 0) : 0,
      tripleRoomCount: isHike ? (data.tripleRoomCount ?? 0) : 0,
      quadrupleRoomCount: isHike ? (data.quadrupleRoomCount ?? 0) : 0,
      breakfastTime: isHike ? (data.breakfastTime || null) : null,
      dinnerTime: isHike ? (data.dinnerTime || null) : null,
      checkInTime: isHike ? (data.checkInTime || null) : null,
      checkOutTime: isHike ? (data.checkOutTime || null) : null,
      difficulty: isHike ? ((data.difficulty as Difficulty) || null) : null,
      // Left empty, a general event shows its kind's default photo (lib/categoryCovers).
      coverImageUrl: data.coverImageUrl || null,
      coverImageUrl2: data.coverImageUrl2 || null,
      gpxApproximateUrl: isHike ? (data.gpxApproximateUrl || null) : null,
      essentials: data.essentials ?? [],
      externalPhotosUrl: data.externalPhotosUrl || null,
      whatsappGroupUrl: data.whatsappGroupUrl || null,
      category,
      ...pitch,
      endTime: isEvent ? (data.endTime || null) : null,
      advanceFee: isEvent ? (data.advanceFee ?? null) : null,
      status: 'draft',
      createdById: session.user.id,
      // The payment methods picked in the form; by default every currently active one.
      // The event's edit page changes them afterwards.
      bankAccounts: {
        connect: data.bankAccountIds
          ? data.bankAccountIds.map(id => ({ id }))
          : await prisma.bankAccount.findMany({ where: { isActive: true }, select: { id: true } }),
      },
    },
  })

  if (isHike) {
    await syncHikeRooms(hike.id, {
      doubleRoomCount: data.doubleRoomCount ?? 0,
      tripleRoomCount: data.tripleRoomCount ?? 0,
      quadrupleRoomCount: data.quadrupleRoomCount ?? 0,
    })
  }

  notifyManagement(hike.id) // drafts are synced too
  return hike.id
}

/**
 * Copies an event to a new date as a draft and returns the copy's id. Everything describing the event is
 * copied; what belongs to that one outing (sign-ups, gas costs, photos, the recorded route, the WhatsApp
 * group) isn't. A member's event becomes an ordinary one of the admin's.
 */
export async function duplicateHike(hikeId: string, date: string): Promise<string> {
  const session = await requireAdmin()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid date')
  assertSaneDate(date)

  const source = await prisma.hike.findUnique({
    where: { id: hikeId },
    include: {
      bankAccounts: { select: { id: true, isActive: true } },
      documents: { orderBy: { createdAt: 'asc' }, select: { name: true, url: true, requiresUpload: true, createdAt: true } },
    },
  })
  if (!source) throw new Error('Event not found')

  const newDate = new Date(date)
  const { bankAccounts, documents, ...fields } = source
  // The payment methods still in use. A member's event never has any, and an old one's may all be switched
  // off since: those get every active one, like a new event, so a priced copy says where to pay.
  const activeAccounts = bankAccounts.filter(a => a.isActive)
  const useDefaultAccounts = source.byMember || (bankAccounts.length > 0 && !activeAccounts.length)
  const copyAccounts = useDefaultAccounts
    ? await prisma.bankAccount.findMany({ where: { isActive: true }, select: { id: true } })
    : activeAccounts.map(a => ({ id: a.id }))
  const copy = await prisma.hike.create({
    data: {
      ...fields,
      id: undefined,
      createdAt: undefined,
      date: newDate,
      // As many days long as the original.
      endDate: source.endDate && new Date(newDate.getTime() + source.endDate.getTime() - source.date.getTime()),
      status: 'draft',
      byMember: false,
      createdById: session.user.id,
      gasCosts: undefined,
      gpxActualUrl: null,
      externalPhotosUrl: null,
      whatsappGroupUrl: null,
      bankAccounts: { connect: copyAccounts },
      // createdAt is kept: it's what orders them.
      documents: { create: documents },
    },
    select: { id: true },
  })
  if (source.type === 'hike') {
    try {
      await syncHikeRooms(copy.id, source)
    } catch (err) {
      // No half-made copy left behind: the admin is told to try again, which makes a new one.
      await prisma.hike.delete({ where: { id: copy.id } }).catch(() => {})
      throw err
    }
  }

  notifyManagement(copy.id) // drafts are synced too
  return copy.id
}

export async function updateHike(
  hikeId: string,
  data: {
    title?: string
    destination?: string
    description?: string | null
    date?: string
    endDate?: string | null
    meetingTime?: string | null
    groupCount?: number | null
    durationHours?: number | null
    difficulty?: string | null
    status?: HikeStatus
    externalPhotosUrl?: string | null
    whatsappGroupUrl?: string | null
    accommodationDetails?: string | null
    accommodationUrl?: string | null
    entryFee?: number
    maxParticipants?: number
    gpxActualUrl?: string | null
    gpxApproximateUrl?: string | null
    coverImageUrl?: string | null
    coverImageUrl2?: string | null
    mountainRange?: string | null
    meetingPoint?: string | null
    startingPoint?: string | null
    accommodationPrice?: number | null
    accommodationDeposit?: number | null
    doubleRoomCount?: number
    tripleRoomCount?: number
    quadrupleRoomCount?: number
    breakfastTime?: string | null
    dinnerTime?: string | null
    checkInTime?: string | null
    checkOutTime?: string | null
    hasCamping?: boolean
    campingDetails?: string | null
    campingUrl?: string | null
    campingPrice?: number | null
    hasAccommodation?: boolean
    peoplePerCar?: number
    carsNeeded?: number | null
    essentials?: string[]
    bankAccountIds?: string[]
    category?: string | null
    endTime?: string | null
    advanceFee?: number | null
    pitchSize?: string | null
    pitchSurface?: string | null
  }
) {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'admin') throw new Error('Unauthorized')

  const { date, endDate, difficulty, bankAccountIds, pitchSize, pitchSurface, ...rest } = data
  assertSaneDate(date)
  assertSaneDate(endDate)
  if (date && endDate && endDate < date) throw new Error('End date cannot be before the start date')
  // Only general events send these (hikes keep their meeting time as free text).
  assertTime(data.endTime)
  if (data.advanceFee !== undefined) assertAdvance(data.advanceFee, data.entryFee)
  // A changed kind of event must be one of the management app's event types (an unchanged one is kept as is).
  if (rest.category?.trim()) {
    const current = (await prisma.hike.findUnique({ where: { id: hikeId }, select: { category: true } }))?.category
    rest.category = current?.toLowerCase() === rest.category.trim().toLowerCase() ? current : await canonicalCategory(rest.category.trim())
  }
  // The pitch follows the kind: required when it's football, cleared otherwise (only when the kind is sent).
  const pitch = rest.category !== undefined ? cleanPitch(rest.category, pitchSize, pitchSurface) : {}
  const updated = await prisma.hike.update({
    where: { id: hikeId },
    data: {
      ...rest,
      ...pitch,
      ...(date ? { date: new Date(date) } : {}),
      ...(endDate !== undefined ? { endDate: endDate ? new Date(endDate) : null } : {}),
      ...(difficulty !== undefined ? { difficulty: (difficulty as Difficulty | null) } : {}),
      ...(bankAccountIds !== undefined ? { bankAccounts: { set: bankAccountIds.map(id => ({ id })) } } : {}),
    },
  })

  if (data.doubleRoomCount !== undefined || data.tripleRoomCount !== undefined || data.quadrupleRoomCount !== undefined) {
    await syncHikeRooms(hikeId, {
      doubleRoomCount: updated.doubleRoomCount,
      tripleRoomCount: updated.tripleRoomCount,
      quadrupleRoomCount: updated.quadrupleRoomCount,
    })
  }

  revalidateParticipantCountPaths(hikeId)
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371
  const dLat = (lat2 - lat1) * Math.PI / 180
  const dLng = (lng2 - lng1) * Math.PI / 180
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export type AllocationPassenger = {
  passengerId: string
  passengerName: string
  friendName: string | null
  carTrip: CarTrip
  distanceKm: number | null
}

export type AllocationDriver = {
  driverId: string
  driverName: string
  friendName: string | null
  carTrip: CarTrip
  passengers: AllocationPassenger[]
  remainingSeats: number
}

export type AllocationPreview = {
  drivers: AllocationDriver[]
  unassigned: { id: string; name: string; friendName: string | null; carTrip: CarTrip }[]
  noLocationCount: number
}

export async function previewCarAllocation(hikeId: string): Promise<AllocationPreview> {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'admin') throw new Error('Unauthorized')

  const participants = await prisma.hikeParticipant.findMany({
    where: { hikeId, status: 'confirmed' },
    select: {
      id: true,
      bringsCar: true,
      carSeats: true,
      carTrip: true,
      carDriverParticipantId: true,
      pickupLat: true,
      pickupLng: true,
      hostParticipantId: true,
      friendName: true,
      friend: { select: { id: true, friendName: true } },
      user: { select: { name: true } },
    },
  })

  const pName = (p: { user: { name: string | null } | null; friendName: string | null }) =>
    p.user?.name ?? p.friendName ?? '?'

  // Friend rows never enter the matching pool independently — they always ride
  // along with whichever driver their host ends up with.
  const hostRows = participants.filter(p => p.hostParticipantId === null)
  const rawDrivers = hostRows.filter(p => p.bringsCar && p.carSeats != null)
  const unassignedPassengers = hostRows.filter(p => !p.bringsCar && p.carDriverParticipantId === null)

  // Track seats already used per driver — this naturally includes a driver's own
  // friend and any already-assigned passenger's friend, since every physical row
  // (host or friend) that points at a driver counts as one occupied seat.
  // Seats are tracked per leg: someone riding only there frees the seat for the way back.
  type Legs = { there: number; back: number }
  const seatsUsed = new Map<string, Legs>()
  for (const p of participants) {
    if (p.carDriverParticipantId) {
      const used = seatsUsed.get(p.carDriverParticipantId) ?? { there: 0, back: 0 }
      if (goesThere(p.carTrip)) used.there++
      if (goesBack(p.carTrip)) used.back++
      seatsUsed.set(p.carDriverParticipantId, used)
    }
  }
  const initialRemaining = (d: (typeof rawDrivers)[number]): Legs => {
    const used = seatsUsed.get(d.id) ?? { there: 0, back: 0 }
    return {
      there: goesThere(d.carTrip) ? (d.carSeats ?? 0) - used.there : 0,
      back: goesBack(d.carTrip) ? (d.carSeats ?? 0) - used.back : 0,
    }
  }
  const hasRoom = (r: Legs) => r.there > 0 || r.back > 0

  const drivers = rawDrivers.map(d => ({
    id: d.id,
    name: pName(d),
    friendName: d.friend?.friendName ?? null,
    carTrip: d.carTrip,
    lat: d.pickupLat,
    lng: d.pickupLng,
    remaining: initialRemaining(d),
  })).filter(d => hasRoom(d.remaining))

  // Separate passengers into those with and without coordinates
  const withCoords = unassignedPassengers.filter(p => p.pickupLat != null && p.pickupLng != null)
  const withoutCoords = unassignedPassengers.filter(p => p.pickupLat == null || p.pickupLng == null)

  const assignments = new Map<string, { driverId: string; distanceKm: number | null }>()

  // For each passenger with coords, compute distance to each driver that also has coords
  const driversWithCoords = drivers.filter(d => d.lat != null && d.lng != null)
  const driversWithoutCoords = drivers.filter(d => d.lat == null || d.lng == null)

  // Sort passengers by distance to nearest available driver (ascending) so closest pairs get priority
  const scored = withCoords.map(p => {
    const groupSize = p.friend ? 2 : 1
    const dists = driversWithCoords.map(d => ({
      driverId: d.id,
      dist: haversineKm(p.pickupLat!, p.pickupLng!, d.lat!, d.lng!),
    })).sort((a, b) => a.dist - b.dist)
    return { p, dists, groupSize }
  }).sort((a, b) => (a.dists[0]?.dist ?? Infinity) - (b.dists[0]?.dist ?? Infinity))

  const remaining = new Map(drivers.map(d => [d.id, { ...d.remaining }]))
  const driverTrip = new Map(drivers.map(d => [d.id, d.carTrip]))

  const tryTake = (driverId: string, trip: CarTrip, groupSize: number) => {
    const r = remaining.get(driverId)
    const dt = driverTrip.get(driverId)
    if (!r || !dt || !tripCompatible(dt, trip)) return false
    if (goesThere(trip) && r.there < groupSize) return false
    if (goesBack(trip) && r.back < groupSize) return false
    if (goesThere(trip)) r.there -= groupSize
    if (goesBack(trip)) r.back -= groupSize
    return true
  }

  for (const { p, dists, groupSize } of scored) {
    for (const { driverId, dist } of dists) {
      if (tryTake(driverId, p.carTrip, groupSize)) {
        assignments.set(p.id, { driverId, distanceKm: dist })
        break
      }
    }
    // If no driver with coords has enough seats, fall through to round-robin below
  }

  // Passengers with coords that weren't assigned (no seats in coord-drivers) + passengers without coords
  // → round-robin into any remaining seats
  const needsRoundRobin = [
    ...withCoords.filter(p => !assignments.has(p.id)),
    ...withoutCoords,
  ]
  const allDriversOrdered = [...driversWithoutCoords, ...driversWithCoords]
  for (const p of needsRoundRobin) {
    const groupSize = p.friend ? 2 : 1
    for (const d of allDriversOrdered) {
      if (tryTake(d.id, p.carTrip, groupSize)) {
        assignments.set(p.id, { driverId: d.id, distanceKm: null })
        break
      }
    }
  }

  // Build result grouped by driver
  const resultDrivers: AllocationDriver[] = rawDrivers
    .filter(d => hasRoom(initialRemaining(d)) || [...assignments.values()].some(a => a.driverId === d.id))
    .map(d => {
      const passengers = unassignedPassengers
        .filter(p => assignments.get(p.id)?.driverId === d.id)
        .map(p => ({
          passengerId: p.id,
          passengerName: pName(p),
          friendName: p.friend?.friendName ?? null,
          carTrip: p.carTrip,
          distanceKm: assignments.get(p.id)?.distanceKm ?? null,
        }))
      const r = remaining.get(d.id)
      return {
        driverId: d.id,
        driverName: pName(d),
        friendName: d.friend?.friendName ?? null,
        carTrip: d.carTrip,
        passengers,
        remainingSeats: r ? Math.max(r.there, r.back) : 0,
      }
    })

  const unassigned = unassignedPassengers
    .filter(p => !assignments.has(p.id))
    .map(p => ({ id: p.id, name: pName(p), friendName: p.friend?.friendName ?? null, carTrip: p.carTrip }))

  return {
    drivers: resultDrivers,
    unassigned,
    noLocationCount: withoutCoords.length,
  }
}

export async function applyCarAllocation(
  hikeId: string,
  assignments: { passengerId: string; driverId: string }[]
) {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'admin') throw new Error('Unauthorized')

  const passengers = await prisma.hikeParticipant.findMany({
    where: { id: { in: assignments.map(a => a.passengerId) } },
    select: { id: true, friend: { select: { id: true } } },
  })
  const friendByHost = new Map(passengers.map(p => [p.id, p.friend?.id ?? null]))
  // Who ends up in whose car, for the history.
  const driverOf = new Map<string, string>()
  for (const { passengerId, driverId } of assignments) {
    driverOf.set(passengerId, driverId)
    const friendId = friendByHost.get(passengerId)
    if (friendId) driverOf.set(friendId, driverId)
  }
  const drivers = new Map((await snapshotParticipants([...new Set(driverOf.values())])).map(d => [d.id, d.personName]))
  const before = await snapshotParticipants([...driverOf.keys()])

  await prisma.$transaction(
    assignments.flatMap(({ passengerId, driverId }) => {
      const updates = [
        prisma.hikeParticipant.update({ where: { id: passengerId }, data: { carDriverParticipantId: driverId } }),
      ]
      const friendId = friendByHost.get(passengerId)
      if (friendId) {
        updates.push(prisma.hikeParticipant.update({ where: { id: friendId }, data: { carDriverParticipantId: driverId } }))
      }
      return updates
    })
  )

  await writeParticipantLog(before, {
    action: 'ride', actor: adminActor(session),
    details: p => ({ driver: drivers.get(driverOf.get(p.id) ?? '') ?? null, automatic: true }),
  })

  revalidateParticipantCountPaths(hikeId)
}
