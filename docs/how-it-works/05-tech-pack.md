# 5. Component 3 — the tech pack

**Code:** API `apps/api/src/modules/techpacks`; worker `apps/worker/src/jobs/ai-studio.ts`
(`techPackHandler`); document `packages/design-ai/src/techpack.ts` (`buildTechPack`),
`techpack-pattern.ts`, `techpack-vector.ts`, `techpack-html.ts`, prompts in `prompts.ts`; pattern
helpers from `packages/pattern-model` (cut lines, markers, sewing order). Decisions: ADR-056,
ADR-057, ADR-058, ADR-060, ADR-067.

## The Generate menu and the build-only tech pack (R7, ADR-098)

Pattern designs have a **Generate** menu in the editor header: **Preview look…**, **Tech pack…**,
**Body measurements…** and **Garment details & sewing instructions…**. Each makes a document of
the committed revision (listed and downloaded like tech packs).

- **Tech pack** — only what is needed to _make_ the garment, no AI: a **cover** (name, style
  number, garment, revision, base size and sizes, fabrics, designer, date) with the tech pack's
  look large (or the coloured flat when there is no look); the **size chart** of the garment (points
  of measure with ± tolerances, never body measurements); the **bill of materials** from the
  Materials tab, one row per material with its picture, placement, quantity per size, supplier and
  price, plus the trims; the **patterns** (the A4 overview, ≤ 2 pages) and the **cutting list**
  (piece, fabric, cut, mirrored, grain); and a **cutting layout per fabric** — pieces grouped by the
  fabric their part is made of (R5), each with its picture, width and metres per size.
- The dialog shows the design's own standard and base size as text ("UK girls · base 7-8y"); it
  only offers **more sizes** of that standard, the cutting layout on/off and the cover. Before
  generating it lists **missing materials** — main fabric, buttons and zip when marked, main, size
  and care labels: add each now (a name and a picture) or skip it; skipped ones show as **"to be
  specified"** in the bill of materials.
- **Body measurements** — the body measurements of the chosen sizes, as their own PDF.
- **Garment details & sewing instructions** — construction order, stitching, finishing, quality and
  care, drafted with AI (generic steps when AI fails).
- Code: `design-ai/src/techpack-v2.ts` (`buildDocumentV2`, `neededMaterials`, `fabricMarkers`,
  `materialsBom`), `techpack-html-v2.ts` (`documentHtml` picks the renderer; older tech packs keep
  their layout), worker `buildOnly`, web `editor/studio/generate-menu.tsx`. Designs without
  patterns keep the older tech pack.

### Page 1, size chart, BOM and costing (owner request S6, ADR-100)

- **Page 1:** the company logo and name (Organization settings → Company logo), the design's name,
  the look (or the flat), the facts and the specifications from the Configuration tab — all on one
  page.
- **Size chart (from page 2):** one row per body measurement, a **garment** column per size in the
  tech pack (finished measurements, ease included), and a final **Body** column with the base size's
  actual body measurements; garment-only measures (lengths, openings) follow.
- **Bill of materials:** only what this garment uses — fabrics cut for a piece, the chosen buttons /
  zip, labels and the rest — with pictures, placement and quantities per size; no suppliers or
  prices.
- **Costing:** each material's quantity per garment × its rate (Materials → price), the unit cost
  per size, the production quantity per size (Configuration) and the **total production cost**.
  Materials without a price are listed and left out; different currencies are not added up.
- Patterns, cutting list and cutting layouts are unchanged. The tech pack's sizes are the base size
  plus every size with a production quantity when generated in one click.

### One piece and production (ADR-126)

The editor's **Production order** (quantity per size, wastage, costs; INR by default) is saved on the
design. With an order, the bill of materials and the costing each have two tables: one garment in the
base size, and the whole order (what to buy and how much). The Generate menu has three items: with
cost, without cost, with body measurements. The cover shows no Fabric or Revision.

### Quantities, cost preview and sewing instructions (ADR-128)

Each material has a quantity per garment (typed, or read from the pattern). **Preview cost** in the
Production order, the tech pack window and Global configuration runs the same `costing()` as the tech
pack, in the browser. Sewing instructions are the only AI-written part; the window chooses the model.

### Sizes, costing and grouping (ADR-129)

The sizes ticked for the tech pack are the only ones in the tech pack, the production order and the
costing; the base size is always in. While none are ticked, the sizes with a quantity are used.
**Production order** holds sizes, quantities, dates and materials; **Product costing** holds prices, making
costs and margin. The tech pack window only shows these until **Edit** is pressed. The bill of materials
and the costing list the same kind of material together: every fabric, then every button, and so on.

### Verified quantities, body against pattern, printing a part (ADR-131)

**BoM and costing** (top bar) lists every material with the quantity the system worked out. When the
master knows better, the real amount goes in the column beside it; the patterns stay as they are. The
order, the costing and the tech pack then use the verified amount, and the tech pack shows both. A size
left empty follows the base size in proportion.

A tech pack **with body measurements** has two columns under every size: Pattern and Body. A dash means
no piece shows that measurement on its own; `*` marks bust, waist and hip, the width the pieces are
drafted to.

**Print as per requirement** on the tech pack's page prints only some information (the bill of materials,
the patterns…), or saves some pages of the PDF.

### The picture, the fabrics and the garment details (ADR-130)

The window asks for the **picture on the cover**: on a model, a line sketch, or the pattern flat. A
finished look is used when it still shows the design; if there is none, the tech pack draws it. If that
fails, the flat is on the cover and the page says why.

A **fabric photo** is not the print. It is read once (colours, print and its repeat, weave, sheen, drape,
and which folds, shadows and tags belong to the photo only). A clean swatch is cut from where the cloth
lies flat, and the garment is drawn from that cloth.

**Garment details & sewing instructions** are their own item in the Generate menu and never part of the
tech pack.

## The rule

A tech pack **documents one committed revision** — never the draft — and never changes the design.
Everything measurable comes from the **patterns**; the AI only writes notes and draws pictures, and
anything unknown is listed as _missing_ rather than invented.

## The job, step by step

```mermaid
flowchart TB
  A[POST /designs/:id/techpacks<br/>revision, provider, presentation, sizing] --> B[TechPack row + techpack.generate job]
  B --> C[Read the revision<br/>check content hash]
  C --> D[Load the sketch as reference]
  D --> E[AI text: construction notes<br/>context = pattern description,<br/>pattern section, proposed sewing order]
  E --> F[AI look images*: model and / or mannequin<br/>from the pattern sheet + coloured flat]
  F --> G[buildTechPack<br/>document from the patterns]
  G --> H[HTML → PDF<br/>headless Chromium]
  H --> I[Stored: document JSON, images, PDF]
```

(\*on a model, on a mannequin, both or none — chosen in the dialog, ADR-085.)

| Stage shown                  | What happens                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reading the committed design | Loads the revision, verifies the canonical-JSON hash, upgrades old schema versions                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Drafting construction notes  | One **text** AI call (`techpack_text`): description, construction steps, stitching, finishing, quality checkpoints, care. Given the pattern description, the pattern section and the deterministic sewing order as context. If it fails, the document uses the deterministic order.                                                                                                                                                                                                                                                                |
| Generating the … image       | One **image** AI call per view. Prompt = the garment description built from the patterns ("Shorts for boys, size 8y… Waistband type: fitted; Belt loops: 6…; Finished measurements…; Pieces…") + presentation (model, pose, background) + the colours, prints and fabrics (ADR-079). Reference images: the **garment flat drawn from the patterns in its colours** (pattern-first designs; it is also the document's drawings), the original sketch as a look reference only, and any fabric pictures. Failures are recorded as "Not generated: …" |
| Assembling the tech pack     | `buildTechPack` (below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Printing the PDF             | HTML rendered by headless Chromium (needs Chrome/Chromium on the server or `PDF_CHROMIUM_PATH`)                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

## Sizes (ADR-067)

The dialog asks for the **size standard** (International, UK, US, EU, India (provisional, G4) or one of the organization's
size charts), the **base size** — the design's size converted to that standard; the patterns are
drawn in it — and the **sizes to produce** (chips, "All sizes" / "Base only"). The API checks every
size belongs to the standard for the design's wearer, orders them small to large, and copies a
custom chart into the tech pack so it never changes later.

The **size chart** (`design-ai/src/techpack-sizes.ts`) has two tables, sizes as columns, base size
highlighted:

- **Finished garment** — chest, waist, hip, centre back length, sleeve length, sleeve opening, skirt
  length, hem width, outseam, inseam, leg opening (whatever the garment has). The base column is
  read off the drawn patterns (hand edits included); every other size is **graded** by drafting that
  size (`specForSize`: chart values of the size + every measurement change the designer made) and
  adding the difference to the base.
- **Body measurements** — height first, then everything the garment is drafted from.

Notes under the tables say what is graded and flag hand-edited pieces (drawn in the base size only).

## What the document contains (pattern-first designs)

Layout (ADR-085 — rich but few pages, about 8 for a dress): A4; running header (design name —
technical package · style no.) and footer (style no. · revision · project · page x / y) on every
page. Tables have no technical ids or source columns; statuses appear only where they matter
(_estimate_, _missing_). Everything follows the **committed revision** the tech pack is made from
(the dialog commits the latest patterns first), so pencil edits, colours and trims are all in it.

| Page                             | Source                                                                                                                                                                                                                                              |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Overview** (page 1)            | name, garment, wearer, style no., revision, size standard and range, base size, allowances, project, date; description; key style options as chips; **trims** (one line per kind: where, how long); **front and back flats** with colours and trims |
| **Look**                         | the garment **on a model, on a mannequin or both** (chosen in the dialog), drawn by AI like a look preview: from the pattern sheet, the coloured flat with trims and the fabric pictures — no original sketch                                       |
| **Size chart — UK** (…)          | finished garment and body measurements per size, on one page                                                                                                                                                                                        |
| **Bill of materials — per size** | one column per size: fabric metres from each size's own cutting layout (graded pieces + self-fabric trim strips), trim metres per size (graded seams) with supplier and cost, buttons, zips per size, main / size / care labels                     |
| **Patterns & cutting list**      | pattern sheet (with trims) + table (cut, size, seam allowance and notes, fabric; trim strips included)                                                                                                                                              |
| **Cutting layout**               | marker drawing(s), length and % used (base size, planning estimate)                                                                                                                                                                                 |
| **Construction & quality**       | AI-drafted steps (marked) or the deterministic sewing order (incl. attaching the trims); stitching; finishing; quality checkpoints; care                                                                                                            |
| Open items                       | what is not specified yet, **grouped**                                                                                                                                                                                                              |

Removed in ADR-085: the separate overview, garment views, presentation and specification pages
(style and seam checks stay in the editor), and the one-page-per-piece drawings (the pattern sheet,
DXF and 1:1 print in the editor cover them). Front/back/side AI views are no longer generated.

Removed in ADR-067: the AI processing record, technical ids (piece ids), source and status columns
on every row, and long attribute lists per component (component designs get a short table:
component, fabric, key details).

## The deterministic sewing order (`pattern-model/src/sewing-order.ts`)

Built from the parts the pattern actually has, in standard order: cut and mark → interface →
darts / gathers → yoke → shoulders → button placket / front edges → collar or neckband or facing →
hood → sleeve plackets → set in sleeves → side seams → pockets → cuffs → (bottoms: back / welt /
cargo / slant pockets, pleats, fly, outseams + inseams, crotch, bodice–legs join) → zip → belt loops
→ waistband (fitted / elastic / drawstring / elastic back) → secure loops → rib bands → lining →
ruffles → hem → buttonholes and buttons → final press. A set is done garment by garment
("Shirt: …", "Shorts: …") with one cutting and one final step.

## The cutting layout (`pattern-model/src/marker.ts`)

All pieces to cut for one garment (cut quantities; fold pieces opened out; pairs mirrored) are packed
with a deterministic skyline method on the cutting-line boxes, allowing a 180° turn, grain along the
length; one layout per fabric role (main 150 cm, interfacing 90 cm, lining, rib…). Output: length,
% of fabric used, a drawing.

## Where it is shown

`/techpacks/:id` shows the document (HTML in a frame) with status and **Download PDF**
(`POST /techpacks/:id/pdf` re-prints if needed). Earlier tech packs of a design are listed in the
_Create tech pack_ dialog.

## Pattern pages (ADR-092)

The tech pack's pattern pages show every piece at one scale on one or two pages, each with its
name, cut quantity, overall size and seam lengths, plus a 10 cm scale bar; the cutting list follows
on its own page.

## From the order to buying (since 2027-01-01)

1. **Production order**: quantities, dates, and the customer's **references**. References are only looked
   at; the actual materials are chosen later, with the reference beside them.
2. **Product costing** and **BoM and costing**: what is missing can be added there, and the pencil beside
   a material opens all its details.
3. **Purchase order**: what to buy for the whole order, as one order or several (per kind, per supplier,
   or shared out by hand), each with its own supplier, terms, tax and print.
