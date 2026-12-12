# AI design interpretation for complex fashion (component 1) — assessment and plan

Owner request (2026-12-01). The first component turns a **sketch**, a **photo** or a **fabric** into
a design the editor opens. It handles everyday outfits (a shirt and trousers, a top and a skirt)
reasonably well. It must now handle what professional designers make for competitions, runways
and experimental collections: draped textiles (a saree), layered and overlapping sections,
asymmetry, structural pieces, mixed materials, heavy surface work. It must **keep the designer's
intent** and not force a design into a standard garment.

## 1. How it works today (code)

| Step              | Where                                              | What it does                                                                                                                                                                                                                                                            |
| ----------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Photo start       | `design-ai/src/starts.ts` `photoToSketchPrompt`    | The image model **redraws the photo as a technical flat**: black lines, garment on its own, _laid flat and symmetrical_, separate garments drawn one above the other, no colour or texture. The rest of the pipeline reads this redrawing, not the photo.               |
| Fabric start      | `starts.ts`                                        | Reads the fabric and suggests 3–4 garments; the chosen one is drawn, then redrawn as a line sketch.                                                                                                                                                                     |
| Pass 1, classify  | `sketch.ts` `readSketch` → `sketch_classify`       | Wearer (male / female / unisex, adult / child), body sections (**upper / lower / full** only), **1–4 garments**, each one of **27 fixed types**. An unknown type is coerced by keyword, otherwise to **`top`**: a saree, a cape, a corset or a harness becomes a "top". |
| Pass 2, checklist | `sketch_details`                                   | Per garment, answers a fixed checklist (collar, sleeve, closure, pockets, skirt shape, ruffles…) from allowed values. Anything else goes into up to 20 free-text `details` strings.                                                                                     |
| Drafting          | `specFromSketch` → `pattern-model` `draftPattern`  | Maps each garment to one of **7 block families** (top, jacket, dress, skirt, trousers, jumpsuit, dungarees) and drafts exact pieces from a size chart. The AI never draws geometry.                                                                                     |
| Older path        | `analyzer.ts` + `analysis-schema.ts` (ADR-056/057) | Component decomposition with traced outlines (editable vector reconstruction). Its system prompt still says it helps "people who are NOT fashion professionals".                                                                                                        |

## 2. Why complex designs fail

1. **Information is thrown away before the AI reads it.** The photo is flattened into a symmetrical
   black-line flat: drape, folds, layering, sheen, transparency, colour and asymmetry are gone.
2. **Closed vocabulary.** 27 garment types and 3 body sections; anything else collapses to `top`.
   No notion of a draped textile, a layer, an overlay, a structural element or an attachment.
3. **No relations.** Garments are a flat list (max 4). Nothing says "the pallu crosses the left
   shoulder over the blouse", "the cape is attached at the shoulder seams", "three tulle layers
   under the satin skirt".
4. **The checklist only asks about known options.** What makes a couture piece special lands in
   loose text strings that nothing downstream uses (not the editor, the look or the tech pack).
5. **The engine can only draft blocks.** Even a perfect reading of a saree has nowhere to go,
   because draping is not drafting.

## 3. Target: read first, then map

Split the component into two layers, so that **understanding no longer depends on what the engine
can draft**:

### A. Design reading (new, primary)

A professional fashion-design interpretation of the **original images** (photo, sketch, several
views, fabric swatches, the designer's notes). It is one structured result:

- **Look:** wearer, silhouette (shape words and proportions), symmetry, overall concept / intent
  in the designer's terms, occasion (runway, competition, bridal, ready-to-wear).
- **Elements**, as a tree ordered from the body outwards. Each element has:
  - a **kind**: `constructed_garment` (bodice, skirt, trousers, jacket… — free-text type plus the
    nearest engine type and how well it fits), `draped_textile` (saree, dupatta, toga, sarong,
    stole: length × width, how it is wrapped, pleated and draped), `panel_or_overlay` (cape,
    train, overskirt, apron, godets, peplum, asymmetric panel), `structure` (corset, boning,
    cage, crinoline, hoops, wire, padding), `attachment` (belt, sash, harness, detachable collar),
    `surface` (embroidery, beading, appliqué, sequins, ruffles, fringe, feathers, cut-work);
  - **position and relations:** layer order, attached to / layered over / wraps around / emerges
    from, left / right / both, front / back;
  - **construction techniques:** gathering, pleating (type, direction, count), smocking, draping,
    quilting, bias cut, raw edges…;
  - **materials:** per element (weight, drape, sheen, transparency, texture, colour, print), linked
    to the uploaded fabrics;
  - **proportions and estimates** (lengths relative to the body, mm estimates marked as estimates);
  - **traced outline** on the image (the ADR-057 reconstruction format) for anything not drafted;
  - **confidence** and what is not visible.
- **Questions for the designer** where the images are ambiguous (hidden back, how a drape is
  anchored, what is under an overlay), instead of guessing.

Several passes: (1) the look and the element tree; (2) per-element detail with crops of its
region; (3) a consistency check (does the tree explain everything visible? are layers and
relations coherent?). It uses the strongest vision model configured. Photos are read directly:
the line sketch is still drawn as a **view**, but no longer replaces the photo.

### B. Mapping into the editor (no forcing)

Each element goes to the closest faithful representation, and says which one it got:

| Element                                       | Becomes                                                                                                                                                                                              |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Constructed garment that matches a block well | Drafted pieces as today (+ the reading's differences listed as "to adjust").                                                                                                                         |
| Draped textile                                | A **flat textile piece** (rectangle or shaped length with real dimensions) plus **drape instructions** (pleat count and depth, wrap order, anchor points), shown on the canvas and in the tech pack. |
| Panel / overlay / unconventional shape        | An **editable free-form piece** from the traced outline, scaled to the body measurements, marked "free-form, check".                                                                                 |
| Structure                                     | A piece or a note with its materials (boning channels, cage) — flagged for the pattern maker.                                                                                                        |
| Attachment / surface                          | Trims, marks and notes on the pieces they belong to, and Materials entries.                                                                                                                          |
| Anything left                                 | Kept in the **design brief**.                                                                                                                                                                        |

The full reading is saved with the design as its **design brief**. The editor shows it (element
tree, layers, intent, open questions). The preview look prompt and the tech pack ("Design
intent", "Construction notes", "Open questions") use it. **Nothing the reading says is lost, even
when the engine cannot draft it yet.**

### C. Review before drafting

The existing review page shows the element tree: rename, change kind, fix layers and relations,
answer the questions, and choose "draft as block / free-form / keep as note" per element. Then the
editor opens.

### D. Quality

- An evaluation set of complex references with expected readings (saree, lehenga with dupatta,
  corset gown with tulle layers, asymmetric draped dress, caped runway look, layered
  avant-garde piece, plus today's simple sets so nothing regresses). Scored automatically per pass
  with the fake provider for CI, and on demand against the real models.
- Prompts written for professionals (the old "NOT fashion professionals" wording goes).

## 4. Build order (proposal)

1. **A + brief** — the design reading (passes, schema, prompts), saved as the design brief and
   shown in the editor. The current drafting keeps working for the matched garments, so the
   workflow stays intact. _(L)_
2. **C** — the review page shows and edits the element tree and the questions. _(M)_
3. **B** — draped textile pieces + drape instructions, free-form pieces from outlines, structures
   and surfaces mapped; tech pack and look use the brief. _(L)_
4. **D** — the evaluation set and scoring; prompt tuning against it. _(M, ongoing)_

## 5. Status

- Parts 1–2 **done** (ADR-101): the design reading with its check pass, the brief, the review on the
  review page and the editor's Brief tab; photos read directly.
- Part 3 **done** (ADR-102): free-form elements become their own pieces (draped textiles as flat
  lengths with drape instructions, others traced from the design and scaled); the tech pack has a
  "Design intent & construction" section; the look prompt uses the brief.
- Part 4 — **harness done** (ADR-103): `tests/eval/reading/cases.json` (9 looks: saree, lehenga +
  dupatta, corset tulle gown, cape, asymmetric drape, toga, avant-garde layers, and two everyday
  sets), the scorer `design-ai/src/reading-eval.ts` (CI with the fake provider) and
  `pnpm eval:reading` for real models. **Pictures pending**: Wikimedia is not reachable from the
  build environment (network allow-list); see `tests/eval/reading/README.md`. Prompt tuning
  follows the first real run.

## 6. Decisions (owner, 2026-12-01)

- **First build: 1 + 2** — the design reading saved as the brief and shown in the editor, and the
  review step. Part 3 (draped / free-form pieces) follows.
- **Photos: the original photo is read directly**; the redrawn line sketch is kept as an extra view.
- **Unmatched elements: free-form editable pieces** (traced, scaled, marked "check"); a draped
  textile becomes a flat fabric length with drape instructions — built in part 3. Until then such
  elements are kept in the brief and chosen as "free-form" in the review.
- **Evaluation images: collected by us** (freely licensed photos and drawn sketches); the owner
  may add his own later.
