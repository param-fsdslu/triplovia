/**
 * "List your property" form (/list-property): its fields and checks, shared by the step-by-step
 * form and the server action (lib/actions/property-listing.ts). Relative imports: also used by the
 * lib/db tests.
 */
import { z } from 'zod'
import { GST_COMPANY_ADDRESS_MAX, GST_COMPANY_NAME_MAX, isValidGstin, normalizeGstin } from '../utils'
import { normalizePhone } from './phone'

/** `hotels.property_type` values an owner can pick */
export const LISTING_PROPERTY_TYPES = [
  { value: 'hotel', label: 'Hotel', hint: 'Rooms with front desk and daily service' },
  { value: 'homestay', label: 'Homestay', hint: 'Rooms in or beside a family home' },
  { value: 'resort', label: 'Resort', hint: 'Stay with leisure facilities on site' },
  { value: 'villa', label: 'Villa', hint: 'A whole private house for one group' },
  { value: 'guesthouse', label: 'Guesthouse', hint: 'A small stay with a few rooms' },
  { value: 'apartment', label: 'Apartment', hint: 'Self-contained flats with a kitchen' },
  { value: 'hostel', label: 'Hostel', hint: 'Shared dorms and budget rooms' },
] as const

const TYPE_VALUES = LISTING_PROPERTY_TYPES.map((t) => t.value) as [string, ...string[]]

export function listingTypeLabel(value: string) {
  return LISTING_PROPERTY_TYPES.find((t) => t.value === value)?.label ?? value
}

/** `hotels.listing_source` of a property sent through the form */
export const LISTING_SOURCE_FORM = 'partner_form'

/** The agreement text owners accept (lib/data/vendor-agreement.json); raise it when the text changes */
export const VENDOR_AGREEMENT_VERSION = '2026-12-26'

const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/

export function normalizePan(input: string): string {
  return input.replace(/\s/g, '').toUpperCase()
}

export function isValidPan(input: string): boolean {
  return PAN_RE.test(normalizePan(input))
}

/** The PAN inside a valid GSTIN (characters 3–12), else null */
export function panOfGstin(gstin: string): string | null {
  return isValidGstin(gstin) ? normalizeGstin(gstin).slice(2, 12) : null
}

/**
 * The Google Maps link in what the owner pasted (the Maps app shares "Name https://maps.app.goo.gl/…"),
 * or null. Only https links to Google Maps pass: admins click this link.
 */
export function googleMapsLink(input: string): string | null {
  const found = input.match(/https?:\/\/\S+/i)?.[0] ?? (/^\S+$/.test(input.trim()) ? `https://${input.trim()}` : '')
  let url: URL
  try {
    url = new URL(found.replace(/^http:/i, 'https:'))
  } catch {
    return null
  }
  if (url.username || url.password || url.port) return null
  const host = url.hostname
  const google = /^(www\.|maps\.)?google\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(host)
  const ok =
    host === 'maps.app.goo.gl' ||
    (host === 'goo.gl' && url.pathname.startsWith('/maps')) ||
    (google && (host.startsWith('maps.') || url.pathname.startsWith('/maps')))
  return ok ? url.toString() : null
}

const text = (min: number, max: number, message: string) =>
  z.string().trim().min(min, message).max(max, `Use up to ${max} characters`)

export const propertyListingSchema = z
  .object({
    propertyType: z.enum(TYPE_VALUES, 'Choose what you are listing'),

    propertyName: text(2, 120, 'Enter the property name'),
    mapsLink: z
      .string()
      .trim()
      .min(1, 'Paste the Google Maps link')
      .max(2000, 'This link is too long')
      .refine((v) => !!googleMapsLink(v), 'Paste a Google Maps link, e.g. https://maps.app.goo.gl/…'),
    address: text(5, 300, 'Enter the building, street and area'),
    state: text(2, 80, 'Select the state'),
    district: text(2, 80, 'Select the district'),
    city: text(2, 80, 'Select the city or town'),
    postalCode: z.string().trim().regex(/^[1-9]\d{5}$/, 'A PIN code is 6 digits'),
    additionalDetails: z.string().trim().max(2000, 'Use up to 2000 characters'),

    contactName: text(2, 100, 'Enter your full name'),
    contactPhone: z.string().refine((v) => !!normalizePhone(v), 'Enter a valid contact number'),
    contactEmail: z.string().trim().max(200).email('Enter a valid email address'),

    businessName: text(2, GST_COMPANY_NAME_MAX, 'Enter the registered business name'),
    registeredAddress: text(5, GST_COMPANY_ADDRESS_MAX, 'Enter the registered address'),
    gstin: z
      .string()
      .trim()
      .refine((v) => !v || isValidGstin(v), 'Enter a valid 15-character GSTIN'),
    pan: z.string().trim().refine(isValidPan, 'Enter a valid 10-character PAN, e.g. ABCDE1234F'),
  })
  .superRefine((v, ctx) => {
    const pan = panOfGstin(v.gstin)
    if (pan && pan !== normalizePan(v.pan)) {
      ctx.addIssue({ code: 'custom', path: ['pan'], message: 'This PAN does not match the one in your GSTIN' })
    }
  })

export type PropertyListing = z.infer<typeof propertyListingSchema>

/** A checked listing as a `hotels` row. Always `pending`: hidden from guests until an admin activates it */
export function listingToHotelRow(listing: PropertyListing, acceptedAt = new Date()) {
  return {
    name: listing.propertyName,
    property_type: listing.propertyType,
    status: 'pending',
    listing_source: LISTING_SOURCE_FORM,
    google_maps_link: googleMapsLink(listing.mapsLink),
    address_line_1: listing.address,
    city: listing.city,
    district: listing.district,
    state: listing.state,
    postal_code: listing.postalCode,
    country: 'India',
    listing_notes: listing.additionalDetails || null,
    owner_name: listing.contactName,
    phone: normalizePhone(listing.contactPhone),
    email: listing.contactEmail.toLowerCase(),
    legal_name: listing.businessName,
    legal_address: listing.registeredAddress,
    gst_number: listing.gstin ? normalizeGstin(listing.gstin) : null,
    pan_number: normalizePan(listing.pan),
    // The form is only accepted with the agreement ticked (submitPropertyListing)
    vendor_agreement_version: VENDOR_AGREEMENT_VERSION,
    vendor_agreement_accepted_at: acceptedAt.toISOString(),
  }
}

export function listingSlug(name: string): string {
  const slug = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 80)
    .replace(/(^-|-$)/g, '')
  return slug || 'property'
}
