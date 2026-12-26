import type { Metadata } from 'next';

import { AiJobsPage } from '@/features/studio/ai-jobs-page';

export const metadata: Metadata = { title: 'AI activity' };

export default function Page() {
  return <AiJobsPage />;
}
