/** "List your property" form: checks, the pending hotel it saves, and its daily limit. Run: npm run test:listing */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DbClient } from '../client'
import { acceptsListingDocuments, DOCUMENT_WINDOW_MS, listHotelDocuments, readHotelDocument, removeDocumentFiles, saveHotelDocument } from '../hotel-documents'
import { savePropertyListing, takeListingSlot } from '../property-listings'
import { MemoryStore } from '../store'
import { withoutPrivateColumns } from '../../utils/hotel-private'
import { sniffDocumentType } from '../../utils/listing-documents'
import { addressTextOf, coordinatesOf, placeFromOsm, placeFromText } from '../../utils/maps-location'
import { googleMapsLink, propertyListingSchema, VENDOR_AGREEMENT_VERSION } from '../../utils/property-listing'

const GSTIN = '29AAZFT3826C1ZO'
const input = {
  propertyType: 'homestay',
  propertyName: '  Sea View Homestay ',
  mapsLink: 'Sea View https://maps.app.goo.gl/abc123',
  address: '12 Beach Road',
  state: 'Karnataka',
  district: 'Uttara Kannada',
  city: 'Honnavar',
  postalCode: '581334',
  additionalDetails: '',
  contactName: 'Asha Rao',
  contactPhone: '+919876543210',
  contactEmail: 'Asha@Example.com',
  businessName: 'Sea View Stays',
  registeredAddress: '12 Beach Road, Honnavar',
  gstin: '',
  pan: 'abcde1234f',
}
const parse = (patch: object = {}) => propertyListingSchema.safeParse({ ...input, ...patch })
const failed = (patch: object) => parse(patch).error?.issues.map((i) => i.path[0])

function setup() {
  const store = new MemoryStore()
  const db = new DbClient({ store, resolveActor: async () => ({ kind: 'service' }), auth: null, storage: null })
  const visitor = new DbClient({ store, resolveActor: async () => ({ kind: 'user', user: null }), auth: null, storage: null })
  return { store, db, visitor }
}

test('checks the details', () => {
  assert.ok(parse().success)
  assert.ok(parse({ gstin: GSTIN, pan: 'AAZFT3826C' }).success)
  assert.deepEqual(failed({ gstin: GSTIN }), ['pan'])
  assert.deepEqual(failed({ gstin: '29AAZFT3826C1ZX' }), ['gstin'])
  assert.deepEqual(failed({ pan: '1234' }), ['pan'])
  assert.deepEqual(failed({ propertyType: 'castle' }), ['propertyType'])
  assert.deepEqual(failed({ postalCode: '58133' }), ['postalCode'])
})

test('accepts only Google Maps links', () => {
  assert.equal(googleMapsLink('Sea View https://maps.app.goo.gl/abc123'), 'https://maps.app.goo.gl/abc123')
  assert.ok(googleMapsLink('https://www.google.co.in/maps/place/X/@14.2,74.4,17z'))
  assert.ok(googleMapsLink('maps.google.com/?q=14.2,74.4'))
  for (const bad of ['javascript:alert(1)', 'https://evil.com/maps', 'https://google.com.evil.com/maps', 'https://google.com@evil.com/maps', 'Honnavar']) {
    assert.equal(googleMapsLink(bad), null, bad)
  }
})

test('reads the place from a Maps link', () => {
  const states = JSON.parse(readFileSync('lib/data/india-locations.json', 'utf8')).states

  // The pinned place wins over the map's centre
  assert.deepEqual(coordinatesOf('https://www.google.com/maps/place/X/@14.1,74.1,17z/data=!3m1!4b1!3d14.2798!4d74.4439'), { lat: 14.2798, lng: 74.4439 })
  assert.deepEqual(coordinatesOf('https://maps.google.com/maps?q=14.2798%2C74.4439'), { lat: 14.2798, lng: 74.4439 })
  assert.deepEqual(coordinatesOf('https://www.google.com/maps/search/14.2798,+74.4439'), { lat: 14.2798, lng: 74.4439 })
  assert.equal(coordinatesOf('https://www.google.com/maps/place/X/@51.5,-0.12,17z'), null)
  assert.equal(coordinatesOf('https://maps.app.goo.gl/abc123'), null)

  const honnavar = { state: 'Karnataka', district: 'Uttara Kannada', city: 'Honnavar', postalCode: '581334' }
  const text = addressTextOf('https://maps.google.com/maps?q=Sea+View,+Beach+Road,+Honnavar,+Karnataka+581334&ftid=1')
  assert.deepEqual(placeFromText(states, text), honnavar)
  assert.deepEqual(placeFromText(states, 'Sea View'), { state: '', district: '', city: '', postalCode: '' })

  const osm = { state: 'Karnataka', state_district: 'Uttara Kannada', county: 'Honnavar taluku', postcode: '581334', country_code: 'in' }
  assert.deepEqual(placeFromOsm(states, { ...osm, town: 'Honnavar' }), honnavar)
  assert.deepEqual(placeFromOsm(states, { ...osm, village: 'Small Village' }), honnavar)
  assert.equal(placeFromOsm(states, { ...osm, county: 'Kumta taluku', town: 'Gokarna' })?.city, 'Gokarna')
  assert.equal(placeFromOsm(states, { country_code: 'gb' }), null)
})

test('saves a pending hotel, once, that guests cannot see', async () => {
  const { db, visitor } = setup()
  // Fields the form does not have never reach the row
  const listing = propertyListingSchema.parse({ ...input, status: 'active', is_featured: true })
  assert.equal((await savePropertyListing(db, 'l1', listing)).created, true)
  assert.equal((await savePropertyListing(db, 'l1', listing)).created, false)

  const { data } = await db.from('hotels').select('*')
  assert.equal(data.length, 1)
  assert.equal(data[0].status, 'pending')
  assert.equal(data[0].is_featured, false)
  assert.equal(data[0].slug, 'sea-view-homestay')
  assert.equal(data[0].property_type, 'homestay')
  assert.equal(data[0].google_maps_link, 'https://maps.app.goo.gl/abc123')
  assert.equal(data[0].pan_number, 'ABCDE1234F')
  assert.equal(data[0].owner_name, 'Asha Rao')
  assert.equal(data[0].vendor_agreement_version, VENDOR_AGREEMENT_VERSION)
  assert.ok(Date.now() - new Date(data[0].vendor_agreement_accepted_at).getTime() < 60_000)
  assert.equal(data[0].email, 'asha@example.com')
  assert.deepEqual((await visitor.from('hotels').select('id')).data, [])

  const shown = withoutPrivateColumns(data[0])
  assert.equal(shown.name, 'Sea View Homestay')
  for (const key of ['pan_number', 'gst_number', 'owner_name', 'legal_name', 'listing_notes', 'vendor_agreement_accepted_at']) assert.ok(!(key in shown))
})

test('a second property with the same name gets its own slug, and no existing hotel is overwritten', async () => {
  const { db } = setup()
  const listing = propertyListingSchema.parse(input)
  await savePropertyListing(db, 'l1', listing)
  assert.equal((await savePropertyListing(db, 'l2', listing)).created, true)
  const { data } = await db.from('hotels').select('slug').eq('id', 'l2').single()
  assert.match(data.slug, /^sea-view-homestay-[0-9a-f]{6}$/)

  await db.from('hotels').insert({ id: 'panel', name: 'Panel', slug: 'panel', city: 'Honnavar' })
  await assert.rejects(savePropertyListing(db, 'panel', listing))
})

test('keeps papers whole and private, replaces an old one, and removes them with the hotel', async () => {
  const { store, db, visitor } = setup()
  await savePropertyListing(db, 'l1', propertyListingSchema.parse(input))
  assert.equal(await acceptsListingDocuments(db, 'l1'), true)
  assert.equal(await acceptsListingDocuments(db, 'l1', Date.now() + DOCUMENT_WINDOW_MS), false)
  assert.equal(await acceptsListingDocuments(db, 'missing'), false)

  const paper = (size: number, seed: number) => Uint8Array.from({ length: size }, (_, i) => (i * 31 + seed) % 256)
  const pdf = { kind: 'pan' as const, fileName: 'pan.pdf', contentType: 'application/pdf' }
  const first = await saveHotelDocument(db, null, 'l1', { ...pdf, bytes: paper(500, 1) })
  // The largest file allowed takes several chunks
  const large = paper(2.8 * 1024 * 1024, 7)
  const second = await saveHotelDocument(db, null, 'l1', { ...pdf, bytes: large })
  const gst = await saveHotelDocument(db, null, 'l1', { ...pdf, kind: 'gst', bytes: paper(300, 3) })

  assert.deepEqual((await listHotelDocuments(db, 'l1')).map((d) => d.id).sort(), [second, gst].sort())
  assert.equal(await readHotelDocument(db, null, 'l1', first), null)
  assert.ok((await readHotelDocument(db, null, 'l1', second))!.bytes.equals(Buffer.from(large)))
  const chunks = (await db.from('hotel_document_chunks').select('*')).data
  assert.ok(chunks.length > 2)
  assert.ok(chunks.every((c: any) => c.data.length < 1_000_000 && c.document_id !== first))

  // Not even once the hotel is live
  await db.from('hotels').update({ status: 'active' }).eq('id', 'l1')
  assert.equal(await acceptsListingDocuments(db, 'l1'), false)
  assert.equal((await visitor.from('hotels').select('id')).data.length, 1)
  assert.deepEqual((await visitor.from('hotel_documents').select('*')).data, [])
  assert.deepEqual((await visitor.from('hotel_document_chunks').select('*')).data, [])

  await db.from('hotels').delete().eq('id', 'l1')
  for (const id of ['hotel_documents', 'hotel_document_chunks']) {
    assert.equal((await store.query({ source: { kind: 'group', id }, equals: [] })).length, 0)
  }
})

test('keeps paper files in storage under random names, and cleans up replaced ones', async () => {
  const { db } = setup()
  await savePropertyListing(db, 'l1', propertyListingSchema.parse(input))
  const stored = new Map<string, Buffer>()
  const files = {
    put: async (path: string, bytes: Buffer) => void stored.set(path, bytes),
    get: async (path: string) => stored.get(path) ?? null,
    remove: async (path: string) => void stored.delete(path),
  }
  const photo = { kind: 'pan' as const, fileName: 'my pan.jpg', contentType: 'image/jpeg' }

  // One saved before the move to storage still opens, and is replaced cleanly
  const old = await saveHotelDocument(db, null, 'l1', { ...photo, bytes: Uint8Array.of(1, 2) })
  assert.equal((await readHotelDocument(db, files, 'l1', old))!.bytes.byteLength, 2)
  await saveHotelDocument(db, files, 'l1', { ...photo, bytes: Uint8Array.of(3) })
  assert.deepEqual((await db.from('hotel_document_chunks').select('*')).data, [])

  const id = await saveHotelDocument(db, files, 'l1', { ...photo, bytes: Uint8Array.of(4, 5, 6) })
  assert.equal(stored.size, 1)
  const [path] = stored.keys()
  assert.match(path, /^hotel-documents\/l1\/[0-9a-f-]{36}\.jpg$/)
  assert.ok(!path.includes(id))
  assert.deepEqual([...(await readHotelDocument(db, files, 'l1', id))!.bytes], [4, 5, 6])

  assert.equal(await removeDocumentFiles(files, await listHotelDocuments(db, 'l1')), 0)
  assert.equal(stored.size, 0)
  await assert.rejects(readHotelDocument(db, files, 'l1', id))
})

test('tells document types by their bytes', () => {
  const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
  assert.equal(sniffDocumentType(bytes('%PDF-1.7')), 'application/pdf')
  assert.equal(sniffDocumentType(bytes('\xff\xd8\xff\xe0')), 'image/jpeg')
  assert.equal(sniffDocumentType(bytes('\x89PNG\r\n\x1a\n')), 'image/png')
  assert.equal(sniffDocumentType(bytes('RIFF1234WEBP')), 'image/webp')
  assert.equal(sniffDocumentType(bytes('<html><script>')), null)
  assert.equal(sniffDocumentType(bytes('')), null)
})

test('limits listings per visitor and day', async () => {
  const { store } = setup()
  assert.equal(await takeListingSlot(store, 'v1', '2026-12-25', 2), true)
  assert.equal(await takeListingSlot(store, 'v1', '2026-12-25', 2), true)
  assert.equal(await takeListingSlot(store, 'v1', '2026-12-25', 2), false)
  assert.equal(await takeListingSlot(store, 'v2', '2026-12-25', 2), true)
  assert.equal(await takeListingSlot(store, 'v1', '2026-12-26', 2), true)
})
