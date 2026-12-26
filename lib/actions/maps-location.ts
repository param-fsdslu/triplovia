'use server'

/**
 * State, district, town and PIN code for the Google Maps link pasted in the "List your property" form.
 * Short links are followed (only ever to Google Maps) to the point they pin; OpenStreetMap's free
 * Nominatim service names the place there. Its usage policy: at most one request a second, results
 * cached, and OpenStreetMap credited where they show. Only the point is sent, nothing about the owner.
 */
import { loadIndiaLocations } from '@/lib/utils/india-locations'
import { addressTextOf, coordinatesOf, placeFromOsm, placeFromText, type PlaceFields } from '@/lib/utils/maps-location'
import { googleMapsLink } from '@/lib/utils/property-listing'
import { serverLog } from '@/lib/utils/server-log'

const TIMEOUT_MS = 6000
const MAX_HOPS = 5
/** Lookups waiting for their turn; more than this and the owner fills the fields in */
const MAX_WAITING = 5
const CACHE_MAX = 500

const cache = new Map<string, PlaceFields>()
let queue: Promise<unknown> = Promise.resolve()
let waiting = 0

/** Follows a short link; every address on the way must be a Google Maps one, so this can't fetch anything else */
async function fullMapsUrl(link: string): Promise<string> {
  let url = link
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    if (coordinatesOf(url)) return url
    const res = await fetch(url, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) })
    await res.body?.cancel()
    const location = res.headers.get('location')
    if (!location) return url
    let next = new URL(location, url)
    // Google's cookie page carries the real address along
    if (next.hostname === 'consent.google.com') next = new URL(next.searchParams.get('continue') ?? url)
    const safe = googleMapsLink(next.toString())
    if (!safe) return url
    url = safe
  }
  return url
}

/** One request a second, in turn */
async function nominatim(path: string): Promise<any> {
  if (waiting >= MAX_WAITING) return null
  waiting++
  const turn = queue
  let done = () => {}
  queue = new Promise<void>((resolve) => (done = resolve))
  try {
    await turn
    const res = await fetch(`https://nominatim.openstreetmap.org/${path}&format=jsonv2&addressdetails=1&accept-language=en`, {
      headers: { 'User-Agent': 'travel-booking-site/1.0' },
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    return res.ok ? await res.json() : null
  } finally {
    waiting--
    setTimeout(done, 1000)
  }
}

export async function locateMapsLink(input: string): Promise<{ success: boolean; place?: PlaceFields }> {
  const link = typeof input === 'string' && input.length <= 2000 ? googleMapsLink(input) : null
  if (!link) return { success: false }
  try {
    const hit = cache.get(link)
    if (hit) return { success: true, place: hit }

    const states = await loadIndiaLocations()
    const url = await fullMapsUrl(link)
    const point = coordinatesOf(url)

    let place: PlaceFields | null = null
    if (point) {
      const found = await nominatim(`reverse?lat=${point.lat}&lon=${point.lng}&zoom=18`)
      place = found?.address ? placeFromOsm(states, found.address) : null
    } else {
      place = placeFromText(states, addressTextOf(url))
      if (place.postalCode && !place.district) {
        const [found] = (await nominatim(`search?postalcode=${place.postalCode}&countrycodes=in&limit=1`)) ?? []
        const area = found?.address ? placeFromOsm(states, found.address) : null
        // A PIN covers several towns: only its state and district are sure
        if (area) place = { ...place, state: place.state || area.state, district: area.district }
      }
    }
    if (!place?.state) return { success: false }

    if (cache.size >= CACHE_MAX) cache.clear()
    cache.set(link, place)
    return { success: true, place }
  } catch (error) {
    serverLog.warn('Maps link could not be located:', error instanceof Error ? error.message : error)
    return { success: false }
  }
}
