'use client';

/**
 * Hotel page rooms list: one card per room type (photo, details, price, Select) and a
 * side-by-side comparison of up to 3 rooms picked with each card's Compare checkbox. Controls
 * here use small 6px corners (`rounded-md`), not pills, by request.
 *
 * MakeMyTrip-style booking: the party (adults, children, rooms) is picked up front, and each room
 * type shows how many of its rooms that party needs and their price with extra beds
 * (lib/utils/occupancy.ts). Room types can be mixed in one booking (a couple room + a family room
 * for 5): Add puts a type in the cart (the rooms the guests still without a place need), and − / +
 * change its rooms; the cart bar waits until every guest has a place.
 */
import { useState, type ReactNode } from 'react';
import Image from 'next/image';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  Users,
  Bed,
  X,
  ChevronDown,
  ChevronUp,
  ZoomIn,
  Minus,
  Plus,
  Rotate3d,
} from '@/components/icons';
import { cn, formatCurrency } from '@/lib/utils';
import {
  fitGuests,
  partyNightlyPrice,
  partyStayPrice,
  roomsForParty,
  roomsToAdd,
  type Party,
  type RoomGuests,
} from '@/lib/utils/occupancy';
import { RoomImageGallery } from './RoomImageGallery';
import { getAmenityIcon } from '@/lib/utils/amenityIcons';

interface RoomType {
  id: string;
  name: string;
  description?: string;
  size_sqm?: number;
  max_occupancy: number;
  max_adults: number;
  max_children: number;
  standard_occupancy?: number;
  extra_bed_price?: number;
  child_price?: number | null;
  bed_configuration?: string;
  base_price: number;
  /** Effective per-night price for the selected stay dates (weekend/festival pricing applied), when dates are known. */
  current_price?: number;
  num_available_rooms: number;
  status: string;
  room_type_amenities?: Array<{
    id: string;
    amenity?: {
      id: string;
      name: string;
      icon?: string;
    };
  }>;
  room_amenities?: Array<{
    id: string;
    amenity?: {
      id: string;
      name: string;
      icon?: string;
    };
  }>;
  room_type_images?: Array<{
    id: string;
    image_url: string;
    alt_text?: string;
    display_order: number;
  }>;
  room_type_panoramas?: Array<{
    id: string;
    image_url: string;
    title: string | null;
    display_order: number;
  }>;
}

const MAX_COMPARE = 3;
/** Amenities named on a card; the rest are under "More details" */
const VISIBLE_AMENITIES = 3;

/** "2 adults, 1 child" (no child places of its own: children take adult places) */
function guestMix(room: RoomType): string {
  const adults = `${room.max_adults} ${room.max_adults === 1 ? 'adult' : 'adults'}`;
  return room.max_children > 0 ? `${adults}, ${room.max_children} ${room.max_children === 1 ? 'child' : 'children'}` : adults;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "2 adults · 1 child" */
export function partyLabel(party: RoomGuests) {
  return [plural(party.adults, 'adult'), party.children > 0 ? plural(party.children, 'child', 'children') : null]
    .filter(Boolean)
    .join(' · ');
}

function amenitiesOf(room: RoomType) {
  return room.room_type_amenities || room.room_amenities || [];
}

interface RoomComparisonProps {
  rooms: RoomType[];
  /** The guests and rooms picked up front (search box / StayGuestsPicker) */
  party: Party;
  /** Nights of the picked stay; 0 without dates (then a night's price shows) */
  nights?: number;
  /** Rooms of each type in the booking cart (roomId → rooms) */
  cart: Map<string, number>;
  /** The guests (and their children's ages) each room type in the cart takes */
  cartGuests: Map<string, RoomGuests & { childAges?: Array<number | null> }>;
  /** The party's guests the rooms in the cart don't take yet (everyone while it's empty) */
  unplaced: RoomGuests;
  /** Add this room type to the cart (HotelDetailsClient works out how many of its rooms) */
  onAddRoom: (roomId: string) => void;
  /** − / + on a room type in the cart; 0 takes it out */
  onChangeQty: (roomId: string, qty: number) => void;
}

/** What a card shows and offers for its room type, with the cart as it is */
interface RoomView {
  /** Rooms priced (in the cart, or that Add would add) */
  rooms: number;
  /** The guests priced in those rooms */
  guests: RoomGuests & { childAges?: Array<number | null> };
  inCart: number;
  /** Why it can't be added (Sold out / every room needs an adult) */
  blocked?: string;
  /** One short line, e.g. "Fits 3 of your 5 guests" (kept to one line so the cards stay the same height) */
  note?: string;
  /** Another room of it can go in (− / +) */
  canAddMore: boolean;
}

export function RoomComparison({ rooms, party, nights = 0, cart, cartGuests, unplaced, onAddRoom, onChangeQty }: RoomComparisonProps) {
  const [expandedRooms, setExpandedRooms] = useState<Set<string>>(new Set());
  const [selectedForCompare, setSelectedForCompare] = useState<Set<string>>(new Set());
  const [showCompareDialog, setShowCompareDialog] = useState(false);

  // Lightbox state
  const [lightbox, setLightbox] = useState<{ roomId: string; index: number } | null>(null);

  // What each room type means for this party: rooms needed (or why it can't be booked) and a night's price
  const quoteOf = (room: RoomType) => {
    const soldOut = room.status !== 'available' || room.num_available_rooms === 0;
    const fit = roomsForParty(room, party);
    const error = soldOut ? 'Sold out' : fit.error;
    return { ...fit, error, price: partyNightlyPrice(room, fit.rooms, party) };
  };
  const sortedRooms = [...rooms].sort((a, b) => {
    const qa = quoteOf(a);
    const qb = quoteOf(b);
    return Number(!!qa.error) - Number(!!qb.error) || qa.price.total - qb.price.total;
  });
  const cheapestId = sortedRooms.find((room) => !quoteOf(room).error)?.id;

  const toggleExpand = (roomId: string) => {
    const newExpanded = new Set(expandedRooms);
    if (newExpanded.has(roomId)) {
      newExpanded.delete(roomId);
    } else {
      newExpanded.add(roomId);
    }
    setExpandedRooms(newExpanded);
  };

  const toggleCompare = (roomId: string) => {
    setSelectedForCompare((prev) => {
      const next = new Set(prev);
      if (next.has(roomId)) next.delete(roomId);
      else if (next.size < MAX_COMPARE) next.add(roomId);
      return next;
    });
  };

  const selectedRooms = sortedRooms.filter((room) => selectedForCompare.has(room.id));

  const allAmenities = new Set<string>();
  selectedRooms.forEach((room) => {
    amenitiesOf(room).forEach((amenity: any) => {
      if (amenity.amenity?.name) {
        allAmenities.add(amenity.amenity.name);
      }
    });
  });

  const cartRooms = Array.from(cart.values()).reduce((sum, qty) => sum + qty, 0);
  const guestsWithoutRoom = unplaced.adults + unplaced.children;
  const partyGuests = party.adults + party.children;
  // Rooms searched for but not in the cart yet (checkout waits for them: missingRoomsError)
  const roomsMissing = Math.max(0, Math.min(party.rooms, party.adults) - cartRooms);
  /** "Room 3 of the 3 you searched" / "Rooms 2–3 of the 3 you searched" */
  const roomsOfSearch = (add: number) =>
    `${add === 1 ? `Room ${cartRooms + 1}` : `Rooms ${cartRooms + 1}–${cartRooms + add}`} of the ${party.rooms} you searched`;
  /** Children's ages for the last `count` children (the ones without a room come last) */
  const lastAges = (count: number) => (party.childAges ?? []).slice(Math.max(0, party.children - count), party.children);

  const viewOf = (room: RoomType): RoomView => {
    const left = Math.max(0, room.num_available_rooms ?? 0);
    const inCart = cart.get(room.id) ?? 0;
    const canAddMore = inCart < left && cartRooms < party.adults;
    if (inCart > 0) {
      return { rooms: inCart, guests: cartGuests.get(room.id) ?? { adults: 1, children: 0 }, inCart, canAddMore };
    }
    const quote = quoteOf(room);
    if (room.status !== 'available' || left === 0) {
      return { rooms: quote.rooms, guests: party, inCart, canAddMore, blocked: 'Sold out' };
    }
    if (cart.size === 0) {
      // The whole group in this type, or as many rooms as are left, to mix with another type
      if (quote.reason === 'adults') return { rooms: quote.rooms, guests: party, inCart, canAddMore, blocked: quote.error };
      if (!quote.error) return { rooms: quote.rooms, guests: party, inCart, canAddMore };
      const guests = fitGuests(room, left, party);
      const placed = guests.adults + guests.children;
      return {
        rooms: left,
        guests: { ...guests, childAges: (party.childAges ?? []).slice(0, guests.children) },
        inCart,
        canAddMore,
        // Everyone fits but too few rooms are left (e.g. 2 family rooms for a 3-room search): say so
        note: placed >= partyGuests ? `${left} of the ${party.rooms} rooms you searched` : `Fits ${placed} of your ${partyGuests} guests`,
      };
    }
    // Beside other rooms: for the guests still without a place, the rooms still missing from the
    // number searched for, or one more room
    if (cartRooms >= party.adults) {
      return { rooms: 1, guests: { adults: 1, children: 0 }, inCart, canAddMore, blocked: 'Every room needs an adult' };
    }
    if (guestsWithoutRoom === 0) {
      const add = Math.max(1, Math.min(roomsMissing, left));
      return {
        rooms: add,
        guests: { adults: add, children: 0 },
        inCart,
        canAddMore,
        note: roomsMissing > 0 ? roomsOfSearch(add) : 'Extra room for your group',
      };
    }
    const add = Math.max(1, roomsToAdd(room, unplaced, Math.min(left, party.adults - cartRooms), roomsMissing));
    const guests = fitGuests(room, add, unplaced);
    const placed = guests.adults + guests.children;
    return {
      rooms: add,
      guests: { ...guests, childAges: lastAges(guests.children) },
      inCart,
      canAddMore,
      note:
        placed >= guestsWithoutRoom
          ? `For the other ${guestsWithoutRoom === 1 ? 'guest' : `${guestsWithoutRoom} guests`}`
          : `Fits ${placed} of the ${guestsWithoutRoom} guests left`,
    };
  };

  /** Add (or − / + once it's in the cart), or why it can't be booked: the same on the cards and in the comparison */
  const selectControl = (room: RoomType, fullWidth = false) => {
    const view = viewOf(room);
    if (view.inCart > 0) {
      return (
        <div
          className={cn(
            'flex h-8 items-center justify-between gap-1 rounded-md border border-primary bg-card',
            fullWidth ? 'w-full' : 'min-w-36'
          )}
        >
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => onChangeQty(room.id, view.inCart - 1)}
            aria-label={view.inCart === 1 ? `Remove ${room.name}` : `One ${room.name} room less`}
            className="h-8 w-8 rounded-md text-primary hover:bg-mint"
          >
            <Minus className="h-4 w-4" />
          </Button>
          <span className="text-xs font-bold text-primary" aria-live="polite">
            {plural(view.inCart, 'room')} added
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => onChangeQty(room.id, view.inCart + 1)}
            disabled={!view.canAddMore}
            aria-label={`One more ${room.name} room`}
            className="h-8 w-8 rounded-md text-primary hover:bg-mint"
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>
      );
    }
    const label = view.blocked
      ? view.blocked === 'Sold out'
        ? 'Sold out'
        : 'Not available'
      : cart.size === 0 && !view.note
        ? 'Add to checkout'
        : view.rooms > 1
          ? `Add ${view.rooms} rooms`
          : 'Add room';
    return (
      <Button
        onClick={() => onAddRoom(room.id)}
        disabled={!!view.blocked}
        size="sm"
        className={cn('gap-2 rounded-md px-5', fullWidth && 'w-full')}
      >
        {label}
        {!view.blocked && <Plus className="w-4 h-4" />}
      </Button>
    );
  };

  /** The stay (a night without dates) in the rooms priced, for the guests in them, incl. taxes & fees and extra beds */
  const priceBlock = (room: RoomType, large = true) => {
    const view = viewOf(room);
    const price = partyNightlyPrice(room, view.rooms, view.guests);
    const stay = nights > 0;
    // Like the stay card's price: rooms · nights, the price, then the small print (right-aligned
    // in the card's price column; the comparison table has no container, so it stays left)
    return (
      <div className="min-w-0 space-y-0.5 @2xl:text-right">
        <p className="text-[11px] font-semibold text-primary">
          {plural(view.rooms, 'room')} · {stay ? plural(nights, 'night') : 'per night'}
        </p>
        <p className={cn('font-heading font-extrabold leading-tight text-foreground', large ? 'text-2xl' : 'text-xl')}>
          {formatCurrency(partyStayPrice(room, view.rooms, view.guests, nights))}
        </p>
        <p className="text-[11px] text-muted-foreground">
          {partyLabel(view.guests)} · incl. taxes &amp; fees
        </p>
        {price.extraBeds > 0 && (
          <p className="text-[11px] text-muted-foreground">
            Incl. {formatCurrency(stay ? price.extraBeds * nights : price.extraBeds)} for{' '}
            {plural(price.extraGuests, 'extra guest')}
          </p>
        )}
        {view.note && <p className="text-[11px] font-medium text-primary">{view.note}</p>}
        {view.blocked && view.blocked !== 'Sold out' && (
          <p className="text-xs font-medium text-destructive">{view.blocked}</p>
        )}
      </div>
    );
  };

  // Comparison rows; a row every picked room leaves empty is left out
  const compareRows: { label: string; render: (room: RoomType) => ReactNode }[] = [
    {
      label: nights > 0 ? `Price for ${plural(nights, 'night')}` : 'Price per night',
      render: (room) => priceBlock(room, false),
    },
    {
      label: 'Guests',
      render: (room) => (
        <>
          Up to {room.max_occupancy}
          <span className="block text-xs text-muted-foreground">{guestMix(room)}</span>
        </>
      ),
    },
    ...(selectedRooms.some((room) => room.bed_configuration)
      ? [{ label: 'Beds', render: (room: RoomType) => room.bed_configuration || '—' }]
      : []),
    ...(selectedRooms.some((room) => room.size_sqm)
      ? [{ label: 'Room size', render: (room: RoomType) => (room.size_sqm ? `${room.size_sqm} m²` : '—') }]
      : []),
    {
      label: 'Availability',
      render: (room) =>
        room.num_available_rooms === 0 ? (
          <span className="font-medium text-destructive">Sold out</span>
        ) : (
          <span className={cn('font-medium', room.num_available_rooms <= 3 ? 'text-destructive' : 'text-primary')}>
            {room.num_available_rooms} {room.num_available_rooms === 1 ? 'room' : 'rooms'} left
          </span>
        ),
    },
    ...(selectedRooms.some((room) => room.description)
      ? [
          {
            label: 'About the room',
            render: (room: RoomType) => (
              <span className="text-muted-foreground">{room.description || '—'}</span>
            ),
          },
        ]
      : []),
    ...(allAmenities.size > 0
      ? [
          {
            label: 'Amenities',
            render: (room: RoomType) => (
              <ul className="space-y-1.5">
                {Array.from(allAmenities).map((amenityName) => {
                  const hasAmenity = amenitiesOf(room).some((a: any) => a.amenity?.name === amenityName);
                  const Icon = getAmenityIcon(amenityName);
                  return (
                    <li key={amenityName} className="flex items-start gap-2 text-xs">
                      {hasAmenity ? (
                        <Icon className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                      ) : (
                        <X className="w-3.5 h-3.5 text-muted-foreground/50 shrink-0 mt-0.5" />
                      )}
                      <span className={hasAmenity ? 'text-foreground' : 'text-muted-foreground line-through'}>
                        {amenityName}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div>
          <h2 className="text-xl font-bold text-foreground">Available Rooms & Prices</h2>
          <p className="text-xs text-muted-foreground mt-1">
            {nights > 0 ? `Total for ${plural(nights, 'night')}` : 'Prices'} for {partyLabel(party)}, with the rooms each type needs · mix room types to fit your group
          </p>
        </div>
        <p className="text-sm text-muted-foreground">
          {rooms.length} room {rooms.length === 1 ? 'type' : 'types'}
        </p>
      </div>

      {/* Compare bar: shows once a room is ticked */}
      {selectedForCompare.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-primary/25 bg-mint px-4 py-3">
          <p className="text-sm text-secondary">
            <span className="font-semibold">
              {selectedForCompare.size} of {MAX_COMPARE} rooms picked.
            </span>{' '}
            {selectedForCompare.size < 2 ? 'Tick one more to compare.' : 'Ready to compare side by side.'}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedForCompare(new Set())}
              className="rounded-md text-muted-foreground"
            >
              Clear
            </Button>
            <Button
              size="sm"
              onClick={() => setShowCompareDialog(true)}
              disabled={selectedForCompare.size < 2}
              className="rounded-md"
            >
              Compare {selectedForCompare.size} rooms
            </Button>
          </div>
        </div>
      )}

      {/* Room Cards */}
      <div className="space-y-4">
        {sortedRooms.map((room) => {
          const isExpanded = expandedRooms.has(room.id);
          const isSelectedForCompare = selectedForCompare.has(room.id);
          const compareFull = !isSelectedForCompare && selectedForCompare.size >= MAX_COMPARE;
          const isCheapest = room.id === cheapestId;
          const primaryImage = room.room_type_images?.[0];
          const roomImages = room.room_type_images ?? [];
          // 360° photos follow the photos in the room's photo viewer
          const roomPanoramas = room.room_type_panoramas ?? [];
          const hasMedia = roomImages.length > 0 || roomPanoramas.length > 0;
          const isLightboxOpen = lightbox?.roomId === room.id;
          const amenities = amenitiesOf(room);
          const compareBox = (className?: string) => (
            <label
              title={compareFull ? `You can compare up to ${MAX_COMPARE} rooms` : undefined}
              className={cn(
                'flex shrink-0 select-none items-center gap-1.5 text-xs text-muted-foreground',
                compareFull ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:text-foreground',
                className
              )}
            >
              <Checkbox
                checked={isSelectedForCompare}
                onCheckedChange={() => toggleCompare(room.id)}
                disabled={compareFull}
              />
              Compare
            </label>
          );

          return (
            <Card
              key={room.id}
              id={`room-${room.id}`}
              className={cn(
                'gap-0 overflow-hidden rounded-md py-0 transition-all duration-300',
                isCheapest && 'border-primary border-2'
              )}
            >
              <div className="relative">
                {/* Laid out like the search results' stay card (by request): the photo edge to edge on
                    the left, name and a few facts in the middle, Compare + price + Add in a column at the
                    right (under the details when the card is narrow). Light on text (by request): the
                    description and every amenity are under "More details" */}
                <div className="@container">
                  <div className="flex flex-col @xl:flex-row">
                    {/* Room photo */}
                    <div
                      className="group relative aspect-16/7 shrink-0 cursor-pointer overflow-hidden bg-muted sm:aspect-[2/1] @xl:aspect-auto @xl:min-h-[172px] @xl:w-[36%] @2xl:w-[30%]"
                      onClick={() => hasMedia && setLightbox({ roomId: room.id, index: 0 })}
                    >
                      {primaryImage ? (
                        <>
                          <Image
                            src={primaryImage.image_url}
                            alt={primaryImage.alt_text || room.name}
                            fill
                            sizes="(min-width: 1024px) 260px, 100vw"
                            className="object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors duration-200 flex items-center justify-center">
                            <div className="bg-white/90 rounded-full p-2 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                              <ZoomIn className="w-5 h-5 text-foreground" />
                            </div>
                          </div>
                        </>
                      ) : (
                        <div className="w-full h-full bg-border flex items-center justify-center">
                          <Bed className="w-12 h-12 text-muted-foreground" />
                        </div>
                      )}
                      <div className="absolute bottom-2 right-2 flex items-center gap-1.5">
                        {roomImages.length > 1 && (
                          <div className="bg-black/60 text-white text-[10px] px-2 py-0.5 rounded-md">
                            1 / {roomImages.length}
                          </div>
                        )}
                        {roomPanoramas.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setLightbox({ roomId: room.id, index: roomImages.length });
                            }}
                            aria-label={`${room.name}: 360° view`}
                            className="flex items-center gap-1 rounded-md bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-black/75"
                          >
                            <Rotate3d className="w-3.5 h-3.5" />
                            360°
                          </button>
                        )}
                      </div>
                      {/* "Best Value": a gold ribbon tight across the photo's top-left corner (the photo clips its
                          ends). Its centre sits on the corner's diagonal (34px in, 34px down: 144px wide, 24px
                          tall), so the words are centred on the visible part with room at both ends */}
                      {isCheapest && (
                        <span
                          className="pointer-events-none absolute -left-[38px] top-[22px] z-10 flex h-6 w-36 -rotate-45 items-center justify-center
                                     bg-gold bg-linear-to-b from-white/25 to-transparent text-[10px] font-extrabold uppercase leading-none
                                     tracking-wider text-primary shadow-[0_2px_6px_rgba(0,0,0,0.3)]"
                        >
                          Best Value
                        </span>
                      )}
                      {/* Rooms left: top-right corner */}
                      {room.num_available_rooms <= 3 && (
                        <span className="pointer-events-none absolute right-2 top-2 z-10 rounded-md bg-destructive px-2 py-1 text-[11px] font-bold leading-none text-white shadow-sm">
                          Only {room.num_available_rooms} left!
                        </span>
                      )}
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col @2xl:flex-row">
                      {/* Name and facts: icon + text rows, no chips (by request) */}
                      <div className="min-w-0 flex-1 p-3 sm:p-4 @xl:p-5">
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="font-heading text-[17px] font-bold leading-snug text-foreground sm:text-lg">{room.name}</h3>
                          {compareBox('mt-1')}
                        </div>
                        <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                          <Users className="h-3.5 w-3.5 shrink-0 text-primary" />
                          Up to {room.max_occupancy} guests{room.size_sqm ? ` · ${room.size_sqm} m²` : ''}
                        </p>
                        {room.bed_configuration && (
                          <p className="mt-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-foreground">
                            <Bed className="h-4 w-4 shrink-0 text-primary" />
                            {room.bed_configuration}
                          </p>
                        )}
                        {amenities.length > 0 && (
                          <ul className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                            {amenities.slice(0, VISIBLE_AMENITIES).map((amenity: any) => {
                              const name = amenity.amenity?.name || 'Amenity';
                              const Icon = getAmenityIcon(name);
                              return (
                                <li key={amenity.id} className="inline-flex items-center gap-1.5">
                                  <Icon className="h-4 w-4 shrink-0 text-primary" />
                                  {name}
                                </li>
                              );
                            })}
                            {amenities.length > VISIBLE_AMENITIES && (
                              <li className="font-semibold text-primary">+{amenities.length - VISIBLE_AMENITIES} more</li>
                            )}
                          </ul>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleExpand(room.id)}
                          aria-expanded={isExpanded}
                          className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                        >
                          {isExpanded ? (
                            <>Less details <ChevronUp className="h-3.5 w-3.5" /></>
                          ) : (
                            <>More details <ChevronDown className="h-3.5 w-3.5" /></>
                          )}
                        </button>
                      </div>

                      {/* Price for this party and Add: a column at the right on wide cards, else one row
                          under the details. Compare sits on the name row, so this column stays short */}
                      <div
                        className="mt-auto flex flex-wrap items-end justify-between gap-3 border-t border-border px-3 py-3 sm:px-4 @xl:px-5
                                   @2xl:mt-0 @2xl:w-52 @2xl:shrink-0 @2xl:flex-col @2xl:flex-nowrap @2xl:items-stretch @2xl:justify-end @2xl:border-l @2xl:border-t-0 @2xl:p-5"
                      >
                        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 @2xl:flex-col @2xl:items-stretch">
                          {priceBlock(room)}
                          {selectControl(room)}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Expanded Details: a light cream, half way from white to the ivory background (by request) */}
                {isExpanded && (
                  <div className="space-y-5 border-t bg-[color-mix(in_srgb,var(--background)_50%,white)] px-4 pb-5 pt-4">
                    {/* Who it sleeps and the description: off the card itself (kept short, by request) */}
                    <div>
                      <h4 className="mb-1.5 font-heading text-sm font-bold text-foreground">About this room</h4>
                      <p className="text-sm text-foreground/80">
                        Up to {room.max_occupancy} guests ({guestMix(room)})
                      </p>
                      {room.description && (
                        <p className="mt-1.5 text-sm text-muted-foreground">{room.description}</p>
                      )}
                    </div>

                    {amenities.length > 0 && (
                      <div>
                        <h4 className="mb-3 font-heading text-sm font-bold text-foreground">
                          All amenities <span className="font-sans font-normal text-muted-foreground">({amenities.length})</span>
                        </h4>
                        <ul className="grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-3">
                          {amenities.map((amenity: any) => {
                            const name = amenity.amenity?.name || 'Amenity';
                            const Icon = getAmenityIcon(name);
                            return (
                              <li key={amenity.id} className="flex min-w-0 items-center gap-2.5 text-sm text-foreground/80">
                                <Icon className="h-5 w-5 shrink-0 text-primary" />
                                <span className="truncate">{name}</span>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}

                    {hasMedia && (
                      <RoomImageGallery
                        images={roomImages}
                        panoramas={roomPanoramas}
                        roomName={room.name}
                        initialIndex={isLightboxOpen ? lightbox!.index : -1}
                        onClose={() => setLightbox(null)}
                        showThumbnails={true}
                      />
                    )}
                  </div>
                )}

                {hasMedia && !isExpanded && isLightboxOpen && (
                  <RoomImageGallery
                    images={roomImages}
                    panoramas={roomPanoramas}
                    roomName={room.name}
                    initialIndex={lightbox!.index}
                    onClose={() => setLightbox(null)}
                    showThumbnails={false}
                  />
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Comparison: the picked rooms side by side (the label column stays put when phones scroll sideways) */}
      <Dialog open={showCompareDialog && selectedRooms.length > 1} onOpenChange={setShowCompareDialog}>
        <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden rounded-md p-0 sm:max-w-5xl">
          <DialogHeader className="border-b px-5 py-4 text-left">
            <DialogTitle className="text-xl">Compare rooms</DialogTitle>
            <DialogDescription>
              {selectedRooms.length} rooms side by side · prices for {partyLabel(party)}, incl. taxes &amp; fees
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-auto">
            {/* Fixed layout: every room column gets the same width, whatever its text */}
            <table
              className="w-full table-fixed border-collapse text-sm"
              style={{ minWidth: `${7 + selectedRooms.length * 12}rem` }}
            >
              <thead>
                <tr className="border-b border-border">
                  <th className="sticky left-0 z-10 w-28 border-r border-border bg-card p-3 sm:w-36" />
                  {selectedRooms.map((room) => {
                    const photo = room.room_type_images?.[0];
                    const hasMedia = (room.room_type_images?.length ?? 0) + (room.room_type_panoramas?.length ?? 0) > 0;
                    return (
                      <th key={room.id} className="p-3 text-left align-top font-normal">
                        <button
                          type="button"
                          disabled={!hasMedia}
                          onClick={() => setLightbox({ roomId: room.id, index: 0 })}
                          aria-label={`${room.name} photos`}
                          className="relative block h-28 w-full overflow-hidden rounded-md bg-border disabled:cursor-default"
                        >
                          {photo ? (
                            <Image src={photo.image_url} alt="" fill sizes="280px" className="object-cover" />
                          ) : (
                            <Bed className="absolute inset-0 m-auto w-10 h-10 text-muted-foreground" />
                          )}
                        </button>
                        <div className="mt-2 flex items-start justify-between gap-2">
                          <span className="font-heading text-base font-bold leading-snug text-foreground">{room.name}</span>
                          <button
                            type="button"
                            onClick={() => toggleCompare(room.id)}
                            className="shrink-0 text-xs text-muted-foreground hover:text-destructive"
                          >
                            Remove
                          </button>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {compareRows.map((row) => (
                  <tr key={row.label} className="border-b border-border">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 border-r border-border bg-card p-3 text-left align-top font-medium text-muted-foreground"
                    >
                      {row.label}
                    </th>
                    {selectedRooms.map((room) => (
                      <td key={room.id} className="p-3 align-top text-foreground">
                        {row.render(room)}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <th
                    scope="row"
                    className="sticky left-0 z-10 border-r border-border bg-card p-3 text-left align-top font-medium text-muted-foreground"
                  >
                    Book
                  </th>
                  {selectedRooms.map((room) => (
                    <td key={room.id} className="p-3 align-top">
                      {selectControl(room, true)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>

        </DialogContent>
      </Dialog>
    </div>
  );
}
