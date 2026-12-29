# Owner requests — round 10 (P1–P5): who wears it, prompt conversation, piece measurements, tech pack model

Received 2026-12-29. All built (ADR-132).

| #   | Request                                                                       | Where                                                                              |
| --- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| P1  | The prompt decides who wears the garment, not always a woman                  | `design-ai/src/wearer.ts`, `studio/prompt-start.tsx`, `starts.ts` (`pictureStyle`) |
| P2  | Conversation while changing the picture, with the pictures beside it          | `studio/prompt-design.tsx`, `design-ai/src/design-chat.ts`, worker `ai-studio.ts`  |
| P3  | Whole garment highlighted: Measurement shows the pattern pieces, not the body | `patterns/garment-measurements.tsx`                                                |
| P4  | Tech pack menu: without cost, with cost, with body measurements; AI model     | `studio/generate-menu.tsx`, `imageModel` on `POST designs/:id/techpacks`           |
| P5  | The cross turns red                                                           | `components/ui/dialog.tsx`, `sheet.tsx`                                            |

## What was wrong (P1)

Step 1 always has a wearer selected (Women the first time) and it was sent with every prompt as "It is
for: women", against the words of the prompt. The same value chose the body the pattern is drafted for.

## Rules

- **Wearer:** picked next to the prompt, else named in the prompt ("for men", "my daughter"), else chosen
  in step 1 of this design, else usual for the garment (shirt, suit, sherwani: man; dress, saree, skirt:
  woman), else what step 1 shows. The page says which one applies before anything is drawn. A later
  message can change it ("put it on a man"). It goes with the picture into the pattern.
- **Prompt conversation:** every message after the first is one text call; a picture is drawn (second
  call) only when the message asks for a change. All messages stay in `result.chat`. If no text model
  answers, the words are drawn as before.
- **Tech pack model:** the image model of the cover. Picking one always draws a new picture; the default
  uses a finished one when it still shows the design. The pattern flat needs no model.
- **Measurement, whole garment:** to read only. A value is changed on its own piece. The size can still
  be changed in Global configuration.
- No database change.
