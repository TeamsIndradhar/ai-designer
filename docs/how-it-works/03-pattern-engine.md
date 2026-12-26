# 3. The pattern engine

**Code:** `packages/pattern-model/src/blocks/` (drafting), `src/cut.ts` (cutting lines),
`src/cad/` (Bézier paths, exports), `src/marker.ts`, `src/sewing-order.ts`. Pure TypeScript, no AI,
no database — the same code runs in the browser (review preview, editor redraft), the API (creating a
design) and the worker (tech pack). Decisions: ADR-058, ADR-059, ADR-060, ADR-061.

**Deterministic:** the same pattern spec always gives exactly the same pieces (coordinates rounded to
0.1 mm). That is what makes "change the bust by 8 cm → redraft" safe.

```mermaid
flowchart LR
  S[Pattern spec] --> R[resolve<br/>size chart + your measurements<br/>+ ease by fit]
  R --> F{family}
  F --> B[bodice block]
  F --> T[trouser block]
  F --> K[skirt block]
  B --> U[upper parts<br/>sleeves, collar, facings,<br/>plackets, hood, pockets]
  B & T & K --> X[details<br/>waistbands, belt loops, pockets,<br/>tiers, ruffles, linings…]
  U & X --> P[Draft: parts + pieces]
  P --> D[draftToState<br/>components, stable ids,<br/>allowances, layout, Bézier paths]
  D --> C[seam checks]
```

## 1. Measurements: size chart + your changes + ease

- **Size charts** (`sizes.ts`): one body chart per audience — women XS–XXL, men S–3XL, children
  2y–14y (girls and boys share it) — with every body measurement. **Size standards** (ADR-067) only
  say what their sizes are: **UK** (women 4–22, men chest 34–48", kids by age 2-3y…13-14y), **US**
  (women 0–18 = UK − 4, men by chest, kids 2T–4T and 5–16), **EU** (women 32–50 = UK + 28, men 44–58,
  kids by height 92–164), **India** (G4, provisional: women 28–44 and men 36–48 by bust / chest in
  inches, kids by age; only that measurement is set until an Indian survey source is chosen), **International** (the chart's own letter sizes and ages) and **custom**
  organization charts and **dress forms** (Settings → Sizes & dress forms, ADR-080; a dress form is
  the organization's own dummy — one size, every body measurement, notes; both are copied into the
  spec). A national size sets its
  defining measurements (bust/chest, waist, hip for adults; height for children) and takes the rest
  from the body chart, interpolated. `convertSize` keeps about the same body when the standard
  changes; `specForSize` grades a design to another size, keeping the designer's changes.
- **Grading** (`cad/grading.ts`, ADR-072): `gradePiece(piece, fromSpec, toSpec)` carries the drafted piece's change between two specs over to an edited piece (seam correspondence + inverse-distance for inside points); `draftToState(…, { gradeFrom })` uses it on size/measurement changes; `nestedOutlines` gives every size of every piece.
- **Your measurements** (`spec.body`) override chart values one by one (Sizes tab).
- **Ease** — extra room added to the body, by fit (`resolve.ts`):

  | Fit       | Bust | Waist | Hip |
  | --------- | ---- | ----- | --- |
  | fitted    | 50   | 30    | 40  |
  | regular   | 90   | 70    | 60  |
  | relaxed   | 150  | 140   | 100 |
  | oversized | 240  | 240   | 160 |

  (mm, full circumference.) Shirts +30, jackets +50…110 depending on kind, knits −30, children ×0.7.
  Ease can be overridden per bust/waist/hip.

- **Lengths** come from the length option (crop, hip, knee, midi, floor, shorts…) relative to the
  body (e.g. knee = waist-to-knee + 30 mm), or an exact `lengthMm`.

## 2. Blocks (the base shapes)

| Block                       | File          | How it is drafted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Bodice** (front + back)   | `bodice.ts`   | Neck width/depth from neck size and neckline style; shoulder slope; armhole from armhole depth and across back; bust line; waist darts and bust dart (women, darts on) sized from the bust–waist difference; to the waist (dresses, jumpsuits, peplum tops) or to a length (tops, shift dresses, jackets) with hip curve and optional flare or curved hem. Options: button extension + grown-on / separate / hidden placket, single- or double-breasted (G7: 75 mm overlap, buttons in two columns), front zip, notched / peak / shawl lapel, back zip, shirt back yoke, back box pleat, waistcoat V and pointed front hem (G7). |
| **Sleeve**                  | `sleeve.ts`   | The cap is **solved** so its length = measured armhole + cap ease (ease range by style/fit); width never less than the upper arm; hem shaped by sleeve style (fitted, straight, puff, bishop, flared, two-piece); cuff or band drafted to the hem. A **two-piece** tailored sleeve (G7) is split from the one-piece draft into a top sleeve (crown) and an under sleeve (the two side strips joined on the underarm line), so cap length and hem width are unchanged.                                                                                                                                                            |
| **Collars & neck finishes** | `collar.ts`   | Drafted to the **measured** neckline: shirt collar + stand, mandarin band, Peter Pan (arc whose inner edge = neckline), camp collar, notched top collar, knit neckband (85 % of the neckline), neck facings, armhole binding.                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Skirt**                   | `skirt.ts`    | Straight, pencil, A-line, flared, gathered (rectangles × gather ratio), half and full circle (radius from the waist), plus tiered and knife-pleated (`extras.ts`). G3: **six-gore** skirts — gored (flare from the hip), trumpet (from mid-thigh), mermaid (fitted to the knee), ball gown (from the waist, + tulle petticoat, horsehair braid); each gore takes a third of its half waist and hip, the hem leaves every seam square. In a dress, the skirt waist is matched to the bodice waist.                                                                                                                                |
| **Trousers / shorts**       | `trousers.ts` | Front and back legs from waist, hip, rise, knee and ankle; crotch extensions (front H/16, back H/9); raised, slanted centre back; darts or pleats; leg shape; the back side seam adjusted so the outseams match.                                                                                                                                                                                                                                                                                                                                                                                                                 |

## 3. Garment families (`draft-pattern.ts`)

| Family        | Built from                                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------------- |
| **dress**     | bodice to waist + skirt (or shift: one long bodice; or **frock**: bodice cut at a yoke line + gathered skirt) |
| **top**       | bodice to length (+ peplum: bodice to waist + half-circle peplum)                                             |
| **jacket**    | bodice with jacket ease + jacket parts (see below)                                                            |
| **skirt**     | skirt + waistband                                                                                             |
| **trousers**  | legs + waistband + pocket and closure parts                                                                   |
| **jumpsuit**  | bodice to waist + legs whose waist is drafted to equal the bodice waist (+ extra rise), no waistband          |
| **dungarees** | legs (extra rise, side button openings) + front bib + back bib + straps (+ bib pocket)                        |

Then the **upper parts** for any garment with a bodice: sleeves (+ cuffs, + sleeve plackets for
shirt cuffs on long sleeves), collar / stand / neckband / facings, hood, button placket, chest or
kangaroo pocket. And the **details**:

| Detail                                    | Pieces it adds                                                                                                                                                                                                                                                                                                                                                                                                  | File                                                     |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Fitted waistband                          | band with button + buttonhole, 35 mm overlap when the waist opens                                                                                                                                                                                                                                                                                                                                               | `bottoms.ts`                                             |
| Elastic / drawstring waistband            | casing band = hip size (pulls on), elastic length note; drawstring cord piece                                                                                                                                                                                                                                                                                                                                   | `bottoms.ts`                                             |
| Elastic back                              | flat front with button, elastic in the back half (back leg has no darts)                                                                                                                                                                                                                                                                                                                                        | `bottoms.ts`                                             |
| Belt loops                                | one strip cut into N loops + loop positions marked on the band                                                                                                                                                                                                                                                                                                                                                  | `bottoms.ts`                                             |
| Slant / scoop front pockets               | the corner is **cut out of the front leg**; side front (pocket facing) + pocket bag                                                                                                                                                                                                                                                                                                                             | `trousers.ts`                                            |
| Side-seam / patch front pockets           | pocket bags / patch pockets                                                                                                                                                                                                                                                                                                                                                                                     | `collar.ts`, `bottoms.ts`                                |
| Back pockets                              | patch pockets, or welts + welt bags; placement marked on the back leg                                                                                                                                                                                                                                                                                                                                           | `bottoms.ts`                                             |
| Cargo pockets                             | pocket with box pleat + flaps                                                                                                                                                                                                                                                                                                                                                                                   | `bottoms.ts`                                             |
| Fly zip                                   | fly facing + fly shield, zip marked                                                                                                                                                                                                                                                                                                                                                                             | `trousers.ts`                                            |
| Front pleats                              | wider front waist, pleat marks                                                                                                                                                                                                                                                                                                                                                                                  | `trousers.ts`                                            |
| Turn-ups                                  | deeper hem allowance on the legs (2 × turn-up + 15 mm)                                                                                                                                                                                                                                                                                                                                                          | `trousers.ts`                                            |
| Hood                                      | two-piece hood drafted to the neckline (+ lining)                                                                                                                                                                                                                                                                                                                                                               | `jacket.ts`                                              |
| Notched / peak / shawl lapel (G7)         | lapel on the front, front facing, top (or shawl) collar, back neck facing. Lapel width is measured square to the roll line; the point keeps the single-breasted shape relative to the gorge on a double-breasted front. Peak = the notch point carried up the roll line; shawl = one curve from the break to a short hidden gorge                                                                               | `bodice.ts`, `collar.ts`, `jacket.ts`                    |
| Waistcoat (G7)                            | sleeveless jacket kind: deep V, 5 buttons, pointed hem (60 mm), back cut in lining, armholes finished by the lining, optional back belt (2 straps)                                                                                                                                                                                                                                                              | `resolve.ts`, `jacket.ts`                                |
| Overcoat (G7)                             | jacket kind: below the knee, +140 mm ease, two-piece sleeves, welt pockets, lining                                                                                                                                                                                                                                                                                                                              | `resolve.ts`                                             |
| Hip welt pockets (G7)                     | welt + pocketing bag per pocket, welt line marked on the front (sloped on waistcoats)                                                                                                                                                                                                                                                                                                                           | `jacket.ts`                                              |
| Harem / extra-wide legs (G7)              | harem: crotch 140 mm lower, full leg gathered into an ankle band; extra wide: palazzo-wide to the floor                                                                                                                                                                                                                                                                                                         | `trousers.ts`                                            |
| Side adjusters (G7)                       | a tab + buckle each side of the waistband instead of belt loops                                                                                                                                                                                                                                                                                                                                                 | `jacket.ts`                                              |
| Top lines (G3)                            | strapless, sweetheart, off-shoulder, halter: the bodice is drafted on a round neck and cut along the top line (`clipBelow`), faced along it (top facings); boning marked in the side seams (strapless/sweetheart), elastic casing (off-shoulder, whose sleeves are cut along the same line), straps (spaghetti/wide) or halter ties. High neck = 50 mm band; plunge = V to near the waist; keyhole = slit at CF | `bodice.ts`, `collar.ts`, `jacket.ts`                    |
| Princess seams, corset (G3 part 2)        | the half front / back split along a seam from the shoulder or armhole through the bust point down the waist dart's legs (`princess.ts`); the side bust dart is closed by turning the upper side panel about the bust point; corset = armhole princess front and back, close ease, boning channels in every seam, lining, optional lace-up back with eyelets + modesty panel                                     | `bodice.ts`, `princess.ts`                               |
| One-shoulder, cowl (G3 part 2)            | one-shoulder: front and back drafted whole (`geom.unfoldShape`) and cut from under one arm to the other shoulder's neck; zip to the side seam; cowl: deep scoop + a self-faced bias drape 110 mm wider at its fold                                                                                                                                                                                              | `bodice.ts`, `collar.ts`                                 |
| Kurta, anarkali (G4)                      | a kurta is drafted by the dress code: one piece flaring by its shape, or (kalis) a waisted anarkali; side slits in both side seams up to the hip; slit round neck (faced) or a buttoned half placket (also under a mandarin collar)                                                                                                                                                                             | `draft-pattern.ts`, `gown.ts`, `ethnic.ts`               |
| Kali skirt (G4)                           | N kalis, each a slice of a cone (straight seams as long as the centre line); centre front and back kalis on the fold; hem circumference = the ghera (`hemWidthMm`, else 2.2–4 × hip by length, never less than clears the hip); optional net can-can; side opening in one kali seam                                                                                                                             | `skirt.ts`                                               |
| Indian bottoms (G4 part 2)                | leg shapes on the trouser block: churidar (bias, 220 mm extra length, hooked ankle opening), salwar (deep crotch, very full, wide ankle band), sharara (flares from the knee), gharara (leg to the knee + a gathered flare 2.5 × the knee), dhoti (deep crotch, pleated wider front, narrow ankle); the back crotch is raised until the inseams match                                                           | `trousers.ts`                                            |
| Sherwani, bandhgala, nehru (G4 part 2)    | jacket kinds with a mandarin collar: sherwani below the knee with side slits, bandhgala at blazer length with two-piece sleeves, nehru jacket sleeveless                                                                                                                                                                                                                                                        | `resolve.ts`, `draft-pattern.ts`                         |
| Dupatta, saree (G4 part 2)                | not pattern pieces: `textiles` in the spec (size, border, finish), listed in the bill of materials                                                                                                                                                                                                                                                                                                              | `ethnic.ts` (`textileSize`), `design-ai/techpack-bom.ts` |
| Choli (G4)                                | ends under the bust; the waist darts become darts from the hem; hooks front or back (edge to edge, faced); deep U back or an open tie back with dori and latkans; bust cups                                                                                                                                                                                                                                     | `bodice.ts`, `ethnic.ts`                                 |
| Raglan, kimono (G3 part 2)                | raglan: the shoulder wedge above a raglan line (neck → 80 % down the armhole) moves onto the sleeve cap (shoulder dart at the top); kimono: the sleeve continues the shoulder 35° down, underarm lowered 40 mm, front / back balanced so the underarms match                                                                                                                                                    | `bodice.ts`, `sleeve.ts`                                 |
| Waist positions (G3)                      | empire (bodice cut under the bust, darts shortened), dropped (bodice to the low hip), basque (waist dips 60 mm at CF on bodice and skirt); the hem never moves                                                                                                                                                                                                                                                  | `gown.ts`                                                |
| Hems and slits (G3)                       | high-low (front up to 450 mm shorter), trains (sweep 300 / court 600 / chapel 1100 mm at CB), slits (side, front, back) — smooth profiles, neighbouring seams kept equal                                                                                                                                                                                                                                        | `gown.ts`                                                |
| Sleeves (G3)                              | bell (fitted to the elbow, then wide), flutter (short, bias), cape (open under the arm)                                                                                                                                                                                                                                                                                                                         | `sleeve.ts`                                              |
| Rib bands                                 | hem rib (85 % of the hem) + cuff ribs                                                                                                                                                                                                                                                                                                                                                                           | `jacket.ts`                                              |
| Lining                                    | lining copies of front, back, sleeve                                                                                                                                                                                                                                                                                                                                                                            | `jacket.ts`                                              |
| Tiers, pleated skirt, ruffles, wrap, ties | tier rectangles, pleated panels, ruffle strips, wrap fronts + ties                                                                                                                                                                                                                                                                                                                                              | `extras.ts`                                              |

## 3b. Style recipes (G5, ADR-109, `recipe.ts`)

After the block and the options are drafted, the garment's **recipe** — an ordered list of steps in
`style.recipe` — changes the pieces with the editor's own construction tools: **style line** (cut a
piece along a line; the part beyond it becomes a piece of its own, template `<piece>~<id>`,
`partOf: <piece>`, new seam `style_<id>` on both sides), **move dart**, **add fullness** (slash and
spread, slashes placed on the drafted seam and spread from the outside in), **unfold**, **reshape**
(a smooth curve through anchored points), **extension**, **panel** (a gathered ruffle, a narrowing
cascade or a godet set into a slit, sewn along an anchored line: a new piece plus a placement line
on its base, drawn on the flats) and **join** (two pieces become one). Every point is an **anchor** — a
fraction along a named seam (0 = the top of a vertical seam, the centre-line end of a horizontal one)
or a landmark (centre-front neck, shoulder point, underarm, side waist, bust point, centre hem…),
optionally nudged in mm — resolved on the piece as drafted for this size, so a recipe replays on
every redraft, size change, grading and per-size bill of materials. A step that cannot be applied is
skipped with a note; AI-proposed steps (the sketch reading may propose up to 6 a garment for features no option covers,
checked against the garment's pieces and seams) are drafted but marked _AI proposed — check_ until
accepted.
Flats and seam checks treat a recipe part as part of its piece.

## 3c. Layers (G6, ADR-112, `layers.ts`)

A garment can have up to three **layers** (`style.layers`, one of each kind), drafted after its
options and before its recipe, each its own part in its own fabric (self, sheer, tulle, net,
lining, contrast — the bill of materials lists each fabric): an **underskirt** (1–3 gathered tulle
or net tiers in the waist seam), an **overskirt** (gathered or a half / full circle over the skirt,
closed or open at the front) and a **cape** (a half or full circle from the neckline, open at the
front or back, from shoulder to floor length). They are measured on the shell — the skirt's finished
waist and length, the neckline — so they fit gores, kalis and every size. Flats draw the overskirt
and the cape over the garment; the underskirt is not seen. A fourth kind, **drape** (ruching), cuts
a drape piece from a body piece lengthened or widened by a gather ratio and gathered back onto it
(the base stays as the foundation; flats show the folds). **Ornaments** (`style.ornaments`) — bows,
rosettes, fabric flowers, petals — get an approximate set of pieces and a placement mark on their
piece. Drapes and ornaments start as _needs review_ with a note to make them on the toile.

## 4. Sets (co-ords)

When `spec.garments` is not empty, each garment is drafted with the **same body** and its own style,
then combined: the extra garments' part keys and piece templates get a prefix (`shorts.legs`,
`shorts.waistband`) and each garment becomes a **set garment** component under the one garment body.
Piece names that repeat between garments get the garment name ("Shirt front" / "Jacket front").

## 5. From draft to design state (`state.ts` → `draftToState`)

- **Components** = the garment parts (Front, Sleeves, Collar, Legs, Waistband…), tagged
  `part:<key>` so a redraft **keeps the same component ids**.
- **Pieces** keep their ids by template (`trouser_front`, `shorts.waistband`).
- **Hand-edited pieces** (`source: user`) are **kept** on redraft unless the user chooses
  _Redraft them from the measurements_.
- **Seam allowances** (ADR-060): the piece's seam allowance (default 10 mm) plus a per-edge override:
  garment hems get the hem allowance (default 30 mm; not on sleeves joined to a cuff or band); edges
  on the **fold get none**; details can set their own (turn-ups). Allowances set by hand survive a
  redraft.
- **Layout**: each piece gets a canvas position, laid out in rows by part.
- **Editable outline**: every drafted outline is converted to a **Bézier path** (curve fitting within
  0.3 mm) so the editor can move nodes and handles (ADR-059).

## 6. Seam checks (`checks.ts`)

"Do the pieces still sew together?" — measured on the pieces **as they are now** (after hand edits):

| Check                         | Acceptable                                                                         |
| ----------------------------- | ---------------------------------------------------------------------------------- |
| Shoulder front ↔ back         | back up to 6 mm longer (eased)                                                     |
| Side seams front ↔ back       | ± 3 mm                                                                             |
| Sleeve cap ↔ armhole          | cap ease range for the style                                                       |
| Sleeve underarm seams         | ± 3 mm                                                                             |
| Princess seams (G3 part 2)    | ± 3 mm (centre ↔ side panel, front and back)                                       |
| Kimono overarm / underarm     | ± 4 mm                                                                             |
| Kali seams (G4)               | ± 3 mm (centre kali ↔ kali, kali ↔ kali); waist counts (N − 2) / 4 kalis a quarter |
| Gore seams, side gores (G3)   | ± 3 mm                                                                             |
| Top line ↔ top facing (G3)    | ± 2 mm                                                                             |
| Two-piece sleeve seams (G7)   | front seam ± 3 mm; back seam: top sleeve up to 8 mm longer (eased)                 |
| Sleeve hem ↔ cuff / band      | cuff = hem + overlap / band = hem                                                  |
| Bodice ↔ skirt / legs (waist) | ± 6–8 mm                                                                           |
| Waist ↔ waistband             | overlap 25–50 mm (or equal if elastic)                                             |
| Neckline ↔ collar / facing    | −8…+4 mm                                                                           |
| Inseams, outseams             | inseam back up to 15 mm shorter; outseams ± 5 mm (incl. side front)                |

Each result is _fits_, _check_ (near the range) or _does not fit_. In a set every garment is checked
on its own pieces ("Shorts: Waist ↔ waistband").

## 7. Cutting lines, layout and outputs

- `cutOutline(piece)` offsets each seam by **its own** allowance (fold edges stay on the fold). The
  same function draws the editor, review preview, pattern sheet, DXF, 1:1 print and tech pack, so
  they always agree.
- `buildMarkers` packs every piece to cut (quantities, fold pieces opened, pairs mirrored) on 150 cm
  fabric (90 cm interfacing) with the grain along the length → fabric length for the BOM.
- `sewingOrder` proposes a construction sequence from the parts (page 5).
- `piecesToDxf` (DXF R12, mm, layers CUT/SEAM/GRAIN/FOLD/NOTCH/MARK/TEXT) and `tiledPrintHtml`
  (true-size print on A4/Letter with a 10 cm test square).
