/**
 * GET /api/server-status — is the API answering? Used by the browser while the API is away (starting or
 * restarting, ADR-123): asked here, a refused connection is a normal answer, not an error in the log.
 */
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const base = (process.env.API_BASE_URL ?? 'http://localhost:4000').replace(/\/$/, '');
  let up: boolean;
  try {
    const res = await fetch(`${base}/v1/health`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });
    up = res.ok;
  } catch {
    up = false;
  }
  return Response.json({ up }, { headers: { 'Cache-Control': 'no-store' } });
}
