/**
 * Google Maps "directions to the hotel" link (opens the Maps app on phones): to the hotel's
 * coordinates when it has them, else to its name and address.
 */
export function directionsUrl(hotel: {
  name?: string | null
  latitude?: number | string | null
  longitude?: number | string | null
  address_line_1?: string | null
  address_line_2?: string | null
  city?: string | null
  state?: string | null
  postal_code?: string | null
}) {
  const lat = hotel.latitude == null || hotel.latitude === '' ? NaN : Number(hotel.latitude)
  const lng = hotel.longitude == null || hotel.longitude === '' ? NaN : Number(hotel.longitude)
  const destination =
    Number.isFinite(lat) && Number.isFinite(lng)
      ? `${lat},${lng}`
      : [hotel.name, hotel.address_line_1, hotel.address_line_2, hotel.city, hotel.state, hotel.postal_code]
          .filter(Boolean)
          .join(', ')
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`
}

/** Shown at least this wide (metres across), so a pasted close-up embed shows the area around the stay */
const MIN_EMBED_SPAN_M = 2000

/**
 * The hotel page's map: the street map (never satellite), zoomed out to at least ~2 km across
 * (by request). A Google "Embed a map" link (`/maps/embed?pb=…`) keeps the place it pins; its
 * map type is `!5e<n>` (0 = map, 1 = satellite) and its width in metres `!1d<n>`. Without one,
 * the hotel's coordinates.
 */
export function hotelMapEmbedUrl(hotel: {
  maps_embed_url?: string | null
  latitude?: number | string | null
  longitude?: number | string | null
}): string | null {
  const pasted = hotel.maps_embed_url?.trim()
  if (pasted) {
    if (!/google\.[a-z.]+\/maps\/embed\?pb=/.test(pasted)) return pasted
    return pasted
      .replace(/!5e\d/, '!5e0')
      .replace(/!1d([\d.]+)/, (match, span) =>
        Number(span) < MIN_EMBED_SPAN_M ? `!1d${MIN_EMBED_SPAN_M}` : match
      )
  }
  const lat = hotel.latitude == null || hotel.latitude === '' ? NaN : Number(hotel.latitude)
  const lng = hotel.longitude == null || hotel.longitude === '' ? NaN : Number(hotel.longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return `https://maps.google.com/maps?q=${lat},${lng}&t=m&z=14&output=embed`
}
