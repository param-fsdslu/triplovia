import { ExternalLink, FileText } from '@/components/icons'
import { listHotelDocuments } from '@/lib/db/hotel-documents'
import { createAdminClient } from '@/lib/db/server'
import { checkHotelAccess } from '@/lib/utils/admin'
import { formatFileSize, LISTING_DOCUMENTS } from '@/lib/utils/listing-documents'
import { LISTING_SOURCE_FORM } from '@/lib/utils/property-listing'
import { serverLog } from '@/lib/utils/server-log'

/** The PAN card, GST certificate and licence the owner sent, shown as photos through the admin-only route */
export async function HotelDocuments({ hotel }: { hotel: { id: string; listing_source?: string | null } }) {
  if (hotel.listing_source !== LISTING_SOURCE_FORM || !(await checkHotelAccess(hotel.id))) return null

  const documents = await listHotelDocuments(createAdminClient(), hotel.id).catch((error) => {
    serverLog.error('Error listing hotel documents:', error)
    return null
  })

  return (
    <section className="mt-6 border-t border-border pt-5">
      <h3 className="text-sm font-semibold">Documents sent by the owner</h3>
      {documents === null ? (
        <p className="mt-2 text-sm text-destructive">The documents could not be loaded. Reload the page to try again.</p>
      ) : (
        <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {LISTING_DOCUMENTS.map(({ kind, label }) => {
            const doc = documents.find((d) => d.kind === kind)
            const href = doc && `/api/panel/hotels/${hotel.id}/documents/${doc.id}`
            return (
              <li key={kind} className="overflow-hidden rounded-2xl border border-border text-sm">
                {doc && href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer" className="group block">
                    <span className="flex h-44 items-center justify-center bg-muted">
                      {doc.content_type.startsWith('image/') ? (
                        // eslint-disable-next-line @next/next/no-img-element -- private: must not go through the image optimizer's cache
                        <img src={href} alt={label} loading="lazy" className="h-full w-full object-contain" />
                      ) : (
                        <span className="flex flex-col items-center gap-2 text-muted-foreground">
                          <FileText className="h-14 w-14 text-primary" />
                          PDF
                        </span>
                      )}
                    </span>
                    <span className="block border-t border-border p-3">
                      <span className="flex items-center justify-between gap-3 font-semibold">
                        {label}
                        <span className="inline-flex items-center gap-1.5 text-primary group-hover:underline">
                          Open
                          <ExternalLink className="h-3.5 w-3.5" />
                        </span>
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground" title={doc.file_name}>
                        {doc.file_name} · {formatFileSize(doc.size)}
                      </span>
                    </span>
                  </a>
                ) : (
                  <>
                    <span className="flex h-44 items-center justify-center bg-muted text-muted-foreground">Not sent</span>
                    <span className="block border-t border-border p-3 font-semibold">{label}</span>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
