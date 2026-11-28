# Owner requests — round 2 (S1–S6): UI/UX and workflow refinements

Received 2026-11-27. **Goal (owner):** make these refinements without adding unneeded features or
changing workflows that already work. Patterns, the cutting list and the cutting layouts stay as
they are.

| #   | Request                                                                                                                                   | Size | Status         |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---- | -------------- |
| S1  | Editor toolbar: bordered buttons; AI Pencil · Markings · Shape & Size + “More”                                                            | S    | done (ADR-100) |
| S2  | One right sidebar (left one removed), tabs on 2–3 rows, Measure tab = Piece + Measure                                                     | M    | done (ADR-100) |
| S3  | Selecting a piece: “Edit through measurements” / “Change through library”, no pop-ups                                                     | S    | done (ADR-100) |
| S4  | Adding a material asks for its picture and the parts it goes on                                                                           | S    | done (ADR-100) |
| S5  | Configuration tab (fabrics per part, zip length, specs, production quantities); one-click Preview look and Tech pack; looks on the canvas | L    | done (ADR-100) |
| S6  | Tech pack: company logo + name, intro on page 1, size chart from page 2, BOM of used materials without prices, costing table              | M    | done (ADR-100) |

## Answers (2026-11-27)

- **Production quantity:** per size (M: 200, L: 300); each size has its own unit cost (fabric
  metres differ), the total adds them up.
- **Size chart:** rows = the body measurements; one **garment** column per selected size; a final
  **body** column for the base size (the size the pattern is drawn in).
- **Looks in the editor:** the newest finished look floats on the canvas next to the sketch picture,
  with arrows to step through the others.
- **“Marking”** = the Markings group (buttons, drill holes, placement, notes, stitch lines).

## Requirements

### S1 — Editor toolbar

- Category buttons get a subtle border and even spacing.
- Visible groups, in this order: **AI Pencil** (the Sketch & AI tools), **Markings**, **Shape &
  Size** (Size & shape). Everything else (Draw & cut, Match seams, Construction, Points & curves,
  Transform, Measure & mark, Arrange, View & output) is in a **More tools ▾** dropdown on the right
  of the bar; the group picked from it shows as the active one. Select / Pan stay in the tool rail.

### S2 — Sidebar

- The left sidebar is removed; its tabs (Pieces, Library, Sketch) join the right sidebar.
- The tabs wrap onto two or three rows as the width needs, each tab a small bordered chip.
- **Measure** tab = the former Piece and Measure sub-tabs: piece measurements on top; piece size,
  cut, transformations (rotate / flip / lengthen…) below. Sizes, Style and Fit stay.

### S3 — Selecting a piece

- With a piece selected, the right sidebar offers **Edit through measurements** (opens Measure) and
  **Change through library** (opens Library on that part). No dialog opens for either; the
  right-click “… styles” entry opens the Library tab instead of a pop-up.

### S4 — Adding a material

- Adding a fabric, button, zip or other material asks at once for its **picture** and the **parts**
  it goes on (fabrics: front, back, sleeves…; buttons / zip: the garment). The parts chosen are
  written into the design as the Preview look's fabric choice did (one undo step).

### S5 — Configuration

- New right-sidebar tab **Configuration** holding everything the Preview look and the Tech pack
  need: model; one fabric or one per part; buttons; zip and its **length**; other garment /
  material specifications (care, season-free notes); **production quantity per size**.
- **Generate preview look** and **Generate tech pack** run in one click with the saved
  configuration (no dialog; the dialog stays reachable for “change settings”). Missing items are
  listed in the Configuration tab instead of a pop-up.
- The newest look shows on the canvas (floating card, arrows for the others).

### S6 — Tech pack

- **Page 1:** company logo and name at the top; the introductory facts and the look fit on page 1.
  The logo is uploaded in Organization settings.
- **Size chart from page 2:** rows = every body measurement; one garment column per selected size;
  final column = base-size body measurement.
- **Bill of materials:** only the materials the garment uses; no supplier or price; quantities and
  sizes only.
- **Costing table:** each used material, quantity per garment, rate, line cost; unit cost per size;
  production quantity per size (from Configuration); total production cost.
- Patterns, cutting list and cutting layouts: unchanged.

## Build order

S1 → S2 → S3 → S4 → S5 → S6 (S6's costing needs S5's production quantities).
