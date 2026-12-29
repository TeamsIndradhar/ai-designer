/**
 * Who a described garment is for (ADR-132). The words of the prompt decide; the choice made in step 1
 * only counts when the words leave it open, because that step always has someone selected. Without
 * this every prompt was drawn on a woman unless it insisted otherwise. Plain words, no AI.
 */
export type Wearer = 'women' | 'men' | 'girls' | 'boys';

const WORDS: Record<Wearer, string> = {
  girls: "girl(?:'?s|s'?)?|daughters?|nieces?",
  boys: "boy(?:'?s|s'?)?|sons?|nephews?",
  women:
    "wom[ae]n(?:'?s)?|lad(?:y|ies)(?:'?s?)|females?|brides?|bridesmaids?|mothers?|moms?|mums?|wife|sisters?|her|she",
  men: "m[ae]n(?:'?s)?|gents?|gentlem[ae]n(?:'?s)?|males?|grooms?|groomsm[ae]n|fathers?|dads?|husbands?|brothers?|him|his|he",
};
const ANY = Object.values(WORDS).join('|');
const CHILD = "kid(?:'?s|s'?)?|child(?:ren)?(?:'?s)?|toddlers?|infants?|bab(?:y|ies)";

/** Styles named after someone, and who it is not for. */
const NOT_THE_WEARER = [
  /\b(?:boy|girl)friend\b/g,
  /\bboy[- ]?(?:shorts?|leg)\b/g,
  /\b(?:wo)?m[ae]n'?s?[- ]?(?:wear[- ])?(?:style[d]?|inspired|tailored)\b/g,
  new RegExp(
    `\\b(?:not|no|never|without|instead of|rather than|from)\\s+(?:(?:for|on|an?|the|any|adult)\\s+){0,3}(?:${ANY}|${CHILD})\\b`,
    'g',
  ),
];

const FILLER =
  '(?:(?:an?|the|my|our|your|his|her|adult|young|older?|little|small|grown|teen(?:age)?|baby|\\d+[- ]years?[- ]old|\\d+)\\s+){0,4}';

const whoOf = (word: string): Wearer | null =>
  (Object.keys(WORDS) as Wearer[]).find((w) => new RegExp(`^(?:${WORDS[w]})$`).test(word)) ?? null;

/** Garments made for one of them unless said otherwise; anything else is left open. */
const WOMENS =
  /\b(?:dress(?:es)?|gowns?|skirts?|sar(?:ee|i)s?|lehengas?|leh?ngas?|ghagras?|cholis?|anarkalis?|blouses?|dupattas?|frocks?|kurtis?|palazzos?|camisoles?|corsets?|bustiers?|bodysuits?|sundress(?:es)?|leggings|salwar|peplum|bralettes?|pinafores?)\b/;
const MENS =
  /\b(?:dress shirts?|shirts?|t[- ]?shirts?|tees?|polos?|suits?|tuxedos?|waistcoats?|sherwanis?|achkans?|bandhgalas?|jodhpuris?|nehru|dhotis?|lungis?|veshtis?|neckties?|boxers?|cargo)\b/;

const clean = (text: string) =>
  NOT_THE_WEARER.reduce(
    (t, r) => t.replace(r, ' '),
    text.toLowerCase().replace(/[’‘]/g, "'").replace(/_/g, ' '),
  );

const byGarment = (text: string): 'women' | 'men' | null => {
  const t = text.toLowerCase().replace(/_/g, ' ');
  if (/\bdress shirts?\b/.test(t)) return 'men';
  return WOMENS.test(t) ? 'women' : MENS.test(t) ? 'men' : null;
};

/** The wearer the words name; null when they do not. */
export function wearerSaid(text: string, garmentHint?: string | null): Wearer | null {
  const t = clean(text);
  // "put it on a man", "a shirt for men", "worn by a girl" say it outright; else the first word.
  const outright = (lead: string) =>
    new RegExp(`\\b(?:${lead})\\s+${FILLER}(${ANY})\\b`).exec(t)?.[1];
  const word =
    outright('to|onto|on') ??
    outright('for|worn by|suits?|modell?ed by|with an?') ??
    new RegExp(`\\b(${ANY})\\b`).exec(t)?.[1];
  const who = word ? whoOf(word) : null;
  const child = new RegExp(`\\b(?:${CHILD})\\b`).test(t);
  if (who === 'women') return child && !/\b(?:wom[ae]n|lad(?:y|ies))/.test(t) ? 'girls' : who;
  if (who) return who;
  if (!child) return null;
  return byGarment(`${garmentHint ?? ''} ${text}`) === 'women' ? 'girls' : 'boys';
}

export interface WearerChoice {
  wearer: Wearer;
  /** Picked by hand · said in the prompt · chosen in step 1 · usual for the garment · preset. */
  why: 'picked' | 'said' | 'step' | 'garment' | 'preset';
}

export function resolveWearer(input: {
  prompt: string;
  garmentHint?: string | null;
  /** Picked next to the prompt. */
  picked?: Wearer | null;
  /** What step 1 shows, and whether the user chose it there. */
  step: Wearer;
  stepChosen: boolean;
}): WearerChoice {
  if (input.picked) return { wearer: input.picked, why: 'picked' };
  const said = wearerSaid(input.prompt, input.garmentHint);
  if (said) return { wearer: said, why: 'said' };
  if (input.stepChosen) return { wearer: input.step, why: 'step' };
  const usual = byGarment(input.garmentHint ?? '') ?? byGarment(input.prompt);
  if (usual) return { wearer: usual, why: 'garment' };
  return { wearer: input.step, why: 'preset' };
}

/** The person in a picture. */
export const WEARER_MODEL: Record<Wearer, string> = {
  women: 'one adult woman',
  men: 'one adult man',
  girls: 'one girl, about 8 years old',
  boys: 'one boy, about 8 years old',
};
