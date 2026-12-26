import { Navbar } from '@/components/Navbar'
import { Footer } from '@/components/Footer'
import { ListPropertyWizard } from '@/components/listing/ListPropertyWizard'

export const metadata = {
  title: 'List Your Property',
  description:
    'List your hotel, homestay, resort or villa on Triplovia. Send your property, contact and business details in a few short steps.',
}

export default function ListPropertyPage() {
  return (
    <div className="flex min-h-screen flex-col bg-card">
      <Navbar transparent={false} white />
      <main className="flex-1 pt-16 sm:pt-[72px]">
        <div className="page-container py-8 sm:py-12">
          <header className="max-w-2xl">
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">List your property</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
              Tell us about your stay. Our team checks the details and contacts you before it goes live.
            </p>
          </header>
          <ListPropertyWizard />
        </div>
      </main>
      <Footer />
    </div>
  )
}
