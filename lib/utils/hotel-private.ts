/**
 * `hotels` columns that are for the admin panel only. Public answers select `*`, so
 * HotelService drops these before a hotel leaves the server.
 */
const PRIVATE_HOTEL_COLUMNS = [
  'owner_id',
  'owner_name',
  'pan_number',
  'gst_number',
  'legal_name',
  'legal_address',
  'google_maps_link',
  'listing_notes',
  'listing_source',
  'vendor_agreement_version',
  'vendor_agreement_accepted_at',
] as const

export function withoutPrivateColumns<T extends Record<string, any>>(hotel: T): T {
  const rest = { ...hotel }
  for (const column of PRIVATE_HOTEL_COLUMNS) delete rest[column]
  return rest
}
