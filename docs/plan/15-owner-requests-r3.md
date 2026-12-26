# Owner requests — round 3 (U1–U5): complete patterns, AI prompts, simpler editor, size tables

Received 2026-12-18. **Goal (owner):** the editor is for people who are not technical. Every piece
a garment needs must be visible, the AI can be asked in plain words anywhere, buttons and panels
must be obvious and show only what applies, and sizes must be easy to compare and copy. Renaming
of buttons and tabs comes in the next round (the owner will list them) — **do not rename now**.

| #   | Request                                                                                                                                                                                       | Size | Status         |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | -------------- |
| U1  | Buttons: blue rectangular buttons, slight radius; the chosen / active one white with a blue border and blue text                                                                              | S    | done (ADR-114) |
| U2  | Sidebar follows the selection: a piece selected → only that piece's panels; nothing selected → only the garment-wide panels                                                                   | M    | done (ADR-115) |
| U3  | Every piece to cut is shown: the mirror image of a pair (left + right front, both sleeves) and the other half of a fold piece, placed where they belong                                       | M    | done (ADR-116) |
| U4  | Sizes: a table (pop-up) with every size of a standard, pick several to compare; "Create custom sizes" starts from a chosen standard, every value and size name editable, saved as a new chart | M    | done (ADR-117) |
| U5  | Ask the AI anywhere: a prompt box in the editor; the selection decides the scope (one piece, several pieces, or the whole garment); joined pieces follow                                      | L    | done (ADR-118) |

Order: U1 → U2 → U3 → U4 → U5 (U1–U2 change every screen; U5 is the largest).

## Requirements

### U1 — Buttons

- One look for every action button: blue background (the theme's primary blue), white text,
  rectangular with a small corner radius (`rounded-md`).
- **Chosen / active** (the active tool, tab, chip or toggle — anything that stays selected after a
  click): white background, blue border, blue text.
- Destructive buttons stay red; small icon-only buttons inside lists (close ×, row menus) keep
  their quiet look so lists do not turn into walls of blue.
- Applies to the Button component, the tool rail and toolbar groups, the sidebar tab chips and the
  option chips; dark theme uses the same rule with its own blue.

### U2 — Sidebar follows the selection

- **A piece is selected:** the sidebar shows only what belongs to that piece — its measurements
  (Measure), its seam fit, the library styles of its part only, the materials on that part, its
  sketch marks and its changes. Garment-wide tabs are hidden.
- **Nothing selected:** only garment-wide tabs — pieces, sizes, style, fit (all seams), library
  (all parts), configuration, materials (all), looks, generated, messages, history, references.
- Switching selection keeps the user on the closest matching tab (Measure ↔ Sizes, Library ↔
  Library) instead of jumping to the first one.
- Tab names stay as they are (renaming is next round).

### U3 — Every piece to cut is shown

- A piece cut as a **mirrored pair** (fronts, sleeves, cuffs in pairs…) shows its mirror image
  beside it, labelled "mirror image · other side". A piece **cut on the fold** shows its other
  half opened out (dashed). Pieces cut more than twice (e.g. 46 kalis) show their count, not 46
  copies.
- The copies are **linked**: they are drawn from the original, so every edit, redraft and size
  change applies to both; clicking a copy selects the original. To make the two sides different
  the user splits the pair (ADR-086, "only the left / right one"), which turns the copy into its
  own piece.
- A View switch "Show every piece to cut" (on by default) hides the copies for a compact view.
- The pattern sheet, A4 overview and 1:1 print get the same option; the cutting layout already
  places every copy. **Follow-up** (not built in ADR-116): copies on the A4 overview, 1:1 print
  and DXF.

### U4 — Size tables and custom sizes

- Sizes tab: a **"See all sizes"** button opens a pop-up table of the chosen standard: rows = body
  measurements, columns = sizes. Tick the sizes to compare (or "All"); the design's size is marked.
  Works for every standard (International, UK, US, EU, Indian, custom charts).
- **"Create custom sizes"** (its own button): step 1 choose the standard to start from (and who it
  is for); step 2 the full table of that standard, every value editable, every size name editable,
  sizes can be added or removed; step 3 name it and save — a new organisation size chart with its
  own id (the standard is never changed). It can be used for the design at once.
- Same dialog from Settings → Sizes & dress forms.

### U5 — Ask the AI anywhere

- A prompt box always visible in the editor ("Describe a change…"). Its scope follows the
  selection, shown next to the box: **whole garment** (nothing selected), **one piece**, or
  **several pieces** (Ctrl / ⌘-click with the select tool adds pieces).
- The AI answers with changes the platform can check: style options (sleeve length, neckline…),
  recipe steps (G5) or new outlines for the selected pieces (as ADR-082). Joined pieces that must
  follow are listed and updated (ADR-086 follow-ups).
- Explicit, metered, previewed: nothing changes until the user accepts the preview; one undo step.
- Tools stay: the prompt is an alternative, never a replacement.

## Handoff (2026-12-18)

- Built U1–U5 (ADR-114–118). `pnpm verify` green in the cloud copy except
  `sketch-eval.test.ts` (it needs the sample images, which were not copied) — it passes in the
  owner's folder.
- **Owner actions:** `pnpm install` (no new packages), `pnpm db:migrate` (new column
  `pattern_edits.piece_ids`), `pnpm build`, restart `pnpm dev`. Try: select nothing and ask
  "make the sleeves long"; select a front and ask "make it 2 cm longer"; Sizes → See all sizes /
  Create custom sizes; View → Show every piece to cut.
- **Not checked in a browser** (the remote session cannot run the full stack): look over the blue
  buttons on every screen, the sidebar switching, the copies on the canvas and the dialogs; report
  anything that looks wrong.
- **Next round (owner):** renaming buttons and tabs, and reviewing the flow.
- Follow-ups: copies on A4 overview / 1:1 print / DXF (U3); E2E tests for U2/U4/U5.
