import { Navbar } from '@/components/Navbar'
import { Skeleton } from '@/components/ui/skeleton'

/*
 * Grey outlines of a page, shown the moment a link is clicked (the routes' loading.tsx) while the
 * server builds the page, so a click never looks dead. Each one follows its page's layout, so
 * nothing jumps when the real page arrives. The navbar is part of each page (not a layout), so
 * the route skeletons draw it too.
 */

/** The hotel page: header, photos beside the availability column, then the content cards */
export function HotelPageSkeleton() {
  return (
    <div className="page-container pb-10 pt-[88px] sm:pt-[96px]" aria-busy="true" aria-label="Loading the stay">
      <Skeleton className="h-3.5 w-40" />
      <Skeleton className="mt-4 h-8 w-2/3 max-w-md" />
      <Skeleton className="mt-3 h-4 w-1/2 max-w-sm" />
      <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Skeleton className="h-[220px] rounded-2xl sm:h-[280px] md:h-[340px] lg:h-[400px]" />
        <div className="hidden flex-col gap-3 lg:flex">
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="flex-1 rounded-2xl" />
        </div>
      </div>
      <div className="mt-8 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Skeleton className="h-36 rounded-xl" />
          <Skeleton className="h-48 rounded-xl" />
        </div>
        <Skeleton className="hidden h-72 rounded-xl lg:block" />
      </div>
    </div>
  )
}

/** /hotels: the teal search band, the filters column and result cards */
function HotelsListSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading stays">
      <div className="bg-secondary pt-16 sm:pt-[72px]">
        <div className="page-container py-3 sm:py-4">
          <Skeleton className="mb-2 hidden h-6 w-52 bg-white/15 sm:block" />
          <Skeleton className="h-[72px] rounded-2xl bg-white/90 sm:h-[86px]" />
        </div>
      </div>
      <div className="page-container flex gap-6 py-6 sm:py-8">
        <Skeleton className="hidden h-[520px] rounded-2xl lg:block lg:w-72 xl:w-80" />
        <div className="min-w-0 flex-1 space-y-4">
          <Skeleton className="h-6 w-40" />
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[220px] rounded-2xl sm:h-[190px]" />
          ))}
        </div>
      </div>
    </div>
  )
}

/** The booking review page: heading, the stay and guest forms, the price breakup */
function ReviewPageSkeleton() {
  return (
    <div className="page-container py-8 pt-24" aria-busy="true" aria-label="Loading your booking">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="mt-4 h-8 w-64" />
      <Skeleton className="mt-2 h-4 w-80 max-w-full" />
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Skeleton className="h-72 rounded-2xl" />
          <Skeleton className="h-56 rounded-2xl" />
        </div>
        <Skeleton className="h-80 rounded-2xl" />
      </div>
    </div>
  )
}

/** Full-page versions for loading.tsx: navbar + outline */
export function HotelsListRouteSkeleton() {
  return (
    <div className="min-h-screen bg-background">
      <Navbar transparent={false} />
      <HotelsListSkeleton />
    </div>
  )
}

export function HotelRouteSkeleton() {
  return (
    <div className="min-h-screen bg-white">
      <Navbar transparent={false} white />
      <HotelPageSkeleton />
    </div>
  )
}

export function ReviewRouteSkeleton() {
  return (
    <div className="min-h-screen bg-background">
      <Navbar transparent={false} />
      <ReviewPageSkeleton />
    </div>
  )
}

/** Inside the account layout (its navbar and sidebar stay): a title and a few cards */
export function AccountContentSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-4 w-72 max-w-full" />
      <Skeleton className="h-10 w-80 max-w-full rounded-full" />
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-40 rounded-2xl" />
      ))}
    </div>
  )
}
