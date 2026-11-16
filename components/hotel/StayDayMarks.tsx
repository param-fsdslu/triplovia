'use client'

/**
 * A hotel's marked days for a dates calendar, shown in the date itself (by request): a tinted tile
 * with a small SVG icon in a white badge on its corner. Gold + confetti for a festival / special price, blue + sun for a
 * weekend price, red + struck out + "no entry" for nights with no room left (blocked or fully
 * booked). Each day's tooltip says what its mark means. Used by hotel/StayDatesPicker (hotel page)
 * and booking/review/StaySummaryCard (review page): and search/HotelSearchBox (the destination's marks): `components={{ DayButton: useMarkedDayButton({ slug }) }}`.
 * Data: useHotelCalendar → GET /api/hotels/slug/[slug]/calendar (lib/utils/stay-calendar.ts).
 */
import { useMemo, type ComponentProps } from 'react'
import { format } from 'date-fns'
import { Ban, PartyPopper, Sun } from '@/components/icons'
import { CalendarDayButton } from '@/components/ui/calendar'
import { useHotelCalendar, type StayCalendarSource } from '@/lib/hooks/use-hotels'
import { cn } from '@/lib/utils'
import { isSpecialPrice } from '@/lib/utils/stay-calendar'

/** A day's tint (not on picked days: the selection colours win there) and the icon in its corner badge */
const MARKS = {
  soldOut: { cell: 'bg-destructive/10 text-destructive hover:bg-destructive/20', icon: Ban, iconColor: 'text-destructive' },
  special: { cell: 'bg-gold/35 text-amber-950 hover:bg-gold/55', icon: PartyPopper, iconColor: 'text-amber-600' },
  weekend: { cell: 'bg-sky-100 text-sky-950 hover:bg-sky-200', icon: Sun, iconColor: 'text-sky-600' },
}

/**
 * The calendar's day button with a hotel's (`slug`) or a destination's (`city`) marks; plain days
 * render as usual. `allWeekends` (the search box) marks every Saturday and Sunday as a weekend,
 * also where no stay has a weekend price.
 */
export function useMarkedDayButton(source: StayCalendarSource, { allWeekends = false }: { allWeekends?: boolean } = {}) {
  const { data: calendar } = useHotelCalendar(source)
  const days = calendar?.days

  return useMemo(() => {
    function MarkedDayButton({ className, children, ...props }: ComponentProps<typeof CalendarDayButton>) {
      const known = days?.[format(props.day.date, 'yyyy-MM-dd')]
      const weekday = props.day.date.getDay()
      const plainWeekend = allWeekends && !known?.priceType && (weekday === 0 || weekday === 6)
      const day = known || plainWeekend ? { ...known, plainWeekend } : undefined
      const mark = day?.soldOut ? MARKS.soldOut : isSpecialPrice(day) ? MARKS.special : day?.priceType || day?.plainWeekend ? MARKS.weekend : null
      if (!day || !mark || props.modifiers.disabled) {
        return (
          <CalendarDayButton className={className} {...props}>
            {children}
          </CalendarDayButton>
        )
      }
      const picked = !!props.modifiers.selected
      const notes = [
        day.soldOut ? 'Not available' : null,
        day.priceType ? `${day.label || (day.priceType === 'weekend' ? 'Weekend' : 'Special')} price` : null,
        day.plainWeekend ? 'Weekend' : null,
      ].filter(Boolean)
      const Icon = mark.icon
      return (
        <CalendarDayButton
          {...props}
          title={notes.join(' · ')}
          className={cn(className, 'relative', !picked && mark.cell, day.soldOut && 'line-through decoration-1')}
        >
          {children}
          {/* The mark's icon (SVG) in a small white badge on the tile's corner */}
          <span
            aria-hidden
            className="pointer-events-none absolute -right-0.5 -top-1 z-10 flex size-4 items-center justify-center rounded-full bg-card opacity-100! shadow-[0_1px_3px_rgba(0,0,0,0.25)]"
          >
            <Icon className={cn('size-3', mark.iconColor)} />
          </span>
        </CalendarDayButton>
      )
    }
    return MarkedDayButton
  }, [days, allWeekends])
}
