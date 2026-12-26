/**
 * Saves a property sent through the "List your property" form as a pending hotel, and caps how many
 * one visitor can send a day (the form needs no sign-in).
 */
import { randomUUID } from 'node:crypto'
import { listingSlug, listingToHotelRow, LISTING_SOURCE_FORM, type PropertyListing } from '../utils/property-listing'
import type { DbClient } from './client'
import type { DocStore } from './store'

export const LISTING_LIMITS_COLLECTION = '_listing_limits'
export const LISTINGS_PER_DAY = 10

/** Counts one try for `visitor` (a hash, never an address) on `day`; false once the limit is reached */
export async function takeListingSlot(store: DocStore, visitor: string, day: string, limit = LISTINGS_PER_DAY) {
  const path = `${LISTING_LIMITS_COLLECTION}/${day}_${visitor}`
  return store.transaction(async (tx) => {
    const [doc] = await tx.getByPaths([path])
    const count = Number(doc?.data.count ?? 0)
    if (count >= limit) return false
    tx.set(path, { day, count: count + 1 })
    return true
  })
}

/**
 * `id` is made by the form once per listing, so sending it again (double click, lost answer) finds
 * the saved hotel instead of adding a second one (`created: false`).
 */
export async function savePropertyListing(
  db: DbClient<any, any>,
  id: string,
  listing: PropertyListing
): Promise<{ id: string; name: string; created: boolean }> {
  const row = listingToHotelRow(listing)
  const base = listingSlug(row.name)

  for (let attempt = 0; attempt < 4; attempt++) {
    const slug = attempt === 0 ? base : `${base}-${randomUUID().slice(0, 6)}`
    const { error } = await db.from('hotels').insert({ ...row, id, slug })
    if (!error) return { id, name: row.name, created: true }
    if (error.code !== '23505') throw new Error(error.message)

    // Either this listing is already saved, or another hotel has the slug
    const { data: existing } = await db.from('hotels').select('id, name, listing_source').eq('id', id).maybeSingle()
    if (existing) {
      if (existing.listing_source !== LISTING_SOURCE_FORM) throw new Error('Listing id is taken')
      return { id, name: existing.name, created: false }
    }
  }
  throw new Error('Could not find a free slug')
}
