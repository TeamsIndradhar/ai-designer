import {
  garmentSpec,
  garmentsOf,
  type PatternPiece,
  type PatternSpec,
  patternSpecSchema,
} from '@ai-designer/garment-model';

import { edgeLength } from './geom.js';
import { garmentName, resolve } from './resolve.js';
import { capEaseRange } from './sleeve.js';

/**
 * Seam checks (ADR-058): do the pieces still sew together? Computed from the named edges of the
 * pieces as they are now (after any manual edit), so a resized sleeve that no longer fits its
 * armhole is reported. `difference` = b − a; `range` is what is acceptable.
 */

export interface SeamCheck {
  id: string;
  label: string;
  a: number;
  b: number;
  difference: number;
  range: [number, number];
  status: 'ok' | 'warning' | 'error';
  hint: string;
}

type PieceLike = Pick<PatternPiece, 'outline' | 'edges' | 'draft' | 'name' | 'partOf'> & {
  cutQuantity?: number;
};
type Term = { template: string | string[]; edge: string; factor?: number; withIntake?: boolean };

export function seamChecks(
  pieces: readonly PieceLike[],
  spec: PatternSpec | null | undefined,
): SeamCheck[] {
  // Co-ord sets (ADR-061): check every garment on its own pieces (templates `key.` prefixed).
  if (spec?.garments?.length) {
    const parsed = patternSpecSchema.parse(spec);
    return garmentsOf(parsed).flatMap((g) => {
      const pre = g.key === 'main' ? '' : `${g.key}.`;
      const own = pieces
        .filter((p) => {
          const t = p.draft?.template ?? p.partOf ?? '';
          return pre ? t.startsWith(pre) : !t.includes('.');
        })
        .map((p) => {
          if (!pre) return p;
          const q = p.draft
            ? { ...p, draft: { ...p.draft, template: p.draft.template.slice(pre.length) } }
            : p;
          return q.partOf ? { ...q, partOf: q.partOf.slice(pre.length) } : q;
        });
      const gs = garmentSpec(parsed, g.key);
      const name = garmentName(gs);
      return garmentChecks(own, gs).map((c) => ({
        ...c,
        id: `${g.key}.${c.id}`,
        label: `${name}: ${c.label}`,
      }));
    });
  }
  return garmentChecks(pieces, spec);
}

function garmentChecks(
  pieces: readonly PieceLike[],
  spec: PatternSpec | null | undefined,
): SeamCheck[] {
  const byTemplate = new Map<string, PieceLike>();
  for (const p of pieces)
    if (p.draft?.template && !byTemplate.has(p.draft.template)) byTemplate.set(p.draft.template, p);
  // Parts cut from a drafted piece (ADR-069) add their share of its seams.
  const parts = new Map<string, PieceLike[]>();
  for (const p of pieces) {
    const t = p.partOf ?? p.draft?.template;
    if (t) parts.set(t, [...(parts.get(t) ?? []), p]);
  }
  const len = (t: Term): number | null => {
    const templates = Array.isArray(t.template) ? t.template : [t.template];
    for (const tpl of templates) {
      if (!byTemplate.has(tpl)) continue;
      let total = 0;
      let found = false;
      for (const p of parts.get(tpl) ?? []) {
        for (const e of p.edges ?? []) {
          if (e.name !== t.edge || e.from >= p.outline.length || e.to >= p.outline.length) continue;
          total += edgeLength(p.outline, e) - (t.withIntake ? 0 : e.intakeMm);
          found = true;
        }
      }
      if (found) return total * (t.factor ?? 1);
    }
    return null;
  };
  const sum = (terms: Term[]) => {
    let s = 0;
    for (const t of terms) {
      const v = len(t);
      if (v === null) return null;
      s += v;
    }
    return s;
  };
  const out: SeamCheck[] = [];
  const check = (
    id: string,
    label: string,
    a: Term[],
    b: Term[],
    range: [number, number],
    hint: string,
  ) => {
    const va = sum(a);
    const vb = sum(b);
    if (va === null || vb === null) return;
    const d = vb - va;
    const span = Math.max(4, range[1] - range[0]);
    const status =
      d >= range[0] && d <= range[1]
        ? 'ok'
        : d >= range[0] - span && d <= range[1] + span
          ? 'warning'
          : 'error';
    out.push({ id, label, a: round(va), b: round(vb), difference: round(d), range, status, hint });
  };
  const F = ['bodice_front', 'front'];
  const B = ['bodice_back', 'back'];
  // G3 part 2: princess / corset side panels carry part of the shoulder, armhole, side and waist.
  const SF = ['bodice_side_front', 'front_side'];
  const SB = ['bodice_side_back', 'back_side'];
  // G4: kali skirts — every half front / back is the centre kali half + (N − 2) / 4 kalis.
  const kali = byTemplate.get('kali');
  const kaliN = kali ? Math.max(0, kali.cutQuantity ?? 0) : 0;
  const kaliTerm = (factor: number): Term[] =>
    kaliN ? [{ template: 'kali', edge: 'waist', factor: (kaliN / 4) * factor }] : [];
  const hasEdge = (tpls: string[], edge: string) =>
    tpls.some((t) => (byTemplate.get(t)?.edges ?? []).some((e) => e.name === edge));
  const terms = (tpls: string[], edge: string, extra: Partial<Term> = {}): Term[] =>
    hasEdge(tpls, edge) ? [{ template: tpls, edge, ...extra }] : [];
  const both = (main: string[], side: string[], edge: string, extra: Partial<Term> = {}) => {
    const t = [...terms(main, edge, extra), ...terms(side, edge, extra)];
    return t.length ? t : [{ template: main, edge, ...extra }];
  };
  check(
    'shoulder',
    'Shoulder seams (front ↔ back)',
    both(F, SF, 'shoulder'),
    byTemplate.has('yoke')
      ? [{ template: ['yoke', ...B], edge: 'shoulder' }]
      : both(B, SB, 'shoulder'),
    [-2, 6],
    'The back shoulder may be up to 6 mm longer (eased in).',
  );
  check(
    'side',
    'Side seams (front ↔ back)',
    both(F, SF, 'side'),
    both(B, SB, 'side'),
    [-3, 3],
    'Front and back side seams must be the same length once darts are sewn.',
  );
  // G3 part 2: kimono sleeves — overarm and underarm seams front ↔ back.
  if (hasEdge(F, 'overarm'))
    for (const [id, label, edge] of [
      ['overarm', 'Kimono overarm seams (front ↔ back)', 'overarm'],
      ['underarm_kimono', 'Kimono underarm seams (front ↔ back)', 'underarm'],
    ] as const)
      check(
        id,
        label,
        [{ template: F, edge }],
        [{ template: B, edge }],
        [-4, 4],
        'Front and back of the kimono sleeve are sewn together.',
      );
  for (const [id, label, a, b] of [
    ['princess_front', 'Princess seam (centre front ↔ side front)', F, SF],
    ['princess_back', 'Princess seam (centre back ↔ side back)', B, SB],
  ] as const)
    if (hasEdge([...b], 'princess'))
      check(
        id,
        label,
        [{ template: [...a], edge: 'princess' }],
        [{ template: [...b], edge: 'princess' }],
        [-3, 3],
        'The centre and side panels are sewn edge to edge.',
      );
  if (spec && spec.style.sleeve !== 'none') {
    const ctx = resolve(spec);
    check(
      'cap',
      'Sleeve cap ↔ armhole',
      [
        ...both(F, SF, 'armhole'),
        ...both(B, SB, 'armhole'),
        ...(byTemplate.has('yoke') ? [{ template: 'yoke', edge: 'armhole' }] : []),
      ],
      [
        { template: 'sleeve', edge: 'cap', withIntake: true },
        // G7: a two-piece sleeve's cap is the top and the under sleeve together.
        ...(byTemplate.has('under_sleeve')
          ? [{ template: 'under_sleeve', edge: 'cap', withIntake: true }]
          : []),
      ],
      capEaseRange(ctx),
      'Cap ease: how much longer the sleeve cap is than the armhole.',
    );
    if (byTemplate.has('under_sleeve')) {
      check(
        'sleeve_front_seam',
        'Two-piece sleeve front seam (top ↔ under)',
        [{ template: 'sleeve', edge: 'underarm_front' }],
        [{ template: 'under_sleeve', edge: 'front_seam' }],
        [-3, 3],
        'The front seams of the top and under sleeve are sewn together.',
      );
      check(
        'sleeve_back_seam',
        'Two-piece sleeve back seam (top ↔ under)',
        [{ template: 'under_sleeve', edge: 'back_seam' }],
        [{ template: 'sleeve', edge: 'underarm_back' }],
        [-3, 8],
        'The top sleeve back seam may be up to 8 mm longer (eased at the elbow).',
      );
    } else
      check(
        'underarm',
        'Sleeve underarm seams',
        [{ template: 'sleeve', edge: 'underarm_front' }],
        [{ template: 'sleeve', edge: 'underarm_back' }],
        [-3, 3],
        'Both underarm edges of the sleeve are sewn together.',
      );
    if (byTemplate.has('cuff'))
      check(
        'cuff',
        'Sleeve hem ↔ cuff',
        [{ template: 'sleeve', edge: 'hem' }],
        [{ template: 'cuff', edge: 'top', factor: 1 }],
        [15, 25],
        'The cuff is the sleeve hem (after pleats) plus its overlap.',
      );
    if (byTemplate.has('sleeve_band'))
      check(
        'band',
        'Sleeve hem ↔ band',
        [{ template: 'sleeve', edge: 'hem' }],
        [{ template: 'sleeve_band', edge: 'top' }],
        [-3, 3],
        'The gathered sleeve hem equals the band.',
      );
  }
  check(
    'waist_front',
    'Bodice ↔ skirt (front waist)',
    both(['bodice_front'], ['bodice_side_front'], 'waist'),
    [
      { template: 'skirt_front', edge: 'waist' },
      // G3: a gored skirt's half front is the centre gore half + one side gore.
      ...(byTemplate.has('skirt_side_front')
        ? [{ template: 'skirt_side_front', edge: 'waist' }]
        : []),
      ...kaliTerm(1),
    ],
    [-6, 6],
    'Bodice and skirt waists must match once darts and gathers are sewn.',
  );
  check(
    'waist_back',
    'Bodice ↔ skirt (back waist)',
    both(['bodice_back'], ['bodice_side_back'], 'waist'),
    [
      { template: 'skirt_back', edge: 'waist' },
      ...(byTemplate.has('skirt_side_back')
        ? [{ template: 'skirt_side_back', edge: 'waist' }]
        : []),
      ...kaliTerm(1),
    ],
    [-6, 6],
    'Bodice and skirt waists must match once darts and gathers are sewn.',
  );
  if (byTemplate.has('skirt_side_front')) {
    check(
      'gore_front',
      'Gore seams (centre front ↔ side front gore)',
      [{ template: 'skirt_front', edge: 'side' }],
      [{ template: 'skirt_side_front', edge: 'side_b' }],
      [-3, 3],
      'Neighbouring gores are sewn edge to edge.',
    );
    check(
      'gore_side',
      'Side seams (side front ↔ side back gore)',
      [{ template: 'skirt_side_front', edge: 'side' }],
      [{ template: 'skirt_side_back', edge: 'side' }],
      [-3, 3],
      'The side seam joins the front and back side gores.',
    );
  }
  if (kaliN) {
    check(
      'kali_front',
      'Kali seams (centre front kali ↔ kali)',
      [{ template: 'skirt_front', edge: 'side' }],
      [{ template: 'kali', edge: 'side_b' }],
      [-3, 3],
      'Neighbouring kalis are sewn edge to edge.',
    );
    check(
      'kali_kali',
      'Kali seams (kali ↔ kali)',
      [{ template: 'kali', edge: 'side' }],
      [{ template: 'kali', edge: 'side_b' }],
      [-3, 3],
      'Neighbouring kalis are sewn edge to edge.',
    );
  }
  if (byTemplate.has('bodice_front') && byTemplate.has('trouser_front')) {
    check(
      'waist_legs',
      'Bodice ↔ legs (waist)',
      [
        { template: 'bodice_front', edge: 'waist' },
        { template: 'bodice_back', edge: 'waist' },
      ],
      [
        { template: 'trouser_front', edge: 'waist' },
        { template: 'trouser_back', edge: 'waist' },
        ...(byTemplate.has('side_front') ? [{ template: 'side_front', edge: 'waist' }] : []),
      ],
      [-8, 8],
      'The legs join the bodice at the waist.',
    );
  }
  // (A gored skirt's side seam is between the side gores: checked as gore_side.)
  if (!byTemplate.has('bodice_front') && !byTemplate.has('skirt_side_front') && !kaliN)
    check(
      'skirt_side',
      'Skirt side seams (front ↔ back)',
      [{ template: 'skirt_front', edge: 'side' }],
      [{ template: 'skirt_back', edge: 'side' }],
      [-4, 4],
      'Front and back skirt side seams are sewn together.',
    );
  if (
    byTemplate.has('waistband') &&
    (byTemplate.has('trouser_front') || byTemplate.has('skirt_front'))
  ) {
    const legs = byTemplate.has('trouser_front');
    const st = spec?.style;
    const elastic = st && (st.waistbandType === 'elastic' || st.waistbandType === 'drawstring');
    const opens =
      st && ['fly_zip', 'side_zip', 'back_zip', 'front_buttons'].includes(st.closure) && !elastic;
    check(
      'waistband',
      'Waist ↔ waistband',
      legs
        ? [
            { template: 'trouser_front', edge: 'waist', factor: 2 },
            { template: 'trouser_back', edge: 'waist', factor: 2 },
            ...(byTemplate.has('side_front')
              ? [{ template: 'side_front', edge: 'waist', factor: 2 }]
              : []),
          ]
        : [
            { template: 'skirt_front', edge: 'waist', factor: 2 },
            { template: 'skirt_back', edge: 'waist', factor: 2 },
            ...(byTemplate.has('skirt_side_front')
              ? [
                  { template: 'skirt_side_front', edge: 'waist', factor: 2 },
                  { template: 'skirt_side_back', edge: 'waist', factor: 2 },
                ]
              : []),
            ...kaliTerm(4),
          ],
      [{ template: 'waistband', edge: 'long' }],
      !st || opens ? [25, 50] : [-6, 6],
      opens || !st
        ? 'The waistband is the finished waist plus the overlap.'
        : 'The band equals the waist (it pulls on; elastic inside).',
    );
  }
  if (byTemplate.has('collar') || byTemplate.has('collar_stand') || byTemplate.has('collar_band')) {
    const tpl = byTemplate.has('collar_stand')
      ? 'collar_stand'
      : byTemplate.has('collar_band')
        ? 'collar_band'
        : 'collar';
    check(
      'collar',
      'Neckline ↔ collar',
      [
        { template: F, edge: 'neck' },
        { template: B, edge: 'neck' },
      ],
      [{ template: tpl, edge: 'neck' }],
      [-8, 4],
      'The collar neck edge equals the half neckline.',
    );
  }
  if (byTemplate.has('trouser_front')) {
    check(
      'inseam',
      'Inseams (front ↔ back)',
      [{ template: 'trouser_front', edge: 'inseam' }],
      [{ template: 'trouser_back', edge: 'inseam' }],
      [-15, 3],
      'The back inseam may be slightly shorter (stretched when sewing).',
    );
    check(
      'outseam',
      'Outseams (front ↔ back)',
      [
        { template: 'trouser_front', edge: 'outseam' },
        ...(byTemplate.has('side_front') ? [{ template: 'side_front', edge: 'outseam' }] : []),
      ],
      [{ template: 'trouser_back', edge: 'outseam' }],
      [-5, 5],
      'Front and back side seams must match.',
    );
  }
  // G3: a bodice cut along a top line is faced along it.
  const topFaced = (byTemplate.get('facing_front')?.edges ?? []).some((e) => e.name === 'top');
  if (byTemplate.has('facing_front'))
    check(
      'facing',
      topFaced ? 'Top line ↔ front top facing' : 'Neckline ↔ front facing',
      [
        { template: F, edge: topFaced ? 'top' : 'neck' },
        // G3 part 2: a raglan sleeve carries part of the neckline.
        ...(!topFaced && hasEdge(['sleeve'], 'neck_front')
          ? [{ template: 'sleeve', edge: 'neck_front' }]
          : []),
      ],
      [{ template: 'facing_front', edge: topFaced ? 'top' : 'neck' }],
      [-2, 2],
      topFaced ? 'The top facing follows the top line.' : 'The facing follows the neckline.',
    );
  return out;
}

const round = (v: number) => Math.round(v * 10) / 10;
