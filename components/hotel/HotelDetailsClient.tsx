'use client';

/**
 * HotelDetailsClient — client component that renders the full hotel detail page.
 *
 * Data: uses useHotelBySlug (TanStack Query) to fetch hotel with all relations.
 *
 * Scroll spy: a passive scroll event listener updates activeTab as the user scrolls
 * through the overview / rooms / policies / reviews sections. The tab highlight
 * follows the section currently in the viewport (detected by getBoundingClientRect).
 *
 * scrollToSection: smooth-scrolls to a section and accounts for the sticky navbar
 * height (80px) plus the tabs bar height so sections aren't hidden under them.
 *
 * Booking, MakeMyTrip-style: the guests and rooms come from the search box (or StayGuestsPicker
 * beside the dates), each room type shows the rooms that party needs and their price with extra
 * beds (RoomComparison, lib/utils/occupancy.ts), and Select goes straight to the review page.
 * Anyone can book: without a session the review page takes a name and mobile number.
 */
import { CancellationPolicyMatrix } from './CancellationPolicyMatrix'
import { isHotelCancellationPolicy } from '@/lib/config/hotel-cancellation-policy'
import { useHotelBySlug } from '@/lib/hooks/use-hotels';
import Image from 'next/image';
import { ImageGallery } from './ImageGallery';
import { hotelPanoramaViews } from '@/lib/utils/panorama';
import { RoomComparison } from './RoomComparison';
import { Card, CardContent } from '@/components/ui/card';
import { HotelPageSkeleton } from '@/components/layout/PageSkeletons';
import { useRouter } from '@/i18n/routing';
import { useSearchStore } from '@/lib/stores/use-search-store';
import { differenceInCalendarDays, format } from 'date-fns';
import { useEffect, useState, useRef, useCallback, useTransition } from 'react';
import {
  MapPin,
  Star,
  Shield,
  CheckCircle2,
  Clock,
  User,
  MessageSquare,
} from '@/components/icons';
import { getAmenityIcon } from '@/lib/utils/amenityIcons';
import { FREE_CANCELLATION_HOURS } from '@/lib/config/cancellation-policy';
import { Button } from '@/components/ui/button';
import { RoomAvailabilityCard } from './RoomAvailabilityCard';
import { ShareHotelButton } from './ShareHotelButton';
import { SimilarStays } from './SimilarStays';
import { NearbyPlaces } from './NearbyPlaces';
import { HotelAmenitiesList } from './HotelAmenitiesList';
import { ReadMoreText } from './ReadMoreText';
import { nearestPlaces } from '@/lib/utils/nearby-places';
import { hotelMapEmbedUrl } from '@/lib/utils/maps';
import { Footer } from '@/components/Footer';
import { cn, formatCurrency } from '@/lib/utils';
import {
  applyCartStay,
  leaveEmptyCart,
  upcomingCartDates,
  useCartHydration,
  useCartStore,
  type CartStateData,
} from '@/lib/stores/use-cart-store';
import { BookingCartBar } from './BookingCartBar';
import {
  childAgesParam,
  partyStayPrice,
  roomsForParty,
  roomsToAdd,
  selectionError,
  splitGuests,
  unplacedGuests,
  type Party,
} from '@/lib/utils/occupancy';

interface HotelDetailsClientProps {
  slug: string;
}

/** image_urls may come back as a real array or a JSON-stringified array depending on column type. */
function parseReviewImageUrls(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string' && v.length > 0);
  if (typeof value === 'string' && value.length > 0) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string' && v.length > 0) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** The room types picked (each × its rooms), with the stay picked on the hotel page, as the booking cart keeps it */
function stayCart(
  hotel: { id: string; slug: string; name: string; gst_rate?: number | null },
  lines: Array<{ room: { id: string; name: string; base_price: number; current_price?: number }; qty: number }>,
  stay: { checkIn: Date | null | undefined; checkOut: Date | null | undefined; adults: number; children: number; childAges: Array<number | null>; pets: boolean; rooms: number }
): CartStateData {
  return {
    hotel: { id: hotel.id, slug: hotel.slug, name: hotel.name, gstRate: hotel.gst_rate },
    rooms: lines.map(({ room, qty }) => ({ id: room.id, name: room.name, qty, price: room.current_price ?? room.base_price })),
    checkIn: stay.checkIn ? format(stay.checkIn, 'yyyy-MM-dd') : undefined,
    checkOut: stay.checkOut ? format(stay.checkOut, 'yyyy-MM-dd') : undefined,
    adults: stay.adults,
    children: stay.children,
    childAges: stay.childAges,
    pets: stay.pets,
    searchedRooms: stay.rooms,
  };
}

export function HotelDetailsClient({ slug }: HotelDetailsClientProps) {
  const router = useRouter();
  const searchCheckIn = useSearchStore((s) => s.checkIn);
  const searchCheckOut = useSearchStore((s) => s.checkOut);
  const { data: hotel, isLoading, error } = useHotelBySlug(
    slug,
    searchCheckIn ? format(searchCheckIn, 'yyyy-MM-dd') : undefined,
    searchCheckOut ? format(searchCheckOut, 'yyyy-MM-dd') : undefined
  );
  const searchAdults = useSearchStore((s) => s.adults);
  const searchChildren = useSearchStore((s) => s.children);
  const searchPets = useSearchStore((s) => s.pets);
  const searchRooms = useSearchStore((s) => s.rooms);
  const searchChildAges = useSearchStore((s) => s.childAges);
  const party: Party = { adults: searchAdults, children: searchChildren, rooms: searchRooms, childAges: searchChildAges };
  const [activeTab, setActiveTab] = useState('overview');
  const tabsRef = useRef<HTMLDivElement>(null);

  // Scroll spy: update active tab based on scroll position
  useEffect(() => {
    const sectionIds = ['overview', 'rooms', 'policies', 'reviews'];
    const handleScroll = () => {
      const tabsHeight = tabsRef.current?.offsetHeight || 60;
      const offset = 80 + tabsHeight; // navbar + tabs height
      for (let i = sectionIds.length - 1; i >= 0; i--) {
        const el = document.getElementById(sectionIds[i]);
        if (el && el.getBoundingClientRect().top <= offset + 10) {
          setActiveTab(sectionIds[i]);
          break;
        }
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // The stay picked last (lib/stores/use-cart-store.ts, kept by the review page) comes back with
  // its dates and guests when the search box has no dates (e.g. after a reload)
  useEffect(() => {
    const kept = useCartStore.getState();
    if (kept.hotel?.slug === slug && upcomingCartDates(kept) && !useSearchStore.getState().checkIn) applyCartStay();
  }, [slug]);

  // "Add to checkout": the room types added here sit in the booking cart (several can be mixed, e.g.
  // a couple room + a family room for 5) and BookingCartBar at the bottom offers "Proceed to checkout"
  const cartHydrated = useCartHydration();
  // Pending until the review page is on screen: "Proceed to checkout" shows a spinner meanwhile
  const [checkingOut, startCheckout] = useTransition();
  const cartHotelId = useCartStore((s) => s.hotel?.id);
  const cartRooms = useCartStore((s) => s.rooms);

  // The added rooms follow the dates, guests and rooms picked afterwards, so the cart bar on other
  // pages and its checkout link carry the stay as it is now. One room type takes the rooms the new
  // group needs; a mix keeps its rooms (the cart bar says when a guest has no place or rooms are missing)
  useEffect(() => {
    const cart = useCartStore.getState();
    if (!hotel || cart.hotel?.id !== hotel.id || cart.rooms.length === 0) return;
    const stay = { adults: searchAdults, children: searchChildren, rooms: searchRooms, childAges: searchChildAges };
    const lines = cart.rooms.flatMap((line) => {
      const room = (hotel.room_types ?? []).find((r: any) => r.id === line.id);
      return room ? [{ room, qty: line.qty }] : [];
    });
    if (lines.length === 0) return;
    const groupChanged =
      cart.adults !== searchAdults ||
      cart.children !== searchChildren ||
      (cart.searchedRooms != null && cart.searchedRooms !== searchRooms);
    if (groupChanged && lines.length === 1) {
      const fit = roomsForParty(lines[0].room, stay);
      if (!fit.error) lines[0] = { ...lines[0], qty: fit.rooms };
    }
    cart.setCart(stayCart(hotel, lines, { ...stay, checkIn: searchCheckIn, checkOut: searchCheckOut, pets: searchPets }));
  }, [hotel, searchCheckIn, searchCheckOut, searchAdults, searchChildren, searchRooms, searchChildAges, searchPets]);

  // Phones: the bottom "Select rooms" bar hides while the rooms list is on screen
  const [roomsInView, setRoomsInView] = useState(false);
  const hotelLoaded = !!hotel;
  useEffect(() => {
    const el = document.getElementById('rooms');
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setRoomsInView(entry.isIntersecting), {
      rootMargin: '-120px 0px -80px 0px',
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [hotelLoaded]);

  const scrollToSection = useCallback((sectionId: string) => {
    setActiveTab(sectionId);
    const el = document.getElementById(sectionId);
    if (el) {
      const tabsHeight = tabsRef.current?.offsetHeight || 60;
      const offset = 80 + tabsHeight; // navbar + tabs
      const y = el.getBoundingClientRect().top + window.scrollY - offset;
      window.scrollTo({ top: y, behavior: 'smooth' });
    }
  }, []);

  // "Back to hotel" (review page) and the floating cart land on the rooms list (#rooms), once per
  // visit. Read late: Next.js writes the new URL after this page's effects have run.
  const roomsHashHandled = useRef(false);
  useEffect(() => {
    if (!hotelLoaded || roomsHashHandled.current) return;
    const timer = setTimeout(() => {
      roomsHashHandled.current = true;
      if (window.location.hash === '#rooms') scrollToSection('rooms');
    }, 150);
    return () => clearTimeout(timer);
  }, [hotelLoaded, scrollToSection]);

  // The same outline as the route's loading.tsx, so nothing jumps between the two
  if (isLoading) return <HotelPageSkeleton />;

  if (error || !hotel) {
    return (
      <div className="page-container py-20 pt-32">
        <div className="text-center">
          <h1
            className="text-3xl font-bold text-foreground mb-4"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            Hotel Not Found
          </h1>
          <p className="text-muted-foreground mb-8">
            The hotel you're looking for doesn't exist or has been removed.
          </p>
          <a
            href="/"
            className="text-primary hover:underline font-semibold"
          >
            Return to home
          </a>
        </div>
      </div>
    );
  }

  // Cheapest stay for this party (the rooms each type needs, extra beds, the dates' pricing), all-inclusive
  // Nights of the picked stay (0 without dates): prices show the whole stay's total, not a night's
  const stayNights =
    searchCheckIn && searchCheckOut ? Math.max(0, differenceInCalendarDays(searchCheckOut, searchCheckIn)) : 0;
  const partyPrices = (hotel.room_types ?? []).flatMap((room: any) => {
    const fit = roomsForParty(room, party);
    return fit.error || room.status !== 'available' ? [] : [partyStayPrice(room, fit.rooms, party, stayNights)];
  });
  const startingPrice = partyPrices.length ? Math.min(...partyPrices) : undefined;
  // Every 360° photo of the hotel (its own, then each room's), played inside the photo viewer
  const panoramaViews = hotelPanoramaViews(hotel.hotel_panoramas, hotel.room_types);
  const amenityNames: string[] = (hotel.hotel_amenities ?? []).map((item: any) => item.amenity?.name).filter(Boolean);
  const highlights = amenityNames.slice(0, 4);
  const propertyType = hotel.property_type
    ? hotel.property_type.charAt(0).toUpperCase() + hotel.property_type.slice(1)
    : null;
  const reviewCount = hotel.review_count ?? 0;
  // Street map, zoomed out a little, even when the saved embed link is a satellite close-up
  const mapUrl = hotelMapEmbedUrl(hotel as any);
  const avgRating = hotel.avg_rating ? Number(hotel.avg_rating) : 0;
  const guestCount = searchAdults + searchChildren;
  const stayLabel =
    searchCheckIn && searchCheckOut
      ? `${format(searchCheckIn, 'EEE d MMM')} – ${format(searchCheckOut, 'EEE d MMM')} · ${guestCount} ${guestCount === 1 ? 'guest' : 'guests'}`
      : undefined;
  const staySummary =
    searchCheckIn && searchCheckOut
      ? `${format(searchCheckIn, 'd MMM')} – ${format(searchCheckOut, 'd MMM')} · ${searchAdults + searchChildren} guests`
      : 'Add dates for exact prices';

  // Checkout: the room types picked, straight to the review page (no sign-in needed).
  // Children's ages price the stay and the review page doesn't ask them: a missing one opens the
  // guests picker (StayGuestsPicker, at the top) first.
  const goToCheckout = (lines: Array<{ room: { id: string }; qty: number }>) => {
    if (searchChildren > 0 && searchChildAges.some((age) => age == null)) {
      document.getElementById('stay-guests')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      useSearchStore.getState().setIsGuestOpen(true);
      return;
    }
    const params = new URLSearchParams();
    if (lines.length === 1 && lines[0].qty === 1) params.set('roomId', lines[0].room.id);
    else params.set('rooms', lines.map(({ room, qty }) => `${room.id}:${qty}`).join(','));
    if (searchCheckIn) params.set('checkIn', format(searchCheckIn, 'yyyy-MM-dd'));
    if (searchCheckOut) params.set('checkOut', format(searchCheckOut, 'yyyy-MM-dd'));
    params.set('adults', String(searchAdults));
    if (searchChildren) params.set('children', String(searchChildren));
    const ages = searchChildren ? childAgesParam(searchChildAges) : undefined;
    if (ages) params.set('ages', ages);
    if (searchPets) params.set('pets', '1');
    router.push(`/hotels/${slug}/book?${params.toString()}`);
  };

  // The room types in the cart for this hotel that can still be booked, each within the rooms left
  const roomTypes: any[] = hotel.room_types ?? [];
  const cartLines =
    cartHydrated && cartHotelId === hotel.id
      ? cartRooms.flatMap((line) => {
          const room = roomTypes.find((r) => r.id === line.id);
          if (!room || room.status !== 'available') return [];
          const qty = Math.min(line.qty, Math.max(0, room.num_available_rooms ?? line.qty));
          return qty > 0 ? [{ room, qty }] : [];
        })
      : [];
  const cartQty = new Map(cartLines.map(({ room, qty }) => [room.id as string, qty]));
  // Who sleeps where (couple room 2, family room 3…), what's still missing, and the stay's price:
  // each room type with its own guests and, in order, their children's ages
  let agesUsed = 0;
  const cartGuests = splitGuests(cartLines, searchAdults, searchChildren).map((guests) => {
    const childAges = searchChildAges.slice(agesUsed, agesUsed + guests.children);
    agesUsed += guests.children;
    return { ...guests, childAges };
  });
  const cartGuestsByRoom = new Map(cartLines.map(({ room }, i) => [room.id as string, cartGuests[i]]));
  const cartProblem = cartLines.length > 0 ? selectionError(cartLines, party) : null;
  const unplaced = unplacedGuests(cartLines, party);
  const cartTotal = cartLines.reduce(
    (sum, { room, qty }, i) => sum + partyStayPrice(room, qty, cartGuests[i], stayNights),
    0
  );

  const saveCart = (lines: Array<{ room: any; qty: number }>) => {
    if (lines.length === 0) {
      leaveEmptyCart(hotel.id, true);
      return;
    }
    useCartStore.getState().setCart(
      stayCart(hotel, lines, {
        checkIn: searchCheckIn,
        checkOut: searchCheckOut,
        adults: searchAdults,
        children: searchChildren,
        childAges: searchChildAges,
        pets: searchPets,
        rooms: searchRooms,
      })
    );
  };

  // Add: into an empty cart, the rooms this group needs of that type (or as many as are left, to mix
  // with another type); beside other rooms, the rooms the guests still without a place need, and
  // at least the rooms still missing from the number searched for (one more when nothing is
  // missing). Adding a type already in the cart adds those rooms of it.
  const addRoom = (roomId: string) => {
    const room = roomTypes.find((r) => r.id === roomId);
    if (!room) return;
    const left = Math.max(0, (room.num_available_rooms ?? 99) - (cartQty.get(roomId) ?? 0));
    let qty: number;
    if (cartLines.length === 0) {
      const fit = roomsForParty(room, party);
      if (fit.reason === 'sold_out' || fit.reason === 'adults') return;
      qty = fit.error ? left : fit.rooms;
    } else {
      const inCart = cartLines.reduce((sum, line) => sum + line.qty, 0);
      const missing = Math.min(searchRooms, searchAdults) - inCart;
      qty = roomsToAdd(room, unplaced, Math.min(left, searchAdults - inCart), missing);
    }
    if (qty <= 0) return;
    const lines = cartLines.some((line) => line.room.id === roomId)
      ? cartLines.map((line) => (line.room.id === roomId ? { ...line, qty: line.qty + qty } : line))
      : [...cartLines, { room, qty }];
    saveCart(lines);
  };

  // − / + on a room type in the cart (0 takes it out)
  const changeRoomQty = (roomId: string, qty: number) => {
    saveCart(
      cartLines.flatMap((line) => (line.room.id === roomId ? (qty > 0 ? [{ ...line, qty }] : []) : [line]))
    );
  };

  return (
    // White page; cards get the faintest cream tint, 30% of the ivory background on white (by request)
    <div className="bg-white pt-16 sm:pt-[72px] [--card:color-mix(in_srgb,var(--background)_30%,white)]">
      <div className="page-container py-6 space-y-4">
        {/* Compact Breadcrumb, with Share at the right */}
        <div className="flex items-center justify-between gap-4">
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
            <a href="/" className="hover:text-primary">Home</a>
            <span className="text-border">/</span>
            <a href="/hotels" className="hover:text-primary">Hotels</a>
            <span className="text-border">/</span>
            <span className="truncate text-foreground">{hotel.city}</span>
          </nav>
          <ShareHotelButton name={hotel.name} city={hotel.city} />
        </div>

        {/* Compact Header */}
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 sm:gap-6">
          <div className="flex-1 min-w-0">
            {/* Stars and stay type as plain text (no pills), like the search results cards */}
            {(hotel.star_rating || propertyType) && (
              <div className="mb-1.5 flex items-center gap-2 text-sm">
                {!!hotel.star_rating && (
                  <span className="inline-flex items-center gap-0.5" aria-hidden>
                    {Array.from({ length: hotel.star_rating }, (_, i) => (
                      <Star key={i} className="h-4 w-4 fill-gold text-gold" />
                    ))}
                  </span>
                )}
                <span className="font-bold text-foreground">
                  {hotel.star_rating ? `${hotel.star_rating} Star ${propertyType || 'Property'}` : propertyType}
                </span>
              </div>
            )}
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground leading-tight">
              {hotel.name}
            </h1>
            <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">
              <MapPin className="h-4 w-4 shrink-0 text-primary" />
              <span className="truncate">
                {[hotel.address_line_1, hotel.city, hotel.state].filter(Boolean).join(', ')}
              </span>
            </p>
            {/* Highlights: this property's own amenities, icon + name in a row (no chips) */}
            {highlights.length > 0 && (
              <ul className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-foreground/80">
                {highlights.map((name) => {
                  const Icon = getAmenityIcon(name);
                  return (
                    <li key={name} className="inline-flex items-center gap-2">
                      <Icon className="h-5 w-5 shrink-0 text-primary" />
                      {name}
                    </li>
                  );
                })}
                {amenityNames.length > highlights.length && (
                  <li>
                    <button
                      type="button"
                      onClick={() => scrollToSection('overview')}
                      className="font-semibold text-primary hover:underline"
                    >
                      +{amenityNames.length - highlights.length} more
                    </button>
                  </li>
                )}
              </ul>
            )}
          </div>

          {/* Guest rating (or "New" until the first review) */}
          {avgRating > 0 ? (
            <button
              type="button"
              onClick={() => scrollToSection('reviews')}
              className="group flex shrink-0 items-center gap-3 self-start text-left"
            >
              <span className="rounded-lg rounded-bl-none bg-primary px-2.5 py-1.5 font-heading text-lg font-bold text-white">
                {avgRating.toFixed(1)}
              </span>
              <span className="leading-tight">
                <span className="block text-sm font-bold text-foreground group-hover:text-primary">
                  {avgRating >= 4.5 ? 'Excellent' : avgRating >= 4 ? 'Very good' : avgRating >= 3.5 ? 'Good' : 'Rated'}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {reviewCount} {reviewCount === 1 ? 'review' : 'reviews'}
                </span>
              </span>
            </button>
          ) : (
            <span className="shrink-0 self-start text-sm font-bold text-primary">New on Triplovia</span>
          )}
        </div>
      </div>

      {/* Hero: photos left, room availability right (stacked below lg) */}
      <div className="page-container">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-stretch">
          {(hotel.hotel_images?.length > 0 || panoramaViews.length > 0) && (
            <ImageGallery
              images={hotel.hotel_images ?? []}
              hotelName={hotel.name}
              panoramas={panoramaViews}
              className="lg:h-full lg:min-h-[400px]"
            />
          )}
          {hotel.room_types && hotel.room_types.length > 0 && (
            <RoomAvailabilityCard
              className="lg:col-start-2"
              rooms={hotel.room_types}
              party={party}
              nights={stayNights}
              slug={slug}
              stayLabel={stayLabel}
              onSelectRoom={(roomId) => scrollToSection(`room-${roomId}`)}
              onViewAll={() => scrollToSection('rooms')}
            />
          )}
        </div>
      </div>

      {/* Sticky Tab Navigation */}
      <div ref={tabsRef} className="sticky top-16 sm:top-[72px] z-30 mt-6 bg-white/95 backdrop-blur-md border-b border-border">
        <div className="page-container">
          <nav className="flex gap-0 overflow-x-auto scrollbar-hide">
            {[
              { id: 'overview', label: 'Overview' },
              { id: 'rooms', label: `Rooms${hotel.room_types?.length ? ` (${hotel.room_types.length})` : ''}` },
              { id: 'policies', label: 'Property Rules' },
              { id: 'reviews', label: `Reviews${reviewCount ? ` (${reviewCount})` : ''}` },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => scrollToSection(tab.id)}
                className={`px-4 py-3 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
                  activeTab === tab.id
                    ? 'border-primary text-primary'
                    : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>
      </div>

      {/* Main Content */}
      <div className="page-container py-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Left Column - Details */}
          <div className="lg:col-span-2 min-w-0 space-y-6">
            {/* Overview Section */}
            <div id="overview">
              {/* Description */}
              {hotel.description && (
                <Card>
                  <CardContent className="px-5 sm:px-6">
                    <h2
                      className="text-lg font-bold text-foreground mb-3"
                    >
                      About This Property
                    </h2>
                    <ReadMoreText text={hotel.description} className="text-foreground/75 text-sm leading-relaxed" />
                  </CardContent>
                </Card>
              )}

              {/* Amenities */}
              {hotel.hotel_amenities && hotel.hotel_amenities.length > 0 && (
                <Card className="mt-6">
                  <CardContent className="px-5 sm:px-6">
                    <h2 className="text-lg font-bold text-foreground mb-3">
                      All Amenities
                    </h2>
                    <HotelAmenitiesList amenities={hotel.hotel_amenities} />
                  </CardContent>
                </Card>
              )}

              {/* Nearby places & connectivity, nearest first (set in the admin hotel form) */}
              {nearestPlaces(hotel.nearby_places).length > 0 && (
                <Card className="mt-6">
                  <CardContent className="px-5 sm:px-6">
                    <h2 className="text-lg font-bold text-foreground mb-3">Nearby &amp; Connectivity</h2>
                    <NearbyPlaces places={hotel.nearby_places} />
                  </CardContent>
                </Card>
              )}
            </div>

            {/* Rooms Section */}
            <div id="rooms">
              {hotel.room_types && hotel.room_types.length > 0 && (
                <RoomComparison
                  rooms={hotel.room_types}
                  party={party}
                  nights={stayNights}
                  cart={cartQty}
                  cartGuests={cartGuestsByRoom}
                  unplaced={unplaced}
                  onAddRoom={addRoom}
                  onChangeQty={changeRoomQty}
                />
              )}
            </div>

            {/* Policies Section */}
            <div id="policies">
              {(hotel.check_in_from_time || hotel.check_out_time || hotel.cancellation_policy_text) && (
                <Card>
                  <CardContent className="px-5 sm:px-6">
                    <h2
                      className="text-xl font-bold text-foreground mb-3"
                      style={{ fontFamily: "var(--font-heading)" }}
                    >
                      Property Rules
                    </h2>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {hotel.check_in_from_time && (
                        <div className="flex items-start gap-3 rounded-xl bg-mint/50 p-3.5">
                          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                          <div>
                            <h3 className="text-sm font-semibold text-foreground">Check-in</h3>
                            <p className="mt-1 text-sm text-muted-foreground">From {hotel.check_in_from_time.slice(0, 5)}</p>
                          </div>
                        </div>
                      )}
                      {hotel.check_out_time && (
                        <div className="flex items-start gap-3 rounded-xl bg-mint/50 p-3.5">
                          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                          <div>
                            <h3 className="text-sm font-semibold text-foreground">Check-out</h3>
                            <p className="mt-1 text-sm text-muted-foreground">Until {hotel.check_out_time.slice(0, 5)}</p>
                          </div>
                        </div>
                      )}
                      {(hotel.cancellation_policy || hotel.cancellation_policy_text) && (
                        <div className="flex items-start gap-3 rounded-xl bg-mint/50 p-4 sm:col-span-2 sm:p-5">
                          <Shield className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                          <div className="min-w-0 flex-1">
                            <h3 className="mb-3 text-sm font-semibold leading-5 text-foreground">Cancellation</h3>
                            {isHotelCancellationPolicy(hotel.cancellation_policy) ? <CancellationPolicyMatrix policy={hotel.cancellation_policy} /> : <p className="text-sm leading-relaxed text-muted-foreground">{hotel.cancellation_policy_text}</p>}
                          </div>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>

            {/* User Reviews Section */}
            <div id="reviews">
              <Card>
                <CardContent className="px-5 sm:px-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-lg font-bold text-foreground">User Reviews</h2>
                    {hotel.avg_rating != null && hotel.review_count != null && hotel.review_count > 0 && (
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1 bg-primary text-primary-foreground px-2.5 py-1 rounded-md">
                          <Star className="w-3.5 h-3.5 fill-white" />
                          <span className="text-sm font-bold">{hotel.avg_rating}</span>
                        </div>
                        <span className="text-sm text-muted-foreground">
                          {hotel.review_count} {hotel.review_count === 1 ? 'review' : 'reviews'}
                        </span>
                      </div>
                    )}
                  </div>

                  {(hotel as any).reviews && (hotel as any).reviews.length > 0 ? (
                    <div className="space-y-4">
                      {(hotel as any).reviews
                        .filter((r: any) => r.status === 'approved')
                        .map((review: any) => (
                        <div key={review.id} className="border-b border-border/60 pb-4 last:border-0 last:pb-0">
                          <div className="flex items-start justify-between mb-2">
                            <div className="flex items-center gap-2">
                              <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
                                <User className="w-4 h-4 text-primary" />
                              </div>
                              <div>
                                <p className="text-sm font-medium text-foreground">
                                  {review.reviewer_name || 'Guest'}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {format(new Date(review.created_at), 'MMM d, yyyy')}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 bg-gold/10 text-gold px-2 py-0.5 rounded-full text-xs font-semibold">
                              <Star className="w-3 h-3 fill-gold text-gold" />
                              {(review.overall_rating / 2).toFixed(1)}
                            </div>
                          </div>
                          {review.title && (
                            <p className="text-sm font-semibold text-foreground mb-1">
                              {review.title}
                            </p>
                          )}
                          {review.comment && (
                            <p className="text-sm text-foreground/75 leading-relaxed">
                              {review.comment}
                            </p>
                          )}
                          {(() => {
                            const photos = parseReviewImageUrls(review.image_urls)
                            if (photos.length === 0) return null
                            return (
                              <div className="flex gap-2 mt-3 flex-wrap">
                                {photos.map((url, idx) => (
                                  <a
                                    key={idx}
                                    href={url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="relative w-16 h-16 rounded-md overflow-hidden border border-border shrink-0"
                                  >
                                    <Image
                                      src={url}
                                      alt={`Review photo ${idx + 1}`}
                                      fill
                                      className="object-cover"
                                      sizes="64px"
                                    />
                                  </a>
                                ))}
                              </div>
                            )
                          })()}
                          {/* Review Response */}
                          {review.review_response && review.review_response.length > 0 && (
                            <div className="mt-3 ml-6 bg-muted/40 rounded-xl p-3">
                              <div className="flex items-center gap-1.5 mb-1">
                                <MessageSquare className="w-3 h-3 text-primary" />
                                <span className="text-xs font-medium text-foreground">Hotel Response</span>
                              </div>
                              <p className="text-xs text-muted-foreground leading-relaxed">
                                {review.review_response[0].response_text}
                              </p>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-8">
                      <MessageSquare className="w-10 h-10 text-muted-foreground/25 mx-auto mb-3" />
                      <p className="text-sm text-muted-foreground">No reviews yet</p>
                      <p className="text-xs text-muted-foreground/60 mt-1">Be the first to review this property</p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>

          {/* Right Column - Sidebar */}
          <div className="lg:col-span-1 min-w-0">
            <div className="sticky top-36 space-y-4">
              {/* Contact Information — commented out for future use */}
              {/*
              <Card>
                <CardContent className="px-5 sm:px-6 space-y-3">
                  <h3 className="font-bold text-foreground text-base">Contact</h3>
                  <Separator />
                  {hotel.phone && (
                    <div className="flex items-start gap-2.5">
                      <Phone className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-muted-foreground text-xs mb-1">Phone</p>
                        <a
                          href={`tel:${hotel.phone}`}
                          className="text-primary hover:underline font-medium text-sm"
                        >
                          {hotel.phone}
                        </a>
                      </div>
                    </div>
                  )}
                  {hotel.email && (
                    <div className="flex items-start gap-2.5">
                      <Mail className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-muted-foreground text-xs mb-1">Email</p>
                        <a
                          href={`mailto:${hotel.email}`}
                          className="text-primary hover:underline font-medium break-all text-sm"
                        >
                          {hotel.email}
                        </a>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
              */}

              {/* Location Card: the map runs edge to edge across the card, flush with its bottom (by request) */}
              {mapUrl && (
                <Card className="gap-0 overflow-hidden pb-0">
                  <CardContent className="px-5 pb-3 sm:px-6">
                    <h3 className="font-bold text-foreground text-sm mb-1.5">Location</h3>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {hotel.address_line_1}
                      {hotel.address_line_2 && `, ${hotel.address_line_2}`}
                      <br />
                      {hotel.city}, {hotel.state} {hotel.postal_code}
                    </p>
                  </CardContent>
                  <iframe
                    title="Hotel location"
                    width="100%"
                    height="220"
                    className="block border-0 border-t border-border"
                    loading="lazy"
                    src={mapUrl}
                  />
                </Card>
              )}

              {/* Why Book With Us */}
              <Card className="bg-mint border-transparent shadow-none">
                <CardContent className="px-5 sm:px-6">
                  <h3 className="font-bold text-foreground text-base mb-3">Why book with Triplovia</h3>
                  <ul className="space-y-2.5 text-sm text-foreground/80">
                    {[
                      'Instant booking confirmation',
                      'Secure payment via Razorpay',
                      isHotelCancellationPolicy(hotel.cancellation_policy) ? `Cancellation policy: ${hotel.cancellation_policy}. See the refund matrix above.` : `Cancel up to ${FREE_CANCELLATION_HOURS} hours before check-in for a refund (minus the gateway fee)`,
                      'Local support in Honnavar',
                    ].map((point) => (
                      <li key={point} className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </div>

      <SimilarStays hotelId={hotel.id} city={hotel.city} />

      {/* The bottom padding keeps the footer clear of the phones' Select rooms bar */}
      <Footer className={cartLines.length > 0 ? 'pb-20' : 'pb-20 lg:pb-0'} />

      {/* Rooms added to checkout: their total and "Proceed to checkout", on every screen size; until
          every guest has a place it says what's missing and checkout waits */}
      {cartLines.length > 0 && (
        <BookingCartBar
          rooms={cartLines.map(({ room }) => room)}
          cart={cartQty}
          staySummary={stayLabel}
          total={cartTotal}
          totalLabel={stayNights > 0 ? `for ${stayNights} ${stayNights === 1 ? 'night' : 'nights'}` : '/ night'}
          problem={cartProblem ?? undefined}
          onEdit={() => scrollToSection('rooms')}
          onClear={() => leaveEmptyCart(hotel.id, true)}
          checkingOut={checkingOut}
          onCheckout={() => (cartProblem ? scrollToSection('rooms') : startCheckout(() => goToCheckout(cartLines)))}
        />
      )}

      {/* Phones / tablets: the party's cheapest stay + Select rooms always at hand (hidden over the rooms list) */}
      <div
        className={cn(
          'fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur-md transition-transform duration-300 lg:hidden',
          roomsInView || cartLines.length > 0 ? 'translate-y-full' : 'translate-y-0'
        )}
      >
        <div className="page-container flex items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            {startingPrice ? (
              <p className="font-heading text-lg font-extrabold leading-tight text-foreground">
                {formatCurrency(startingPrice)}
                <span className="ml-1 font-sans text-xs font-medium text-muted-foreground">
                  {stayNights > 0 ? `for ${stayNights} ${stayNights === 1 ? 'night' : 'nights'}` : '/ night'}
                </span>
              </p>
            ) : null}
            <p className="truncate text-xs text-muted-foreground">{staySummary}</p>
          </div>
          <Button type="button" onClick={() => scrollToSection('rooms')} className="h-11 shrink-0 rounded-md px-6 font-bold">
            Select rooms
          </Button>
        </div>
      </div>
    </div>
  );
}
