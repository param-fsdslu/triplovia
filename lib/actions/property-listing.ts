'use server'

/**
 * "List your property" form (/list-property). Open to anyone, so everything is checked again here,
 * the status is always `pending` and each visitor can send only a few a day.
 */
import { createHash } from 'node:crypto'
import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { ADMIN_PATH } from '@/lib/config/admin-path'
import { indiaDate } from '@/lib/db/invoice-numbers'
import { acceptsListingDocuments, bunnyDocumentFiles, saveHotelDocument } from '@/lib/db/hotel-documents'
import { savePropertyListing, takeListingSlot } from '@/lib/db/property-listings'
import { createAdminClient } from '@/lib/db/server'
import { getStore } from '@/lib/db/service'
import { logActivity } from '@/lib/services/activity-log.service'
import { DOCUMENT_MAX_BYTES, isListingDocumentKind, sniffDocumentType } from '@/lib/utils/listing-documents'
import { listingTypeLabel, propertyListingSchema, VENDOR_AGREEMENT_VERSION, type PropertyListing } from '@/lib/utils/property-listing'
import { serverLog } from '@/lib/utils/server-log'

/** Document uploads a visitor can send a day */
const DOCUMENTS_PER_DAY = 40

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function visitorHash() {
  const h = await headers()
  const ip = h.get('x-nf-client-connection-ip') || h.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown'
  return createHash('sha256').update(ip).digest('hex').slice(0, 32)
}

export async function submitPropertyListing(
  submissionId: string,
  input: PropertyListing,
  /** VENDOR_AGREEMENT_VERSION of the text the owner agreed to */
  agreementVersion: string,
  /** Hidden field only bots fill in */
  trap?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    if (trap || typeof submissionId !== 'string' || !UUID_RE.test(submissionId)) {
      return { success: false, error: 'Could not send your property. Please reload the page and try again.' }
    }
    const parsed = propertyListingSchema.safeParse(input)
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message ?? 'Please check the details' }
    }

    if (agreementVersion !== VENDOR_AGREEMENT_VERSION) {
      return { success: false, error: 'Please reload the page, then read and accept the vendor agreement' }
    }

    if (!(await takeListingSlot(getStore(), await visitorHash(), indiaDate(new Date())))) {
      return { success: false, error: 'You have sent many properties today. Please try tomorrow, or call us.' }
    }

    const saved = await savePropertyListing(createAdminClient(), submissionId.toLowerCase(), parsed.data)

    if (saved.created) {
      revalidatePath(`${ADMIN_PATH}/hotels`)
      await logActivity({
        entity: 'hotel',
        action: 'created',
        entityId: saved.id,
        label: saved.name,
        summary: `Listing request: ${saved.name} (${listingTypeLabel(parsed.data.propertyType)}, ${parsed.data.city}), pending review`,
        href: `/hotels/${saved.id}`,
        actor: { id: null, name: parsed.data.contactName, role: 'guest' },
      })
    }
    return { success: true }
  } catch (error) {
    serverLog.error('Error saving property listing:', error)
    return { success: false, error: 'Could not send your property. Please try again in a moment.' }
  }
}

/**
 * Adds one paper (PAN card, GST certificate, licence) to a listing just sent. No sign-in: only the
 * browser that made the listing knows its id, and it works only while the listing is new and pending.
 */
export async function uploadListingDocument(
  submissionId: string,
  kind: string,
  formData: FormData
): Promise<{ success: boolean; error?: string }> {
  try {
    const file = formData.get('file')
    if (typeof submissionId !== 'string' || !UUID_RE.test(submissionId) || !isListingDocumentKind(kind) || !(file instanceof File)) {
      return { success: false, error: 'This document could not be read' }
    }
    if (file.size === 0 || file.size > DOCUMENT_MAX_BYTES) {
      return { success: false, error: 'This document is too large' }
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    const contentType = sniffDocumentType(bytes)
    if (!contentType) return { success: false, error: 'Use a JPG, PNG, WebP or PDF file' }

    const db = createAdminClient({ fresh: true })
    const hotelId = submissionId.toLowerCase()
    if (!(await acceptsListingDocuments(db, hotelId))) {
      return { success: false, error: 'Documents can no longer be added to this listing' }
    }
    if (!(await takeListingSlot(getStore(), `${await visitorHash()}_documents`, indiaDate(new Date()), DOCUMENTS_PER_DAY))) {
      return { success: false, error: 'Too many documents were sent today' }
    }

    const fileName = file.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(-120) || 'document'
    await saveHotelDocument(db, bunnyDocumentFiles(), hotelId, { kind, fileName, contentType, bytes })
    revalidatePath(`${ADMIN_PATH}/hotels/${hotelId}`)
    return { success: true }
  } catch (error) {
    serverLog.error('Error saving listing document:', error)
    return { success: false, error: 'The document could not be saved' }
  }
}
