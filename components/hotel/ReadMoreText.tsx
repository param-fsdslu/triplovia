'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from '@/components/icons';
import { cn } from '@/lib/utils';

interface ReadMoreTextProps {
  text: string;
  className?: string;
}

/**
 * Long text cut to 3 lines with "Read more" (by request, for the hotel's About text).
 * The short version runs the paragraphs together, so it never ends on a blank line;
 * the button only shows when the text is actually longer than that.
 */
export function ReadMoreText({ text, className }: ReadMoreTextProps) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const check = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, expanded]);

  return (
    <div>
      <p ref={ref} className={cn(expanded ? 'whitespace-pre-line' : 'line-clamp-3', className)}>
        {expanded ? text : text.replace(/\s*\n+\s*/g, ' ')}
      </p>
      {(overflows || expanded) && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
        >
          {expanded ? 'Read less' : 'Read more'}
          <ChevronDown className={cn('h-4 w-4 transition-transform', expanded && 'rotate-180')} />
        </button>
      )}
    </div>
  );
}
