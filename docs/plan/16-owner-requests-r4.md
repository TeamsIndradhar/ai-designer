# Owner requests — round 4 (V1–V9): UI fixes, renaming, size-first start, tech pack set-up

Received 2026-12-18 (evening), after trying round 3 (doc 15). **Goal (owner):** the editor is for
people who are not technical — simple names, only what is needed, nothing spilling out of its box.

| #   | Request                                                                                                                                                                                                                                                           | Size | Status         |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | -------------- |
| V1  | Gaps between buttons inside containers (toggle groups, toolbars) — they touch since U1                                                                                                                                                                            | S    | done (ADR-119) |
| V2  | Pop-ups keep their content inside (the custom sizes table spilled out)                                                                                                                                                                                            | S    | done (ADR-119) |
| V3  | A4 overview and actual-size print include the mirror images (and opened fold pieces) by default; a switch prints the pieces only                                                                                                                                  | S    | done (ADR-120) |
| V4  | Renaming: top bar "AI Pencil" → **Edit**; piece tabs Measure → **Measurement**, Fit → **Fit defects**, Sketch → **Edit output**; garment tabs Sketch → **Edit output**, Looks + Generated merged → **Generated output**, Configuration → **Global configuration** | S    | done (ADR-120) |
| V5  | Edit output tab: every Edit (AI Pencil) tool listed with a clear name (not only icons), ready to pick                                                                                                                                                             | S    | done (ADR-120) |
| V6  | Piece selected: Materials can add a material to that piece's part; "Change through library" shows only that piece's library                                                                                                                                       | M    | done (ADR-120) |
| V7  | Size first: a new design starts by choosing the size (standard + size, or a custom chart — reuse or create); the Sizes and Style tabs leave the editor sidebar                                                                                                    | M    | done (ADR-120) |
| V8  | Tech pack: with / without cost opens a choice — use the Global configuration, or set up now (sizes, bill of materials, material costs…); Global configuration gets a "Materials and costs" section                                                                | L    | done (ADR-120) |
| V9  | Editor top strip: only the garment name and the essential actions (no project id or technical details)                                                                                                                                                            | S    | done (ADR-120) |

Order: V1 → V2 → V4 → V9 → V3 → V5 → V6 → V7 → V8.

## Notes and decisions

- **V7:** after the Sizes tab is removed, the design's size can still be changed later in
  Global configuration → "Size" (collapsed), because the tech pack and the pattern depend on it.
  The Style form is kept as a collapsed "Garment options" section in Global configuration:
  some options (belt loops, waistband type, closures…) have no library style. **Owner may ask to
  remove it.**
- **V6:** "Change through library" was checked on screen: with the Front selected only the Front
  part's styles show. If the owner meant the style groups inside it (Type, Neckline, Collar…),
  that needs a follow-up.
- **V8:** the set-up screen is the same form as Global configuration, pre-filled from it; "Use the
  Global configuration" generates at once. Material costs edited in either place are stored on the
  design's materials (one source of truth), so costs entered elsewhere (materials panel) are used.

## Handoff (2026-12-18, evening)

- Built V1–V9 (ADR-119, ADR-120); checked on screen with the app running in the cloud workspace
  (size step, editor top strip, renamed tabs, Edit tools list, piece materials, custom sizes
  pop-up, tech pack choice and set-up, mirror images laid out with room).
- `pnpm verify` green except `sketch-eval` (sample images not in the cloud copy).
- E2E specs updated for the renames (`openConfigSection` helper in `tests/e2e/support/ui.ts`);
  not run here (they need the worker) — run `pnpm e2e` on the owner's machine.
- **Existing designs** keep their saved piece positions: use Arrange → Tidy by part once so the
  mirror images get room. New designs are laid out with room.
- **Owner actions:** `pnpm build`, restart `pnpm dev`, commit.

## Follow-up (2026-12-18, late) — ADR-121

- **W1 Top bar:** Points & curves and View & output are on the bar; Shape & Size moved into More
  tools (`MAIN_CATEGORIES` in `features/patterns/cad/tools.ts`). Bar: Select · Edit · Markings ·
  Points & curves · View & output · More tools ▾. E2E opens Shape & Size with `openCategory`.
- **W2 Adding a fabric gave an error:** not reproduced on fresh designs (garment Materials, piece
  Materials, with a picture, a three-garment set). The owner's API log shows every save that
  reached the server succeeded; the failure was the editor's own check in the browser (an error
  posted to Messages with no save sent). Adding a material re-sends the whole material list and the
  saved configuration, so one stored value the rules refuse blocked every add. Fix: `cleaned()`
  (`editor/patterns/pattern-ui.tsx`, tested) drops refused fields one by one before saving;
  "This change is not valid" now names the field. The owner's log also showed the
  `pattern_edits.piece_ids` column missing (migration `20261218090000_pattern_edit_prompt` not
  applied) until about 13:00 — run `pnpm db:migrate` after each sync.
- **W3 Fabric error, real cause (owner's message: "“2 changes” was not saved: Request body too
  large"):** the API used express's default 100 kB JSON limit. Putting a fabric on a part sends the
  whole pattern (`set_pattern_draft`), which on a detailed design is larger. The API now accepts
  JSON up to 8 MB (`JSON_BODY_LIMIT` in `apps/api/src/http-app.ts`, ADR-122); the Next.js proxy
  allows 10 MB and `/v1` skips `proxy.ts`. Checked: a 600 kB request passes, 9 MB is still
  refused with 413. Restart the API after syncing.
