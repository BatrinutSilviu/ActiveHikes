'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { UserPlus } from 'lucide-react'
import { joinHike } from '@/app/actions/hikes'
import { isNetworkError, withTimeout } from '@/lib/net'
import { useDict } from '@/hooks/useDict'
import TermsConsent from '@/components/TermsConsent'
import { CarPreferenceFields, PickupLocationModal, clampSeats, initialCarPreference, type CarPreference } from './CarPreferenceFields'
import type { CarTripDict, JoinButtonDict } from './types'

/** Sign-up form for a user who isn't registered for the event yet. */
export default function RegistrationForm({
  hikeId,
  isFull,
  dict,
  tripDict,
  withCar = true,
}: {
  hikeId: string
  isFull: boolean
  dict: JoinButtonDict
  tripDict: CarTripDict
  withCar?: boolean
}) {
  const [bringingFriend, setBringingFriend] = useState(false)
  const [friendName, setFriendName] = useState('')
  const [car, setCar] = useState<CarPreference>(() => initialCarPreference())
  const [agreedToTerms, setAgreedToTerms] = useState(false)
  const [friendDeclared, setFriendDeclared] = useState(false)
  const [showLocationModal, setShowLocationModal] = useState(false)
  const [error, setError] = useState('')
  const [isPending, startTransition] = useTransition()
  const router = useRouter()
  const networkError = useDict().network.error

  const updateCar = (patch: Partial<CarPreference>) => setCar(prev => ({ ...prev, ...patch }))
  const friend = bringingFriend ? friendName.trim() : ''
  // Bringing a friend: a name, and the tick saying they were shown the declaration.
  const friendReady = !bringingFriend || (!!friend && friendDeclared)

  const handleJoin = () => {
    if (isPending) return
    setError('')
    startTransition(async () => {
      try {
        await withTimeout(joinHike(
          hikeId,
          friend || undefined,
          car.bringsCar,
          car.bringsCar ? clampSeats(car.seats) : undefined,
          car.pickupLat ?? undefined,
          car.pickupLng ?? undefined,
          agreedToTerms,
          car.trip,
          friendDeclared,
        ))
        router.refresh()
      } catch (err) {
        setError(isNetworkError(err) ? networkError : dict.joinError)
        // The registration may have been saved before the connection dropped — show the real state.
        router.refresh()
      }
    })
  }

  return (
    <>
      {showLocationModal && (
        <PickupLocationModal
          value={car}
          dict={dict}
          onConfirm={(pickupLat, pickupLng) => {
            updateCar({ pickupLat, pickupLng })
            setShowLocationModal(false)
          }}
          onClose={() => setShowLocationModal(false)}
        />
      )}

      <div className="space-y-3">
        <label className="flex items-center gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={bringingFriend}
            onChange={e => { setBringingFriend(e.target.checked); if (!e.target.checked) { setFriendName(''); setFriendDeclared(false) } }}
            className="w-4 h-4 accent-emerald-600 shrink-0"
          />
          <span className="flex items-center gap-1.5 text-sm font-medium text-stone-600">
            <UserPlus size={15} className="text-emerald-600" />
            {dict.bringFriend}
          </span>
        </label>

        {bringingFriend && (
          <input
            type="text"
            value={friendName}
            onChange={e => { setFriendName(e.target.value); setFriendDeclared(false) }}
            placeholder={dict.friendNamePlaceholder}
            className="w-full border border-stone-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
            autoFocus
          />
        )}

        {withCar && (
          <CarPreferenceFields
            value={car}
            onChange={updateCar}
            onPickLocation={() => setShowLocationModal(true)}
            dict={dict}
            tripDict={tripDict}
          />
        )}

        <TermsConsent
          checked={agreedToTerms}
          onChange={setAgreedToTerms}
          friend={friend ? { name: friend, checked: friendDeclared, onChange: setFriendDeclared } : undefined}
        />

        <button
          onClick={handleJoin}
          disabled={isPending || !friendReady || !agreedToTerms}
          className={`w-full py-3 rounded-xl font-semibold transition-colors disabled:opacity-60 ${
            isFull ? 'bg-stone-700 text-white hover:bg-stone-800' : 'bg-emerald-600 text-white hover:bg-emerald-700'
          }`}
        >
          {isPending ? dict.registering : isFull ? dict.joinWaitlist : dict.registerNow}
        </button>
        {error && <p className="text-red-600 text-sm mt-1 text-center">{error}</p>}
      </div>
    </>
  )
}
