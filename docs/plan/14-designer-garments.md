# Designer garments — round 3 (G1–G7): beyond simple tops and bottoms

**Start phrase:** "Continue designer garments" → read `CLAUDE.md`, `PROGRESS.md` (latest session
entry) and this file, then build the next request whose status is not done (G4 as of 2026-12-12),
following the "Handoff for the next session" section below. Next: **G4** (Indian ethnic families) — needs the owner's Indian size chart source first.

Received 2026-12-12. **Goal (owner):** the platform works well for garments with a clear upper and
lower part (shirt + trousers, blouse + skirt). Make it useful for **fashion designers**: Western
one-piece dresses and gowns, Indian ethnic wear, and complex designer sketches (asymmetry, drapes,
overlays, capes). Test set: the 198 images in `samples/` (see [`samples/CATALOG.md`](../../samples/CATALOG.md)).

> Status: **accepted** by the owner on 2026-12-12 (answers below). G1 built (ADR-101) — its baseline
> run needs the owner (real AI calls). R4 part 2 still waits for the owner's message; I22 stays paused.

## Why the current system stops at simple garments

It is not a top/bottom limit — dresses and jumpsuits are drafted today. The limits are
(see [`how-it-works/08-limits-and-levers.md`](../how-it-works/08-limits-and-levers.md)):

1. **Seven families** (`PatternFamilies`): dress, top, skirt, trousers, jumpsuit, jacket, dungarees.
   No kurta, choli, lehenga, sherwani, waistcoat, coat, saree, cape.
2. **Closed option lists** in `pattern-spec.ts` (6 necklines, 5 sleeve styles, 9 skirt shapes, one
   set-in sleeve, one waist position). Anything else is "details: add by hand".
3. **Manual edits do not replay.** The editor has the right tools (cut along line, slash and spread,
   dart moves, unfold — ADR-068/070), but the AI never uses them and a hand edit is only _kept_ on a
   redraft or size change, not _re-applied_.
4. **Reading assumes one realistic figure.** Head-to-body ratio decides adult/child; one outfit per
   analysis; no handling of design sheets, headless dress forms, back views or callout notes.

## What the samples contain (estimate from looking, not from running the pipeline)

| Tier                               | Meaning                                                                  | Count |
| ---------------------------------- | ------------------------------------------------------------------------ | ----- |
| **A** — works today                | existing families and options cover it (small tweaks at most)            | 41    |
| **B** — new options / blocks       | sweetheart, strapless, halter, corset, mermaid, ball gown, waistcoat…    | 43    |
| **I** — Indian ethnic              | lehenga + choli, kurta, anarkali, sharara/palazzo, saree, sherwani       | 35    |
| **C** — style recipes needed       | asymmetry, cascades, overskirts, capes, wrap/draped panels as cut pieces | 45    |
| **D** — sculptural / heavy draping | ruched gowns, petals, giant bows, rosettes — approximate + toile         | 22    |
| **S** — design sheet / collage     | several designs in one image (each design inside falls into a tier)      | 12    |

Most frequent features not in the vocabulary today: **strapless / sweetheart / corset bodice**,
**off-shoulder**, **halter**, **one-shoulder**, **mermaid / trumpet**, **ball gown with petticoat**,
**train**, **high slit**, **princess seams**, **capes and cape sleeves**, **cascade ruffles /
overskirts**, **ruching**; for Indian wear **kali panels**, **choli**, **dupatta**, **side slits**,
**mandarin long jackets**; for men **waistcoat**, **double-breasted**, **shawl / peak lapel**,
**overcoat**, **harem pants**.

Input problems seen: 12 multi-design sheets; ~15 headless dress forms (age/gender cannot come from
head ratio); chibi/anime figures (big heads → would be read as children); back views and handwritten
callouts in the same image (`women-sketch 29, 30, 41`, `man-sketch 25, 26, 36`); photos and flat-lays
full of accessories (bags, shoes, perfume, jewellery); two exact duplicates
(`women-outfit 18 = 19`, `man-sketch 32 = 33`); one file without extension (`women-sketch/women (1)`).

## Requests and build order

| #   | Request                                                                                        | Size | Unlocks        | Status                   |
| --- | ---------------------------------------------------------------------------------------------- | ---- | -------------- | ------------------------ |
| G1  | Test set + evaluation harness: catalog, expected readings, scorecard per tier                  | S    | measuring all  | done                     |
| G2  | Reading designer inputs: design sheets, dress forms, art styles, back views, notes             | M    | all tiers      | done                     |
| G3  | Western dress & gown vocabulary (necklines, corset, princess, mermaid, ball gown, train, slit) | L    | tier B (women) | done                     |
| G4  | Indian ethnic families (kurta/anarkali, choli, lehenga, bottoms, sherwani, dupatta, saree)     | L    | tier I         | done                     |
| G5  | **Style recipes** (ADR): replayable, body-anchored pattern changes; AI may output them         | XL   | tier C         | done                     |
| G6  | Layers, overlays and drapes (lining, tulle, overskirt, cape, ruching, sculptural trims)        | L    | tier C/D       | part 1 done; part 2 next |
| G7  | Men's tailoring gaps (waistcoat, double-breasted, shawl/peak lapel, overcoat, harem pants)     | M    | tier B (men)   | done                     |

Order (owner, 2026-12-12): **G1 → G2 → G7 → G3 → G4 → G5 → G6.**
Projected coverage of the test set: today ≈ 20 % (A); after G3+G4+G7 ≈ 60 % (A+B+I); after G5 ≈ 80 %;
D stays "approximate pattern + needs a toile".

## Requirements

### G1 — Test set and evaluation harness

- ✅ `samples/CATALOG.md`: every image with view type, tier and a description. Owner may correct
  tiers; duplicates are marked (`women-outfit 18 = 19`, `man-sketch 32 = 33`).
- ✅ `samples/expected.json`: per sample the audience, the garments in the **target** vocabulary
  (kurta, choli, lehenga, sherwani, waistcoat, coat, cape, saree, dupatta + today's families) and
  the expected features (62-word list in `design-ai/src/sketch-eval.ts`). A test checks the file
  parses and every image exists.
- ✅ `design-ai/src/sketch-eval.ts` (pure, tested): per sample — audience right, garment count right,
  nearest-family recall, and for each feature `option` (drafted) · `flagged` (add by hand) ·
  `described` (only in the description) · `missing` (silently dropped); scorecard per tier and the
  most-dropped features.
- ✅ `pnpm eval:sketches` (`design-ai/scripts/eval-sketches.mjs`): owner-run developer tool (not a
  product feature, not CI). Filters `--folder`, `--tier`, `--ids`, `--limit`; real providers need
  `--yes`; `--provider fake` is a free smoke run. Output `samples/eval-runs/<stamp>-<provider>/`
  (`summary.md` committed, readings git-ignored).
- ⏳ **Baseline run (owner):** `pnpm eval:sketches --yes` with the `.env` key — about 396 calls.
  Paste the scorecard below; rerun after each request.

#### Results

| Run      | Provider / model | A   | B   | I   | C   | D   | S   | Notes |
| -------- | ---------------- | --- | --- | --- | --- | --- | --- | ----- |
| baseline | _pending_        |     |     |     |     |     |     |       |

### G2 — Reading designer inputs (levers A and B, `design-ai/src/sketch.ts`) — ✅ built (ADR-103)

- **Design sheets:** pass 1 returns `designs[]` with a bounding box each when the image holds more
  than one design; the review page asks the user to pick one (crop) before pass 2. Collages of
  products are treated the same.
- **Figure type:** pass 1 reports `figure`: realistic · fashion croquis · dress form (no head) ·
  flat drawing · stylised (chibi/anime) · photo. Age is estimated from head ratio **only** for
  realistic figures and photos; otherwise adult unless the user says otherwise (note shown).
- **Views and notes:** back views and detail callouts in the same image are used as extra views;
  handwritten/printed notes are read (OCR by the model) and added to the hint ("Linen blazer —
  unlined", "Front wrap detail").
- **Ignore accessories** (bags, shoes, jewellery, hats, phones, perfume) — never garments.
- **Honest leftovers:** `details` becomes structured `unsupported[]` = { feature, where on the
  garment, suggested tool or recipe step } and is shown prominently on the review page.

### G3 — Western dress and gown vocabulary (levers C → A → B → D) — ✅ built (part 1 ADR-105, part 2 ADR-106)

**Part 1 (built):** sweetheart, strapless, off-shoulder, halter, high neck, plunge, keyhole; straps; waist
natural / empire / dropped / basque; gored, trumpet, mermaid, ball gown (+ petticoat, horsehair braid);
high-low, train, slit; bell, flutter, cape sleeves; BOM notions. **Part 2 (built, ADR-106):** princess seams (from
shoulder or armhole), corset bodice (panels + boning channels + lining, lacing or back zip), one-shoulder
(left / right, the front unfolded), cowl (bias), raglan and kimono sleeves.

- Necklines / top lines: `sweetheart`, `strapless_straight`, `off_shoulder`, `halter`,
  `one_shoulder` (left/right), `high_neck`, `plunge`, `cowl` (simple, bias), `keyhole`.
- Bodice: `corset` (princess panels + boning channels + lining, optional lacing/back zip),
  `princess` seams (from shoulder or armhole), waist position `natural | empire | dropped | basque`
  (V-point waist), straps (spaghetti / wide).
- Skirts: `mermaid` / `trumpet` (fitted to a flare point + godets or flared panels), `ball_gown`
  (gored panels, very full, petticoat layer), `gored` (n panels), hem `high_low`, `train`
  (none / sweep / court / chapel), `slit` (side / front, height).
- Sleeves: `cap`, `flutter`, `cape_sleeve`, `bell`, sheer long sleeve; `raglan` and `kimono`
  (already listed in limits).
- Checklist questions + visual cues for each; flats (ADR-065) and tech pack labels; BOM picks up
  boning, lining, horsehair braid, petticoat tulle.

### G4 — Indian ethnic families (new families + size notes) — ✅ built (part 1 ADR-107, part 2 ADR-108)

**Part 1 (built, ADR-107):** kurta (straight / A-line / flared / anarkali), kurta necks
(`round_slit`, `v_placket`, mandarin with half placket), side slits; choli (under-bust length, darts
from the hem, front / back hooks, deep U or tie back with dori + latkans, cups); kali skirts
(lehenga, anarkali kurta, anarkali dress) with ghera and can-can; Indian size standard `in`
(provisional: bust / chest in inches, the rest from the body chart). Built as `topType` values and a
skirt shape, not new families (like G7). **Part 2 (built, ADR-108):** bottoms as leg shapes (churidar, salwar, sharara, gharara, dhoti;
palazzo = extra wide), men's jacket kinds (sherwani / achkan, bandhgala, nehru jacket), dupatta and
saree as spec `textiles` listed in the bill of materials (a saree reading drafts the choli and a
petticoat).

- `kurta`: straight / A-line / **anarkali** (fitted bodice + n kali panels to floor), lengths
  short-kurti…floor, side slits (height), neck styles incl. `round_slit`, `v_placket`, `mandarin`.
- `choli` / blouse: short fitted bodice, bust darts or princess, back or front opening (hooks),
  optional cups and padding; crop length; backless / tie-back.
- `lehenga`: kali panels (count, flare), waistband with drawstring or hooks + side opening,
  can-can layer, optional tiers and latkan placements.
- Bottoms (trouser block variants): `churidar` (bias, extra length, ruched ankle), `salwar`,
  `palazzo`, `sharara` (flare from knee), `gharara` (joint at knee), `dhoti` (draped look, drafted as
  pleated front panel), harem.
- Men: `sherwani` / `achkan` / `bandhgala` (jacket kinds: long, mandarin collar, side slits,
  hidden or button placket), `nehru_jacket` (waistcoat with mandarin collar), kurta, churidar,
  dhoti.
- `dupatta` and `saree` as **textile items**, not pattern pieces: length × width, border, finish
  (tassels, lace) → BOM; saree = blouse pattern + petticoat pattern + fabric length. Pre-stitched
  saree later.
- Size: **Indian size charts** (owner, 2026-12-12) — a size standard `in` (women XS–3XL / 28–44,
  men 36–48, kids by age) with measurements from an Indian body survey; source to confirm with the
  owner before drafting values.

### G5 — Style recipes — ✅ built (ADR-109, ADR-110, ADR-111)

**Part 1 (built, ADR-109):** the design (ADR-109 amends ADR-102), `style.recipe` with anchors
(seam fractions, landmarks, offsets), the engine applying `style_line`, `move_dart`,
`add_fullness`, `unfold`, `reshape`, `extension` inside the drafting (so every size, grading, BOM,
flat and check replays it), recipe parts grouped with their piece (`partOf`), the editor's Recipe
list (accept, reorder, remove). **Part 2 (built, ADR-110):** `add_panel` (ruffle, cascade, godet along a line; flats draw them),
`join`, and AI-proposed steps for `unsupported[]` features (validated, always `proposed`).
**Part 3 (built, ADR-111):** a construction-tool edit of a drafted piece can be kept as a recipe
step ("Keep as a step" bar; anchors found from the tool's points; checked to replay); the scorecard
counts AI-proposed steps. The C-tier run with real AI is the owner's.
Overlays (overskirt, cape) belong to G6 layers.

- A garment = family block **+ an ordered list of recipe steps**, stored in the spec and replayed
  on every redraft, size change and grading.
- Steps reuse the existing construction code (`pattern-model/src/cad/construct.ts`, ADR-068/070):
  `style_line` (cut a piece along a line), `move_dart_to` (into a seam or line),
  `add_fullness` (slash and spread, amount, pivot), `unfold` (asymmetry: left and right differ),
  `reshape_hem` / `reshape_neckline` (curve through anchored points), `add_panel` (cascade ruffle,
  godet, overlay or drape piece sewn along a line), `join_pieces`, `add_extension`.
- **Anchors**, not coordinates: every point is a body landmark (CF neck, SNP, shoulder point, bust
  point, waist side, hip CF, knee…) or a fraction along a named seam, so a step means the same on
  every size.
- The editor records a hand edit as a recipe step when it maps to one (otherwise it stays a kept
  hand edit, as today).
- The AI may answer with recipe steps for features outside the options (G2 `unsupported[]`),
  limited to the step list and anchors; validated before drafting; status `proposed`, never
  `confirmed` (rule 3).
- Done when: the C-tier samples in the catalog get a pattern whose flats match the sketch
  silhouette, and a size change keeps every recipe step.

### G6 — Layers, overlays and drapes — part 1 ✅ built (ADR-112)

**Part 1 (built, ADR-112):** `style.layers` — underskirt (tulle / net tiers), overskirt (gathered,
half / full circle, closed or open at the front), cape (half / full circle from the neckline, open
at the front or back, shoulder…floor), each its own part and fabric, drafted from the shell's waist,
length and neckline; flats draw overskirt and cape over the shell; reading and editor form.
**Part 2 (next):** ruching / draped bodices and sculptural trims (below).

- A garment can have **layers**: shell, lining, underlayer (tulle / can-can / petticoat), overlay
  (sheer cape, overskirt, peplum-overlay), each with its own pieces, fabric and attachment seam.
- **Capes** (shoulder-attached, neck-attached, cape sleeves) as a part.
- **Ruching / draped bodices:** a fitted base piece plus a drape piece = the base widened by a
  gather ratio along chosen seams (slash and spread), with gathering marks; status
  `needs_review` + "make a toile" note in the tech pack.
- **Sculptural trims** (giant bows, petals, rosettes, 3D flowers): trim components with an
  approximate piece set and placement; always `needs_review`.

### G7 — Men's tailoring gaps — ✅ built (ADR-104)

Built as jacket kinds (`waistcoat`, `overcoat`) instead of a new family — see ADR-104.

- `waistcoat` family (single/double-breasted, V depth, welt pockets, back belt, lining back).
- Jackets: `double_breasted`, lapels `shawl` / `peak` / `notched`, `overcoat` length with two-piece
  sleeve (already listed in limits).
- Trousers: `harem`, extra-wide leg; double waistband / side adjusters.

## Answers (owner, 2026-12-12: "Yes to all")

1. **Order:** G3 (Western gowns) before G4 (Indian ethnic) — the recommended order was taken.
2. **Style recipes (G5):** approach agreed (ADR-102, direction); the full design is written when G5
   starts.
3. **Sizes:** Indian size charts **are** needed — part of G4 (lever E, `blocks/sizes.ts`; a size
   standard `in` next to UK/US/EU, ADR-067).
4. **Tier D:** approximate pattern + "needs a toile" (status `needs_review`) is acceptable.
5. **Evaluation runs:** the organisation's configured routing (`.env`: Gemini flash first) for the
   baseline; no separate budget was named — the harness prints the call count and needs `--yes`.

## Handoff for the next session (2026-12-13, after G6 part 1)

- **G6 part 1 is built** (ADR-112) and committed in the owner's folder. Owner to try: Style tab →
  Layers → + Overskirt / + Underskirt / + Cape on a dress (fabric, shape, opening, length); the BOM
  lists the sheer / tulle fabric.
- **Next: G6 part 2** — (1) **ruching / draped bodices**: a layer or recipe-like option that adds a
  drape piece = the base piece (bodice front, skirt front) widened by a gather ratio along chosen
  seams (reuse `spreadFrom` / `addFullness`), gathering marks on both seams, the base kept as the
  lining / foundation; status `needs_review` + "make a toile" note; flats: gather lines across the
  drape; (2) **sculptural trims** (giant bow, petals, rosettes, 3D flowers): trim components with an
  approximate piece set (bow: loops + tails + knot; rosette: a long strip rolled; petals: n petal
  pieces) and a placement mark; always `needs_review`; flats draw a simple symbol at the mark;
  reading cues + scorecard (ruching, bow, sculptural).
- **Then:** the G-series is complete; the owner's evaluation runs (baseline, tier C, tier D) decide
  what to improve next.
- **Remote session setup:** unchanged (see the G7 notes in PROGRESS). After a reconnect the device
  may need delete permission again before `tar` / `git commit` work.
- **Known limits:** one layer of each kind per garment; capes need a neckline (not strapless);
  layers are not graded separately (they are redrafted with the garment); panels are simple shapes on
  flats; side slits are not drawn on flats.
- **Open with the owner:** Indian size chart source (G4); baseline and C-tier scorecard results.
