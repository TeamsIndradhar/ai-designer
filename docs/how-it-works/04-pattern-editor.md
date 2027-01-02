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
- **Undo survives a reload** (ADR-094): each change is stored with the name the editor gave it, and
  when the editor opens it rebuilds your undo steps since the last commit from the server's log
  ("History restored after reload" in Messages). Redo starts empty after a reload.

### Three ways to keep work safe (ADR-094)

| Safety     | What                                                                                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Undo       | steps of your own changes — this session and after a reload                                                                                                                     |
| Save point | **Ctrl+S**: a snapshot of the working copy, named after the time and your last changes (or your own name). Kept until deleted; listed in **History → Save points** for the team |
| Commit     | an immutable revision (approvals, tech packs)                                                                                                                                   |

The editor also makes **automatic** save points (switch in the Save points list): before an AI
sketch change is accepted, before a revision or a save point is restored, every 10 minutes of
editing, and when you leave the editor tab with changes. The newest 30 automatic ones are kept.
**Restore** keeps the current state as a save point first and is one undo step; **Compare** says
which pieces, marks, trims or parts differ from now. Where: `apps/web/src/features/editor/save-points/`,
API `designs/save-points.*` (table `working_copy_checkpoints`) and the restore in the operations module.

## Two ways to change patterns

| Redraft (parametric)                                                                                            | Hand edit (geometric)                                                                                   |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| **Sizes tab**: garment, audience, size, each body measurement, ease, seam and hem allowance                     | **Piece tab / canvas**: width & height, rotate, mirror, lengthen/widen across a line, point X/Y, curves |
| **Style tab**: every option of every garment; add/remove garments of a set                                      | exact seam length, per-seam allowance, cut quantity                                                     |
| → the engine drafts **all** pieces again (`useRedraft` → `draftPattern` → `draftToState` → `set_pattern_draft`) | → only that piece changes (`replace_pattern_pieces`); it becomes **edited** (`source: user`)            |
| Hand-edited pieces are kept (banner: _Redraft them from the measurements_)                                      | A per-seam allowance change does not mark the piece edited                                              |

**Keep as a recipe step** (G5, ADR-111): after a cut along a line, a cut-away / added area, a dart
move or split, added fullness, an extension or a join on a piece that was drafted and not yet
edited, a bar above the canvas asks _keep it as a recipe step?_. Keeping it adds the step to the
garment's recipe (points tied to seams and landmarks) and redrafts those pieces from it — the change
then follows every size and style change. A step that would not replay is refused with the reason.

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
  | Construction    | **D** darts · **O** pleats and tucks · **U** fullness · **Z** facing · extension · ease · rail: unfold / cut on the fold (ADR-070, below)                  |
  | Markings        | buttons and buttonholes · drill holes · pocket and label placement · text note · topstitch and gather (ADR-071, below)                                     |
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

- **Construction** (ADR-070, `construct-tools.tsx`, geometry in `pattern-model/src/cad/construct.ts`).
  One click — on a dart, a seam or a spot on a piece — opens a card of ready-made choices (best
  first, preview on hover) and one number to adjust (width, depth, amount, length).
  - **Darts (D)**: darts are marked on the pieces with their width. Click a dart: _Move it_ / _Split
    it_ (then click the seam), make it narrower, turn it into gathers, remove it. Click a seam: _Move
    the bust dart here_ (pivoted around its point — slash and pivot — so the sewn seams keep their
    length and the fit does not change), _Split it: half here_, or _Add a new dart_ pointing at the
    existing dart point. Darts are marks `[leg, point, leg]` plus the seam's intake, like drafted ones.
  - **Pleats and tucks (O)**: click on a piece; knife, box (suggested near the centre), inverted
    pleat or tuck, with depth; the piece is spread by twice the depth, the folds are marked and the
    seam at the top takes the pleat in.
  - **Fullness (U)**: click a seam — a hem for flare, a waist for gathers; _a little_ (+25 %) or _a
    lot_ (+60 %) or your amount, spread over 1–8 slashes; each slash pivots at the opposite seam, so
    that seam keeps its length; the opening is smoothed.
  - **Facing (Z)**: click a neckline, armhole, hem or front edge: a facing piece (usual depth 5 / 4 /
    4 / 5 cm) is placed beside the piece.
  - **Extension**: click a straight edge (centre front): button stand (2 cm), grown-on placket (stand
    - facing with fold lines) or wrap overlap (8 cm); the old edge is marked "centre front"; a piece
      cut on that fold becomes a left/right pair.
  - **Ease**: click a seam; _Ease to fit_ the seam it is sewn to (e.g. sleeve cap to the armhole, using
    the pair's allowed ease), _No ease_, or a length; the ends stay, the curve bows out or in.
  - **Rail**: _Unfold_ a piece cut on the fold into the whole piece (other half's seams named
    `…_mirror`), _Cut on the fold_ a symmetric piece (the editor finds the axis).
  - The seam note (ADR-069) still applies: a new dart that shortens a side seam is pointed out.

- **Markings** (ADR-071, `mark-tools.tsx`, geometry in `pattern-model/src/cad/markings.ts`). Click
  an existing mark of the tool to remove it.
  - **Buttons**: click a front piece. Buttons go on the centre front — the line a button stand leaves
    ("centre front" mark) — evenly spaced from just below the neckline to well above the hem; size
    and spacing by garment (shirt Ø 1.1 cm / 9 cm, dress 1.2 / 7, jacket 2.0 / 11); suggestions for
    one fewer or one more; buttonholes start 3 mm past the centre line towards the edge. A piece
    without an overlap gets _Add a 2 cm button stand and N buttons_ in one step. The tech pack's
    bill of materials counts them with their size.
  - **Drill holes**: dart points without a drill hole are shown (orange); click one for all of them
    (1 cm inside each point), or anywhere for one.
  - **Placement**: chest / patch pocket box (with drill holes at the top corners), welt pocket line,
    label; on a back piece or yoke with the back neckline, _Brand label at the centre back_ comes
    first (2 cm below the neckline).
  - **Note**: write your own or pick _Interface_, _Right side up_, _Match the stripes_, …
  - **Topstitch and gather**: click a seam — topstitch 6 mm (or your distance), edge stitch 2 mm,
    gather.
  - New mark kinds: `drill`, `text`, `stitch` (drawn on the canvas, the tech pack piece pages, the
    1:1 print and the DXF `DRILL` layer).

- **Sizes and grading** (ADR-072, `pattern-model/src/cad/grading.ts`). When the size or a
  measurement changes in the Sizes tab, pieces edited by hand — and parts cut from drafted pieces —
  are **graded**: each point moves the way the matching point of the drafted piece moves between the
  two sizes (same seam, same place along it; points inside follow their neighbours), so your edits
  stay. A style change still keeps edited pieces as they are; _Redraft them from the measurements_
  restores the drafted set. **View & output → All sizes** draws every size of the standard on top
  of the pattern (smaller in blue, larger in red, legend bottom right); size chips switch sizes on
  and off. Pieces drawn from scratch (no drafted piece behind them) are not graded.

- **Garment-aware editor** (ADR-073).
  - **Start without a sketch**: New design → _From garment blocks_; pick garments (or a set such as a
    three-piece suit), who it is for and the size; the preview shows the pieces, _Draft the
    patterns_ creates the design.
  - **Garment tabs**: a set gets one tab per garment above the tools, plus _All garments_.
  - **Part library** (`pattern-model/src/blocks/part-library.ts`, `cad/part-library.tsx`): with the
    Select tool, hovering a piece names its part (_Collar · click for styles_); a click opens the
    styles as small drafted drawings; hovering one previews it on the pattern, clicking redrafts the
    garment with it. Parts are recognised from the drafting template, not by AI.
  - **Library tab and page** (ADR-077): the left panel has _Pieces_ and _Library_. The library lists
    every part the garment can have (also ones it has not got yet) with its styles; each style says
    what else it changes (`partEffects`: “Also adds Front facing; reshapes Front”), because parts
    depend on each other and the garment is redrafted as a whole. The app's Library page shows the
    same catalogue for any garment.
  - **Saved patterns** (ADR-078, `docs/architecture/pattern-library.md`): _Save this garment… /
    Save this collar…_ keeps the pieces exactly as they are — only for you, or for everyone in the
    organization (design leads). Every AI-generated pattern is saved automatically. The Library tab
    lists saved garments and saved versions of each part with _Use_ (style taken over, garment
    redrafted, saved pieces put in and graded to the size); New design → _From the library_ starts
    from a saved garment; the Library page searches and filters everything.
  - **Flat ↔ editor**: the selected piece's part lights up in the garment flat; clicking a part of
    the flat selects its piece, scrolls to it and opens its styles.
  - **Colours, prints and fabrics** (ADR-079): the Library tab starts with _Colour & print_ for the
    whole garment, and every part has a _Colour & print_ tab next to its styles (a white collar on a
    floral dress, navy sleeves). Pick a palette colour or any colour (with a name like “Pantone
    19-4024”), a print (stripes, checks, dots, floral, geometric, animal, camouflage — colours, size in
    mm, direction) and a fabric (name, and an uploaded picture). Stored in the pattern spec
    (`patternSpec.surface`), so it is part of revisions and saved library items; changing a colour
    never redrafts the pieces. The garment flat is painted with it (prints at real scale).
  - **Design wizard** (ADR-079, `features/studio/design-wizard.tsx`): no AI, one question at a
    time — who (woman, man, girl, boy + size) → garment (top, bottom, dress, jacket, one-piece, set)
    → each part (collar, front, sleeve, cuff, pockets…) with its styles drawn → colours → review, with
    the painted flat beside it. From New design → _Design wizard_, and in the editor (header
    _Wizard_ button, prefilled from the design; applying redrafts as one undoable change).
  - **Right-click menu** (`cad/context-menu.tsx`): offers what fits the point, dart, seam, piece or
    empty canvas under the cursor (styles, rotate, flip, notch, dart, facing, buttons, drill…).
  - **Print on A4**: View & output → _Print on A4…_ — choose pieces, paper and orientation; prints
    real size across sheets with an assembly map, labels (A1, A2…) and a 10 cm test square. Screen
    calibration is in the same dialog.
- **Garment flat** (ADR-074, `pattern-model/src/flat/`, panel `features/patterns/flat/flat-view.tsx`).
  Beside the canvas the editor draws the front and back technical flat of the garment from its
  pieces — no AI. Bodies are placed seam to seam (darts closed at the waist, gathers and pleats eased
  in), sleeves hang from the armhole at their real length and hem width, cuffs, waistbands, ribs and
  ruffles sit on their seams, patch pockets on their placement marks, buttons, zips, darts and pleat
  lines where the pieces put them. Collars and stands, hoods, lapels (turned back on the roll line),
  button and sleeve plackets and the kangaroo pocket are drawn round the neckline / on their marks
  from their measurements (ADR-075, `flat/details.ts`); pockets, cuffs and plackets get topstitching.
  Trousers, shorts, jumpsuits and dungarees (ADR-076, `flat/legs.ts`): seat and legs from both leg
  pieces (leg opening exact), fly, waistband with belt loops, back/welt/cargo pockets, bib and straps. It redraws on every change. Front/Back/Both, one flat per garment
  on _All garments_, SVG download; pieces it cannot draw yet (trousers, shorts, dungarees, ties…) are listed
  under it, never guessed (today every drafted garment is fully drawn). Hide/show: View & output → _Garment flat_.

- **Sketch & AI** (ADR-082, `cad/sketch-tools.tsx`, `editor/patterns/sketch-panel.tsx`). Seven tools to
  mark changes on the pattern: _Pencil_ (freehand), _Point pencil_ (R6, ADR-095; mouse and suggestions ADR-099: click the points the
  line must pass through — only numbered points are shown; a double-click finishes and the
  shape is worked out for you: straight where the points line up, an arc or a smooth curve
  elsewhere, sharp at corners, named V / U-scoop / S-curve / arc. A right-click removes the last
  point, a double right-click deletes the shape. Afterwards drag points to reshape, click the line to
  add one, re-order them in the card (Earlier / Later / Reverse), Alt-click to remove one, set a point
  to corner or smooth, switch the reading Fitted · Straight lines · Smooth curve; suggestions to
  improve the shape (points out of order, too close, ends almost meeting, a wobble, nearly a corner,
  nearly symmetric) appear in Messages with an Apply button. Point to point and Curve marks keep
  left-click to add, double-click the line to add a point, and the same point editing), _Point to point_ (straight segments; snaps to seam
  corners and notches, Shift = 45°, live lengths), _Curve_, _Area_ (lasso; intent change / remove /
  add / fill colour), _Note_ and _Eraser_. Tip size, ink and fill colour are in the options strip. Marks
  are kept in the design (`markups`, op `set_markups`, undoable) and never change a piece by
  themselves. An area across a piece outline offers _Remove it now_ / _Add it now_ (no AI). The
  **Sketch** tab (left) lists the marks with their intent and words, a note for all marks, and two
  buttons: _Apply as drawn_ (geometry only, no AI) and _Apply changes with AI_ — an explicit, metered
  job (`pattern_edits`, worker `pattern-edit.ts`) whose answer is previewed (green dashed outlines)
  and then accepted or discarded. Accepting changes the pieces and removes the marks it used in one
  undo step.
- **Pairs, symmetry and relativity** (ADR-086, `pattern-model/src/cad/linked.ts`). A pencil area
  on a piece says what the piece stands for: _Both sleeves — one pattern, cut as a mirrored pair_
  (default), or _Only the left / right sleeve_, which splits the pair into a Left and a Right
  sleeve (each cut once; the flat then draws two different sleeves). Pieces cut on the fold are
  always symmetric. _Same change on_ applies the area to the matching piece (front ↔ back, the
  other sleeve). After any edit the editor lists every joined piece whose seam relation changed —
  the back after the front's side seam, the cuff or band after the sleeve hem — with the length it
  would get, and updates the ticked ones in one step. A trim on a seam offers the same trim on the
  matching seams (back hem after front hem, other hems, necklines, collar and cuff edges). The
  garment flat draws the sleeve's real hem, so a V or curved hem shows there and in the tech pack.
  ADR-087: shirt fronts and other paired body pieces split too (each side drawn from its own
  piece); each mark offers _Same on: Back_ (copies it to the matching piece, so Apply as drawn and
  Apply with AI change both); a cuff or band round a V or curved hem is offered as a **shaped
  band** (follows the hem, outer + facing, no fold) and the flat draws it along the hem.
- **Trims** (ADR-083, tool _Trim_ in Sketch & AI, list in the Sketch tab, `pattern-model/src/cad/trim.ts`).
  Pick a trim (lace edging, lace insert, scalloped edge, picot, piping, bias binding, tape, braid,
  ric-rac, satin / grosgrain / velvet ribbon, ruffle, fringe, tassels, pom-poms, sequin band), its
  width and colour, then click a seam — the trim runs along the whole seam and follows it when the
  piece changes — or click a mark you drew to turn it into the trim. Trims are drawn at their real
  width on the pieces and on the garment flat, listed with their length in the Sketch tab (kind,
  width, colour and a description can be changed there) and go into the look prompts and the tech
  pack (bill of materials in metres, flats, a sewing step). The eraser removes a trim.
  ADR-084: a ruffle, bias binding or piping can be **cut from the fabric** (ruffles are by
  default) — the row says which strips to cut, and they appear in the tech pack cutting list,
  cutting layout and pattern sheet. A bought trim can carry its **supplier, article and price per
  metre**; _Save to library_ keeps it (Library → Trims), and the Trim tool's library list attaches
  it again with all of that. The tech pack prices the trims (metres × price, plus a total).

- **Outputs**: _Print 1:1_ (tiled A4/Letter with a test square) and _DXF_ (for pattern CAD software
  and plotters).

## The sidebar (one, on the right — owner request S2, ADR-100)

> **Since 2026-12-28 (ADR-131):** two buttons on top. **Highlight pattern pieces** lists the pieces;
> **Highlight whole garment** lights all of them and turns the tabs to the garment (Measurement then lists
> every piece with its size and edges, to read). The prompt box above the canvas opens a **conversation** with the AI:
> ask, get an answer in words, a proposed change to accept or discard, or a picture. Earlier
> conversations are under the clock icon. The top bar: Preview look, Final commit, Production order,
> Product costing, BoM and costing, Generate tech pack, Print actual size, Print view (A4), History.
>
> **Since 2026-12-24 (ADR-129):** one set of tabs. **Highlight patterns for editing** lists the pieces;
> picking one there or on the canvas makes the tabs about that piece, and “Whole garment” lets go of it:
> Measurement, Fit defects, Edit tool, Component library, Fabric library, Material library, Messages,
> View changes, Reference notes. Apart from them: Global configuration and Generated output. The tool bar
> has Arrow for piece selection, Edit tool and Points & curves, then Grid, Seam allowance, Mirror
> images, All sizes, DXF and Hide sketch. The other tool groups are off (flag `moreTools`); their keys
> still work. The top bar: Preview look, Final commit, Generate tech pack, Print actual size, Print view
> (A4), Production order, Product costing, History.
>
> From 2026-12-22 (ADR-127) until then: always open, in two groups. **Highlighted piece:** Measurement, Fit
> defects, Edit pattern, Library, Fabric, Materials, View changes. **Whole garment:** Pieces, Global
> configuration, Fit defects, Edit pattern, Library, Fabric, Materials, Generated output, Messages,
> Reference. There is no bottom bar: history is in the top bar, the last change is named on Undo, and
> findings show in Final commit. Icons on a piece show its fabric and materials (ADR-125).

The toolbar above the canvas shows **Select**, **AI Pencil** (the Sketch & AI tools), **Markings** and
**Shape & Size**; every other tool group is under **More tools ▾**. There is no left panel: all tabs
are in one sidebar on the right, as small bordered tabs that wrap onto two or three rows.

With a piece selected, the top of the sidebar offers **Edit through measurements** (opens Measure)
and **Change through library** (opens Library on that part) — nothing opens as a pop-up; a click on
a piece only selects it.

| Tab                                                 | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Pieces**                                          | pieces grouped by garment, then by part, with "×2" cut quantity and an _edited_ badge                                                                                                                                                                                                                                                                                                                                                      |
| **Measure**                                         | (R4 ADR-096 + S2) top: every measurement of the selected piece — width, length along the grain, area; edges (length, slant, curve depth, angle to the grain); corner angles; darts, pleats, notches, buttons; seam partners. Type a value and the piece changes as little as it can; padlocks keep values. Below: name, size, seam allowance, cut quantity, transforms, the seam table, and Lengthen / Widen / Scale / Size by measurement |
| **Sizes**                                           | garment / for / size standard / size; body measurements; **Save as…** (ADR-080); ease; allowances                                                                                                                                                                                                                                                                                                                                          |
| **Style**                                           | one section per garment with all its options and its **Layers** (G6: underskirt, overskirt, cape, ruching — fabric, shape, opening, length), its **Bows and flowers** (kind, piece, place, size) and its **Recipe** (G5: steps in order — accept AI-proposed ones, move up / down, remove); add/remove set garments; dupatta / saree (G4)                                                                                                  |
| **Fit**                                             | the seam checks (fits / check / does not fit); the tab shows how many need attention                                                                                                                                                                                                                                                                                                                                                       |
| **Library**                                         | the part library (ADR-077)                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Sketch**                                          | the sketch marks (ADR-082)                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Configuration**                                   | (S5) model; one fabric or one per part; buttons, zip and the zip's length; specifications in words; **production quantity per size**; what is still missing; **Generate preview look** and **Generate tech pack** in one click with these settings (also at the top of the Generate menu)                                                                                                                                                  |
| **Materials**                                       | fabrics, buttons, zips, labels… (ADR-097). Adding one opens a small card: name, picture and — for a fabric — the parts it goes on; for buttons / a zip, whether the garment uses them                                                                                                                                                                                                                                                      |
| **Looks**, **Messages**, **History**, **Reference** | look previews, questions and notes, revisions, the reference images                                                                                                                                                                                                                                                                                                                                                                        |

Before ADR-127, this session's operations (undo/redo) and the validation findings were in the bottom bar
(**Operations**, **Validation**). Right of the canvas: the **newest preview look** (arrows step through
the others) above the **sketch** as reference (toggle in View).

## Look preview (ADR-064)

**Preview look** (header button, pattern-first designs) shows the garment sewn from the patterns on
screen. It is not an editing tool. First choose **what it should show**; the views that fit then
appear:

- **On a model** — the whole outfit worn by a real fashion model (woman, man, girl or boy from the
  design's audience; never a dummy). Views: front, back, left side, right side.
  On a model the dialog then asks, step by step (R5, ADR-097): **1 Model** (suggested from the
  audience, changeable), **2 Fabrics** — one fabric for everything, or a fabric per part group
  (front, back, sleeves, collar, cuffs, pockets…; "All like the front", "Cuffs like the sleeves"),
  picked from the **Materials** tab or added from a picture right there — and **3 Closures**, only
  when the pattern has buttons or a zip ("Which buttons?"). These choices are saved into the design
  (part colours + materials) before the look is drawn, and sent to the AI with their pictures.
  The newest finished look is the one the tech pack uses, unless another is chosen with
  **Use in the tech pack**.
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
- On a model the garment wears the design's **colours, prints and fabrics** (ADR-079): the flat
  drawn from the patterns in its colours and the fabric pictures are passed too (the shape still
  comes from the pattern sheet); with no colours set it is a plain neutral off-white. A line sketch
  is **black lines only** (no colour, fill, print or shading).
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

## Layout and readability (ADR-091)

New designs open with the pieces laid out by garment: big pieces (fronts, backs, sleeves) first,
then medium and small parts, with room around each piece for its dimensions. The first view keeps
the pieces large enough to read (scroll for the rest); **Fit** shows everything. When a piece is
small on screen only its name is shown; zoom in for its dimensions. **Arrange → Tidy layout** lays
an existing design out again (one undo step). The Garment flat panel is switched off for now, and
"Print on A4" is now called **Actual Size Print**.

## Pattern overview on A4 (ADR-092)

**View & output → Pattern overview (A4)…** prints every piece of the garment (or of the whole
design) scaled down on one to three A4 sheets, all at one round scale (1:4, 1:6, 1:8…). Each piece
shows its name, how many to cut and its size; the seams show their lengths. A 10 cm bar on every
sheet lets you measure the print with a ruler. **Actual Size Print** is still there for full-size
sheets to tape together.

## Messages panel (ADR-093)

Questions and notes from the editor are listed in the right panel's **Messages** tab instead of
popping up over the canvas; the tab shows how many are still open. When a change makes a joined
piece stop fitting (a longer front side seam, a reshaped sleeve hem), a question lists the pieces
that should follow — tick them and **Update**, or **Keep as is**. Messages are saved with the
design, so a reload shows the same list, and **All** shows the resolved, dismissed and undone ones.
Undo is tied in: undoing the change that raised a message withdraws it, undoing the answer opens
the question again, and redo puts things back. Where: `apps/web/src/features/editor/messages/`
and the API module `apps/api/src/modules/editor-messages/` (table `editor_messages`).

## Accessories (since 2027-01-02)

Markings starts with the **kind of accessory**: lace, ribbon, piping, buttons, snaps, hooks, eyelets,
embroidery, patches, prints, beads, labels, or a kind of your own. Pick a saved one or add a new one
with its picture, supplier, article number, price and quantity, then click on the pattern. Every mark
and lace in the list opens the same details. They are the design's materials, so BoM, Product costing
and the purchase order have them at once. **Accessory library** (in the main menu)
keeps them for other designs.

## Masking (since 2027-01-02, was Markings)

Choose what goes on the garment in the **Masking** tab, then put it anywhere on a piece with the
**masking pencil**: click for a button, an eyelet, a label or a patch (its size comes from the
material's size), draw for lace or ribbon, or click an edge to follow all of it. Drag one to move it;
the **eraser** takes it off; **Done** ends. While masking, the pieces are shown without material icons
and measurements. The preview look and the tech pack get every mask with its place on the finished
garment and its picture (`design-ai` `masks.ts`, `pattern-model` `flat/masks.ts`).

## Masking: the other tools

**Markings** in the bar above the canvas puts things on the pieces: laces and trims, buttons, holes and
eyelets, pockets and labels, designs (embroidery, print, patch), stitching and notes. The sidebar tab of
the same name lists them. Each can be lined up in centimetres from the left and top of its piece (from
the fold on a piece drawn as a half) or centred, and given the material it is made of. How much one
garment needs is then counted from the pattern, and BoM and costing, the order and the purchase order
use it for every size.
