'use server'

/**
 * Legal tab of the admin hotel page: the property's GST registration (GSTIN, legal name, registered
 * address) and its room GST percentage. `gst_rate` replaces the price slabs (lib/utils.ts
 * getRoomGstRate) on every new booking at this hotel; left empty, the slabs apply. Bookings already
 * made keep the GST they were charged.
 */
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/db/server'
import { requireAdmin } from '@/lib/utils/admin'
import { requireHotelAdminPermission, verifyHotelAccess } from './_helpers'
import { ADMIN_PATH } from '@/lib/config/admin-path'
import { serverLog } from '@/lib/utils/server-log'
import { diffChanges, logActivity, summarizeChanges } from '@/lib/services/activity-log.service'
import { isValidPan, normalizePan } from '@/lib/utils/property-listing'
import {
  GST_COMPANY_ADDRESS_MAX,
  GST_COMPANY_NAME_MAX,
  HOTEL_GST_RATE_MAX,
  isValidGstin,
  normalizeGstin,
} from '@/lib/utils'

export interface HotelLegalInput {
  gstNumber: string
  legalName: string
  legalAddress: string
  panNumber: string
  /** Room GST percentage, e.g. "12"; empty = use the price slabs */
  gstRate: string
}

export async function updateHotelLegal(hotelId: string, input: HotelLegalInput) {
  try {
    await requireAdmin()
    await verifyHotelAccess(hotelId)
    await requireHotelAdminPermission('property_details')

    const gstNumber = normalizeGstin(String(input.gstNumber ?? ''))
    const legalName = String(input.legalName ?? '').trim()
    const legalAddress = String(input.legalAddress ?? '').trim()
    const panNumber = normalizePan(String(input.panNumber ?? ''))
    const rateText = String(input.gstRate ?? '').trim()

    if (gstNumber && !isValidGstin(gstNumber)) {
      return { success: false, error: 'Enter a valid 15-character GSTIN' }
    }
    if (panNumber && !isValidPan(panNumber)) {
      return { success: false, error: 'Enter a valid 10-character PAN' }
    }
    if (legalName.length > GST_COMPANY_NAME_MAX) {
      return { success: false, error: `Legal name can be up to ${GST_COMPANY_NAME_MAX} characters` }
    }
    if (legalAddress.length > GST_COMPANY_ADDRESS_MAX) {
      return { success: false, error: `Address can be up to ${GST_COMPANY_ADDRESS_MAX} characters` }
    }
    let gstRate: number | null = null
    if (rateText) {
      const value = Number(rateText)
      if (!Number.isFinite(value) || value < 0 || value > HOTEL_GST_RATE_MAX) {
        return { success: false, error: `GST percentage must be between 0 and ${HOTEL_GST_RATE_MAX}` }
      }
      gstRate = Math.round(value * 100) / 100
    }

    const update = {
      gst_number: gstNumber || null,
      legal_name: legalName || null,
      legal_address: legalAddress || null,
      gst_rate: gstRate,
      pan_number: panNumber || null,
    }

    const db = await createClient()
    const { data: previous, error: readError } = await db.from('hotels').select('*').eq('id', hotelId).single()
    if (readError || !previous) throw new Error('Could not read the hotel')

    const { data: hotel, error } = await db.from('hotels').update(update).eq('id', hotelId).select().single()
    if (error) throw new Error(error.message)

    revalidatePath(`${ADMIN_PATH}/hotels/${hotelId}`)
    revalidatePath('/hotels')
    revalidatePath(`/hotels/${hotel.slug}`)

    const changes = diffChanges(previous, hotel, { keys: Object.keys(update) })
    const fields = summarizeChanges(changes)
    if (changes.length) {
      await logActivity({
        changes,
        entity: 'hotel',
        action: 'updated',
        entityId: hotel.id,
        label: hotel.name,
        summary: `Updated legal details of ${hotel.name}${fields ? `: ${fields}` : ''}`,
        href: `/hotels/${hotel.id}`,
      })
    }

    return { success: true, hotel }
  } catch (error: any) {
    serverLog.error('Error updating hotel legal details:', error)
    return { success: false, error: error.message || 'Failed to save legal details' }
  }
}
