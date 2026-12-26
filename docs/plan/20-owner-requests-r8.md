# Owner requests — round 8 (T1–T3): tech pack picture, understanding fabrics, garment details apart

Received 2026-12-25. All built (ADR-130).

| #   | Request                                                                                     | Where                                                                            |
| --- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| T1  | The tech pack has a proper picture, in the chosen style (on a model…)                       | `looks.service.ts` (`techPackLook`, `addForTechPack`), worker `coverLook`        |
| T2  | Understand the fabric (texture, print, folds of the photo) instead of repeating the picture | `design-ai/src/fabric.ts`, `worker/src/jobs/fabric.ts`, `look.ts` prompt         |
| T3  | No garment details in the tech pack; they are printed on their own                          | Generate menu → "Garment details & sewing instructions" (`GarmentDetailsDialog`) |

## What was wrong

- **T1:** the one-click tech pack only used a look that already existed. Without one it printed the flat
  and still ended as "succeeded". It could also use a look of older patterns, or a line sketch when
  "on a model" was chosen.
- **T2:** the uploaded photo was the print: an 8 cm square of it, folds and table included, was repeated
  over the flat, and the image model was told to take the print from that flat. And a picture added or
  replaced after a fabric was chosen never reached the garment (the part surface kept its old copy).
- **T3:** ADR-128 put the sewing instructions into the tech pack; the separate document had lost its
  menu item in ADR-126.

## Rules

- **Cover picture:** on a model, line sketch, or pattern flat (no AI); saved as `cover` + `lookStyle`. A
  finished look is used when it shows the same patterns, fabrics, trims, closures and model
  (`lookFingerprint`) in the chosen style. Else the tech pack's job draws one (listed with the looks,
  used again later). A look picked with "use in tech pack" is always used; when it is of older
  patterns, the page says so. "Draw a new picture in any case" skips both.
- **A picture that cannot be drawn** never stops the tech pack: the flat is on the cover and the reason
  is on the page (not in the PDF).
- **Fabric:** each fabric photo is read once (`fabric_analysis`, one AI call, kept in the asset's
  `metadata.fabricReading`; read again when its pictures, name, composition or note change). The
  reading says what the cloth is, what in the photo to ignore, and where the cloth lies flat. From
  that area the worker cuts a swatch, evens out the light and makes a seamless tile at real size. The
  image model gets the swatch and the reading; the photo itself only for borders, placed designs, or
  when no flat area was found.
- A tech pack with the flat on the cover makes no AI call: it uses an earlier reading, else the middle
  of the photo.
- No database change. API: `drawLook` (`never` by default) on `POST designs/:id/techpacks`.

## Not done

- The small coloured drawings in the browser (wizard, saved patterns without a look) still tile the
  photo; they do not have the swatch.
- Looks made before this round still match their design: tick "Draw a new picture in any case" once.
