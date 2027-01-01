'use client';

import { ArrowLeftIcon, ShieldIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { useSession } from '@/features/auth/session-provider';
import { UserMenu } from '@/features/auth/user-menu';

/**
 * The admin panel's own frame (ADR-133): dark bar, no organization, so it is never mistaken for the
 * app. Whoever is not an operator sees why; the API refuses them in any case.
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const { user } = useSession();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center gap-3 bg-slate-900 px-4 text-white">
        <ShieldIcon className="size-5" aria-hidden />
        <span className="text-[14px] font-semibold">Admin panel</span>
        <Link
          href="/"
          className="ml-auto flex items-center gap-1 rounded px-2 py-1 text-[13px] hover:bg-white/10"
        >
          <ArrowLeftIcon className="size-4" aria-hidden /> Back to the app
        </Link>
        <UserMenu />
      </header>
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 py-4">
        {user?.platformAdmin ? (
          children
        ) : (
          <div className="m-auto flex max-w-md flex-col gap-3" data-testid="admin-denied">
            <h1 className="text-lg font-semibold">This page is for platform administrators</h1>
            <p className="text-[13px] text-muted-foreground">
              You are signed in as {user?.email}. An administrator is named in the server’s settings
              (PLATFORM_ADMIN_EMAILS); after a change there the server has to be restarted.
            </p>
            <Button asChild className="self-start">
              <Link href="/">Back to the app</Link>
            </Button>
          </div>
        )}
      </main>
    </div>
  );
}
