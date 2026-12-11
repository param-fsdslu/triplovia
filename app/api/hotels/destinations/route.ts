import { NextResponse } from 'next/server'
import { HotelService } from '@/lib/services/hotel.service'
import { withApiLogging } from '@/lib/utils/with-api-logging'
import { CATALOGUE_CACHE, NO_STORE } from '@/lib/utils/cdn-cache'

/** Places (city / district / state) with active stays, and the stays: the hero destination search */
const handler = async () => {
  try {
    const data = await HotelService.getDestinationIndex()
    return NextResponse.json(
      { success: true, data },
      // Browsers always re-check (no old list in a tab); the CDN keeps it (lib/utils/cdn-cache.ts)
      { headers: CATALOGUE_CACHE }
    )
  } catch (error: any) {
    console.error('Unexpected error in destinations API:', error)
    return NextResponse.json(
      { success: false, error: 'An unexpected error occurred', data: { places: [], stays: [] } },
      { status: 500, headers: NO_STORE }
    )
  }
}

export const GET = withApiLogging(handler, 'hotels/destinations')
