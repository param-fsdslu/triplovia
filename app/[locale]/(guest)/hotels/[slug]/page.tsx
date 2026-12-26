import { Navbar } from '@/components/Navbar';
import { HotelDetailsClient } from '@/components/hotel/HotelDetailsClient';
import { createClient } from '@/lib/db/server';
import type { Metadata } from 'next';

/** Name, text and photo of the preview that WhatsApp, Facebook etc. show for a shared link */
export async function generateMetadata({
  params
}: {
  params: Promise<{ locale: string; slug: string }>
}): Promise<Metadata> {
  const { locale, slug } = await params;
  const db = await createClient();
  const { data: hotel } = await db
    .from('hotels')
    .select('name, city, state, description, hotel_images(image_url, is_primary, display_order)')
    .eq('slug', slug)
    .eq('status', 'active')
    .maybeSingle();
  if (!hotel) return {};

  const place = [hotel.city, hotel.state].filter(Boolean).join(', ');
  const title = hotel.city ? `${hotel.name}, ${hotel.city}` : hotel.name;
  const about = (hotel.description ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const description =
    about.length > 160 ? `${about.slice(0, 157).trimEnd()}…` : about || `Book ${hotel.name}${place ? ` in ${place}` : ''} on Triplovia.`;
  const photos = [...(hotel.hotel_images ?? [])].sort(
    (a: any, b: any) => Number(b.is_primary) - Number(a.is_primary) || a.display_order - b.display_order
  );
  // Through the image optimizer: chat apps skip previews with very large photos
  const photo = photos[0]?.image_url;
  const image = photo
    ? { url: `/_next/image?url=${encodeURIComponent(photo)}&w=1200&q=75`, alt: hotel.name }
    : undefined;

  return {
    title,
    description,
    openGraph: {
      type: 'website',
      siteName: 'Triplovia',
      title,
      description,
      url: `/${locale}/hotels/${slug}`,
      ...(image && { images: [image] }),
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title,
      description,
      ...(image && { images: [image.url] }),
    },
  };
}

export default async function HotelDetailsPage({
  params
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params;

  return (
    <div className="min-h-screen flex flex-col bg-white">
      <Navbar transparent={false} white />
      <main className="grow">
        <HotelDetailsClient slug={slug} />
      </main>
    </div>
  );
}
