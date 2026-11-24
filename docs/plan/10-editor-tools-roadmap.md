# Pattern editor tools — roadmap (ADR-063)

The list of tools the pattern editor should offer and the order to build them in, agreed with the
owner on 2026-11-09. **Read this before adding any pattern editor tool**: put the new tool in its
phase, follow the order, and tick it off here when it ships (with the ADR or commit that built it).

What exists today (ADR-059, ADR-062) is listed under "Done" so the gaps are clear. Tools live in
`apps/web/src/features/patterns/cad/tools.ts` (category, key, hint) and geometry in
`packages/pattern-model/src/cad/`.

## Two ideas behind the list

1. **Pencil tools that change a shape.** Draw a line or shape, then choose what it does: cut the
   piece along it, add the shape to the piece, remove an area, or keep it as a marking (pocket
   position, style line).
2. **Linked editing, so one change reaches the matching pieces.** Pieces already know how they
   relate: front and back share the side seam and inseam; left and right are one piece cut twice
   (always identical). Two modes:
   - **Same change** — widen the front leg by 2 cm and the back gets the same change.
   - **Keep seams matched** — reshape the front side seam and the back side seam follows, so the
     two still sew together.

   A **Linked** switch in the category bar decides whether a change applies to one piece or to its
   group (front + back of the trousers, or every piece of one garment).

## Done (ADR-059, ADR-062)

Select / pan · edit points and handles · add / delete point · corner ↔ smooth, curve ↔ straight ·
scale the whole piece · lengthen / widen at lines (even spread) · size by measurement (redraft) ·
rotate / flip · measure · seam length and allowance · notches · grainline · pack on fabric / tidy ·
print 1:1 · DXF · look preview (ADR-064, not a tool: a button that renders the garment from the
patterns).

## Phase 1 — Pencil and shape editing (shipped ADR-068)

The editor reads what is drawn and suggests what it is for (best guess first, preview on hover) —
see `docs/how-it-works/04-pattern-editor.md` § Smart drawing. Later tools should follow the same
idea: suggest, preview, then apply.

| Tool              | What it does                                                            | Status                                                            |
| ----------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Pencil (freehand) | Draw by hand; the stroke is smoothed into an editable curve             | done (ADR-068)                                                    |
| Line / curve pen  | Precise straight lines and curves, snapping to points and seams         | done (ADR-068)                                                    |
| Cut along line    | Split a piece in two (a yoke from a bodice, a panel from a leg)         | done (ADR-068)                                                    |
| Add shape         | Join a drawn shape to the piece (extension, flare, pocket bag)          | done (ADR-068, pencil/pen suggestion)                             |
| Remove shape      | Cut an area away (neckline, cut-out, curved hem)                        | done (ADR-068, pencil/pen suggestion)                             |
| Join pieces       | Merge two pieces along a seam (a yoke back into the bodice)             | done (ADR-068)                                                    |
| Trim / extend     | Shorten or extend a line to meet another                                | partly (ADR-068: drawn lines are trimmed / finished to the seams) |
| Parallel line     | A line at a set distance from a seam (facings, topstitching, hem lines) | done (ADR-068, recognised from a drawn line; facing piece)        |

## Phase 2 — Linked editing (shipped ADR-069)

Also: when an edit makes a seam pair stop fitting, the editor says so and offers to make one side
match (any tool, side panel included).

| Tool                   | What it does                                                                             | Status                                                                    |
| ---------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Linked switch + groups | Apply a change to one piece or the whole group                                           | done (ADR-069: front ↔ back; lengthen, widen, scale, seam length, square) |
| Seam pairs             | The editor knows which seams sew together (side, inseam, shoulder, armhole ↔ sleeve cap) | done (ADR-069)                                                            |
| Walk seams             | Lay one seam along its partner to check lengths and notches                              | done (ADR-069)                                                            |
| Blend across a seam    | Smooth one curve across two pieces (front + back armhole, neckline)                      | done (ADR-069)                                                            |
| True a corner          | Fix where two seams meet so they sew flat                                                | done (ADR-069: square corners)                                            |

## Phase 3 — Garment construction (shipped ADR-070)

| Tool                     | What it does                                                     | Status                                                    |
| ------------------------ | ---------------------------------------------------------------- | --------------------------------------------------------- |
| Dart: add / move / close | Move a dart (shoulder → side) or close it into a seam            | done (ADR-070: add, move, split, resize, gathers, remove) |
| Pleats and tucks         | Knife, box or inverted pleats from a line                        | done (ADR-070)                                            |
| Add fullness             | Spread at one end only, for flare or gathers                     | done (ADR-070: slash and spread, 1–8 slashes)             |
| Facing                   | Make a facing piece from a neckline or armhole edge              | done (ADR-070; also from a drawn line, ADR-068)           |
| Extension                | Button stand, grown-on placket, wrap overlap                     | done (ADR-070)                                            |
| Unfold / fold            | Open a piece cut on the fold into a full piece, and fold it back | done (ADR-070: unfold, cut a symmetric piece on the fold) |
| Ease                     | Add or remove ease along a seam (sleeve cap, back shoulder)      | done (ADR-070)                                            |

## Phase 4 — Markings (shipped ADR-071)

| Tool                       | What it does                                                               | Status         |
| -------------------------- | -------------------------------------------------------------------------- | -------------- |
| Buttons and buttonholes    | Even spacing on the centre front; adds a button stand when there is none   | done (ADR-071) |
| Drill holes                | Suggested at dart points; anywhere on a click                              | done (ADR-071) |
| Pocket and label placement | Patch / chest pocket box with drill holes, welt line, label at centre back | done (ADR-071) |
| Text notes                 | Your text or a common note                                                 | done (ADR-071) |
| Gather and stitch marks    | Topstitch, edge stitch, gathering rows along a seam                        | done (ADR-071) |

## Phase 5 — Sizes (shipped ADR-072)

| Tool                     | What it does                                                                      | Status         |
| ------------------------ | --------------------------------------------------------------------------------- | -------------- |
| Grade hand-edited pieces | A size or measurement change moves edited and cut pieces like their drafted piece | done (ADR-072) |
| All-sizes view           | Every size drawn on top of the pattern (View & output → All sizes, size chips)    | done (ADR-072) |
| Graded exports           | DXF / print with every size                                                       | todo           |

## Phase 6 — Garment-aware editor (shipped ADR-073)

For textile users who do not edit curves: the editor knows the garment.

| Tool                              | What it does                                                                                                                 | Status                                                   |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Garment tabs                      | One tab per garment of a set (shirt, blazer, trousers) plus All garments                                                     | done (ADR-073)                                           |
| Part library                      | Hover names the part (collar, sleeve…); click shows its styles as drafted thumbnails; pick redrafts                          | done (ADR-073)                                           |
| Library tab + page                | Every part of the garment and its styles in the left panel and the Library page; each style says what else it changes        | done (ADR-077)                                           |
| Flat ↔ editor selection           | The selected piece's part lights up in the flat; clicking the flat selects the piece and opens its styles                    | done (ADR-077)                                           |
| Right-click menu                  | Actions for the point, dart, seam, piece or empty canvas under the cursor                                                    | done (ADR-073)                                           |
| Print on A4                       | Real size tiled on A4/Letter with an assembly map, sheet labels and a test square                                            | done (ADR-073)                                           |
| Start from garment blocks         | New design without a sketch: pick garments or a set, audience, size                                                          | done (ADR-073)                                           |
| Prompt edits on a selection       | Select a part, describe the change; AI proposes, the user applies (explicit action, metered)                                 | later                                                    |
| Live line sketch                  | Garment flat drawn from the patterns, updated live (`11-pattern-flats.md`); every garment family                             | done in the editor (ADR-074–076); Looks / tech pack next |
| Organisation part library         | Save an edited part or garment (only me / everyone), find it, reuse it; AI patterns saved automatically                      | done (ADR-078)                                           |
| Colours, prints, fabrics + wizard | Colour / print / fabric per part (flat, tech pack, model look); step-by-step design wizard from New design and in the editor | done (ADR-079)                                           |
| Tool polishing                    | Ongoing: fewer clicks, clearer hints, better defaults                                                                        | ongoing                                                  |

Next candidates: live line sketch (pattern flats), organisation part library, graded exports, more
garments.

## Phase 7 — Sketch & AI (shipped ADR-082)

Designers mark what they want on the pattern; the software turns the marks and words into the AI request.

| Tool                             | What it does                                                                                                              | Status                                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Pencil (freehand)                | Free line with a tip size (mm) and an ink colour                                                                          | done (ADR-082)                                     |
| Point to point / curve           | Straight segments or a smooth curve through clicks; snaps to corners and notches, Shift = 45°, lengths                    | done (ADR-082)                                     |
| Point pencil + point editing     | Numbered points, fitted shape (corners, lines, arcs, centripetal curves; V / U / S / arc), editable points on point marks | done (ADR-095; click scheme + suggestions ADR-099) |
| Area                             | Lasso an area: change, remove, add or fill (colour); remove/add across an outline can apply at once                       | done (ADR-082)                                     |
| Note + words on every mark       | Plain-language notes; the software builds the prompt                                                                      | done (ADR-082)                                     |
| Apply changes with AI            | Explicit, metered job; proposal previewed, accepted or discarded; one undo step                                           | done (ADR-082)                                     |
| Apply as drawn (no AI)           | Follows the drawn lines and areas geometrically                                                                           | done (ADR-082)                                     |
| Trims on seams and marks         | Lace, piping, binding, braid, ribbon, ruffle, fringe, tassels, pom-poms, sequins along a seam or mark                     | done (ADR-083)                                     |
| Trim library & self-fabric trims | Save trims with supplier and price, pick them again; ruffles, binding, piping cut from the fabric as strips               | done (ADR-084)                                     |

## Why this order

Pencil tools are the most visible gap. Linked editing comes next because every later tool depends
on it — without it darts and facings would have to be made twice. Construction and markings build
on both.
