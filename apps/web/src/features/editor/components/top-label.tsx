import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/**
 * The words on a top-bar button (ADR-127). On narrower screens the bar keeps to one line: the
 * secondary buttons become icons first, the main ones last. Buttons keep a title and aria-label.
 */
export function TopLabel({ main, children }: { main?: boolean; children: ReactNode }) {
  return (
    <span className={cn('hidden', main ? '@min-[1160px]/top:inline' : '@min-[1380px]/top:inline')}>
      {children}
    </span>
  );
}
