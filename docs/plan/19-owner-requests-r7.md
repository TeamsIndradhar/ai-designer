# Owner requests — round 7 (Z1–Z12): navigation, start steps, prompt loop, one sidebar, costing apart

Received 2026-12-24. All built (ADR-129).

| #   | Request                                                                                           | Where                                                             |
| --- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Z1  | Sidebar order and names; Component library and Saved pattern library apart; no System status      | `components/shell/nav-items.ts`, `/library`, `/saved-patterns`    |
| Z2  | Home dashboard: recent projects, libraries, recent patterns and files, one system line            | `features/home/home-dashboard.tsx`                                |
| Z3  | Project tabs: Designs (open first), Access, Details, Sources (uploads and generated pictures)     | `features/projects/overview.tsx`, `sources-tab.tsx`               |
| Z4  | Step 2: sketch, garment photo, fabric, saved pattern library, prompt, blank canvas                | `features/studio/new-analysis.tsx`                                |
| Z5  | Saved patterns show the final outfit, reference images, front and back, pieces                    | `features/library/outfit.tsx`                                     |
| Z6  | From a prompt: change the picture prompt by prompt, then go on as photo or sketch                 | `features/studio/prompt-design.tsx`, `analyses/:id/prompt-change` |
| Z7  | "Do you want to save it in the … library?" Yes / No                                               | `new-analysis.tsx`                                                |
| Z8  | Step 4: "Not in this garment" closed, with Open / Close                                           | `features/patterns/garment-forms.tsx`                             |
| Z9  | Tool bar: Arrow for piece selection, Edit tool, Points & curves, then what the canvas shows       | `patterns/cad-chrome.tsx`                                         |
| Z10 | One set of sidebar tabs; "Highlight patterns for editing"; Reference notes                        | `patterns/pattern-right-panel.tsx`, `reference-notes.tsx`         |
| Z11 | Top bar order; Product costing apart from Production order; tech pack window view-only until Edit | `editor-page.tsx`, `studio/generate-menu.tsx`                     |
| Z12 | The chosen sizes are the tech pack's, the order's and the costing's; same materials together      | `studio/sizes-picker.tsx`, `design-ai/techpack-v2.ts`             |

## Rules

- **Sizes:** `techpackSizes` decides everything. Before, every size with a quantity was added to the
  chosen ones, so unticking a size did nothing. A size left out keeps its quantity in the design (the
  window says which), but no document or total counts it. While nothing is chosen, the sizes with a
  quantity are used. The base size is always in: the patterns are drawn in it.
- **Materials:** fabric, interfacing, buttons, zips, threads, trims, labels, other; each kind under one
  heading in the bill of materials and the costing.
- **Prompt loop:** `promptOutput` on a `prompt` analysis draws a picture and stops (`prompt_design`
  result with `versions` and `pending`). Every change is one AI image. A version can be changed again
  later; the notes passed on are the prompts of the version used, not of the ones left behind.
  Without `promptOutput` the API behaves as before.
- **Save question:** an unanswered question now means no. Before, it meant yes.
- **Project uploads:** the upload API takes `projectId` (404 for a project the caller cannot see).
- **Reference notes** are editor messages with the topic `reference_note`: not listed under Messages,
  never printed or sent to an AI.
- No database change.

## Owner may change

- **More tools** (draw and cut, match seams, construction, markings, shape and size, transform, measure
  and mark, arrange) is off the bar. Tools with a key still work with it; `NEXT_PUBLIC_FLAGS=moreTools`
  brings the menu back.
- **Standard garments** (shirt, dress, suit… without AI) moved from "garment photo library" to a second
  tab under "From saved pattern library". The step-by-step wizard is still under "From a prompt".
- The dimensions switch is gone; dimensions stay on.
