import { type ReactNode, Suspense } from 'react';

import { AdminShell } from '@/features/admin/admin-shell';
import { RouteGuard } from '@/features/auth/route-guard';

/** Platform administration (ADR-133): outside every organization, for operators only. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense>
      <RouteGuard>
        <AdminShell>{children}</AdminShell>
      </RouteGuard>
    </Suspense>
  );
}
