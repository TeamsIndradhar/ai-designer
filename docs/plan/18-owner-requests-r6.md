# Owner requests — round 6 (Y1–Y6): quantities, cost preview, model choice, piece card

Received 2026-12-22 (afternoon), after round 5 (doc 17). All built (ADR-128).

| #   | Request                                                                                                      | Where                                              |
| --- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| Y1  | A material has a quantity (buttons on a piece), counted in the cost                                          | Materials tab, piece Materials, Production order   |
| Y2  | Choose the AI model for the tech pack, a default preselected                                                 | Tech pack window: "Sewing instructions written by" |
| Y3  | Costs besides materials, also with their own names, in the tech pack                                         | Production order, Global configuration             |
| Y4  | Preview cost at once, without AI; materials and quantities in the Production order, carried to the tech pack | `studio/cost-lines.tsx`                            |
| Y5  | The icons on a piece open a card with what is on it                                                          | `patterns/piece-card.tsx`                          |
| Y6  | Small reference pictures with a large viewer; top bar order, no wizard                                       | `patterns/reference-images.tsx`, `PatternHeader`   |

## Rules

- **Quantity** (`materialQuantity` in design-ai): typed total → typed per part → button / zip marks on
  the pattern → one (labels, and other items per part) → unknown, which is left out of the cost and
  said so. Fabric and interfacing come from the cutting layout. Button marks are counted as drawn; a
  piece cut twice is not doubled, so check the number.
- **Another button or zip** counts beside the closure when it is on a part or has a quantity.
- **Trims on the pattern** (lace…) with a price are now in the costing; they were only in the bill of
  materials. Prices no longer show in the bill of materials.
- **AI:** the tech pack used none, so the model writes a new sewing instructions section. Costs are
  never sent to a model. "No AI" leaves the section out.
- **Wizard:** gone from the pattern editor. A blank design keeps it as "Choose the garment": it is the
  only way there to get patterns.
- No database change.
