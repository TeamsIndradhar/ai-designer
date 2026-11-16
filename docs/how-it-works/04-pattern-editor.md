# 4. Component 2 — the pattern editor

**Code:** `apps/web/src/features/editor/` (editor shell, store, revisions, tech pack button),
`features/editor/patterns/pattern-workspace.tsx` (pattern panels), `features/patterns/cad/`
(canvas), `features/patterns/` (forms), `packages/design-operations` (operations),
`packages/editor-core` (undo, queue, save state). Decisions: ADR-050, ADR-058, ADR-059, ADR-060, ADR-062, ADR-064.

## What is being edited: the design state

A design is one JSON document, the **design state** (`packages/garment-model`). For a pattern-first
design the important parts are:

- `patternSpec` — the recipe (family, audience, size, body, style, garments of a set, allowances);
- `components` — the parts tree (garment body → [set garments →] front, back, sleeves, legs…);
- `patternPieces` — every piece: outline, named seam edges, Bézier path, markings, grainline, fold,
  notches, cut quantity, seam allowance(s), canvas position, `source` (generated / user), status;
- `sources` — the sketch as a reference image.

The structured state is the truth; everything you see (canvas, sheet, PDF) is drawn from it.

## Working copy, operations and autosave

```mermaid
sequenceDiagram
  participant UI as Editor UI
  participant ST as Store (browser)
  participant API as API /operations
  participant DB as Working copy (DB)
  UI->>ST: apply an operation (set_pattern_draft or replace_pattern_pieces)
  ST->>ST: apply locally (instant display), queue it
  ST->>API: after 500 ms quiet, one batch with expected version and idempotency key
  API->>API: validate, apply, record the operations
  API->>DB: new working-copy version
  API-->>ST: patch + operation ids
  ST->>ST: becomes the server state, history records the ids
```

- Every change is **one operation**. Pattern work uses mainly:
  - `set_pattern_draft` — replace spec + components + pieces after a **redraft**;
  - `replace_pattern_pieces` — replace the pieces of one part after a **hand edit**.
- Changes are applied immediately in the browser and saved in batches. The save chip shows
  _Saving… / Saved / Unsaved / Save failed / Conflict / Offline_.
- **Undo/redo** send `revert_operation` to the server (history is server operations, not local
  snapshots). Several quick changes with the same group (a drag, a typing burst) undo as one step.
- Only one writer at a time: if someone else changed the working copy you get a conflict dialog.

## Two ways to change patterns

| Redraft (parametric)                                                                                            | Hand edit (geometric)                                                                                   |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| **Sizes tab**: garment, audience, size, each body measurement, ease, seam and hem allowance                     | **Piece tab / canvas**: width & height, rotate, mirror, lengthen/widen across a line, point X/Y, curves |
| **Style tab**: every option of every garment; add/remove garments of a set                                      | exact seam length, per-seam allowance, cut quantity                                                     |
| → the engine drafts **all** pieces again (`useRedraft` → `draftPattern` → `draftToState` → `set_pattern_draft`) | → only that piece changes (`replace_pattern_pieces`); it becomes **edited** (`source: user`)            |
| Hand-edited pieces are kept (banner: _Redraft them from the measurements_)                                      | A per-seam allowance change does not mark the piece edited                                              |

## The CAD canvas (`features/patterns/cad/`)

- **Real scale**: the canvas works in millimetres; rulers top and left (cm / mm / in); adaptive grid;
  zoom around the cursor; **1:1** shows true size after a one-time **Calibrate** (measure a 10 cm
  bar on screen; stored per browser).
- **Drawing of a piece** (`piece-vector.tsx`): cutting line (allowance per seam), seam line dashed,
  _PLACE ON FOLD_, grainline arrows, notch ticks through the allowance, sewing marks (darts, pleats,
  gathers, zips, buttons, placement), overall width/height, and every seam labelled along itself
  with its length (just the number when the seam is short; full name on hover). Dimensions show on
  the selected piece or on all pieces (toggle).
- **Tools** (ADR-062): categories in the bar above the canvas, the category's tools in the rail on
  its left, a one-line hint and the tool's options in the strip below the bar. Exactly one tool is
  active; switching cancels whatever the previous one had started, and points are shown only by
  the point tools. Esc cancels; Esc again returns to Select.

  | Category        | Tools (key)                                                                                                                                                |
  | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Select          | **V** select and move pieces (arrows nudge 1 mm, Shift 10, Alt 0.1) · **H** pan (Space with any tool)                                                      |
  | Draw & cut      | **B** pencil · **Y** line and curve pen · **K** cut along a line · **J** join pieces (ADR-068, below)                                                      |
  | Match seams     | **Q** walk seams · **T** square corners · **I** blend curves across seams (ADR-069, below)                                                                 |
  | Points & curves | **A** edit points/handles (Shift or box select, Delete, arrows) · **P** add point on a seam · **X** delete point · **C** corner ↔ smooth, curve ↔ straight |
  | Size & shape    | **S** scale the whole piece (handles or typed width/height) · **L** lengthen and **W** widen at one or more lines · **F** size by measurement (redraft)    |
  | Transform       | **R** rotate (drag or angle; ±90°, 180°) · flip horizontally/vertically                                                                                    |
  | Measure & mark  | **M** measure · **E** seam: exact length and seam allowance · **N** add/remove notches · **G** draw the grainline                                          |
  | Arrange         | pack on a fabric width (fabric band shown, length needed) · tidy by part — one undo step                                                                   |
  | View & output   | dimensions, seam names, grid, snap, sketch toggles · calibrate · print 1:1 · DXF                                                                           |

  **Size by measurement**: pick a piece, type the width or length you want; the editor lists the
  measurements that drive it (most effective first — e.g. bust/chest for a bodice width, shirt
  length for its height), finds the value that gives that size and redrafts the whole pattern, so
  the front follows the back and seams still match. Scale and spread change only that piece.

- **Smart drawing** (ADR-068, `draw-tools.tsx`, geometry in `pattern-model/src/cad/draw.ts` +
  `ops.ts`). Made for people who have never used CAD: you draw, the editor works out what you
  mean and suggests it — best guess first, a preview on hover, keys 1–4 / Enter, Esc to drop.
  Nothing changes until you pick.
  - **Pencil (B)**: a shaky straight line comes out straight (level / upright / 45° when close), a
    rough circle or rectangle becomes exact; ends near a seam snap onto it (corners first); lines
    drawn past the edge are trimmed to the piece. Then it reads the drawing:

    | You drew                                      | Suggested first                                                                                               | Also offered                           |
    | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
    | across the piece, seam to seam                | **Cut into two pieces** (new seam, matching notch)                                                            | cut the smaller part away · style line |
    | a scoop on one seam (or a small corner)       | **Reshape the hem / neckline…** (cut it away)                                                                 | cut into two · style line              |
    | a bump outside the piece                      | **Extend the seam / add the shape**                                                                           | drawn line                             |
    | a line at a roughly even distance from a seam | **Stitch line 4.0 cm from the hem** (made exact) — or a **facing** for hems, necklines, armholes, front edges | cut along it · line as drawn           |
    | a line that stops short of the seams          | **Finish the line to the seams and cut**                                                                      | style line                             |
    | a closed shape inside a piece                 | **Mark a pocket position**                                                                                    | pocket piece from it · drawn line      |
    | a closed shape outside every piece            | **Make a new piece from this shape**                                                                          | —                                      |

  - **Pen (Y)**: click points, drag for a curve; snaps to corners, seam middles, onto seams, level /
    upright / 45° and square to the seam you started on, with the reason shown next to the cursor.
    Enter or double-click finishes; clicking the first point closes a shape; Backspace removes the
    last point. The result is read like a pencil line.
  - **Cut (K)**: drag a straight line across a piece — live preview of the two parts; it snaps the
    same way. Both parts get the new seam (`style_seam_N`, default allowance) and a notch at its
    middle; notches, markings, grain and fold go to the part they are on (a part without the grain
    gets a parallel one). The bigger part keeps the piece; the smaller one is named from where it
    is (“Back yoke”, “Back lower panel”, never a name already used).
  - **Join (J)**: click a piece; pieces with a seam about as long are outlined green; click one and
    the editor lists the seams that fit (a seam that was cut is the obvious one), turns and moves the
    second piece onto the first and merges them. The bigger piece stays.

  Cut, join and new pieces are one undo step (`useChangePieces`). Pieces made this way are kept when
  sizes or style change; a joined piece remembers the drafted pieces it absorbed (`replaces`) so a
  redraft does not bring them back. _Redraft them from the measurements_ restores the drafted set.

- **Linked editing** (ADR-069, `match-tools.tsx`, geometry in `pattern-model/src/cad/seams.ts`).
  The editor knows which seams sew together (`seamPairs`: side, shoulder, underarm, waist bodice ↔
  skirt, skirt side, inseam, outseam, armhole ↔ sleeve cap, neckline ↔ collar, and the new seam of a
  cut piece) and which pieces belong together (`linkedPieces`: front ↔ back of the same part, with
  the parts cut from them — a cut part remembers its piece in `partOf`, so its seams still count).
  - **Linked switch** (bar above the canvas, off by default): lengthen / widen (the line goes to the
    same place on the back — same fraction of height or width, mirrored when the back faces the
    other way), scale, exact seam length (the partner seam is set to fit) and square corners change
    the front and back together, as one undo step.
  - **Seam nudge**: whenever an edit (any tool or panel) makes a pair of seams stop fitting, a note
    says by how much and offers _Make the back match_ / _Make the front match_ / _Keep as is_. The
    free end moves (the lower end, or the end away from the centre line).
  - **Walk seams (Q)**: click a seam; its partner lights up and the other piece is laid along it
    (a slider walks it from end to end). The card shows both lengths, the difference and what is
    allowed, whether notches line up, and buttons to make one side match or copy notches across.
    Seams made of several pieces (armhole ↔ cap) are compared as a whole.
  - **Square corners (T)**: corners where a curve should meet a seam at 90° (neckline at centre
    front/back, armhole and hem at the side seam, sleeve cap at the underarm, crotch at the inseam)
    are marked with their angle; hover previews, click squares it (only the curve's handle at the
    corner turns), _Square all_ does every piece.
  - **Blend (I)**: where front and back curves meet at a seam (armhole or hem at the side seam,
    neckline and armhole at the shoulder, crotch at the inseam), the kink is marked; click turns both
    curves so they run on smoothly once sewn; _Blend all_.

- **Outputs**: _Print 1:1_ (tiled A4/Letter with a test square) and _DXF_ (for pattern CAD software
  and plotters).

## Side panels

| Tab       | Contents                                                                                                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Piece** | name, source, size, seam allowance, cut quantity, transforms, lengthen/widen, point editing, **seam table** (length, intake, SA per seam, fold)                                                               |
| **Sizes** | garment / for / **size standard** (International, UK, US, EU or an organization size chart) / size; body measurements of every garment of the set (chart value or yours, reset); ease; seam and hem allowance |
| **Style** | one section per garment with all its options; add/remove set garments                                                                                                                                         |
| **Fit**   | the seam checks (fits / check / does not fit), per garment in a set                                                                                                                                           |

The right panel's other tabs: **Looks** (look previews, below), **History** (revisions — compare,
inspect, restore), **Changes** (this session's operations; undo/redo), **Checks** (validation
findings) and **Sketch** (reference images). Left: **pieces grouped by garment, then by part**, with "×2" cut quantity and an _edited_
badge. Right of the canvas: the **sketch** as reference (toggle in View).

## Look preview (ADR-064)

**Preview look** (header button, pattern-first designs) shows the garment sewn from the patterns on
screen. It is not an editing tool. First choose **what it should show**; the views that fit then
appear:

- **On a model** — the whole outfit worn by a real fashion model (woman, man, girl or boy from the
  design's audience; never a dummy). Views: front, back, left side, right side.
- **Line sketch** — a flat technical drawing of the garment on its own: no model, no dummy, no
  hanger. Views: front and back. A set is drawn **garment by garment** — a shirt + shorts set gives a
  shirt front, shirt back, shorts front and shorts back, each with only that garment's pieces.

Each drawing is one AI image, so the dialog shows the count before you start ("4 AI images"; for a
line sketch of a set it is views × garments). Add an optional note ("longer sleeves").

- A look always belongs to a **committed revision**: uncommitted pattern changes are committed first
  (one step). So every look is the record of "these patterns look like this".
- What the model gets — **the patterns only** (`packages/design-ai/src/look.ts`, worker
  `apps/worker/src/jobs/look.ts`): the **pattern sheet** image; every piece with its size, cut and
  seam lengths, marked when edited by hand; the pattern settings and finished measurements; how the
  pieces are sewn together (sewing order); and, after the first drawing, that drawing again so the
  other views match. The **original sketch, reference photos and the AI's reading of them are never
  sent**: the designer edits the patterns, so the look shows what the edited pieces make — it can
  look quite different from the sketch the design started from.
- Colour is not part of the patterns: on a model the garment is in a plain neutral off-white fabric;
  a line sketch is **black lines only** (no colour, fill, print or shading).
- Views appear in the **Looks** tab one by one as they are drawn (one AI image call per drawing,
  counted in the daily allowance; the preflight checks exactly that number). A view that fails shows why; the others still run.
- Every look stays in the list, newest first, with its kind (_on a model_ / _line sketch_), its
  revision (_patterns R003_), note and date;
  _current patterns_ marks the look of what is on screen. **Use these patterns** restores that
  revision into the working copy — the way back to the fifth-last design; **Compare with now**
  shows the differences. Commit after restoring to keep it.
- Stored in `design_looks` (module `apps/api/src/modules/looks`); the images are ordinary assets
  and cannot be deleted while a look uses them.

## Revisions and the step to the tech pack

- **Commit** turns the working copy into an **immutable revision** (R002…), with a canonical-JSON
  **content hash** so it can be verified later. Pattern changes (the spec and the pieces, not where
  a piece sits on the canvas) count as changes to the garment, so they can be committed — before
  ADR-064 they were ignored and a commit after pattern-only edits answered "nothing changed". Revisions are never changed; restoring an old one
  creates a new working copy version.
- **Create tech pack** (header button): if there are uncommitted changes it offers to commit them as
  the next revision first, then starts the tech pack job for that revision (page 5).
- Steps bar in the header: _✓ Sketch › Patterns › Tech pack_.
