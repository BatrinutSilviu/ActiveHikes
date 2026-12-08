import type { Prisma, HikeType } from '@prisma/client'
import { isFootball } from './sportCategories'

type ConfirmationPriceInput = {
  type: HikeType
  entryFee: Prisma.Decimal | number
  hasAccommodation: boolean
  accommodationDeposit: Prisma.Decimal | number | null
  advanceFee?: Prisma.Decimal | number | null
  category?: string | null
}

// The amount a participant must pay to get confirmed — entry fee plus an
// accommodation deposit for hikes that have one, or just the advance fee for
// Via Ferrata events (which have no separate entry fee). A general event: its advance
// when it asks for one (the rest is paid on the day), otherwise its whole price. A football match
// confirms spots at once, so it has no advance: its whole price, paid by transfer or on the day.
export function getConfirmationPrice(hike: ConfirmationPriceInput): number {
  if (hike.type === 'event') {
    return hike.advanceFee != null && !isFootball(hike.category) ? Number(hike.advanceFee) : Number(hike.entryFee)
  }
  if (hike.type === 'via_ferrata') {
    return hike.accommodationDeposit ? Number(hike.accommodationDeposit) : 0
  }
  const entryFee = Number(hike.entryFee)
  const accommodationDeposit = hike.hasAccommodation && hike.accommodationDeposit ? Number(hike.accommodationDeposit) : 0
  return entryFee + accommodationDeposit
}
