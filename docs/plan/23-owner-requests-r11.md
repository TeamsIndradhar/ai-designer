# Owner requests — round 11 (N1–N8): references, purchase orders, Markings, admin panel

Received 2027-01-01. All built (ADR-133).

| #   | Request                                                                  | Where                                                                                           |
| --- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| N1  | A default that cannot be changed has its own colour, not grey            | `lib/ui-choice.ts` (`LOCKED_CLASS`), token `--locked`                                           |
| N2  | Fainter placeholders                                                     | `globals.css` (`--placeholder`)                                                                 |
| N3  | Production order: references (garment, fabric, button, zip…)             | `studio/order-references.tsx`, `patterns/reference-strip.tsx`, `garment-model` `orderReference` |
| N4  | Product costing: add what was forgotten; edit every detail of a material | `studio/material-details.tsx`, `patterns/materials-panel.tsx` (`MaterialFields`)                |
| N5  | BoM table: heading highlighted and aligned                               | `studio/bom-costing.tsx` (`TABLE_HEAD`)                                                         |
| N6  | Purchase order, together or separate, printable                          | `studio/purchase-order.tsx`, `design-ai/src/purchase.ts`                                        |
| N7  | Markings back in the editing bar, with material, place and amount        | `patterns/markings-panel.tsx`, `pattern-model/src/cad/mark-groups.ts`, `cad/trim.ts`            |
| N8  | Small admin panel: organizations, users, password reset                  | `/admin`, `features/admin`, `api/src/modules/admin`                                             |

## Rules

- **References** are never counted, priced, bought or printed. A material chosen for one is only
  remembered. They are shown where a material of their kind is chosen or changed, and in Reference
  notes. An order can be saved with references alone.
- **Material details** are one set of fields everywhere. In a window they are part of its draft
  (Cancel drops them); a material _added_ from a window is in the design at once, as its own undo step.
- **Purchase orders** take their lines from the bill of materials: what the production order needs
  with its wastage, verified amounts included; without quantities, one garment. A quantity or rate
  changed there stays there. Split: everything · per kind · per supplier · the person's own, where
  each order is named after who buys it. What is not chosen yet is left out until ticked. Printing
  saves, and fixes the order's number and date.
- **Marks made of a material** (`materialId` on a marking or a trim): the amount is counted from the
  pattern. A lace is measured in every size and is in its material's row, not a second time as a trim.
- **Lace on a piece cut on the fold was counted for half the piece** until now (front hem 27 cm
  instead of 54). Corrected in the BoM, the costing, the tech pack and self-fabric strips; figures of
  designs with such trims go up. Finished tech packs are not changed.
- **Lace away from the seam:** `offsetMm`, measured where it really runs.
- **Platform operators** are the accounts in `PLATFORM_ADMIN_EMAILS` (API environment), with a confirmed
  email. Nothing in the app can make one. They see names, emails, roles and dates, never designs. In
  production they need two-step verification (`PLATFORM_ADMIN_REQUIRE_MFA`). An operator cannot block
  or set the password of an operator. People are removed from an organization or blocked, never
  deleted: their work stays.

## Database

No migration. References, purchase orders and the new fields are in the design's JSON state.

## Set-up

Add `PLATFORM_ADMIN_EMAILS=you@example.com` to `.env` (an account that exists), restart, open `/admin`.

## Not in this round

Plans, AI models, feature flags and break-glass access stay in I45.
