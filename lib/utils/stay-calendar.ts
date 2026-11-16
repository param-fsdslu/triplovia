/**
 * What the hotel page's dates calendar (hotel/StayDatesPicker) marks on a day: a special price
 * (festival / long weekend / custom / weekend rules from `price_rules`) and nights with no room
 * left (every room type blocked in `room_inventory_blocks` or booked). Built by
 * HotelService.getStayCalendar, served by GET /api/hotels/slug/[slug]/calendar.
 */
export type StayDayPriceType = 'festival' | 'long_weekend' | 'custom' | 'weekend'

export interface StayCalendarDay {
  /** The price rule in force that night (a festival / long weekend / custom rule wins over a weekend one) */
  priceType?: StayDayPriceType
  /** The rule's name, e.g. "Christmas", "Weekend" */
  label?: string
  /** No room of any type is left that night */
  soldOut?: boolean
}

export interface StayCalendar {
  /** yyyy-MM-dd → the day's marks; ordinary days are left out */
  days: Record<string, StayCalendarDay>
}

/** Festival, long-weekend and custom rules all show as a "special price" day */
export const isSpecialPrice = (day: StayCalendarDay | undefined) => !!day?.priceType && day.priceType !== 'weekend'
