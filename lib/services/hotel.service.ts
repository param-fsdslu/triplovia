/**
 * Hotel data access service — search, retrieval, and availability queries.
 *
 * All methods are static and return null / empty arrays on error rather than
 * throwing, to prevent page-level crashes when hotel data is unavailable.
 * avg_rating and starting_price are computed fields derived from joined tables.
 */
import { createAdminClient, createClient } from '@/lib/db/server';
import { sameCity } from '@/lib/utils/blog-city';
import { FEATURED_STAYS_LIMIT } from '@/lib/config/featured';
import type {
  Hotel,
  HotelWithDetails,
  HotelSearchParams,
  RoomType,
  RoomTypeWithDetails,
  DateRange,
  PaginatedResponse,
  PriceRule,
  DestinationIndex,
  DestinationPlace,
} from '@/lib/types';
import { calculateRoomStayPricing, getMaxBookableDate, getRoomPriceForNight, getStayNightDates } from '@/lib/utils';
import type { StayCalendar, StayCalendarDay } from '@/lib/utils/stay-calendar';
import { hotelDistrict, loadIndiaLocations } from '@/lib/utils/india-locations';
import { serverLog } from '@/lib/utils/server-log'
import { withoutPrivateColumns } from '@/lib/utils/hotel-private'

export class HotelService {
  /**
   * Computes true available-room counts for a set of room types over a date range:
   *   num_available_rooms - confirmed/pending bookings overlapping the range
   *                        - manual inventory blocks overlapping the range
   *
   * This is the single source of truth for availability and must be used by every
   * surface that displays or validates room counts (search results, hotel detail
   * page, booking page, checkout) — not just the final booking-creation check —
   * so the count shown to a guest never overstates what they can actually book.
   */
  static async getAvailableRoomsMap(
    db: Awaited<ReturnType<typeof createClient>>,
    rooms: { id: string; num_available_rooms: number | null }[],
    checkInDate: string,
    checkOutDate: string
  ): Promise<Map<string, number>> {
    const roomTypeIds = rooms.map((r) => r.id);
    const result = new Map<string, number>();
    if (roomTypeIds.length === 0) return result;

    // Both at once: each is a round trip to Firestore
    const [{ data: bookings }, { data: blocks }] = await Promise.all([
      db
        .from('bookings')
        .select('room_type_id, num_rooms')
        .in('room_type_id', roomTypeIds)
        .in('booking_status', ['confirmed', 'pending'])
        .in('payment_status', ['paid', 'pending', 'processing'])
        .lt('check_in_date', checkOutDate)
        .gt('check_out_date', checkInDate),
      db
        .from('room_inventory_blocks')
        .select('room_type_id, rooms_blocked')
        .in('room_type_id', roomTypeIds)
        .lte('start_date', checkOutDate)
        .gte('end_date', checkInDate),
    ]);

    const bookedByRoom = new Map<string, number>();
    for (const b of bookings || []) {
      bookedByRoom.set(b.room_type_id, (bookedByRoom.get(b.room_type_id) || 0) + (b.num_rooms || 1));
    }
    const blockedByRoom = new Map<string, number>();
    for (const b of blocks || []) {
      blockedByRoom.set(b.room_type_id, (blockedByRoom.get(b.room_type_id) || 0) + (b.rooms_blocked || 0));
    }

    for (const room of rooms) {
      const booked = bookedByRoom.get(room.id) || 0;
      const blocked = blockedByRoom.get(room.id) || 0;
      result.set(room.id, Math.max(0, (room.num_available_rooms || 0) - booked - blocked));
    }
    return result;
  }

  /**
   * Computes the average effective per-night price (weekend/festival/custom
   * pricing applied) for a stay, per room type. Used to set current_price so
   * guest-facing pages show accurate pricing before checkout, not just base_price.
   */
  static async getEffectivePriceMap(
    db: Awaited<ReturnType<typeof createClient>>,
    rooms: { id: string; base_price: number }[],
    checkInDate: string,
    checkOutDate: string
  ): Promise<Map<string, number>> {
    const roomTypeIds = rooms.map((r) => r.id);
    const result = new Map<string, number>();
    if (roomTypeIds.length === 0 || checkInDate >= checkOutDate) return result;

    const { data: rules } = await db
      .from('price_rules')
      .select('*')
      .in('room_type_id', roomTypeIds)
      .eq('is_active', true)
      .lte('valid_from', checkOutDate)
      .gte('valid_to', checkInDate);

    const priceRules = (rules || []) as PriceRule[];
    for (const room of rooms) {
      const { nights } = calculateRoomStayPricing(room, checkInDate, checkOutDate, 1, priceRules);
      if (nights.length === 0) continue;
      const average = nights.reduce((sum, n) => sum + n.price, 0) / nights.length;
      result.set(room.id, Math.round(average * 100) / 100);
    }
    return result;
  }

  /**
   * The hotel page's dates calendar: for every night from today to the end of the booking window,
   * the price rule in force (festival / long weekend / custom / weekend, across the hotel's room
   * types) and whether no room of any type is left (inventory blocks + bookings). Ordinary days
   * are left out. Only marks leave the server: no counts, guests or block reasons.
   */
  static async getStayCalendar(slug: string): Promise<StayCalendar | null> {
    const db = await createClient();
    const { data: hotel, error } = await db
      .from('hotels')
      .select('id, room_types(id, base_price, num_available_rooms, status)')
      .eq('slug', slug)
      .eq('status', 'active')
      .single();
    if (error || !hotel) return null;
    return this.stayCalendarFor(db, (hotel.room_types ?? []) as any[]);
  }

  /**
   * The same marks for a whole destination (the search box's calendar, before a stay is picked):
   * a special / weekend price when any active stay in the city (or district) has one that night,
   * "no room left" only when none of them has a room.
   */
  static async getCityStayCalendar(city: string): Promise<StayCalendar> {
    const db = await createClient();
    const { data, error } = await db
      .from('hotels')
      .select('id, city, district, room_types(id, base_price, num_available_rooms, status)')
      .eq('status', 'active');
    if (error) {
      serverLog.error('Error loading the city calendar:', error);
      return { days: {} };
    }
    const rooms = (data || [])
      .filter((hotel: any) => sameCity(hotel.city, city) || sameCity(hotel.district, city))
      .flatMap((hotel: any) => hotel.room_types ?? []);
    return this.stayCalendarFor(db, rooms);
  }

  /** The marks for a set of room types: one hotel's, or every stay's in a city */
  private static async stayCalendarFor(
    db: Awaited<ReturnType<typeof createClient>>,
    roomTypes: { id: string; base_price: number; num_available_rooms: number | null; status: string }[]
  ): Promise<StayCalendar> {
    const rooms = roomTypes.filter((rt) => rt.status === 'available');
    const days: StayCalendar['days'] = {};
    if (rooms.length === 0) return { days };
    const roomTypeIds = rooms.map((rt) => rt.id);

    // Today in India, where the stays are; one day past the window so its last night is covered
    const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
    const windowEnd = getMaxBookableDate();
    windowEnd.setDate(windowEnd.getDate() + 1);
    const lastDay = windowEnd.toISOString().slice(0, 10);

    // Admin client for bookings and blocks: everyone's count (a visitor's own client only sees theirs)
    const admin = createAdminClient();
    const [{ data: rules }, { data: bookings }, { data: blocks }] = await Promise.all([
      db
        .from('price_rules')
        .select('*')
        .in('room_type_id', roomTypeIds)
        .eq('is_active', true)
        .lte('valid_from', lastDay)
        .gte('valid_to', today),
      admin
        .from('bookings')
        .select('room_type_id, num_rooms, check_in_date, check_out_date')
        .in('room_type_id', roomTypeIds)
        .in('booking_status', ['confirmed', 'pending'])
        .in('payment_status', ['paid', 'pending', 'processing'])
        .lt('check_in_date', lastDay)
        .gt('check_out_date', today),
      admin
        .from('room_inventory_blocks')
        .select('room_type_id, rooms_blocked, start_date, end_date')
        .in('room_type_id', roomTypeIds)
        .lte('start_date', lastDay)
        .gte('end_date', today),
    ]);
    const priceRules = (rules || []) as PriceRule[];

    for (const date of getStayNightDates(today, lastDay)) {
      const day: StayCalendarDay = {};

      // A festival / long weekend / custom rule on any room type wins over a weekend rule
      const nightly = rooms.map((room) => getRoomPriceForNight(room, date, priceRules));
      const rule = nightly.find((n) => n.priceType && n.priceType !== 'weekend') ?? nightly.find((n) => n.priceType);
      if (rule?.priceType) {
        day.priceType = rule.priceType;
        if (rule.label) day.label = rule.label;
      }

      // A booking takes its nights (check-in up to the night before check-out); a block both its end dates
      const roomLeft = rooms.some((room) => {
        const booked = (bookings || [])
          .filter((b: any) => b.room_type_id === room.id && b.check_in_date <= date && b.check_out_date > date)
          .reduce((sum: number, b: any) => sum + (b.num_rooms || 1), 0);
        const blocked = (blocks || [])
          .filter((b: any) => b.room_type_id === room.id && b.start_date <= date && b.end_date >= date)
          .reduce((sum: number, b: any) => sum + (b.rooms_blocked || 0), 0);
        return (room.num_available_rooms || 0) - booked - blocked > 0;
      });
      if (!roomLeft) day.soldOut = true;

      if (day.priceType || day.soldOut) days[date] = day;
    }
    return { days };
  }

  /**
   * Searches active hotels with optional city, star rating, property type, and price filters.
   * Price filtering is applied via an embedded filter on room_types.base_price.
   * Returns a paginated result with starting_price computed as the min room price.
   */
  static async searchHotels(
    params: HotelSearchParams
  ): Promise<PaginatedResponse<HotelWithDetails>> {
    const db = await createClient();
    const page = params.page || 1;
    const limit = params.limit || 20;
    const offset = (page - 1) * limit;

    let query = db
      .from('hotels')
      .select(
        `
        id,
        name,
        slug,
        description,
        star_rating,
        property_type,
        city,
        state,
        country,
        address_line_1,
        location_rating,
        status,
        created_at,
        hotel_images!inner(image_url, alt_text, is_primary, display_order),
        room_types!inner(id, name, base_price, max_occupancy, status)
      `,
        { count: 'exact' }
      )
      .eq('status', 'active');

    // Filter by city/location
    if (params.city) {
      query = query.ilike('city', `%${params.city}%`);
    }

    // Filter by star rating
    if (params.starRating && params.starRating.length > 0) {
      query = query.in('star_rating', params.starRating);
    }

    // Filter by property type
    if (params.propertyType && params.propertyType.length > 0) {
      query = query.eq('property_type', params.propertyType);
    }

    // Filter by price range (using room_types)
    if (params.priceMin !== undefined) {
      query = query.gte('room_types.base_price', params.priceMin);
    }
    if (params.priceMax !== undefined) {
      query = query.lte('room_types.base_price', params.priceMax);
    }

    // Apply sorting
    switch (params.sortBy) {
      case 'price_low':
        query = query.order('room_types.base_price', { ascending: true });
        break;
      case 'price_high':
        query = query.order('room_types.base_price', { ascending: false });
        break;
      case 'rating':
        query = query.order('location_rating', { ascending: false, nullsFirst: false });
        break;
      default:
        query = query.order('created_at', { ascending: false });
    }

    // Pagination
    query = query.range(offset, offset + limit - 1);

    const { data, error, count } = await query;

    if (error) {
      serverLog.error('Error searching hotels:', error);
      // Return empty result instead of throwing
      return {
        data: [],
        pagination: {
          page,
          limit,
          total: 0,
          totalPages: 0,
        },
      };
    }

    // Transform data and calculate aggregations
    const hotels: HotelWithDetails[] = (data || []).map((hotel: any) => ({
      ...hotel,
      hotel_images: hotel.hotel_images || [],
      room_types: hotel.room_types || [],
      hotel_amenities: [],
      reviews: [],
      nearby_attractions: [],
      starting_price: hotel.room_types?.length
        ? Math.min(...hotel.room_types.map((rt: any) => rt.base_price))
        : undefined,
    }));

    return {
      data: hotels,
      pagination: {
        page,
        limit,
        total: count || 0,
        totalPages: Math.ceil((count || 0) / limit),
      },
    };
  }

  /**
   * Fetches a hotel by ID with full relations: images, room types (with images and amenities),
   * hotel amenities (with categories), reviews (with admin responses), and nearby attractions.
   * Computes avg_rating (rounded to 1dp) and review_count from joined reviews.
   */
  static async getHotelById(id: string): Promise<HotelWithDetails | null> {
    const db = await createClient();

    const { data, error } = await db
      .from('hotels')
      .select(
        `
        *,
        hotel_images(id, image_url, alt_text, is_primary, display_order),
        hotel_panoramas(id, image_url, title, display_order),
        room_types(
          *,
          room_type_images(id, image_url, alt_text, display_order),
          room_type_panoramas(id, image_url, title, display_order),
          room_type_amenities(
            id,
            amenity:amenities(id, name, icon)
          )
        ),
        hotel_amenities(
          id,
          is_free,
          additional_charge,
          amenity:amenities(id, name, icon, category:amenity_categories(id, name))
        ),
        reviews!inner(
          *,
          review_response:review_responses(id, response_text, created_at)
        ),
        hotel_nearby_attractions(
          distance_meters,
          distance_text,
          attraction:nearby_attractions(id, name, category, description)
        )
      `
      )
      .eq('id', id)
      .eq('status', 'active')
      .single();

    if (error) {
      serverLog.error('Error getting hotel by ID:', error);
      if (error.code === 'PGRST116') return null; // Not found
      // Return null instead of throwing to prevent crashes
      return null;
    }

    // Calculate average rating (approved reviews only, convert 0-10 DB scale to 0-5 display scale)
    const approvedReviews = (data.reviews || []).filter((r: any) => r.status === 'approved');
    const avgRating =
      approvedReviews.length > 0
        ? approvedReviews.reduce((sum: number, r: any) => sum + (r.overall_rating || 0), 0) /
          approvedReviews.length /
          2
        : undefined;

    return {
      ...withoutPrivateColumns(data),
      avg_rating: avgRating ? Math.round(avgRating * 10) / 10 : undefined,
      review_count: approvedReviews.length,
      starting_price: data.room_types?.length
        ? Math.min(...data.room_types.map((rt: any) => rt.base_price))
        : undefined,
    };
  }

  /**
   * Same as getHotelById but looked up by URL slug.
   * Used by the hotel detail page and TanStack Query's useHotelBySlug hook.
   * When checkIn/checkOut are provided, each room type's num_available_rooms is
   * overwritten with the real available count (bookings + blocks subtracted) so
   * the detail page never overstates availability ahead of checkout.
   */
  static async getHotelBySlug(
    slug: string,
    checkIn?: string,
    checkOut?: string
  ): Promise<HotelWithDetails | null> {
    const db = await createClient();

    const { data, error } = await db
      .from('hotels')
      .select(
        `
        *,
        hotel_images(id, image_url, alt_text, is_primary, display_order),
        hotel_panoramas(id, image_url, title, display_order),
        room_types(
          *,
          room_type_images(id, image_url, alt_text, display_order),
          room_type_panoramas(id, image_url, title, display_order),
          room_type_amenities(
            id,
            amenity:amenities(id, name, icon)
          )
        ),
        hotel_amenities(
          id,
          is_free,
          additional_charge,
          amenity:amenities(id, name, icon, category:amenity_categories(id, name))
        ),
        reviews(
          *,
          review_response:review_responses(id, response_text, created_at)
        ),
        hotel_nearby_attractions(
          distance_meters,
          distance_text,
          attraction:nearby_attractions(id, name, category, description)
        )
      `
      )
      .eq('slug', slug)
      .eq('status', 'active')
      .single();

    if (error) {
      serverLog.error('Error getting hotel by slug:', error);
      if (error.code === 'PGRST116') return null;
      // Return null instead of throwing to prevent crashes
      return null;
    }

    const approvedReviews = (data.reviews || []).filter((r: any) => r.status === 'approved');
    const avgRating =
      approvedReviews.length > 0
        ? approvedReviews.reduce((sum: number, r: any) => sum + (r.overall_rating || 0), 0) /
          approvedReviews.length /
          2
        : undefined;

    // Each room type carries the hotel's own GST percentage (Legal tab), which prices are shown with
    if (data.room_types?.length) {
      data.room_types = data.room_types.map((rt: any) => ({ ...rt, gst_rate: data.gst_rate ?? null }));
    }

    if (checkIn && checkOut && data.room_types?.length) {
      const [availableMap, priceMap] = await Promise.all([
        // Admin client: everyone's bookings count (a visitor's own client only sees theirs); only counts come back
        this.getAvailableRoomsMap(createAdminClient(), data.room_types, checkIn, checkOut),
        this.getEffectivePriceMap(db, data.room_types, checkIn, checkOut),
      ]);
      data.room_types = data.room_types.map((rt: any) => ({
        ...rt,
        num_available_rooms: availableMap.get(rt.id) ?? rt.num_available_rooms,
        current_price: priceMap.get(rt.id) ?? rt.base_price,
      }));
    }

    return {
      ...withoutPrivateColumns(data),
      avg_rating: avgRating ? Math.round(avgRating * 10) / 10 : undefined,
      review_count: approvedReviews.length,
      starting_price: data.room_types?.length
        ? Math.min(...data.room_types.map((rt: any) => rt.current_price ?? rt.base_price))
        : undefined,
    };
  }

  /**
   * Returns available room types for a hotel, sorted by price ascending.
   * Date-based availability filtering is not yet implemented (TODO in source).
   */
  static async getRoomTypes(
    hotelId: string,
    filters?: { checkIn?: string; checkOut?: string }
  ): Promise<RoomTypeWithDetails[]> {
    const db = await createClient();

    const { data, error } = await db
      .from('room_types')
      .select(
        `
        *,
        room_type_images(id, image_url, alt_text, display_order),
        room_type_amenities(
          id,
          amenity:amenities(id, name, icon)
        )
      `
      )
      .eq('hotel_id', hotelId)
      .eq('status', 'available')
      .order('base_price', { ascending: true });

    if (error) {
      serverLog.error('Error getting room types:', error);
      // Return empty array instead of throwing
      return [];
    }

    // TODO: Check availability if dates provided
    // For now, return all room types
    return data || [];
  }

  /**
   * Returns available room count for a room type on the given date range.
   * Subtracts the maximum daily manual block from num_available_rooms.
   * (Full booking-overlap checking is a future enhancement.)
   */
  static async checkAvailability(
    roomTypeId: string,
    dateRange: DateRange
  ): Promise<{ available: boolean; available_rooms: number }> {
    const db = await createClient();

    // Get total rooms for this room type
    const { data: roomType, error: rtError } = await db
      .from('room_types')
      .select('num_available_rooms')
      .eq('id', roomTypeId)
      .single();

    if (rtError) {
      serverLog.error('Error checking availability:', rtError);
      return { available: false, available_rooms: 0 };
    }

    let totalRooms = roomType?.num_available_rooms || 0;

    // Subtract manual inventory blocks that overlap the requested date range
    if (dateRange.from && dateRange.to) {
      const checkIn = dateRange.from instanceof Date
        ? dateRange.from.toISOString().slice(0, 10)
        : String(dateRange.from);
      const checkOut = dateRange.to instanceof Date
        ? dateRange.to.toISOString().slice(0, 10)
        : String(dateRange.to);

      const { data: blocks } = await db
        .from('room_inventory_blocks')
        .select('rooms_blocked')
        .eq('room_type_id', roomTypeId)
        .lte('start_date', checkOut)
        .gte('end_date', checkIn);

      if (blocks && blocks.length > 0) {
        const totalBlocked = blocks.reduce(
          (sum: number, b: { rooms_blocked: number }) => sum + b.rooms_blocked,
          0
        );
        totalRooms = Math.max(0, totalRooms - totalBlocked);
      }
    }

    return {
      available: totalRooms > 0,
      available_rooms: totalRooms,
    };
  }

  /**
   * What the destination search suggests: every city with active stays (with how many), most
   * stays first, and the stays themselves. A city's region is "District, State"; hotels saved
   * without a district get the one their city belongs to.
   */
  static async getDestinationIndex(): Promise<DestinationIndex> {
    const db = await createClient();

    const { data, error } = await db
      .from('hotels')
      .select('name, slug, city, district, state')
      .eq('status', 'active');

    if (error) {
      serverLog.error('Error getting destinations:', error);
      return { places: [], stays: [] };
    }

    const states = await loadIndiaLocations();
    const places = new Map<string, DestinationPlace>();
    const count = (kind: DestinationPlace['kind'], name: string | null, region: string) => {
      if (!name) return;
      const key = `${kind}:${name.toLowerCase()}`;
      const place = places.get(key);
      if (place) place.stays += 1;
      else places.set(key, { kind, name, region, stays: 1 });
    };

    const stays = (data || []).map((hotel: any) => {
      count('city', hotel.city, [hotelDistrict(states, hotel), hotel.state].filter(Boolean).join(', '));
      return { name: hotel.name, slug: hotel.slug, region: [hotel.city, hotel.state].filter(Boolean).join(', ') };
    });

    return {
      places: [...places.values()].sort((a, b) => b.stays - a.stays || a.name.localeCompare(b.name)),
      stays: stays.sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  /**
   * Active stays in a city (names compared like blog cities) and the hotels' spelling of it
   * ("Honnavar" for "honnavar"): the blog pages' "Explore stays in <city>"
   */
  static async staysInCity(city: string): Promise<{ city: string; stays: number }> {
    const db = await createClient();
    const { data, error } = await db.from('hotels').select('city').eq('status', 'active');
    if (error) {
      serverLog.error('Error counting stays in city:', error);
      return { city, stays: 0 };
    }
    const matches = (data || []).filter((hotel: any) => sameCity(hotel.city, city));
    return { city: matches[0]?.city ?? city, stays: matches.length };
  }

  /**
   * Homepage "Featured stays": active stays a super admin featured, best location rating first.
   * With `city`, the stay must match the destination city or district.
   */
  static async getFeaturedHotels(limit: number = FEATURED_STAYS_LIMIT, city?: string | null): Promise<HotelWithDetails[]> {
    const db = await createClient();
    const count = Math.min(Math.max(limit, 1), FEATURED_STAYS_LIMIT);

    const { data, error } = await db
      .from('hotels')
      .select(STAY_CARD_SELECT)
      .eq('status', 'active')
      .eq('is_featured', true)
      .order('location_rating', { ascending: false, nullsFirst: false });
    if (error) {
      serverLog.error('Error fetching featured hotels:', error);
      // Return empty array instead of throwing to prevent page crashes
      return [];
    }

    return (data || [])
      .filter((hotel: any) => !city || sameCity(hotel.city, city) || sameCity(hotel.district, city))
      .slice(0, count)
      .map(toStayCard);
  }

  /**
   * "Similar stays" on a hotel page: other active hotels in the same city only (by request),
   * the same property type first, then best location rating.
   */
  static async getSimilarHotels(hotelId: string, limit: number = 2): Promise<HotelWithDetails[]> {
    const db = await createClient();

    const [{ data: hotel }, { data, error }] = await Promise.all([
      db.from('hotels').select('city, property_type').eq('id', hotelId).maybeSingle(),
      db.from('hotels').select(STAY_CARD_SELECT).eq('status', 'active').neq('id', hotelId),
    ]);

    if (error) {
      serverLog.error('Error fetching similar hotels:', error);
      return [];
    }
    if (!hotel?.city) return [];

    return (data || [])
      .filter((other: any) => sameCity(other.city, hotel.city))
      .sort(
        (a: any, b: any) =>
          Number(b.property_type === hotel.property_type) - Number(a.property_type === hotel.property_type) ||
          (b.location_rating ?? 0) - (a.location_rating ?? 0)
      )
      .slice(0, limit)
      .map(toStayCard);
  }
}

/** Fields for a stay card (home/FeaturedStayCard): featured and similar stays */
const STAY_CARD_SELECT = `
  id,
  gst_rate,
  name,
  slug,
  description,
  star_rating,
  property_type,
  city,
  district,
  state,
  country,
  location_rating,
  status,
  is_featured,
  created_at,
  hotel_images(image_url, alt_text, is_primary, display_order),
  room_types(id, name, base_price),
  reviews(overall_rating)
`;

/** Adds the card's computed fields: rating out of 5, review count, lowest room price */
function toStayCard(hotel: any): HotelWithDetails {
  return {
    ...hotel,
    hotel_amenities: [],
    nearby_attractions: [],
    avg_rating: hotel.reviews?.length
      ? hotel.reviews.reduce((sum: number, r: any) => sum + r.overall_rating, 0) /
        hotel.reviews.length /
        2
      : undefined,
    review_count: hotel.reviews?.length || 0,
    starting_price: hotel.room_types?.length
      ? Math.min(...hotel.room_types.map((rt: any) => rt.base_price))
      : undefined,
  };
}
