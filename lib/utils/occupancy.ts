/**
 * Room occupancy, MakeMyTrip-style: the guests and rooms are picked up front (search box, or the
 * hotel page's StayGuestsPicker) and each room type works out how many of its rooms the party
 * needs (roomsForParty) and what that costs a night with extra beds (partyNightlyPrice). The
 * review page shows that stay as it is; the booking APIs check occupancyError again.
 *
 * Limits come from room_types.max_adults / max_children / max_occupancy. A room with
 * max_children 0 (the default, often left unset) still takes children in its adult places.
 */
import { calculateBookingTax, calculateGuestCharges, getInclusivePrice } from '@/lib/utils'

export interface OccupancyRoom {
  name?: string
  max_adults?: number | null
  max_children?: number | null
  max_occupancy?: number | null
  /** Guests the room rate includes, adults first, then children aged 6–11; more pay extra (splitGuests fills these with adults first) */
  standard_occupancy?: number | null
}

export interface RoomGuests {
  adults: number
  children: number
}

/** The guests and rooms picked up front */
export interface Party extends RoomGuests {
  rooms: number
  /** One per child when picked in the guests picker (null = not yet, priced as 6–11) */
  childAges?: Array<number | null>
}

export function occupancyLimits(room: OccupancyRoom, qty: number) {
  const maxTotal = Math.max(1, Number(room.max_occupancy) || Number(room.max_adults) || 2)
  const adults = Math.min(Number(room.max_adults) || maxTotal, maxTotal)
  const childPlaces = Number(room.max_children) || 0
  // No child places of its own: children take adult places
  const total = childPlaces > 0 ? maxTotal : adults
  const children = childPlaces > 0 ? Math.min(childPlaces, total) : total
  return { adults: adults * qty, children: children * qty, total: total * qty }
}

/** Keeps a room type's guests within what its rooms take (at least one adult) */
export function fitGuests(room: OccupancyRoom, qty: number, guests: RoomGuests): RoomGuests {
  const limits = occupancyLimits(room, qty)
  const adults = Math.min(Math.max(1, Math.floor(guests.adults) || 1), limits.adults)
  const children = Math.max(0, Math.min(Math.floor(guests.children) || 0, limits.children, limits.total - adults))
  return { adults, children }
}

/** Guests a room's rate includes (as partyNightlyPrice charges them) */
function includedAdults(room: OccupancyRoom) {
  return Number(room.standard_occupancy) || Number(room.max_occupancy) || 2
}

/**
 * Shares the guests across several room types (a mix picked on the hotel page, e.g. a couple room
 * + a family room): one adult each, then adults into the places the room rates include before any
 * extra-bed places (so 5 adults in a 2-person couple room + a family room go 2 + 3, with no extra
 * bed), then children. Guests that don't fit anywhere are left out: check unplacedGuests first.
 */
export function splitGuests(
  selections: Array<{ room: OccupancyRoom; qty: number }>,
  adults: number,
  children: number
): RoomGuests[] {
  const split = selections.map(() => ({ adults: 1, children: 0 }))
  let adultsLeft = Math.max(0, adults - selections.length)
  let childrenLeft = Math.max(0, children)
  for (const includedOnly of [true, false]) {
    selections.forEach(({ room, qty }, i) => {
      const limits = occupancyLimits(room, qty)
      const cap = includedOnly ? Math.min(limits.adults, includedAdults(room) * qty) : limits.adults
      const more = Math.max(0, Math.min(adultsLeft, cap - split[i].adults, limits.total - split[i].adults))
      split[i].adults += more
      adultsLeft -= more
    })
  }
  selections.forEach(({ room, qty }, i) => {
    const limits = occupancyLimits(room, qty)
    const kids = Math.max(0, Math.min(childrenLeft, limits.children, limits.total - split[i].adults))
    split[i].children = kids
    childrenLeft -= kids
  })
  return split
}

/** The party's guests that the rooms picked don't take (none when everyone fits) */
export function unplacedGuests(
  selections: Array<{ room: OccupancyRoom; qty: number }>,
  party: RoomGuests
): RoomGuests {
  if (selections.length === 0) return { adults: Math.max(0, party.adults), children: Math.max(0, party.children) }
  const split = splitGuests(selections, party.adults, party.children)
  const placedAdults = split.reduce((sum, g) => sum + g.adults, 0)
  const placedChildren = split.reduce((sum, g) => sum + g.children, 0)
  return {
    adults: Math.max(0, party.adults - placedAdults),
    children: Math.max(0, party.children - placedChildren),
  }
}

/**
 * The guest picked fewer rooms than they searched for (Rooms in the search box / StayGuestsPicker),
 * e.g. 2 family rooms that take all 5 guests of a 3-room search: what's missing, or null
 */
export function missingRoomsError(picked: number, searched: number | null | undefined): string | null {
  const missing = Math.max(0, (Number(searched) || 0) - picked)
  if (missing === 0) return null
  return `You searched for ${searched} rooms: add ${missing === 1 ? '1 more room' : `${missing} more rooms`}`
}

/**
 * Why a mix of rooms can't be booked for the party, or null when it can: every room needs an
 * adult, every guest a place, and the rooms searched for (`party.rooms`, when given) are all picked
 */
export function selectionError(
  selections: Array<{ room: OccupancyRoom; qty: number }>,
  party: RoomGuests & { rooms?: number }
): string | null {
  const rooms = selections.reduce((sum, s) => sum + s.qty, 0)
  if (rooms === 0) return 'Pick a room'
  if (rooms > party.adults) {
    return `${rooms} rooms need ${rooms} adults: remove ${rooms - party.adults === 1 ? 'a room' : `${rooms - party.adults} rooms`}`
  }
  const left = unplacedGuests(selections, party)
  const guests = left.adults + left.children
  if (guests > 0) return `Add a room for ${guests} more ${guests === 1 ? 'guest' : 'guests'}`
  return missingRoomsError(rooms, party.rooms)
}

/**
 * Rooms of this type to add towards a mix for the guests not placed yet: as many as they need, at
 * most `available`; one when everyone already has a place (an extra room). `atLeast`: the rooms
 * still missing from the number searched for, so one Add makes up the count.
 */
export function roomsToAdd(room: OccupancyRoom, guests: RoomGuests, available: number, atLeast = 0): number {
  const perRoom = occupancyLimits(room, 1)
  const need =
    guests.adults + guests.children > 0
      ? Math.max(
          1,
          Math.ceil(guests.adults / perRoom.adults),
          Math.ceil(guests.children / perRoom.children),
          Math.ceil((guests.adults + guests.children) / perRoom.total)
        )
      : 1
  return Math.max(0, Math.min(Math.max(need, atLeast), available))
}

/** Why these guests don't fit the room type, or null when they do */
export function occupancyError(room: OccupancyRoom, qty: number, guests: RoomGuests): string | null {
  const limits = occupancyLimits(room, qty)
  const name = room.name || 'this room'
  const rooms = `${qty} ${name} ${qty === 1 ? 'room takes' : 'rooms take'}`
  if (!Number.isInteger(guests.adults) || guests.adults < 1) return `Add at least one adult for ${name}`
  if (!Number.isInteger(guests.children) || guests.children < 0) return `Invalid number of children for ${name}`
  if (guests.adults > limits.adults) return `${rooms} up to ${limits.adults} ${limits.adults === 1 ? 'adult' : 'adults'}`
  if (guests.children > limits.children) return `${rooms} up to ${limits.children} children`
  if (guests.adults + guests.children > limits.total) return `${rooms} up to ${limits.total} guests`
  return null
}

/**
 * How many rooms of this type the party needs: the fewest that fit everyone, never fewer than the
 * rooms searched. `error` says why the party can't book this type alone, and `reason` which case it
 * is: `sold_out`, `too_few_left` (it can still go into a mix with another room type), or `adults`
 * (more rooms than adults, since every room needs one).
 */
export function roomsForParty(
  room: OccupancyRoom & { num_available_rooms?: number | null },
  party: Party
): { rooms: number; error?: string; reason?: 'sold_out' | 'too_few_left' | 'adults' } {
  const perRoom = occupancyLimits(room, 1)
  const adults = Math.max(1, party.adults)
  const children = Math.max(0, party.children)
  const rooms = Math.max(
    1,
    party.rooms || 1,
    Math.ceil(adults / perRoom.adults),
    Math.ceil(children / perRoom.children),
    Math.ceil((adults + children) / perRoom.total)
  )
  const left = room.num_available_rooms
  if (left != null && left <= 0) return { rooms, error: 'Sold out', reason: 'sold_out' }
  if (rooms > adults) return { rooms, error: `Needs ${rooms} rooms: add an adult for each room`, reason: 'adults' }
  if (left != null && rooms > left) {
    return { rooms, error: `Only ${left} left: your group needs ${rooms}`, reason: 'too_few_left' }
  }
  return { rooms }
}

export interface PricedRoom extends OccupancyRoom {
  base_price: number
  /** Nightly price for the chosen dates (weekend/festival pricing), when known */
  current_price?: number
  standard_occupancy?: number | null
  extra_bed_price?: number | null
  child_price?: number | null
  /** The hotel's own room GST percentage (hotels.gst_rate), stamped on its room types; slabs without it */
  gst_rate?: number | null
}

/**
 * A night of the party's stay in this room type: the rooms incl. taxes & fees, plus the extra-guest
 * charges for guests beyond the ones the rate includes (extra beds for adults, the child price for
 * children aged 6–11, by the ages picked in the guests picker; an unknown age counts as 6–11), as the
 * review page charges them.
 */
export function partyNightlyPrice(room: PricedRoom, rooms: number, party: RoomGuests & { childAges?: Array<number | null> }) {
  const roomsPrice = getInclusivePrice(room.current_price ?? room.base_price, room.gst_rate) * rooms
  const charges = calculateGuestCharges(
    {
      qty: rooms,
      standardOccupancy: Number(room.standard_occupancy) || Number(room.max_occupancy) || 2,
      extraBedPrice: Number(room.extra_bed_price) || 0,
      childPrice: room.child_price,
    },
    party.adults,
    Array.from({ length: Math.max(0, party.children) }, (_, i) => party.childAges?.[i] ?? null),
    1
  )
  return {
    roomsPrice,
    extraBeds: charges.total,
    extraGuests: charges.extraAdults + charges.extraChildren,
    total: roomsPrice + charges.total,
  }
}

/**
 * The party's whole stay in this room type, incl. taxes & fees and extra-guest charges: taxed on
 * the stay's room total like the review page, so it matches there to the rupee (a rounded night
 * × nights can be ₹1–2 off). Without dates (`nights` 0) it is a night's price.
 */
export function partyStayPrice(
  room: PricedRoom,
  rooms: number,
  party: RoomGuests & { childAges?: Array<number | null> },
  nights: number
): number {
  const night = partyNightlyPrice(room, rooms, party)
  if (!(nights > 0)) return night.total
  const nightly = room.current_price ?? room.base_price
  return Math.round(calculateBookingTax(nightly, nightly * rooms * nights, 0, room.gst_rate).totalAmount) + night.extraBeds * nights
}

/** "2,6" (the `ages` URL param) → one age per child: 1–11, or null where it's missing */
export function parseChildAges(value: string | null | undefined, children: number): Array<number | null> {
  const parts = (value ?? '').split(',')
  return Array.from({ length: Math.max(0, children) }, (_, i) => {
    const age = Number(parts[i])
    return parts[i] && Number.isInteger(age) && age >= 1 && age <= 11 ? age : null
  })
}

/** One age per child → "2,6" for the URL (a missing one stays empty, "2,"); undefined when none is known */
export function childAgesParam(ages: Array<number | null> | undefined): string | undefined {
  return ages?.some((age) => age != null) ? ages.map((age) => (age == null ? '' : String(age))).join(',') : undefined
}
