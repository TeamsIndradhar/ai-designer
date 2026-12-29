# Owner requests — round 9 (Q1–Q10): AI conversation, BoM and costing, final commit, tech pack parts

Received 2026-12-28. All built (ADR-131).

| #   | Request                                                                                         | Where                                                                                     |
| --- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Q1  | Talk with the AI back and forth; answers in words, changes, pictures; linked to pieces; history | `patterns/conversation-panel.tsx`, `design-ai/src/conversation.ts`, worker `pattern-edit` |
| Q2  | Final commit also has the project's details (name, style number, season…), then "What next?"    | `revisions/commit-dialog.tsx`, `projects/metadata-form.tsx`                               |
| Q3  | Two buttons: Highlight pattern pieces, Highlight whole garment                                  | `patterns/pattern-right-panel.tsx`, `pattern-ui.tsx` (`whole`)                            |
| Q4  | Tech pack with body measurements: Body and Pattern under every size                             | `techpack-html-v2.ts` (`comparisonRows`), `techpack-pattern.ts` (`measuredOnPieces`)      |
| Q5  | Print only some pages or some information                                                       | `studio/print-parts-dialog.tsx`, `techpack-parts.ts`                                      |
| Q6  | A click anywhere in a project's row opens it (and a design's)                                   | `projects/dashboard.tsx`, `designs/designs-tab.tsx`                                       |
| Q7  | Top bar order                                                                                   | `editor/editor-page.tsx`                                                                  |
| Q8  | "Bill of materials (BoM)" everywhere                                                            | tech pack, materials panel                                                                |
| Q9  | New button BoM and costing                                                                      | `studio/bom-costing.tsx`                                                                  |
| Q10 | A verified quantity beside the system's; everything after it uses the verified one              | `garment-model` `verifiedBomSchema`, `techpack-v2.ts` (`verifiedQuantities`)              |

## Rules

- **Verified quantity:** kept in `materialChoice.bom`, per row and size. Patterns and measurements never
  change. The BoM, the production order, the costing, the cutting layout's metres and the tech pack use it;
  the system's figure stays beside it. A size left empty follows the base size: metres in proportion,
  counted things the same number. An emptied field goes back to the system's figure. A verified amount
  belongs to its material: choosing another fabric starts from the system's figure again. Order wastage
  is still added on top.
- **Conversation:** one row of `pattern_edits` per message, with `conversation_id` and `answer`. One answer
  at a time. The AI gets the last 20 messages and what was accepted or discarded. Prices and suppliers
  are never sent. A change is only a proposal until it is accepted; the newest one stays open while the
  talk goes on. A picture is drawn only when asked for (a second AI call) and is stored with the
  project's sources, under Generated output, and in Reference notes when saved there.
- **Pattern column:** what is read off the pieces; `*` marks bust, waist and hip, which are the width the
  pieces are drafted to; `—` where no piece shows the measurement. The size chart follows the same rule:
  before, it repeated the body's own value there (a short sleeve showed the full arm length).
- **Parts of a tech pack:** the stored document and PDF are not changed. By information prints through the
  browser; by page number cuts the finished PDF in the browser (`pdf-lib`).

## Database

Migration `20261228174128_conversations` (two nullable columns and an index on `pattern_edits`).

## Owner may change

- The verified column is called "Verified by master" until it is renamed in the window.
- Other sizes follow the verified base size in proportion.
