import type { Metadata } from 'next';

import { PartsLibraryPage } from '@/features/library/parts-library';

export const metadata: Metadata = { title: 'Library' };

export default function Page() {
  return <PartsLibraryPage />;
}
