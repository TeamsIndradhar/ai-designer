# Owner requests — round 5 (X1–X6): start steps, libraries, editor layout, production order

Received 2026-12-22, after trying round 4 (doc 16). **Goal (owner):** the software reads step by
step; every option is easy to find; photos, fabrics and materials have a central place.

| #   | Request                                                                                                                                                          | Status         |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| X1  | `ECONNREFUSED :4000` for minutes while running `pnpm dev`                                                                                                        | done (ADR-123) |
| X2  | New design: Body measurement, new names for the starting points, "From a prompt", custom prompt instead of notes, "Next: Make the line sketch"                   | done (ADR-124) |
| X3  | Garment details: separate garment types, component counts, everything a drop-down, options in use on top                                                         | done (ADR-124) |
| X4  | Central places in the navigation: Body measurements, Photo library, Fabric library, Material library; "Save it in the garment photo library?" on upload          | done (ADR-125) |
| X5  | Editor: one top bar, one right sidebar with two groups (highlighted piece / whole garment), Fabric apart from Materials, material icons on pieces, no bottom bar | done (ADR-127) |
| X6  | Production order (sizes, costing, INR), Generate menu with three items, tech pack BOM and costing split into one piece and production                            | done (ADR-126) |

## Notes and decisions (owner may change)

- **"From garment photo library"** shows the saved photos and, below them, the standard garments (the
  old garment blocks). **"From a prompt"** is an AI start; the step-by-step wizard is under it.
- **Custom prompt:** it reaches every AI step. Two gaps closed: the construction-details pass never
  received it, and the fabric start dropped it after a suggestion was picked.
- **Generate → "with body measurements"** is a tech pack with that section added, no cost by default.
- **Removed from the editor:** Save point button (Ctrl+S and automatic save points stay), snap
  switches, unit switch, linked-editing switch and zoom buttons on the strip (keys + − 0 1 and the
  wheel work), the bottom panel (its findings show in Final commit).
- **Currency:** INR by default; prices already saved in another currency keep it.
- The cover page has no Fabric or Revision. The revision is still named under the cutting list, so
  a printed sheet can be traced to its revision.

## Handoff (2026-12-22)

- `pnpm verify` green; all browser specs pass (offline demo AI, no real provider). Specs that had
  gone stale before this round were brought up to date too.
- API integration: `route-declarations` fails for message and save-point routes that have no tenant
  isolation test. It failed before this round; still open.
- **Owner actions:** stop `pnpm dev`, then `pnpm db:migrate` (new table `library_items`),
  `pnpm build`, `pnpm dev`. Try the prompt start with the real provider.
- Next.js 16.4.2 prints a notice that it has a known security vulnerability: plan the upgrade.
