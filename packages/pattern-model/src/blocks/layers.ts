import type { Layer } from '@ai-designer/garment-model';

import { type DraftPiece, edgeLength, mark, Outline, P, piece, rect } from './geom.js';
import type { Ctx } from './resolve.js';

/**
 * Layers (G6, ADR-112): underskirts, overskirts and capes drafted from the shell's own pieces — the
 * finished waist and length of its skirt, the length of its neckline — so they fit every skirt
 * shape (gored, kalis…) and every size. Each layer is its own part with its own fabric role.
 */

interface PartLike {
  pieces: DraftPiece[];
}
export interface LayerPart {
  key: string;
  name: string;
  pieces: DraftPiece[];
}

const SKIRT =
  /^(skirt_front|skirt_back|skirt_side_front|skirt_side_back|kali|frock_front|frock_back|peplum_front|peplum_back|tier_\d+)$/;

/** Finished length of a named edge over the whole garment (fold → ×2, else × cut quantity). */
function whole(pieces: readonly DraftPiece[], test: RegExp, edge: string): number {
  let t = 0;
  for (const p of pieces) {
    if (!test.test(p.template)) continue;
    const e = p.edges.find((x) => x.name === edge);
    if (!e) continue;
    const n = p.foldLine ? 2 : Math.max(1, p.cutQuantity);
    t += (edgeLength(p.outline, e) - e.intakeMm) * n;
  }
  return t;
}

const FABRIC_ROLE: Record<Layer['fabric'], string> = {
  self: 'main',
  sheer: 'sheer',
  tulle: 'tulle',
  net: 'net',
  lining: 'lining',
  contrast: 'contrast',
};

/** The layers of a garment as parts (in style order); notes say what could not be drafted. */
export function draftLayers(ctx: Ctx, parts: readonly PartLike[]): LayerPart[] {
  const layers = ctx.style.layers ?? [];
  if (!layers.length) return [];
  const all = parts.flatMap((p) => p.pieces);
  // The skirt's finished waist and its length below the waist (the skirt piece's own height).
  const waist = whole(all, SKIRT, 'waist');
  const skirtFront = all.find((p) => p.template === 'skirt_front' || p.template === 'frock_front');
  const skirtL = skirtFront
    ? Math.max(...skirtFront.outline.map((q) => q.y)) -
      Math.min(...skirtFront.outline.map((q) => q.y))
    : 0;
  const neck = whole(all, /^(front|back|bodice_front|bodice_back)$/, 'neck');
  const out: LayerPart[] = [];
  for (const layer of layers) {
    const role = FABRIC_ROLE[layer.fabric];
    const sheerNote =
      layer.fabric === 'sheer' ? ['Sheer fabric: French seams, narrow rolled hem'] : [];
    if (layer.kind === 'underskirt' || layer.kind === 'overskirt') {
      if (!waist || !skirtL) {
        ctx.notes.push(
          `${layer.kind === 'underskirt' ? 'Underskirt' : 'Overskirt'}: the garment has no skirt to attach it to`,
        );
        continue;
      }
    }
    if (layer.kind === 'underskirt') {
      const L = Math.round(layer.lengthMm ?? skirtL - (ctx.kids ? 30 : 50));
      const pieces: DraftPiece[] = [];
      let top = waist;
      let y = 0;
      for (let t = 0; t < layer.tiers; t++) {
        const h = Math.round(t === layer.tiers - 1 ? L - y : L / layer.tiers + 40);
        const w = Math.round(top * layer.fullness);
        pieces.push(
          piece(
            `underskirt_tier_${t + 1}`,
            `Underskirt tier ${t + 1}`,
            rect(w / 2, h, ['top', 'side', 'bottom', 'side_b']),
            {
              cutQuantity: 2,
              fabricRole: role,
              grainline: { from: P(30, 20), to: P(30, Math.max(40, h - 20)) },
              markings: [
                mark(
                  'gather',
                  [P(15, 0), P(w / 2 - 15, 0)],
                  t === 0
                    ? `gather to the waist (${Math.round(waist)} mm)`
                    : 'gather to the tier above',
                ),
              ],
              notes: [
                `Cut 2 (front and back halves) in ${layer.fabric}; ${t === 0 ? 'sewn into the waist seam' : `sewn ${Math.round(h * 0.25)} mm up under the tier above`}`,
              ],
              inputs: { width: w, height: h },
            },
          ),
        );
        top = w;
        y += h - 40;
      }
      out.push({ key: `layer_${layer.id}`, name: 'Underskirt', pieces });
      continue;
    }
    if (layer.kind === 'overskirt') {
      const L = Math.round(layer.lengthMm ?? skirtL);
      const open = layer.open === 'front';
      const pieces: DraftPiece[] = [];
      for (const front of [true, false]) {
        const qw = waist / 4;
        const tpl = front ? 'overskirt_front' : 'overskirt_back';
        const name = front ? 'Overskirt front' : 'Overskirt back';
        const split = front && open;
        const centre = front ? (open ? 'front_edge' : 'cf') : 'cb';
        if (layer.shape === 'gathered') {
          const w = Math.round(qw * layer.gather);
          const o = new Outline(P(0, 0));
          o.line('waist', P(w, 0)).line('side', P(w, L)).line('hem', P(0, L));
          const sh = o.close(centre);
          sh.edges.find((e) => e.name === 'waist')!.intakeMm = w - qw;
          pieces.push(
            piece(tpl, name, sh, {
              cutQuantity: split ? 2 : 1,
              mirrored: split,
              foldLine: split ? null : { from: P(0, 0), to: P(0, L) },
              fabricRole: role,
              grainline: { from: P(w * 0.5, 40), to: P(w * 0.5, L - 40) },
              markings: [
                mark('gather', [P(15, 0), P(w - 15, 0)], `gather to ${Math.round(qw)} mm`),
              ],
              notes: [
                split
                  ? 'Cut 2 (pair); the centre-front edges are hemmed — open at the front'
                  : 'Cut 1 on the fold',
                'Sewn into the waist seam over the skirt',
                ...sheerNote,
              ],
              inputs: { length: L, gatherRatio: layer.gather },
            }),
          );
        } else {
          const f = layer.shape === 'circle' ? 1 : 0.5;
          const r = waist / (2 * Math.PI * f);
          const sweep = qw / r;
          const at = (rad: number, a: number) => P(rad * Math.sin(a), rad * Math.cos(a) - r);
          const steps = 16;
          const wpts = Array.from({ length: steps + 1 }, (_, i) => at(r, (sweep * i) / steps));
          const hpts = Array.from({ length: steps + 1 }, (_, i) =>
            at(r + L, sweep * (1 - i / steps)),
          );
          const o = new Outline(wpts[0]!);
          o.poly('waist', wpts.slice(1)).line('side', hpts[0]!).poly('hem', hpts.slice(1));
          const sh = o.close(centre);
          pieces.push(
            piece(tpl, name, sh, {
              cutQuantity: split ? 2 : 1,
              mirrored: split,
              foldLine: split ? null : { from: wpts[0]!, to: hpts[steps]! },
              fabricRole: role,
              grainline: { from: at(r + 40, sweep * 0.05), to: at(r + L - 40, sweep * 0.05) },
              notes: [
                split ? 'Cut 2 (pair); open at the front' : 'Cut 1 on the fold',
                `${layer.shape === 'circle' ? 'Full' : 'Half'} circle over the skirt: waist radius ${Math.round(r)} mm; let it hang 24 h`,
                ...sheerNote,
              ],
              inputs: { radius: r, length: L },
            }),
          );
        }
      }
      out.push({ key: `layer_${layer.id}`, name: 'Overskirt', pieces });
      continue;
    }
    if (layer.kind === 'drape') {
      const base = all.find((p) => p.template === layer.piece);
      if (!base) {
        ctx.notes.push(`Drape: the garment has no piece "${layer.piece}" to ruche`);
        continue;
      }
      out.push({
        key: `layer_${layer.id}`,
        name: 'Drape',
        pieces: [drapePiece(base, layer, role)],
      });
      continue;
    }
    // Cape from the neckline.
    if (!neck) {
      ctx.notes.push(
        'Cape: the garment has no neckline to attach it to (strapless tops: add straps first)',
      );
      continue;
    }
    const m = ctx.m;
    const L = Math.round(
      layer.lengthMm ??
        {
          shoulder: m.shoulder + 40,
          elbow: Math.round(m.arm_length * 0.5),
          waist: m.back_length - 20,
          hip: m.back_length + m.waist_to_hip - 20,
          knee: m.back_length + m.waist_to_knee,
          floor: m.back_length + m.waist_to_floor - 30,
        }[layer.length],
    );
    const f = layer.fullness === 'circle' ? 1 : 0.5;
    const ri = neck / (2 * Math.PI * f);
    // One half (centre back or centre front on the fold, the opening's edge free).
    const sweep = Math.PI * f;
    const at = (rad: number, a: number) => P(rad * Math.sin(a), rad * Math.cos(a));
    const steps = 24;
    const inner = Array.from({ length: steps + 1 }, (_, i) => at(ri, (sweep * i) / steps));
    const outer = Array.from({ length: steps + 1 }, (_, i) => at(ri + L, sweep * (1 - i / steps)));
    const fold = layer.open === 'front' ? 'cb' : 'cf';
    const o = new Outline(inner[0]!);
    o.poly('neck', inner.slice(1)).line('front_edge', outer[0]!).poly('hem', outer.slice(1));
    const sh = o.close(fold);
    out.push({
      key: `layer_${layer.id}`,
      name: 'Cape',
      pieces: [
        piece('cape', 'Cape', sh, {
          cutQuantity: 1,
          foldLine: { from: inner[0]!, to: outer[steps]! },
          fabricRole: role,
          grainline: { from: at(ri + 40, 0.02), to: at(ri + L - 40, 0.02) },
          notes: [
            `Cut 1 on the fold at centre ${layer.open === 'front' ? 'back' : 'front'}; open at centre ${layer.open}`,
            `${layer.fullness === 'circle' ? 'Full' : 'Half'} circle: neck radius ${Math.round(ri)} mm; sewn into the neckline with the facing (or bound)`,
            ...sheerNote,
          ],
          inputs: { neckRadius: ri, length: L, cape: f },
        }),
      ],
    });
  }
  return out;
}

/**
 * Ruching (G6 part 2): the base piece lengthened (gathered into the side seams — and the centre,
 * when it is a seam) or widened (gathered at the top and bottom) by the gather ratio. Darts become
 * gathers; the base is kept as the foundation the drape is sewn to.
 */
function drapePiece(
  base: DraftPiece,
  layer: Extract<Layer, { kind: 'drape' }>,
  role: string,
): DraftPiece {
  const g = layer.gather;
  const side = layer.direction === 'side_seams';
  const top = Math.min(...base.outline.map((q) => q.y));
  const map = (q: { x: number; y: number }) =>
    side ? P(q.x, top + (q.y - top) * g) : P(q.x * g, q.y);
  const outline = base.outline.map(map);
  const len = (o: typeof outline, e: { from: number; to: number }) => edgeLength(o, e);
  const gatherEdges = side
    ? ['side', 'side_mirror', ...(base.foldLine ? [] : ['cf', 'cb', 'princess'])]
    : ['neck', 'top', 'waist', 'hem', 'neck_mirror', 'waist_mirror', 'hem_mirror'];
  const edges = base.edges.map((e) => {
    const extra = gatherEdges.includes(e.name)
      ? Math.max(0, len(outline, e) - len(base.outline, e))
      : 0;
    return { ...e, intakeMm: e.intakeMm + extra };
  });
  const markings = edges
    .filter((e) => e.intakeMm > 1)
    .map((e) => {
      const pts = [outline[e.from]!, outline[e.to]!];
      return mark('gather', pts, `gather to ${Math.round(len(outline, e) - e.intakeMm)} mm`);
    });
  const n = base.foldLine ? 'on the fold' : `× ${base.cutQuantity}`;
  return {
    ...base,
    template: `${base.template}~drape`,
    name: `${base.name} drape`,
    outline,
    edges,
    markings,
    fabricRole: role,
    grainline: base.grainline
      ? { from: map(base.grainline.from), to: map(base.grainline.to) }
      : null,
    foldLine: base.foldLine ? { from: map(base.foldLine.from), to: map(base.foldLine.to) } : null,
    notes: [
      `Ruched drape over ${base.name} (cut ${n}): gathered ${side ? 'into the side seams' : 'at the top and bottom'} × ${g}`,
      `${base.name} stays as the foundation (cut it again in lining or power mesh)`,
      'Make a toile: ruching depends on the fabric',
    ],
    inputs: { drape: side ? 1 : 2, gather: g },
    status: 'needs_review',
  };
}
