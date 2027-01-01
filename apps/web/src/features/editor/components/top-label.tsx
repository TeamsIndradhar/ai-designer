import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/**
 * The words on a top-bar button (ADR-127). On narrower screens the bar keeps to one line: the
 * secondary buttons become icons first, the main ones last; in between (common laptops) the main ones
 * keep their words and lose their icon (`TOP_MAIN_WORDS` on the bar, ADR-133). Buttons keep a title
 * and aria-label.
 */
export const TOP_MAIN_WORDS =
  '@min-[1240px]/top:@max-[1400px]/top:[&_button:has([data-top-main])>svg:first-child]:hidden';

export function TopLabel({ main, children }: { main?: boolean; children: ReactNode }) {
  return (
    <span
      {...(main ? { 'data-top-main': '' } : {})}
      className={cn('hidden', main ? '@min-[1240px]/top:inline' : '@min-[1540px]/top:inline')}
    >
      {children}
    </span>
  );
}
