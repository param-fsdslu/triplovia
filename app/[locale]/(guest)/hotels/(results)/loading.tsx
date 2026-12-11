import { HotelsListRouteSkeleton } from '@/components/layout/PageSkeletons'

/**
 * Shown at once while /hotels loads its results (prices and rooms left come from the server).
 * In the (results) group so it covers only the list, not the hotel pages under /hotels/[slug].
 */
export default function Loading() {
  return <HotelsListRouteSkeleton />
}
