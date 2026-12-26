/**
 * Assembly recipes of the flat engine (ADR-065): what each drafting template is in a garment flat
 * — a body piece (with the seam that joins it to the piece above), a band along a seam, a sleeve,
 * a cuff, a pocket sewn on a placement mark — or a piece that is never visible (facings, linings,
 * pocket bags), or one whose drawing comes in a later session of `docs/plan/11-pattern-flats.md`.
 */

export type FlatView = 'front' | 'back';

export type FlatRole =
  | 'body'
  | 'lapel'
  | 'band'
  | 'sleeve'
  | 'cuff'
  | 'pocket'
  | 'placket'
  | 'collar'
  | 'hood'
  | 'legs'
  | 'flap'
  | 'strap'
  | 'ties'
  | 'hidden'
  | 'later';

export interface Attach {
  /** Edge of this piece. */
  edge: string;
  /** Templates it can join, in order of preference. */
  to: string[];
  /** Edge of the other piece. */
  toEdge: string;
}

export interface Recipe {
  role: FlatRole;
  views: FlatView[];
  /** Root priority (lower first): the piece everything else is placed from. */
  root?: number;
  attach?: Attach[];
  /** Bands: which side of the seam the band sits on. */
  side?: 'up' | 'down';
  /** Bands gathered into the seam (ruffles). */
  gathered?: boolean;
}

const F: FlatView[] = ['front'];
const B: FlatView[] = ['back'];
const FB: FlatView[] = ['front', 'back'];

const att = (edge: string, to: string[], toEdge: string): Attach => ({ edge, to, toEdge });

export const RECIPES: Record<string, Recipe> = {
  // Bodies (roots by priority).
  yoke_front: { role: 'body', views: F, root: 1 },
  yoke_back: { role: 'body', views: B, root: 1 },
  yoke: { role: 'body', views: B, root: 1 },
  bodice_front: { role: 'body', views: F, root: 2 },
  bodice_back: { role: 'body', views: B, root: 2 },
  front: { role: 'body', views: F, root: 3 },
  back: { role: 'body', views: B, root: 3, attach: [att('seam', ['yoke'], 'seam')] },
  frock_front: {
    role: 'body',
    views: F,
    root: 4,
    attach: [att('yoke_seam', ['yoke_front'], 'yoke_seam')],
  },
  frock_back: {
    role: 'body',
    views: B,
    root: 4,
    attach: [att('yoke_seam', ['yoke_back'], 'yoke_seam')],
  },
  skirt_front: {
    role: 'body',
    views: F,
    root: 5,
    attach: [att('waist', ['bodice_front'], 'waist'), att('waist', ['front'], 'hem')],
  },
  skirt_back: {
    role: 'body',
    views: B,
    root: 5,
    attach: [att('waist', ['bodice_back'], 'waist'), att('waist', ['back'], 'hem')],
  },
  // G3 part 2: princess / corset side panels, placed on the centre panel's seam (flat.ts).
  bodice_side_front: { role: 'body', views: F },
  bodice_side_back: { role: 'body', views: B },
  front_side: { role: 'body', views: F },
  back_side: { role: 'body', views: B },
  modesty_panel: { role: 'hidden', views: [] },
  cowl: { role: 'hidden', views: [] },
  // G3: side gores of a six-gore skirt, placed on the centre gore's side seam (flat.ts).
  skirt_side_front: { role: 'body', views: F },
  skirt_side_back: { role: 'body', views: B },
  // G4: kalis are placed in a chain from the centre kali (flat.ts); the kurta half placket is
  // drawn from its marking, the choli dori are not drawn.
  kali: { role: 'body', views: FB },
  neck_placket: { role: 'hidden', views: [] },
  dori: { role: 'hidden', views: [] },
  petticoat_tier_1: { role: 'hidden', views: [] },
  petticoat_tier_2: { role: 'hidden', views: [] },
  tier_1: {
    role: 'body',
    views: FB,
    root: 6,
    attach: [att('top', ['bodice_front', 'bodice_back'], 'waist')],
  },
  tier_2: { role: 'body', views: FB, attach: [att('top', ['tier_1'], 'bottom')] },
  tier_3: { role: 'body', views: FB, attach: [att('top', ['tier_2'], 'bottom')] },
  // Bands along a seam.
  waistband: {
    role: 'band',
    views: FB,
    side: 'up',
    // On trousers the waistband sits on the legs (drawn in flat.ts).
    attach: [att('long', ['skirt_front', 'skirt_back', 'tier_1'], 'waist')],
  },
  ruffle_hem: {
    role: 'band',
    views: FB,
    side: 'down',
    gathered: true,
    attach: [
      att('top', ['frock_front', 'frock_back', 'skirt_front', 'skirt_back', 'tier_3'], 'hem'),
    ],
  },
  rib_hem: {
    role: 'band',
    views: FB,
    side: 'down',
    attach: [att('long', ['front', 'back'], 'hem')],
  },
  // Sleeves and what finishes them.
  sleeve: { role: 'sleeve', views: FB },
  // G7: the under sleeve of a two-piece sleeve is drawn as part of the sleeve (its width).
  under_sleeve: { role: 'hidden', views: [] },
  cuff: { role: 'cuff', views: FB },
  sleeve_band: { role: 'cuff', views: FB },
  rib_cuff: { role: 'cuff', views: FB },
  // Pockets sewn on a placement mark.
  patch_pocket: { role: 'pocket', views: FB },
  kangaroo_pocket: { role: 'pocket', views: FB },
  // Plackets: the button stand down the centre front, the slit placket at the back of the sleeve.
  button_placket: { role: 'placket', views: F },
  sleeve_placket: { role: 'placket', views: B },
  // Drawn round the neckline from their measurements (details.ts).
  collar: { role: 'collar', views: FB },
  collar_stand: { role: 'collar', views: FB },
  collar_band: { role: 'collar', views: FB },
  hood: { role: 'hood', views: FB },
  // Trousers (legs.ts): legs drawn from both leg pieces; the pocket facing shows in the opening.
  trouser_front: { role: 'legs', views: F },
  trouser_back: { role: 'legs', views: B },
  side_front: { role: 'legs', views: F },
  // Dungarees: bibs above the waistband, straps over the shoulders.
  bib_front: { role: 'body', views: F },
  bib_back: { role: 'body', views: B },
  strap: { role: 'strap', views: FB },
  // More pockets on placement marks; a cargo flap goes with its pocket.
  front_patch_pocket: { role: 'pocket', views: F },
  bib_pocket: { role: 'pocket', views: F },
  back_pocket: { role: 'pocket', views: B },
  welt: { role: 'pocket', views: B },
  // G7: hip welts on tailored fronts (waistcoats, blazers, overcoats).
  jacket_welt: { role: 'pocket', views: F },
  back_belt: { role: 'hidden', views: [] },
  side_adjuster: { role: 'hidden', views: [] },
  // G3: straps over the shoulders (drawn in flat.ts); halter ties sit behind the neck.
  dress_strap: { role: 'strap', views: FB },
  halter_tie: { role: 'hidden', views: [] },
  ankle_band: { role: 'hidden', views: [] },
  // G6: layers — the overskirt hangs from the waist over the skirt (drawn after the shell); the
  // cape is drawn round the neckline after everything (flat.ts); underskirts are not seen.
  overskirt_front: {
    role: 'body',
    views: F,
    attach: [att('waist', ['bodice_front', 'skirt_front', 'frock_front', 'front'], 'waist')],
  },
  overskirt_back: {
    role: 'body',
    views: B,
    attach: [att('waist', ['bodice_back', 'skirt_back', 'frock_back', 'back'], 'waist')],
  },
  cape: { role: 'hidden', views: [] },
  underskirt_tier_1: { role: 'hidden', views: [] },
  underskirt_tier_2: { role: 'hidden', views: [] },
  underskirt_tier_3: { role: 'hidden', views: [] },
  // G4 part 2: the gharara flare hangs from the leg's hem (the knee), gathered.
  leg_flare: {
    role: 'band',
    views: FB,
    attach: [att('top', ['trouser_front', 'trouser_back'], 'hem')],
    side: 'down',
    gathered: true,
  },
  cargo_pocket: { role: 'pocket', views: FB },
  cargo_flap: { role: 'flap', views: FB },
  belt_loops: { role: 'band', views: FB },
  ties: { role: 'ties', views: F },
  // Never visible from outside.
  facing_front: { role: 'hidden', views: [] },
  facing_back: { role: 'hidden', views: [] },
  front_facing: { role: 'hidden', views: [] },
  lining_front: { role: 'hidden', views: [] },
  lining_back: { role: 'hidden', views: [] },
  lining_sleeve: { role: 'hidden', views: [] },
  pocket_bag: { role: 'hidden', views: [] },
  pocket_bag_front: { role: 'hidden', views: [] },
  welt_bag: { role: 'hidden', views: [] },
  fly_facing: { role: 'hidden', views: [] },
  fly_shield: { role: 'hidden', views: [] },
  sleeve_underlap: { role: 'hidden', views: [] },
  drawstring: { role: 'hidden', views: [] },
  armhole_binding: { role: 'hidden', views: [] },
};

/** Template without the set-garment prefix (`shorts.waistband` → `waistband`). */
export const baseTemplate = (t: string): string => t.slice(t.lastIndexOf('.') + 1);

export function recipeOf(template: string): Recipe {
  return RECIPES[baseTemplate(template)] ?? { role: 'later', views: [] };
}
