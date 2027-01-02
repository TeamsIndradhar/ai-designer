import type { Material, MaterialType } from './material.js';
import { trimInfo, type TrimKind } from './trim.js';

/**
 * Accessories (ADR-134): the materials that are put on the garment with the Markings tools — lace,
 * buttons, eyelets, embroidery, patches… An accessory is an ordinary material (picture, supplier,
 * price, quantity) with a class (`material.accessory`): one of these, or a name of the designer's own.
 */

/** How an accessory is put on the pattern: along a seam, as buttons, as a hole, or in a box. */
export type AccessoryMark = 'trim' | 'button' | 'hole' | 'motif' | 'label';

export interface AccessoryClass {
  /** Stored in `material.accessory`. */
  id: string;
  label: string;
  /** The kind of material: it decides the unit (trims per metre, the others per piece). */
  type: MaterialType;
  mark: AccessoryMark;
  /** What a new mark is called on the pattern (marks in a box). */
  markLabel?: string;
  trimKind?: TrimKind;
}

export const ACCESSORY_CLASSES: readonly AccessoryClass[] = [
  { id: 'lace', label: 'Lace', type: 'trim', mark: 'trim', trimKind: 'lace_edging' },
  { id: 'ribbon', label: 'Ribbon', type: 'trim', mark: 'trim', trimKind: 'ribbon' },
  { id: 'braid', label: 'Braid and border', type: 'trim', mark: 'trim', trimKind: 'braid' },
  { id: 'piping', label: 'Piping', type: 'trim', mark: 'trim', trimKind: 'piping' },
  { id: 'fringe', label: 'Fringe and pom-pom', type: 'trim', mark: 'trim', trimKind: 'fringe' },
  { id: 'button', label: 'Buttons', type: 'button', mark: 'button' },
  { id: 'snap', label: 'Snaps', type: 'other', mark: 'button' },
  { id: 'hook', label: 'Hooks', type: 'other', mark: 'button' },
  { id: 'eyelet', label: 'Eyelets', type: 'other', mark: 'hole' },
  { id: 'embroidery', label: 'Embroidery', type: 'other', mark: 'motif', markLabel: 'embroidery' },
  { id: 'patch', label: 'Patches', type: 'other', mark: 'motif', markLabel: 'patch' },
  { id: 'print', label: 'Prints', type: 'other', mark: 'motif', markLabel: 'print' },
  { id: 'beads', label: 'Beads and sequins', type: 'other', mark: 'motif', markLabel: 'beads' },
  { id: 'label', label: 'Labels', type: 'label', mark: 'label', markLabel: 'label' },
];

const BY_ID = new Map(ACCESSORY_CLASSES.map((c) => [c.id, c]));

/** A class of the designer's own: sold per metre it goes along a seam, per piece in a box. */
export function ownAccessoryClass(name: string, perMetre: boolean): AccessoryClass {
  const label = name.trim().slice(0, 40);
  return perMetre
    ? { id: label, label, type: 'trim', mark: 'trim' }
    : { id: label, label, type: 'other', mark: 'motif', markLabel: `accessory: ${label}` };
}

type Classed = Pick<Material, 'type' | 'accessory'>;

/**
 * The class of a material; null when it is not an accessory. Buttons and trims without a class
 * (made before there were classes, or in the Material library) count as buttons and lace.
 */
export function accessoryClass(m: Classed): AccessoryClass | null {
  if (m.accessory) {
    const known = BY_ID.get(m.accessory);
    // The type wins where they disagree: it carries the unit and the price.
    return known?.type === m.type ? known : ownAccessoryClass(m.accessory, m.type === 'trim');
  }
  if (m.type === 'button') return BY_ID.get('button')!;
  if (m.type === 'trim') return { ...ownAccessoryClass('Trim', true), trimKind: 'lace_edging' };
  return null;
}

/** The classes in use, the built-in ones first, then the designer's own by name. */
export function accessoryClasses(materials: readonly Classed[]): AccessoryClass[] {
  const own = new Map<string, AccessoryClass>();
  for (const m of materials) {
    const c = m.accessory ? accessoryClass(m) : null;
    if (c && !BY_ID.has(c.id)) own.set(c.id, c);
  }
  return [
    ...ACCESSORY_CLASSES,
    ...[...own.values()].sort((a, b) => a.label.localeCompare(b.label)),
  ];
}

/** Labels of marks that stand for a decoration in a box. */
export const MOTIF_LABEL = /^(embroidery|print|patch|beads|accessory)/;

/** The class of a trim on the pattern: what "Lace edging" or "Ric-rac" is filed under. */
export function trimAccessory(kind: TrimKind): string {
  const { group } = trimInfo(kind);
  if (group === 'lace' || group === 'piping') return group;
  if (group === 'ruffle') return 'fringe';
  return /ribbon|grosgrain/.test(kind) ? 'ribbon' : 'braid';
}
