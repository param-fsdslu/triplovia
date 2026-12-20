'use client'

/**
 * FloatingCartBar — the booking cart (lib/stores/use-cart-store.ts) pinned to the bottom of every
 * page once rooms are picked, so the guest can wander off (home, blog, other searches) and come
 * back to it. Mounted once in app/[locale]/layout.tsx. Hidden on hotel pages (they have their own
 * BookingCartBar or "Select rooms" bar), the review page and the payment pages. The summary goes
 * back to the hotel's rooms with the cart's stay, the button to the review page.
 */
import { useTransition } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { usePathname, useRouter } from '@/i18n/routing'
import { BookingCartBar } from './BookingCartBar'
import {
  applyCartStay,
  cartCheckoutHref,
  leaveEmptyCart,
  upcomingCartDates,
  useCartHydration,
  useCartStore,
} from '@/lib/stores/use-cart-store'
import { missingRoomsError } from '@/lib/utils/occupancy'

const HIDDEN_ON = /^\/(hotels\/[^/]+|payment)(\/|$)/

const day = (value: string) =>
  new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })

export function FloatingCartBar() {
  const pathname = usePathname()
  const router = useRouter()
  const hydrated = useCartHydration()
  // Pending until the review page is on screen: the checkout button shows a spinner meanwhile
  const [checkingOut, startCheckout] = useTransition()
  const cart = useCartStore(
    useShallow(({ hotel, rooms, checkIn, checkOut, adults, children, pets, searchedRooms }) => ({
      hotel,
      rooms,
      checkIn,
      checkOut,
      adults,
      children,
      pets,
      searchedRooms,
    }))
  )

  if (!hydrated || !cart.hotel || cart.rooms.length === 0 || HIDDEN_ON.test(pathname)) return null

  const { hotel } = cart
  const dates = upcomingCartDates(cart)
  const guests = cart.adults + cart.children
  const staySummary = dates
    ? `${day(dates.checkIn)} – ${day(dates.checkOut)} · ${guests} ${guests === 1 ? 'guest' : 'guests'}`
    : undefined
  // Fewer rooms than searched for: checkout waits, the summary goes back to the hotel's rooms
  const problem = missingRoomsError(
    cart.rooms.reduce((sum, r) => sum + r.qty, 0),
    cart.searchedRooms
  )
  const backToRooms = () => {
    applyCartStay()
    router.push(`/hotels/${hotel.slug}#rooms`)
  }

  return (
    <>
      {/* Room under the page's last content (usually the footer) for the bar to sit over */}
      <div aria-hidden className="h-17" />
      <BookingCartBar
        hotelName={hotel.name}
        rooms={cart.rooms.map((r) => ({ id: r.id, name: r.name, base_price: r.price, gst_rate: hotel.gstRate }))}
        cart={new Map(cart.rooms.map((r) => [r.id, r.qty]))}
        staySummary={staySummary}
        problem={problem ?? undefined}
        onEdit={backToRooms}
        onClear={() => leaveEmptyCart(hotel.id, true)}
        checkingOut={checkingOut}
        onCheckout={() => (problem ? backToRooms() : startCheckout(() => router.push(cartCheckoutHref(cart))))}
      />
    </>
  )
}
