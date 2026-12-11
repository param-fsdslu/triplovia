import { AccountContentSkeleton } from '@/components/layout/PageSkeletons'

/** Account pages load inside their layout: the navbar and account menu stay, the content is outlined */
export default function Loading() {
  return <AccountContentSkeleton />
}
