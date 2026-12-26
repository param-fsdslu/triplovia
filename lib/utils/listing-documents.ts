/**
 * Business papers an owner can attach to the "List your property" form (all optional). Shared by the
 * form, its server action and the admin panel. Saved by lib/db/hotel-documents.ts.
 */
export const LISTING_DOCUMENTS = [
  { kind: 'pan', label: 'PAN card' },
  { kind: 'gst', label: 'GST certificate' },
  { kind: 'licence', label: 'Trade or tourism licence' },
] as const

export type ListingDocumentKind = (typeof LISTING_DOCUMENTS)[number]['kind']

export function listingDocumentLabel(kind: string): string {
  return LISTING_DOCUMENTS.find((d) => d.kind === kind)?.label ?? 'Document'
}

export function isListingDocumentKind(kind: unknown): kind is ListingDocumentKind {
  return LISTING_DOCUMENTS.some((d) => d.kind === kind)
}

/** Largest file the server takes. The form shrinks bigger photos in the browser; a PDF must fit as it is */
export const DOCUMENT_MAX_BYTES = Math.floor(2.8 * 1024 * 1024)
/** Largest photo the form accepts before shrinking it */
export const DOCUMENT_PHOTO_MAX_BYTES = 15 * 1024 * 1024

export const DOCUMENT_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf'

const EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

export function documentExtension(contentType: string): string {
  return EXTENSIONS[contentType] ?? 'bin'
}

/** The type the file's first bytes say it is (never the browser's word for it), or null if not allowed */
export function sniffDocumentType(bytes: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
  if (ascii(0, 5) === '%PDF-') return 'application/pdf'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes[0] === 0x89 && ascii(1, 8) === 'PNG\r\n\x1a\n') return 'image/png'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  return null
}

export function formatFileSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
