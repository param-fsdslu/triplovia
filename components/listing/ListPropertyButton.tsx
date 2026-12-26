import type { ReactNode } from 'react'
import { Link } from '@/i18n/routing'

/** Link to the "List your property" form page */
export function ListPropertyButton({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <Link href="/list-property" className={className}>
      {children}
    </Link>
  )
}
