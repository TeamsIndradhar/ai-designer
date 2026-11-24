# 12 — Owner requests, round 1 (2026-11-23)

> The owner paused the iteration plan (I22 onwards) for ten changes. Some are small, some are large.
> This file turns each one into requirements we can build and test. **Nothing here is built yet.**
> Build in the order in §2. Each item gets its own ADR when it is built (ADR-091 onwards), and
> PROGRESS.md records it. The owner's own words are summarised at the top of each item.

Status values: `todo` · `in_progress` · `done` · `needs owner` (an open question blocks it).

| ID  | Request                                                             | Size | Status                                    |
| --- | ------------------------------------------------------------------- | ---- | ----------------------------------------- |
| R1  | Patterns overview print on A4 (1–3 sheets) + sizes in the tech pack | M    | done (ADR-092)                            |
| R2  | Save points: Ctrl+S checkpoints between undo and commit             | M    | done (ADR-094)                            |
| R3  | Messages panel: editor messages tracked in a side panel             | M    | done (ADR-093)                            |
| R4  | Rich piece measurements in one place                                | L    | part 1 done (ADR-096); part 2 needs owner |
| R5  | Preview look rebuilt: model, fabrics per part, closures, materials  | L    | done (ADR-097)                            |
| R6  | Point pencil: numbered points, fitted shape, editable points        | M    | done (ADR-095)                            |
| R6b | Point pencil: points only, double-click curve, hints, re-order      | M    | done (ADR-099)                            |
| R7  | Generate menu; simpler, build-only tech pack                        | L    | done (ADR-098)                            |
| R8  | Hide "Garment flat" for now                                         | XS   | done (ADR-091)                            |
| R9  | Rename "Print on A4…" to "Actual Size Print"                        | XS   | done (ADR-091)                            |
| R10 | Hide the component view after generating; readable piece layout     | S–M  | done (ADR-091)                            |

Sizes: XS < 1 h · S ≈ half a session · M ≈ one session · L = two sessions or more.

---

## 1. Requirements

### R1 — Patterns overview print on A4, and sizes in the tech pack

**Owner:** Today the editor prints at actual size only (tiled A4 sheets to tape together). Add a
second print: **all the pieces arranged on one to three A4 sheets**, each piece showing its
dimensions and a little text, readable and not cluttered. The tech pack's pattern pages show the
pieces but **not their sizes**; add them.

**Today:** `cad-chrome.tsx` "Print on A4…" = actual size, tiled, with an assembly map (ADR-073).
The tech pack's "Patterns & cutting list" page draws the pieces without dimensions
(`design-ai/src/techpack-pattern.ts`).

**Requirements**

1. A new print in the editor, **Pattern overview (A4)**, next to Actual Size Print (R9). It prints
   every piece of the open garment (or of the whole design on the All tab) **scaled down** and
   packed onto as few A4 portrait sheets as possible: the target is 1–3 sheets, with landscape
   allowed when it saves a sheet.
2. **One scale for every sheet**, chosen from round values (1:2, 1:4, 1:5, 1:8, 1:10). Use the
   largest scale that fits within 3 sheets. The scale is printed on every sheet with a 10 cm scale
   bar, so the drawing can still be measured with a ruler.
3. **On each piece:** its name, the cut quantity (e.g. "Cut 2, mirrored"), the grainline, the
   overall width × length in cm, and the length of each seam on its edge. Notches stay. Labels are
   never smaller than 7 pt when printed. When a piece is too small for its seam labels, they move
   to a numbered legend beside the piece.
4. **Sheet header:** design name, garment, size, date, sheet _n_ of _m_. **Footer:** scale and
   seam-allowance note ("seam allowance included / excluded").
5. Pieces never overlap; there are at least 8 mm between pieces and at least 10 mm margin.
   A piece is rotated by 90° only if that saves a sheet, and its grainline turns with it.
6. Choices before printing: A4 or Letter; seam allowance shown or not; one garment or all; and
   which sizes to show, as nested outlines in the base size's sheet (optional, off by default).
7. The **tech pack** pattern page uses the same layout code, so it shows the same dimensions:
   at most 2 pages for the patterns, and the scale printed (see R7.8).

**Acceptance:** a shirt (about 12 pieces) fits on ≤ 3 A4 sheets, and every label measures ≥ 7 pt
in the PDF. Labels never overlap other labels or other pieces (checked by the layout code, which
fails the e2e test if they do). Printing from the browser and the server PDF give the same layout.

---

### R2 — Save points (Ctrl+S): safer than undo, lighter than commit

**Owner:** Commit is a "hard save" and undo/redo is good. Add a third kind of save: **Ctrl+S makes a
save point**. It is for work that isn't finished — a sleeve reshaped, pencil marks drawn — so it
shouldn't be committed yet. After a refresh, or coming back later, undo/redo is gone and those
steps can't be recovered. Every change should leave the previous state safe.

**Today:** every change is already autosaved to the working copy on the server (ADR-050), so a
refresh does **not** lose work. What is lost is the **undo history**: it lives in the browser's
memory. Ctrl+S only sends the pending changes (`use-editor-shortcuts.ts`). Commit makes an
immutable revision.

**Requirements**

1. **Save point** = a named snapshot of the working copy kept on the server (design state + version
   - time + who). It is **not** a revision: no approval, no tech pack, and it can be deleted.
     New table `working_copy_checkpoints`; the design module owns it.
2. **Ctrl+S** (and a "Save point" button by the save chip) makes a save point at once. The default
   name is the time plus a summary of the last few changes ("14:32 — sleeve hem, 3 marks"). An
   optional name can be typed in a small popover; Enter confirms.
3. **Automatic save points** (default on, switchable per user):
   (a) before every AI change is accepted (Apply sketch with AI, a follow-up card);
   (b) before restoring a revision or a save point;
   (c) every 10 minutes of editing when something changed;
   (d) when the editor is closed or hidden with changes since the last save point.
   Automatic ones are marked "auto". Keep the last 30 automatic ones per design; manual ones
   stay until deleted.
4. **History panel** gets a **Save points** list (newest first): name, time, auto/manual, Restore,
   Compare with now, Rename, Delete. **Restore** first makes a save point of the current state,
   so restoring can itself be undone, then replaces the working copy (one design operation).
5. **Undo survives a refresh:** the undo/redo stack is rebuilt from the server's operation log of
   this working copy (the last 100 steps of this user since the last commit). This needs a read
   route over the operations already stored (ADR-049). It is shown as "History restored after
   reload".
6. Order of safety, as the owner put it: **undo** (steps, this session and after a reload) <
   **save point** (snapshots, kept until deleted) < **commit** (immutable revision).

**Acceptance:** reshape a sleeve and draw marks, press Ctrl+S, change more, then reload. Undo still
steps back. Restoring the save point brings back exactly the sleeve and marks of that moment, and
a second save point lets that restore be undone. An e2e test covers all of this.

---

### R3 — Messages panel instead of pop-ups on the canvas

**Owner:** Messages pop up over the editor. Give them a **dedicated place in a sidebar** and keep
track of them: which are resolved and which still need an answer. For example, the editor asks
"the cuff no longer fits — change it too, or keep as is?". After a refresh or something else, that
question is gone, and with it any record of what was asked and what we answered. **When a change
is undone, the messages it caused must disappear too.** Avoid things on top of the screen.

**Today:** about 15 `toast.*` calls in the editor, plus cards on the canvas (`RelatedNudge` "Keep
as is" follow-ups, the "same trim on" card, "side seams no longer fit") in `pattern-cad.tsx`. They
are in memory only.

**Requirements**

1. A **Messages** tab in the right panel of both editors, with a count badge of open messages. The
   canvas cards and editor toasts move there. Only short confirmations ("Saved", "Copied") stay as
   small toasts, at the bottom, never over the canvas.
2. **Each message** has: kind (question · warning · info · AI · error), text, the pieces/parts it is
   about (click to select them on the canvas), time, the change that caused it (operation /
   undo-step id), state (**open · answered · dismissed · withdrawn**) and, when answered, the
   answer chosen ("Changed the cuff", "Kept as is") and by whom.
3. **Questions keep their buttons** in the panel (Change it too / Keep as is / Same change on Back…).
   Answering applies the change as an ordinary undoable step, and the message records it.
4. **Undo:** undoing the step that caused a message marks it **withdrawn** (greyed and collapsed,
   not deleted). Redo brings it back as open. Undoing the _answer_ reopens the question.
5. **Kept across reloads and devices:** messages are stored per design working copy on the server
   (new table `editor_messages`, design module), so a refresh shows the same list. A commit
   records the open questions in the revision summary ("2 questions unanswered").
6. Filters: Open (default) · All · by piece. "Dismiss all info" clears the noise. Open questions
   show a dot on the pieces they concern.
7. A canvas pop-up remains only for actions the designer is doing right now (the drawing
   suggestion that appears while drawing). It disappears as soon as the designer moves on, and
   its outcome is still logged in the panel.

**Acceptance:** shorten a sleeve hem → a "cuff no longer fits" question appears in the panel (not on
the canvas). Reload → it is still open. Answer "Change it too" → it is answered and the cuff
changed. Undo → the cuff is back and the question is open again. Undo the hem change → the question
is withdrawn.

---

### R4 — Rich piece measurements in one place

**Owner:** In the right panel, under the pattern pieces, there is a Sizes option. Enhance it: show
**every measurement** of the piece — angles, slant lengths, vertical and horizontal lengths and
widths, curves and more — and let the designer change them all, organised in one place so nothing
has to be hunted down. _The message continues with "Second would be again currently when we
select…" and is cut off there; see Q1._

**Today:** the right panel has Piece · Sizes · Style · Checks tabs (`pattern-workspace.tsx`
`PatternSidePanel`). Measuring is split across tools: Measure distance, Seam length and allowance,
Size by measurement, Lengthen/Widen at lines.

**Requirements**

1. The **Measurements** tab (Sizes renamed, or a new tab beside it) for the selected piece, grouped:
   - **Overall:** width, length (along the grainline), area.
   - **Edges:** every seam/edge with its length; for straight edges also the angle to the
     grainline; for curves also the chord length (the slant: straight distance end to end) and
     the depth (furthest point from the chord).
   - **Corners:** the inside angle at each corner point.
   - **Construction:** dart legs and intake, pleat depths, notch positions (distance from the
     corner along the seam), the button spacing.
   - **Matching:** each seam's partner and the difference ("side seam 1.5 mm longer than back"),
     already known from the seam checks.
2. **Every value is editable** (typed in cm or mm, the user's unit). The engine reshapes the piece
   the least it can: an edge length moves its end point along the edge direction, an angle turns
   the next edge about the corner, a curve depth moves the middle control points. Matching pieces
   follow, using the linked-editing rules (ADR-069/086), including the "both / one side" choice.
3. **Locks:** a padlock beside each value keeps it fixed while others change (e.g. keep the
   armhole length while the side changes); a locked value that would have to change is reported,
   not broken.
4. Hovering a row highlights that edge, angle or point on the canvas. Clicking a point or edge on
   the canvas scrolls the list to it.
5. **Body/garment fit block** (top of the tab): the measurements the size chart uses for this
   piece (half chest, sleeve length…), designed vs. graded value per size.
6. Each change is one undoable design operation (`change_pieces`) with a readable label
   ("Front: side seam 52.0 → 54.0 cm").

**Acceptance:** select a front. All of its edges, corners and curve depths are listed. Typing a new
side-seam length changes the front and offers the matching change on the back. A locked armhole
length stays the same.

---

### R5 — Preview look, rebuilt

**Owner:** The current preview look doesn't suit. Rebuild it:

- The look is shown **on a model** that matches the garment: female, male (and children as the
  audience says).
- Clicking Preview look asks for what matters.
- **Fabrics:** one fabric for the whole garment (the simple case), or different fabrics for
  sleeves, pockets, front, back… chosen simply.
- **Other options:** for a shirt, which buttons; if there is a zip, which zip — with pictures.
- These are kept with the design, in a **materials section** (fabrics, buttons, zips, labels and so
  on).
- The tech pack uses this preview look and nothing else.

**Today:** looks (ADR-064/085) render from the pattern sheet + coloured flat + fabrics, with style
(model / line sketch), presentation presets, a view count. Colours/prints/fabrics per part exist
(ADR-079); a trim library with prices exists (ADR-084).

**Requirements**

1. **Materials** — a new section of the design (right-panel tab **Materials** and a project-level
   list): each material has a type (fabric · button · zip · label · thread · interfacing · trim ·
   other), name, pictures (uploaded assets), supplier/article/price (optional), colour, and for
   fabrics the composition and width. Materials can come from the organization library
   (artifacts, like trims today). This is the single source for the look, the BOM (R7) and the
   cutting layout per fabric (R7).
2. **Preview look dialog**, step by step:
   1. **Model:** chosen automatically from the design's audience (women → female model, men →
      male, girls/boys → child), shown and changeable; pose (front / back / ¾) and background as
      today.
   2. **Fabrics:** "One fabric for everything" (pick one material) **or** "Different fabrics":
      each part group (body front, body back, sleeves, collar, cuffs, pockets, waistband, lining…)
      listed with a picture of the part and a fabric picker. Quick actions: "same as body", "all
      sleeves + cuffs". Groups come from the garment's pieces.
   3. **Closures & trims:** asked only when the garment has them (buttons marked → "Which
      buttons?"; a zip → "Which zip?"; trims on the pattern → shown). Pick from Materials or
      upload a picture now (which adds it to Materials).
   4. **Generate** one image (front) by default, back optional.
3. The prompt uses the pattern sheet (shape) + fabric swatches mapped to parts + closure pictures +
   model; the AI-calls view (ADR-088) shows all of it.
4. **One current look per design:** the newest successful look is the _current_ one; the tech pack
   (R7) uses it on its cover. Older looks stay in the list and any one can be "used in tech pack".
5. The old Looks panel is replaced; looks already made stay viewable.

**Acceptance:** for a women's shirt with a striped body and plain cuffs and collar, the dialog
suggests a female model. Fabric per group is chosen in under a minute. Buttons are asked for
because the pattern has button marks. The generated look and the tech pack cover use the same
image.

---

### R6 — Point pencil: numbered points, fitted shape, editable points

**Owner:** Freehand drawing isn't accurate because hands aren't steady, but a designer knows which
points the change must pass through. Add a pencil that only **drops points**: each click adds the
next point, **numbered 1, 2, 3, …** to show the direction, and a **double-click finishes**. The
system then works out the shape the points describe and draws it — **not straight lines**. The
points can be moved afterwards and the shape follows. Add the same **point editing** to the two
other pencils that use points.

**Today:** the sketch tools include "Point to point" (straight segments) and "Curve through points"
(one smooth curve). Marks cannot be edited after they are drawn.

**Requirements**

1. New sketch tool **Point pencil**. Clicks add numbered points, shown with their order and an arrow
   for direction. Backspace removes the last point, Esc cancels, a double-click or Enter finishes,
   and clicking point 1 closes the shape.
2. **Shape fitting** on finish: decide for each point whether it is a **corner** (sharp change of
   direction, > ~35°) or **smooth**, and fit segments between them:
   - straight lines where the points are collinear;
   - arcs or smooth curves elsewhere (centripetal Catmull-Rom → cubic Béziers);
   - recognise common garment shapes (V, U/scoop, S-curve, single arc) and snap to them when the
     fit is close.
     Show the result at once, with a small chip to switch the reading: "Fitted · Straight lines ·
     Smooth curve".
3. **Edit points** for marks from the Point pencil, Point to point and Curve through points: drag
   a point, double-click a segment to add a point, Alt-click a point to remove it, toggle corner /
   smooth. The fitted shape updates live. Editing is one undo step per drag.
4. The marks work exactly like the other sketch marks (intent, words, Same on, Apply as drawn,
   Apply with AI).

**Acceptance:** five clicks along a scoop neckline give a smooth U with no kinks. Three clicks
forming a V give two straight legs and a sharp point. Dragging point 3 reshapes the curve. A Point
to point mark can be edited the same way.

### R6b — Point pencil: required updates (2026-11-24)

**Owner:** (1) while selecting, show only the numbered points, no connecting lines; (2) a double
right-click completes the group and draws a curve through the points; (3) the system adjusts the
curve to the intended shape and suggests improvements in the Messages section; (4) points can be
re-ordered, moved and added after the curve is drawn; (5) mouse: right-click adds a point, double
right-click completes, left-click removes the last added point, double left-click deletes the whole
shape; (6) keep refining until the shape is right.

**Swapped (owner, same day):** the buttons are the other way round — a **click adds** a point, a
**double-click completes** the curve; a **right-click removes** the last added point, a **double
right-click deletes** the shape.

**Built (ADR-099):** points only while dropping (numbered, a ghost "Point N" at the cursor); the
mouse scheme above for the Point pencil (the right-click menu is not shown with this tool; Esc goes
back to Select as before; Enter / Backspace still work); after the curve: drag a point, click the
shape's line to add one, right-click removes the point last added, Earlier / Later / Reverse in
the card re-order them, Alt-click removes a point, double right-click deletes the shape (Ctrl+Z
brings it back); suggestions in Messages with one Apply each — points out of order (the line crosses itself),
two points on top of each other, ends that almost meet, a wobble, a nearly-corner, nearly
symmetric. Applying one changes the shape (one undo step) and the new shape is looked at again.
Point to point and Curve are unchanged.

---

### R7 — Generate menu and a simpler, build-only tech pack

**Owner:**

- The tech pack dialog **must not ask for sizes or standards again** — they were already chosen.
  It may offer _more_ sizes ("base is L; add S, M?"), but never change the standard or the base
  size.
- Replace "Generate tech pack" with a **Generate** menu: Preview look · Tech pack · Body
  measurements · Garment details / print instructions.
- The tech pack holds only what is needed to **make** the garment:
  - **Cover:** name and basic facts, plus the image from the latest preview look.
  - **No body measurements** in the tech pack (their own download). The size chart shows the
    garment's points of measure (finished sizes to cut and sew), not the body's.
  - **BOM with pictures** of each material (fabrics, zip, buttons, label). Missing items, such as
    a label, are asked for when generating.
  - **Patterns & cutting list:** all pieces together on 1–2 pages with their sizes; readable when
    printed on A4.
  - **Cutting layout per fabric** (sleeves in another fabric → their own layout).
  - The construction/print instructions page becomes its own document.

**Today (ADR-085):** cover + look + size chart with body + BOM per size + patterns + cutting list +
cutting layout + construction + open items. The dialog has the size system, base, sizes and look
options (`techpack-button.tsx`).

**Requirements**

1. **Generate** menu in the editor header (replaces "Generate tech pack"):
   - **Preview look…** → R5 dialog;
   - **Tech pack…**;
   - **Body measurements** (PDF of the chosen sizes' body measurements, from the size chart);
   - **Garment details & sewing instructions** (construction order, seam and finishing notes,
     quality points — the old last pages).
     Each is generated and listed like tech packs today (history, download, AI-run box where AI is
     used).
2. **Tech pack dialog:** shows the design's standard and base size as read-only text ("EU women ·
   base L"). Its only choices: **extra sizes** (chips of the same standard), whether to include
   the cutting layout, and the AI provider. No look options here, because the cover uses the
   current look (R5.4). If there is no look yet, it offers "Make a preview look first" or "Use the
   coloured flat".
3. **Missing-information check before generating:** materials the garment needs but doesn't have —
   main fabric, any second fabric assigned to parts, buttons (if marked), zip (if marked), main
   label, size label, care label. Each missing item can be added on the spot (a picture + name)
   or skipped. Skipped items appear in the BOM as **"to be specified"**.
4. **Cover page:** design name, style number, season, garment type, base size + sizes, fabric(s),
   designer, date, revision. The current look image is large. Nothing else.
5. **Size chart page:** **garment points of measure only** (chest width, body length, sleeve
   length, cuff width, hem width…), finished measurements per size with tolerances (± mm),
   plus a small "how to measure" diagram on the front flat. No body measurements.
6. **BOM page:** one row per material, with its **picture thumbnail**, name, placement, quantity
   per size, supplier/article and price when known. Status: specified / to be specified.
7. **Patterns & cutting list:** the R1 overview layout (≤ 2 pages), each piece with its size and
   seam lengths, plus the cutting list (piece, fabric, cut qty, mirrored, grain).
8. **Cutting layout:** one marker **per fabric** (main, each contrast fabric, lining,
   interfacing), using the R5 fabric assignment. Each shows its fabric picture, width and metres
   per size.
9. Removed from the tech pack: body measurements, the construction/sewing pages (now their own
   document), and the "open items" list (missing items show in the BOM instead).

**Acceptance:** the tech pack for a shirt with contrast cuffs has 5–7 pages: cover with the look,
size chart (garment only), BOM with pictures, patterns ≤ 2 pages, and cutting layouts for the main
and cuff fabrics. The dialog never shows the size standard as a choice. A missing care label is
asked for and shows as "to be specified" when skipped.

---

### R8 — Hide "Garment flat" for now

**Owner:** Disable "Garment flat" for now; it will be worked on later.

**Requirements:** hide the **Garment flat** toggle (`cad-chrome.tsx` `flat-toggle`) and the flat
panel in the editor behind a feature flag `garmentFlat` (off by default; per-organization setting
later). Code and tests stay; the e2e tests that use the flat turn the flag on. The flat is still
used _internally_ where other outputs need it (coloured flat for the look reference, tech pack
flats) until R5/R7 replace those uses.

**Acceptance:** no Garment flat button in the editor; everything else unchanged.

---

### R9 — Rename "Print on A4…" to "Actual Size Print"

**Requirements:** in the View & Output bar, the button and its dialog title read **Actual Size
Print** (tooltip: "Print at real size on A4 or Letter sheets to tape together"). The test id stays
`print-a4`. R1 adds **Pattern overview (A4)** beside it.

---

### R10 — Hide the component view after generating; readable piece layout in the editor

**Owner:** After generating from a sketch, a fabric or anything else, the results page shows the
components in a cramped view. It isn't really an editor; hide it for now. And in the editor,
**when all pieces are open, arrange them properly**: real spacing, and big enough to read, so the
result looks like a finished, professional job.

**Requirements**

1. Hide the component/reconstruction view on the analysis results pages (sketch, photo, fabric
   starts), behind a flag; the rest of the page (reading, checklist, patterns, Open in editor)
   stays.
2. **Editor layout of all pieces** (All tab and each garment tab), applied on first open and with a
   **Tidy layout** button:
   - pieces grouped by garment, then body → sleeves → collar/cuffs → small parts, in reading order;
   - a gap of at least 40 mm (piece scale) between pieces and a 60 mm gap between groups, with
     labels never overlapping;
   - fit-to-view picks a zoom where the piece names are at least 11 px on screen. If everything
     can't fit at that size, it lays out in rows the designer scrolls, instead of shrinking;
   - pieces the designer has moved keep their place (Tidy layout asks before moving them).
3. The layout is saved with the design (piece positions on the sheet), so it is the same after a
   reload and on other devices.

**Acceptance:** a shirt opened from a sketch shows every piece separated and readable at the
initial zoom. Tidy layout restores the order after pieces were dragged around.

---

## 2. Build order (proposal)

1. **R9, R8** — renames and flags (quick).
2. **R10** — hide the component view; readable piece layout (visible quality, small).
3. **R1** — pattern overview print. Its layout code is reused by R7.
4. **R3** — Messages panel, before R2, because save points and restores post messages.
5. **R2** — save points and undo after a reload.
6. **R6** — Point pencil and point editing.
7. **R4** — rich measurements (once Q1 is answered).
8. **R5** — Materials + new preview look.
9. **R7** — Generate menu and the new tech pack (needs R1, R5).

After R1–R10 the iteration plan resumes at I22.

## 3. Open questions (defaults are used if not answered)

| #   | Question                                                                                                          | Default if not answered                                            |
| --- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Q1  | R4 stops at "Second would be again currently when we select…". What was the second point?                         | Build part 1 (measurements); hold part 2 until answered.           |
| Q2  | R3: right sidebar or left?                                                                                        | Right panel, a "Messages" tab next to Pattern / Looks / History.   |
| Q3  | R2: should save points be visible to the whole team or only to the person who made them?                          | Visible to everyone who can edit the design; the creator is shown. |
| Q4  | R5: children's garments — child model, or a mannequin?                                                            | Child model, matching the audience (girls/boys).                   |
| Q5  | R7: are "Body measurements" and "Garment details & sewing instructions" PDFs only, or also pages people can edit? | PDF downloads, generated like the tech pack.                       |
| Q6  | R1/R7: should the overview print show every size nested, or the base size only?                                   | Base size only; nested sizes optional in the print dialog.         |
