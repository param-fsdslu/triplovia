/**
 * A hotel's business papers (PAN card, GST certificate, licence): one `hotel_documents` row each, with
 * the file in Bunny Storage at hotel-documents/<hotelId>/<random>.<ext> (by request, 2026-12-26).
 *
 * They are identity documents and Bunny's CDN serves any path to whoever knows it, so `storage_path`
 * (a random name) must never reach a browser: admins open papers through the panel's document route,
 * which reads the storage zone with the server's key. Without Bunny (`files` null) the bytes go to
 * `hotel_document_chunks` as base64, split to stay under Firestore's 1 MB a document; papers saved that
 * way still open.
 *
 * Every read goes by `hotel_id`, so no collection-group index is needed. Callers pass the admin client
 * and check access themselves.
 */
import { randomUUID } from 'node:crypto'
import { bunnyStorageConfig } from '../bunny/config'
import { bunnyDownload, bunnyRemove, bunnyUpload } from '../bunny/storage'
import { LISTING_SOURCE_FORM } from '../utils/property-listing'
import { documentExtension, type ListingDocumentKind } from '../utils/listing-documents'
import type { DbClient } from './client'

type Db = DbClient<any, any>

/** Where the files are kept (Bunny; a stand-in in tests) */
export interface DocumentFiles {
  put(path: string, bytes: Buffer): Promise<void>
  get(path: string): Promise<Buffer | null>
  remove(path: string): Promise<void>
}

export function bunnyDocumentFiles(): DocumentFiles | null {
  const config = bunnyStorageConfig()
  if (!config) return null
  return {
    put: (path, bytes) => bunnyUpload(config, path, bytes),
    get: (path) => bunnyDownload(config, path),
    remove: (path) => bunnyRemove(config, path),
  }
}

/** A multiple of 4, so each piece is valid base64 */
const CHUNK_CHARS = 900_000
/** How long after sending a listing its papers can still be added without signing in */
export const DOCUMENT_WINDOW_MS = 2 * 60 * 60 * 1000

export interface HotelDocument {
  id: string
  hotel_id: string
  kind: string
  file_name: string
  content_type: string
  size: number
  /** Server only, see above; NULL when the bytes are in hotel_document_chunks */
  storage_path: string | null
  created_at: string
}

/** Whether papers may still be added to this hotel by whoever holds its listing id */
export async function acceptsListingDocuments(db: Db, hotelId: string, now = Date.now()): Promise<boolean> {
  const { data: hotel, error } = await db
    .from('hotels')
    .select('id, status, listing_source, created_at')
    .eq('id', hotelId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (
    !!hotel &&
    hotel.status === 'pending' &&
    hotel.listing_source === LISTING_SOURCE_FORM &&
    now - new Date(hotel.created_at).getTime() < DOCUMENT_WINDOW_MS
  )
}

export async function listHotelDocuments(db: Db, hotelId: string): Promise<HotelDocument[]> {
  const { data, error } = await db.from('hotel_documents').select('*').eq('hotel_id', hotelId).order('created_at')
  if (error) throw new Error(error.message)
  return data ?? []
}

async function saveChunks(db: Db, hotelId: string, documentId: string, bytes: Buffer) {
  const base64 = bytes.toString('base64')
  const chunks = []
  for (let i = 0; i * CHUNK_CHARS < base64.length; i++) {
    chunks.push({
      hotel_id: hotelId,
      document_id: documentId,
      position: i,
      data: base64.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS),
    })
  }
  const { error } = await db.from('hotel_document_chunks').insert(chunks)
  if (error) throw new Error(error.message)
}

async function readChunks(db: Db, hotelId: string, documentId: string): Promise<Buffer> {
  const { data, error } = await db
    .from('hotel_document_chunks')
    .select('position, data')
    .eq('hotel_id', hotelId)
    .eq('document_id', documentId)
    .order('position')
  if (error) throw new Error(error.message)
  return Buffer.from((data ?? []).map((c: { data: string }) => c.data).join(''), 'base64')
}

/** Saves a paper; one sent before for the same `kind` is replaced */
export async function saveHotelDocument(
  db: Db,
  files: DocumentFiles | null,
  hotelId: string,
  file: { kind: ListingDocumentKind; fileName: string; contentType: string; bytes: Uint8Array }
): Promise<string> {
  const id = randomUUID()
  const previous = (await listHotelDocuments(db, hotelId)).filter((d) => d.kind === file.kind)
  const bytes = Buffer.from(file.bytes)

  // The bytes first: a paper that is listed can always be opened
  const storagePath = files
    ? `hotel-documents/${hotelId}/${randomUUID()}.${documentExtension(file.contentType)}`
    : null
  if (files && storagePath) await files.put(storagePath, bytes)
  else await saveChunks(db, hotelId, id, bytes)

  const { error } = await db.from('hotel_documents').insert({
    id,
    hotel_id: hotelId,
    kind: file.kind,
    file_name: file.fileName,
    content_type: file.contentType,
    size: bytes.byteLength,
    storage_path: storagePath,
  })
  if (error) {
    if (files && storagePath) await files.remove(storagePath).catch(() => {})
    throw new Error(error.message)
  }

  if (previous.length) {
    await db.from('hotel_documents').delete().eq('hotel_id', hotelId).eq('kind', file.kind).neq('id', id)
    for (const old of previous) {
      await db.from('hotel_document_chunks').delete().eq('hotel_id', hotelId).eq('document_id', old.id)
    }
    await removeDocumentFiles(files, previous)
  }
  return id
}

/** Deletes the files of papers whose rows are gone, e.g. after their hotel is deleted; returns how many failed */
export async function removeDocumentFiles(files: DocumentFiles | null, documents: HotelDocument[]): Promise<number> {
  if (!files) return 0
  const paths = documents.flatMap((d) => (d.storage_path ? [d.storage_path] : []))
  const results = await Promise.allSettled(paths.map((path) => files.remove(path)))
  return results.filter((r) => r.status === 'rejected').length
}

export async function readHotelDocument(
  db: Db,
  files: DocumentFiles | null,
  hotelId: string,
  documentId: string
): Promise<{ document: HotelDocument; bytes: Buffer } | null> {
  const document = (await listHotelDocuments(db, hotelId)).find((d) => d.id === documentId)
  if (!document) return null
  const bytes = document.storage_path
    ? await files?.get(document.storage_path)
    : await readChunks(db, hotelId, documentId)
  if (!bytes || bytes.byteLength !== document.size) throw new Error('Document file is missing or incomplete')
  return { document, bytes }
}
