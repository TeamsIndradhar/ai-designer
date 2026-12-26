import type { Metadata } from 'next';

import { SavedPatternLibraryPage } from '@/features/library/parts-library';

export const metadata: Metadata = { title: 'Saved pattern library' };

export default function Page() {
  return <SavedPatternLibraryPage />;
}
