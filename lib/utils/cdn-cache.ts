/**
 * Response headers that let the CDN (Netlify; also Vercel) keep a public API answer, so most
 * visitors get it from the edge instead of waking a server function in the US and querying
 * Firestore (a cold one takes 5–8 s from India).
 *
 * - Browsers always re-check (max-age=0), so a tab never keeps showing an old list.
 * - The CDN serves its copy for `fresh` seconds, then for up to `stale` more seconds while it
 *   fetches a new one in the background (stale-while-revalidate): nobody waits for that refresh.
 * - `durable` shares one copy across Netlify's edge nodes; `Netlify-Vary: query` keeps a copy per
 *   query string (?city=, ?hotelId=, dates).
 *
 * Only for answers that are the same for every visitor (active stays, published posts), and only
 * on success: errors are sent with `no-store`.
 */
export function cdnCacheHeaders(fresh: number, stale: number): Record<string, string> {
  const cdn = `public, s-maxage=${fresh}, stale-while-revalidate=${stale}`
  return {
    'Cache-Control': 'public, max-age=0, must-revalidate',
    'CDN-Cache-Control': cdn,
    'Netlify-CDN-Cache-Control': `${cdn}, durable`,
    'Netlify-Vary': 'query',
  }
}

/** Catalogue lists (featured stays, destinations, similar stays, posts): change rarely */
export const CATALOGUE_CACHE = cdnCacheHeaders(300, 3600)

/**
 * A hotel and its calendar: they include rooms left, so the copy stays short (30 s, then at most a
 * minute more while it refreshes). The review page and booking re-check availability fresh.
 */
export const AVAILABILITY_CACHE = cdnCacheHeaders(30, 60)

/** For error answers, so a CDN never keeps one */
export const NO_STORE = { 'Cache-Control': 'no-store' }
