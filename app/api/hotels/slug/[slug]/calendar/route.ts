import { NextResponse } from 'next/server'
import { HotelService } from '@/lib/services/hotel.service'
import { withApiLogging } from '@/lib/utils/with-api-logging'
import { AVAILABILITY_CACHE, NO_STORE } from '@/lib/utils/cdn-cache'

/**
 * GET /api/hotels/slug/[slug]/calendar — the marks for the hotel page's dates calendar: special
 * prices (festival / weekend rules) and nights with no room left, from today to the end of the
 * booking window (HotelService.getStayCalendar).
 */
const handler = async (_request: Request, { params }: { params: Promise<{ slug: string }> }) => {
  try {
    const { slug } = await params
    const calendar = await HotelService.getStayCalendar(slug)
    if (!calendar) {
      return NextResponse.json({ success: false, error: 'Hotel not found' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data: calendar }, { headers: AVAILABILITY_CACHE })
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message || 'Failed to load the calendar' }, { status: 500, headers: NO_STORE })
  }
}

export const GET = withApiLogging(handler, 'hotels/slug/[slug]/calendar')
