/**
 * One look for every action button (owner request U1, ADR-114): a blue rectangle with white text;
 * the chosen / active one (tool, tab, chip, toggle) is white with a blue border and blue text.
 * `Button` applies it through its variants; hand-made buttons and chips use `choice()`.
 */
export const ACTION_CLASS =
  'border border-primary bg-primary text-primary-foreground shadow-xs hover:bg-primary/90 hover:text-primary-foreground';

export const ACTIVE_CLASS =
  'border border-primary bg-background text-primary shadow-xs hover:bg-primary/10 hover:text-primary';

/**
 * A choice that is always on and cannot be switched off (the size the patterns are drawn in, a role
 * only ownership transfer moves…): its own colour and a lock, never the grey of something that is
 * not available (ADR-133).
 */
export const LOCKED_CLASS =
  'border border-locked bg-locked text-locked-foreground shadow-xs cursor-default disabled:opacity-100';

/** Classes for a button that can be chosen: blue when not chosen, white with blue border when chosen. */
export const choice = (active: boolean): string => (active ? ACTIVE_CLASS : ACTION_CLASS);

/**
 * The chosen state read from the element itself (`aria-pressed`, `aria-selected`,
 * `data-active="true"`, Radix `data-state="on"`), so toggles that already set those attributes
 * get the white/blue look without extra code.
 */
export const ACTIVE_STATE_CLASS = [
  'aria-pressed:bg-background aria-pressed:text-primary aria-pressed:border-primary aria-pressed:hover:bg-primary/10 aria-pressed:hover:text-primary',
  'aria-selected:bg-background aria-selected:text-primary aria-selected:border-primary',
  'data-[active=true]:bg-background data-[active=true]:text-primary data-[active=true]:border-primary',
  'data-[state=on]:bg-background data-[state=on]:text-primary data-[state=on]:border-primary',
].join(' ');
