import { useEffect, useState } from 'react';

/**
 * Feature flags for parts of the product that are switched off for now (owner requests R8, R10).
 * Off by default; turn one on with `NEXT_PUBLIC_FLAGS=garmentFlat,studioComponents` or, in one
 * browser (dev, tests), `localStorage['aid:flag:garmentFlat'] = '1'`.
 */
export type Flag =
  /** Garment flat panel beside the pattern (ADR-065) — off until it is reworked (R8). */
  | 'garmentFlat'
  /** Component view on the results page after a start (sketch, photo, fabric) — off (R10). */
  | 'studioComponents'
  /** “More tools” in the pattern editor's tool bar — off since ADR-129; the tools keep their keys. */
  | 'moreTools';

const fromEnv = new Set(
  (process.env.NEXT_PUBLIC_FLAGS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

export function flag(name: Flag): boolean {
  if (fromEnv.has(name)) return true;
  try {
    return globalThis.localStorage?.getItem(`aid:flag:${name}`) === '1';
  } catch {
    return false;
  }
}

/** The flag in a component: off on the server and the first render, then the browser's value. */
export function useFlag(name: Flag): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(flag(name)), [name]);
  return on;
}
