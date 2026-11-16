import { NextResponse } from 'next/server'
import { HotelService } from '@/lib/services/hotel.service'
import { withApiLogging } from '@/lib/utils/with-api-logging'

/**
 * GET /api/hotels/calendar?city=Honnavar — the marks for the search box's dates calendar: nights
 * with a festival / weekend price at any active stay in the city, and nights when none of them has
 * a room left (HotelService.getCityStayCalendar).
 */
const handler = async (request: Request) => {
  try {
    const city = (new URL(request.url).searchParams.get('city') || '').trim().slice(0, 80)
    if (!city) return NextResponse.json({ success: true, data: { days: {} } })
    return NextResponse.json({ success: true, data: await HotelService.getCityStayCalendar(city) })
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message || 'Failed to load the calendar' }, { status: 500 })
  }
}

export const GET = withApiLogging(handler, 'hotels/calendar')
