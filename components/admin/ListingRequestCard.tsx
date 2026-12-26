import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { HotelDocuments } from '@/components/admin/HotelDocuments'
import { ExternalLink } from '@/components/icons'
import { formatPhone } from '@/lib/utils/phone'
import { LISTING_SOURCE_FORM } from '@/lib/utils/property-listing'

/** What the owner sent through /list-property and the hotel form has no field for */
export function ListingRequestCard({ hotel }: { hotel: any }) {
  if (hotel.listing_source !== LISTING_SOURCE_FORM) return null
  const pending = hotel.status === 'pending'

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sent by the owner</CardTitle>
        <CardDescription>
          {pending
            ? 'This property is pending and hidden from guests. Add the rooms, prices, photos and policies, then set its status to Active.'
            : 'Details the owner sent through the “List your property” form.'}{' '}
          PAN, GSTIN and business name are in the Legal tab.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">Contact person</dt>
            <dd className="mt-0.5 font-medium">{hotel.owner_name || '-'}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Contact number</dt>
            <dd className="mt-0.5 font-medium">
              {hotel.phone ? <a href={`tel:${hotel.phone}`} className="hover:underline">{formatPhone(hotel.phone)}</a> : '-'}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Email</dt>
            <dd className="mt-0.5 break-words font-medium">
              {hotel.email ? <a href={`mailto:${hotel.email}`} className="hover:underline">{hotel.email}</a> : '-'}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Location</dt>
            <dd className="mt-0.5 font-medium">
              {hotel.google_maps_link ? (
                <a
                  href={hotel.google_maps_link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-primary hover:underline"
                >
                  Open in Google Maps
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : (
                '-'
              )}
            </dd>
          </div>
          {hotel.vendor_agreement_accepted_at && (
            <div className="sm:col-span-2 lg:col-span-4">
              <dt className="text-muted-foreground">Master Vendor Agreement</dt>
              <dd className="mt-0.5 font-medium">
                Accepted on{' '}
                {new Date(hotel.vendor_agreement_accepted_at).toLocaleString('en-IN', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: 'Asia/Kolkata',
                })}{' '}
                (version {hotel.vendor_agreement_version}). Commission, payout and cancellation terms still need to be agreed.
              </dd>
            </div>
          )}
          {hotel.listing_notes && (
            <div className="sm:col-span-2 lg:col-span-4">
              <dt className="text-muted-foreground">Additional details</dt>
              <dd className="mt-0.5 whitespace-pre-line break-words">{hotel.listing_notes}</dd>
            </div>
          )}
        </dl>
        <HotelDocuments hotel={hotel} />
      </CardContent>
    </Card>
  )
}
