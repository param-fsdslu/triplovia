'use client';

import { Fragment, useState } from 'react';
import { ChevronDown } from '@/components/icons';
import { getAmenityIcon } from '@/lib/utils/amenityIcons';
import { cn } from '@/lib/utils';

/** Shown before "Show all": two rows on desktop (3 a row), three on phones (2 a row). */
const FIRST_AMENITIES = 6;

interface HotelAmenitiesListProps {
  amenities: { id: string; amenity?: { name?: string | null } | null }[];
}

/**
 * The hotel page's "All Amenities" list: a few amenities, then "Show all N amenities"
 * unfolds the rest (by request, so the card stays short).
 */
export function HotelAmenitiesList({ amenities }: HotelAmenitiesListProps) {
  const [showAll, setShowAll] = useState(false);
  const hidden = amenities.length - FIRST_AMENITIES;
  const visible = showAll || hidden <= 0 ? amenities : amenities.slice(0, FIRST_AMENITIES);

  return (
    <>
      {/* Bigger icons (24px), by request */}
      <ul id="hotel-amenities" className="grid grid-cols-2 gap-x-6 gap-y-3.5 sm:grid-cols-3">
        {visible.map((item) => {
          const name = item.amenity?.name || 'Amenity';
          const Icon = getAmenityIcon(name);
          return (
            <li key={item.id} className="flex min-w-0 items-center gap-3 text-sm text-foreground/80">
              <Icon className="h-6 w-6 shrink-0 text-primary" />
              {/* "Kitchen/Kitchenette" may wrap after the slash on phones, not mid-word */}
              <span className="min-w-0 [overflow-wrap:break-word]">
                {name.split('/').map((part, i) => (
                  <Fragment key={i}>
                    {i > 0 && (
                      <>
                        /<wbr />
                      </>
                    )}
                    {part}
                  </Fragment>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          aria-expanded={showAll}
          aria-controls="hotel-amenities"
          className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
        >
          {showAll ? 'Show less' : `Show all ${amenities.length} amenities`}
          <ChevronDown className={cn('h-4 w-4 transition-transform', showAll && 'rotate-180')} />
        </button>
      )}
    </>
  );
}
