import { Building2 } from '@/components/icons'
import { ListPropertyButton } from './ListPropertyButton'

export function ListPropertyBanner() {
  return (
    <p className="text-sm text-muted-foreground text-center">
      <Building2 className="inline h-3.5 w-3.5 mr-1 -mt-0.5" />
      Own a hotel?{' '}
      <ListPropertyButton className="text-primary font-medium hover:underline">List your property with us</ListPropertyButton>
    </p>
  )
}
