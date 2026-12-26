/**
 * Reads state, district, town and PIN code from a Google Maps link, for the "List your property" form
 * (lib/actions/maps-location.ts does the fetching). Relative imports: also used by the lib/db tests.
 */
import { districtOfCity, findDistrict, findState, type IndiaState } from './india-locations'

export interface PlaceFields {
  state: string
  district: string
  city: string
  postalCode: string
}

const inIndia = (lat: number, lng: number) => lat > 6 && lat < 38 && lng > 68 && lng < 98

/**
 * The point a full Google Maps URL names: the pinned place first, then a searched "lat,lng", then the
 * map's centre. Never read Google's page itself for it: an unresolved place shows the visitor's own area.
 */
export function coordinatesOf(url: string): { lat: number; lng: number } | null {
  let text = url
  try {
    text = decodeURIComponent(url)
  } catch {}
  const n = '(-?\\d{1,3}\\.\\d+)'
  for (const pattern of [
    `!3d${n}!4d${n}`,
    `[?&](?:q|query|ll|destination|daddr)=(?:loc:)?${n},[\\s+]*${n}`,
    `/(?:search|place)/${n},[\\s+]*${n}`,
    `@${n},${n}`,
  ]) {
    const found = text.match(new RegExp(pattern))
    if (!found) continue
    const [lat, lng] = [Number(found[1]), Number(found[2])]
    if (inIndia(lat, lng)) return { lat, lng }
  }
  return null
}

/** The written address in a link without a point: `?q=Sea View, Beach Road, Honnavar, Karnataka 581334` */
export function addressTextOf(url: string): string {
  try {
    const { searchParams, pathname } = new URL(url)
    const place = pathname.match(/\/(?:place|search)\/([^/]+)/)?.[1] ?? ''
    return (searchParams.get('q') || searchParams.get('query') || decodeURIComponent(place).replace(/\+/g, ' ')).trim()
  } catch {
    return ''
  }
}

const pinOf = (text: string) => text.match(/(?:^|\D)([1-9]\d{2}\s?\d{3})(?!\d)/)?.[1].replace(/\s/g, '') ?? ''

/** "Honnavar taluku" → "Honnavar" */
const placeName = (name?: string) =>
  (name ?? '').replace(/\s+(taluku?a?|taluq|tehsil|tahsil|mandal|district|subdivision|municipality|city corporation)$/i, '').trim()

/** What a written address says, matched to the form's own lists; anything unsure stays empty */
export function placeFromText(states: IndiaState[], text: string): PlaceFields {
  const parts = text.split(',').map((p) => p.replace(/\d{3}\s?\d{3}/g, '').trim()).filter(Boolean).reverse()
  const state = parts.map((p) => findState(states, p)).find(Boolean)
  let city = ''
  let district = ''
  if (state) {
    for (const part of parts) {
      const taluk = state.districts.flatMap(([, towns]) => towns).find((t) => t.toLowerCase() === placeName(part).toLowerCase())
      if (taluk && !city) city = taluk
      district ||= findDistrict(state, placeName(part))?.[0] ?? ''
    }
    district = districtOfCity(state, city) ?? district
  }
  return { state: state?.name ?? '', district, city, postalCode: pinOf(text) }
}

/** An OpenStreetMap (Nominatim) address, matched to the form's own lists */
export function placeFromOsm(states: IndiaState[], address: Record<string, string | undefined>): PlaceFields | null {
  if (address.country_code !== 'in') return null
  const state = findState(states, address.state ?? '') ?? findState(states, (address.state ?? '').replace(/^National Capital Territory of /i, ''))
  const towns = [address.town, address.city, address.municipality].map(placeName).filter(Boolean)
  const taluk = placeName(address.county)
  // Its town by name (Gokarna isn't a taluk but is what guests search for); a small village by its taluk
  const known = [...towns, taluk].find((name) => name && districtOfCity(state, name))
  const city = towns[0] || known || taluk || placeName(address.village)
  const district =
    findDistrict(state, placeName(address.state_district))?.[0] ??
    findDistrict(state, taluk)?.[0] ??
    (known ? districtOfCity(state, known) : undefined) ??
    ''
  return { state: state?.name ?? '', district, city, postalCode: pinOf(address.postcode ?? '') }
}
