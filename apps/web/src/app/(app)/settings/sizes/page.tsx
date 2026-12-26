import { redirect } from 'next/navigation';

/** Moved to the main navigation as Body measurements (ADR-125); old links keep working. */
export default function Page() {
  redirect('/body-measurements');
}
