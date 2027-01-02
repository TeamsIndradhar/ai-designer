# PROGRESS — Live Build Tracker

> Update this file at the **start** (mark in_progress) and **end** (handoff/finish) of every session. Commit + push it. See [`08-session-playbook.md`](08-session-playbook.md).

## Current pointer

| Field                 | Value                                                                                                |
| --------------------- | ---------------------------------------------------------------------------------------------------- |
| **Current iteration** | **Owner requests round 12 M1–M3** ([`24-owner-requests-r12.md`](24-owner-requests-r12.md))           |
| Status                | M1–M3 built (ADR-134); next: owner tests with real users; I22 paused                                 |
| Branch                | `main`                                                                                               |
| Last updated          | 2027-01-02 (owner requests round 12)                                                                 |
| Blockers              | None. Owner input welcome on ADR-008, ADR-009, ADR-010, ADR-011; please confirm ADR-021 (SeaweedFS). |

## Status legend

`todo` · `in_progress` · `blocked` · `done` · `skipped` (with reason)

## Iteration status

| ID  | Iteration                                             | Phase | Status      | Started    | Done       | Sessions | Notes                                                   |
| --- | ----------------------------------------------------- | ----- | ----------- | ---------- | ---------- | -------- | ------------------------------------------------------- |
| I01 | Monorepo bootstrap & tooling                          | 0     | done        | 2026-10-22 | 2026-10-22 | 1        | Toolchain pinned (ADR-022)                              |
| I02 | Local infrastructure & backend base                   | 0     | done        | 2026-10-22 | 2026-10-22 | 1        | SeaweedFS (ADR-021); AC1 needs owner check on Windows   |
| I03 | Platform primitives                                   | 0     | done        | 2026-10-22 | 2026-10-22 | 1        | ADR-038 packages/db, ADR-039                            |
| I04 | Web app shell & design system                         | 0     | done        | 2026-10-22 | 2026-10-22 | 1        | → M1 reached; ADR-040                                   |
| I05 | Accounts & authentication                             | 1     | done        | 2026-10-22 | 2026-10-22 | 1        | Better Auth (ADR-006); see identity.md                  |
| I06 | Organizations, memberships & invitations              | 1     | done        | 2026-10-22 | 2026-10-23 | 1        | ADR-017 accepted (default), ADR-041                     |
| I07 | Authorization engine & tenant isolation               | 1     | done        | 2026-10-23 | 2026-10-23 | 1        | ADR-042; docs/architecture/authorization.md             |
| I08 | MFA, step-up, sessions & security audit               | 1     | done        | 2026-10-23 | 2026-10-23 | 1        | → M2 reached; ADR-043                                   |
| I09 | Asset & storage service                               | 2     | done        | 2026-10-23 | 2026-10-26 | 1        | ADR-044; docs/architecture/assets.md                    |
| I10 | Projects & lifecycle core                             | 2     | done        | 2026-10-26 | 2026-10-26 | 1        | ADR-045; docs/architecture/projects.md                  |
| I11 | Canonical garment model package                       | 2     | done        | 2026-10-26 | 2026-10-26 | 1        | ADR-046; ADR-008 default applied (owner to confirm)     |
| I12 | Designs, working copies & immutable revisions         | 2     | done        | 2026-10-26 | 2026-10-26 | 1        | ADR-047; docs/architecture/designs.md                   |
| I13 | Artifact registry & built-in library                  | 2     | done        | 2026-10-26 | 2026-10-26 | 1        | ADR-048; docs/architecture/artifacts.md                 |
| I14 | Design operation router (deterministic)               | 3     | done        | 2026-10-26 | 2026-10-26 | 1        | ADR-049; docs/architecture/operations.md                |
| I15 | Editor shell, editor-core & autosave                  | 3     | done        | 2026-10-27 | 2026-10-27 | 1        | ADR-015 (default), ADR-050; docs/architecture/editor.md |
| I16 | Parametric 2D garment renderer (SVG)                  | 3     | done        | 2026-10-27 | 2026-10-27 | 1        | ADR-024, ADR-051; packages/garment-render/README.md     |
| I17 | Hierarchy, selection & contextual properties          | 3     | done        | 2026-10-27 | 2026-10-27 | 1        | ADR-052; docs/architecture/editor.md                    |
| I18 | Artifact browser & structured attachment              | 3     | done        | 2026-10-27 | 2026-10-27 | 1        | ADR-053; docs/architecture/editor.md, artifacts.md      |
| I19 | Revision history, commit & comparison UI              | 3     | done        | 2026-10-27 | 2026-10-27 | 1        | ADR-054; docs/architecture/editor.md                    |
| I20 | Design validation engine & findings UI                | 3     | done        | 2026-10-27 | 2026-10-27 | 1        | → M3 reached; ADR-055; docs/architecture/validation.md  |
| I21 | Generation job management & progress (SSE)            | 4     | in_progress | 2026-11-20 |            | 1        | ADR-088/089; part 2: outcome_unknown, retry categories  |
| I22 | AI provider registry, credentials & adapters          | 4     | todo        |            |            |          | Decide ADR-009                                          |
| I23 | Prompt & request compilation, routing                 | 4     | todo        |            |            |          |                                                         |
| I24 | Usage metering & entitlement preflight                | 4     | todo        |            |            |          | Default ADR-011                                         |
| I25 | AI generation in the editor                           | 4     | todo        |            |            |          |                                                         |
| I26 | Design initiation from sketch/photo/fabric            | 4     | todo        |            |            |          |                                                         |
| I27 | Region tools, annotations & targeted edits            | 4     | todo        |            |            |          | → M4                                                    |
| I28 | Review & approval workflow                            | 5     | todo        |            |            |          |                                                         |
| I29 | Notifications                                         | 5     | todo        |            |            |          | → M5                                                    |
| I30 | Plans, subscriptions, entitlements & budgets          | 6     | todo        |            |            |          | Confirm ADR-011                                         |
| I31 | Pricing, charges & invoices                           | 6     | todo        |            |            |          |                                                         |
| I32 | Payment integration & subscription lifecycle          | 6     | todo        |            |            |          | Decide ADR-010                                          |
| I33 | Customer-provided API credentials (BYOK)              | 6     | todo        |            |            |          |                                                         |
| I34 | Reconciliation & financial operations                 | 6     | todo        |            |            |          | → M6                                                    |
| I35 | Server render pipeline, manifests, cache & exports    | 7     | todo        |            |            |          |                                                         |
| I36 | Interactive 3D viewer                                 | 7     | todo        |            |            |          |                                                         |
| I37 | 2D/3D component linking & material sync               | 7     | todo        |            |            |          | → M7                                                    |
| I38 | Production specification core & BOM                   | 8     | todo        |            |            |          |                                                         |
| I39 | Measurements, POMs, tolerances & grading              | 8     | todo        |            |            |          |                                                         |
| I40 | Construction, colorways, artwork, labels & quality    | 8     | todo        |            |            |          |                                                         |
| I41 | Specification validation & production readiness       | 8     | todo        |            |            |          |                                                         |
| I42 | Tech pack export                                      | 8     | todo        |            |            |          |                                                         |
| I43 | Spec review, release, change impact & supplier access | 8     | todo        |            |            |          |                                                         |
| I44 | AI-assisted specification drafting                    | 8     | todo        |            |            |          | → M8                                                    |
| I45 | Platform administration console                       | 9     | todo        |            |            |          |                                                         |
| I46 | Observability & audit tooling                         | 9     | todo        |            |            |          |                                                         |
| I47 | Security hardening, API tokens, export & deletion     | 9     | todo        |            |            |          |                                                         |
| I48 | Production deployment, backups & runbooks             | 9     | todo        |            |            |          |                                                         |
| I49 | Release hardening                                     | 9     | todo        |            |            |          | → M9                                                    |

## Milestones

| Milestone                   | Status | Date       | Tag                   |
| --------------------------- | ------ | ---------- | --------------------- |
| M1 Walking skeleton         | done   | 2026-10-22 | `m1-walking-skeleton` |
| M2 Secure multi-tenant base | done   | 2026-10-23 | `m2-secure-base`      |
| M3 Structured editor alpha  | done   | 2026-10-27 | `m3-editor-alpha`     |
| M4 AI-assisted design alpha | todo   |            | `m4-ai-alpha`         |
| M5 Review workflow          | todo   |            | `m5-review`           |
| M6 Commercial beta          | todo   |            | `m6-commercial-beta`  |
| M7 Visualization            | todo   |            | `m7-visualization`    |
| M8 Production tech packs    | todo   |            | `m8-techpacks`        |
| M9 Launch                   | todo   |            | `m9-launch`           |

## Environment facts (fill in as decided)

| Item             | Value                                                                                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------- |
| Node.js          | 24 LTS (engines >=22.12)                                                                                  |
| pnpm             | 10.34.7                                                                                                   |
| Ports            | web 3000 · api 4000 · postgres 5432 · redis 6379 · object store 9000/9001 · mailpit 8025 (confirm in I02) |
| Object store     | SeaweedFS S3 :8333 (ADR-021)                                                                              |
| Auth library     | Better Auth 1.7.7 (ADR-006)                                                                               |
| AI providers     | _ADR-009, set in I22_                                                                                     |
| Payment provider | _ADR-010, set in I32_                                                                                     |

## Decisions awaiting owner review

_(Claude lists here any Open ADR it resolved with a default while the owner was unavailable.)_

- ADR-021 — object storage: SeaweedFS chosen by default (2026-10-22, I02).
- ADR-017 — organization + one default workspace; workspace UI deferred (2026-10-23, I06).
- ADR-056 — AI studio defaults: Gemini `gemini-2.5-flash` / `gemini-2.5-flash-image`, OpenAI `gpt-4.1-mini` / `gpt-image-1` (env-configurable), daily cap 300 requests per organization (2026-11-02).
- ADR-015 — Zustand 5.0.15 for editor state accepted by default (2026-10-27, I15).

## Deviations from plan

_(date — iteration — what changed — why — ADR link)_

- 2026-11-02 — demo track v2 (owner request) — editable reconstruction (`shapes`), model discovery/routing and organization AI keys ahead of I22/I24, tech pack PDF fallbacks — ADR-057
- 2026-11-02 — demo track (owner request) — AI analyzer, component library reuse, pattern pieces, tech pack generator + PDF built ahead of I21–I44 with simplified preflight (daily cap instead of credits), polling instead of SSE, worker writes AI tables directly — ADR-056
- 2026-10-27 — I20 — server-run validation after each save (no separate client pass), operation router does not call the engine, findings never block, org-scoped routes, 5 working-copy runs kept — ADR-055
- 2026-10-27 — I19 — I12 APIs reused (change list from compare head→working), `classifyDiff` in garment-model, inspector as a workspace takeover, history as a right-panel tab — ADR-054
- 2026-10-27 — I18 — web-side compatibility hints, Parts/Library tabs only, component values proposed on attach, placement patch with rotation/scale, inline SVG previews for saved components — ADR-053
- 2026-10-27 — I17 — dependency rules added to garment-model, lock/visibility stay component flags (UI-enforced lock), read-only design panel, debug panel removed — ADR-052
- 2026-10-27 — I16 — kebab-case files grouped by concern, viewport logic in the editor store, `artifacts/render-info` endpoint, golden SVGs instead of pixel screenshots, Node perf check — ADR-051
- 2026-10-27 — I15 — org-scoped editor-state route with PDP capability flags, editor in the `(editor)` group, slot-based workspace layout + status bar, ids generated in the browser, no IndexedDB snapshot / conflict diff yet — ADR-050
- 2026-10-26 — I14 — org-scoped operation routes, server-side undo with stored inverses, PUT working-copy removed (internal `replace_state`), quick-edit panel — ADR-049
- 2026-10-26 — I13 — built-in library synced at API start with inline SVG previews (no seed script), revision route by id, scope hooks in the PDP, no CompatibilityRule table yet — ADR-048
- 2026-10-26 — I12 — revision route by id, `design.create` for create/duplicate, PDP restriction inheritance (`governedBy`), `PolicyEnforcer`, text[] refs until I13 — ADR-047
- 2026-10-26 — I11 — ADR-008 default applied without owner confirmation; `semanticHash`, `cloneWithNewIds` added; coverage not measured — ADR-046
- 2026-10-26 — I10 — typed columns, restricted visibility in the PDP (404), grants revoked by `?userId=`, lifecycle registry — ADR-045
- 2026-10-26 — I09 — API-proxied uploads, `packages/media`, SVG overwrite, thumbnails via streaming endpoint, `/files` dev page — ADR-044
- 2026-10-23 — I08 — own TOTP + separate MFA tables, sensitive permissions require MFA (instead of blocking privileged roles), logout public — ADR-043
- 2026-10-23 — I07 — global PEP + PDP, catalog synced from code at API start, matrix reading, delegation rule, test-utils package — ADR-042
- 2026-10-23 — I06 — path-scoped org context (`@OrgAccess`), invitation tokens only in request bodies (`POST /v1/invitations/preview`), placeholder roles until I07 — ADR-041
- 2026-10-22 — between I02/I03 — local log files (`logs/`, `pnpm logs`) and local PostgreSQL option, at owner's request — ADR-036, ADR-037
- 2026-10-22 — I05 — Better Auth embedded behind our controllers; Origin-based CSRF; accepted gaps (unhashed session tokens, non-atomic audit) — ADR-006, docs/architecture/identity.md
- 2026-10-22 — I04 — shadcn components hand-written (registry blocked), Playwright as `tests/e2e` package — ADR-040
- 2026-10-22 — I03 — Prisma moved to `packages/db`; primitive mechanics — ADR-038, ADR-039 (details in the I03 completion record)

## Session log

_Newest first. One entry per session. Keep entries short but sufficient for another machine to resume._

### 2027-01-02 — Owner requests round 12 (M1–M3) — BUILT, owner to review

- Accessories: materials with a class, chosen with picture, supplier, price and quantity before they are
  placed; details open on every mark and trim; Accessory library page and editor tab (doc 24, ADR-134).
- No migration. Next: owner review.

### 2027-01-01 — Owner requests round 11 (N1–N8) — BUILT, owner to review

- Built: locked choices in their own colour; fainter placeholders; references on the production order; add and edit materials in Product costing and BoM and costing; BoM heading; Purchase order window with print; Markings group and sidebar tab, marks and laces made of a material; `/admin` (part of I45).
- Corrected: a trim on a piece cut on the fold was counted for half the piece.
- No migration. New API environment: `PLATFORM_ADMIN_EMAILS`, `PLATFORM_ADMIN_REQUIRE_MFA`.
- Known, from before this round: `flats.spec.ts` fails at the Undo tooltip; `route-declarations.int.test.ts` lists five save point / message routes as not tenant-checked by the guard (their services filter by organization and design).
- **Owner actions:** set `PLATFORM_ADMIN_EMAILS` in `.env`, restart `pnpm dev`, open `/admin`.

### 2026-12-29 — Owner requests round 10 (P1–P5) — DONE

- Built: the wearer follows the prompt; conversation beside the pictures of a prompt start; piece measurements for the whole garment; tech pack menu order and AI model; red cross. Rules in `22-owner-requests-r10.md`, ADR-132.
- **Owner actions (Windows):** none new after round 9 (`pnpm install`, `pnpm db:migrate`).
- **Next step:** the owner's review.

### 2026-12-28 — Owner requests round 9 (Q1–Q10) — DONE

- Built: conversation with the AI beside the canvas (words, proposed changes, pictures, links to pieces, history); BoM and costing with verified quantities; project details and next steps in Final commit; the two highlight buttons; Body and Pattern under every size; printing parts of a tech pack; rows that open; top bar order; "Bill of materials (BoM)". Rules in `21-owner-requests-r9.md`, ADR-131.
- **Owner actions (Windows):** `pnpm install` (adds `pdf-lib`), `pnpm db:migrate` (conversations), `pnpm dev`.
- **Next step:** the owner's review.

### 2026-12-25 — Owner requests round 8 T1–T3 (ADR-130) — DONE

- What, why and the rules: doc 20. No migration.
- Checks: lint, typecheck and unit tests green except `sketch-eval` (sample images not in the cloud copy); AI studio integration tests; browser specs `ai-studio`, `materials-look`, `trims`, `design-wizard`, `library` with the offline demo AI. `trims.spec.ts` was failing since ADR-129 (it never pressed Edit) and is repaired. **Not tried with a real AI provider.**
- **Owner actions:** stop `pnpm dev`, `pnpm build`, `pnpm dev`; make a tech pack with "Draw a new picture in any case"; commit (`feat(T1-T3): …`).

### 2026-12-24 — Owner requests round 7 Z1–Z12 (ADR-129) — DONE

- What, where and the rules: doc 19. Found on the way: unticking a tech pack size had no effect, because every size with a quantity was added back (`quick-generate.ts`).
- New: `POST analyses/:id/prompt-change`, `promptOutput`, `projectId` on uploads, `features/home`, `features/library/outfit.tsx`, `reference-notes.tsx`, `sizes-picker.tsx`. No migration.
- Checks: lint, typecheck and unit tests green except `sketch-eval` (sample images not in the cloud copy); all browser specs pass with the offline demo AI (new `owner-round-7.spec.ts`; the other specs switch `moreTools` on); API integration green except `route-declarations` (message and save-point routes without a tenant test, open since round 5). Not tried with a real AI provider.
- **Owner actions:** stop `pnpm dev`, `pnpm build`, `pnpm dev`; look it over; commit (`feat(Z1-Z12): …`). Try the prompt loop with the real provider (each change is one AI image).
- **Open:** Next.js 16.4.2 has a known security vulnerability (the first `next build` stops with it): plan the upgrade.

### 2026-12-18 (night) — Fabric add: "Request body too large" (ADR-122) — DONE

- Cause: API on express's default 100 kB JSON limit; putting a fabric on parts sends the whole pattern. Now 8 MB (`apps/api/src/http-app.ts`). 600 kB passes, 9 MB → 413. API lint + 102 unit tests pass.
- Owner: rebuild and restart the API (`pnpm build`, restart `pnpm dev`), commit.

### 2026-12-18 (late) — Top bar groups + fabric add error (ADR-121) — DONE

- W1: Points & curves and View & output on the top bar; Shape & Size into More tools. W2: fabric add error — not reproducible on fresh designs; owner's API log shows the failure was the browser-side check (no save sent). `cleaned()` now drops refused stored fields before `set_materials`; the error names the field. Details: doc 16 "Follow-up".
- Checks: web tsc + eslint clean, web vitest 98 pass (new `cleaned.test.ts`), fabric add re-checked in the browser (garment + piece, with picture, 3-garment set).
- Owner: `pnpm db:migrate` (the `pattern_edits.piece_ids` migration was missing earlier today), `pnpm build`, restart `pnpm dev`, commit. If the fabric error still shows, send the text from the Messages panel — it now names the field.

### 2026-12-18 (evening) — Owner requests round 4 V1–V9 (ADR-119, ADR-120) — DONE

- V1 button gaps, V2 dialogs (ADR-119); V3 print copies, V4 renames, V5 Edit tools by name, V6 materials per piece, V7 size first (New design step 1; Sizes/Style tabs → Global configuration sections), V8 tech pack choice + set-up + Materials and costs, V9 simple top strip (ADR-120).
- Checked on screen in the cloud workspace (app running against local Postgres/Redis/moto); found and fixed: copies hidden under neighbours (layout now leaves room).
- E2E specs updated for renames, not run (need the worker). Verify green except sketch-eval (images).
- **Owner actions:** `pnpm build`, restart `pnpm dev`, commit; Arrange → Tidy by part on older designs.

### 2026-12-18 — Owner requests round 3 U1–U5 (ADR-114–118) — DONE

- U1 blue buttons (`lib/ui-choice.ts`, `Button` variants, hand-made chips via `choice()`); U2 sidebar follows the selection (`pattern-right-panel.tsx`, `piece-panels.tsx`, new Changes tab); U3 mirror images and fold halves on the canvas (`pattern-model/src/cad/copies.ts`, `PieceCopyOutline`, View → Show every piece to cut); U4 size table pop-up and Create custom sizes (`features/sizes/size-table*.ts(x)`, editor Sizes tab + Settings); U5 prompt bar (`ai-prompt-bar.tsx`, Ctrl/⌘-click multi-select, `pattern.edit` in words with `pieceIds`, style changes or outlines, `design-ai` `patternPromptPrompt` / `checkStyleChanges`).
- Migration `20261218090000_pattern_edit_prompt` (column `pattern_edits.piece_ids`). OpenAPI regenerated.
- Verify green except `sketch-eval` (sample images not in the cloud copy). Not checked in a browser.
- **Owner actions:** `pnpm db:migrate`, `pnpm build`, restart `pnpm dev`; commit (`feat(U1–U5): …`).
- **Next:** the owner's renaming round and flow review; follow-ups in doc 15 handoff.

### 2026-12-13 — G6 part 2: ruching and sculptural trims (ADR-113) — G SERIES BUILT

- Layer kind `drape` (base lengthened / widened by the gather ratio, gathered back, darts → gathers, base = foundation); `style.ornaments` (bow, rosette, flower, petals: approximate pieces + `<kind> [<id>]` mark); both `needs_review` (`DraftPiece.status`).
- Flats: fold lines across a ruched piece; bow / rosette / flower / petal symbols at their marks.
- Reading: ruching, bow, flowers, rosette answers → drape layer / ornaments; scorecard predicates. Web: drape in the Layers form, Bows and flowers form; `bodyPieces` helper.
- Tests: pattern-model 348 (3 new), design-ai 70; all 65 lint/typecheck/test tasks green. Flats checked by eye.
- **Next:** the owner's evaluation runs (whole set, tiers C / D / I) choose the next round.

### 2026-12-13 — G6 part 1: layers — underskirt, overskirt, cape (ADR-112)

- Spec `style.layers` (garment-model `schema/layers.ts`); engine `blocks/layers.ts` drafts each layer from the shell's waist, skirt length and neckline, own part and fabric role, before the recipe.
- Flats: overskirt hung from the waist over the shell (circle drawn as worn, open front parting), cape round the neckline drawn last; underskirt hidden.
- Reading: overskirt / underskirt / cape answers → layers; scorecard predicates. Web: Layers form per garment.
- Tests: pattern-model 345 (5 layer tests), design-ai 69; all 65 lint/typecheck/test tasks green. Flats checked by eye.
- **Next:** G6 part 2 — ruching / draped bodices, sculptural trims.

### 2026-12-13 — G5 part 3: recording hand edits as recipe steps (ADR-111) — G5 BUILT

- `blocks/record.ts`: `RecordableEdit`, `anchorFor` (seam fraction within 3 mm, else landmark + offset), `cannotRecord`, `recordStep` (adds the step to the piece's garment recipe, refuses one that does not replay).
- Web: cut / reshape / join (draw tools) and dart move / fullness / extension (construct tools) attach the edit; `useChangePieces` offers it; `RecordStepBar` keeps it and redrafts the changed pieces from the recipe (one undo step).
- Scorecard: AI-proposed steps per sample and in total (applied / proposed).
- Tests: pattern-model 340 (4 recording tests), design-ai 67; all 65 lint/typecheck/test tasks green.
- **Next:** G6 — layers, overlays and drapes (ADR first; doc 14 handoff).

### 2026-12-13 — G5 part 2: recipe panels, joins, AI-proposed steps (ADR-110)

- `add_panel` (ruffle / cascade / godet along an anchored line; placement marking on the base; panel piece `<piece>~<id>`; flats draw it on the base) and `join` (editor join; joined piece removed).
- Reading: pass 2 may propose `steps` (prompt lists the ops, anchors, landmarks, pieces and seams); `aiSteps` validates, renumbers `ai1…`, forces `source: ai` / `status: proposed`, adds them to the recipe with a note. Scorecard counts unfold / cascade / ruffle steps.
- Web: Recipe list labels the new steps.
- Tests: pattern-model 336 (3 new recipe tests), design-ai 66; all 65 lint/typecheck/test tasks green. Flats checked by eye.
- **Next:** G5 part 3 — recording editor hand edits as recipe steps; C-tier evaluation (owner runs).

### 2026-12-13 — G5 part 1: style recipes — design and engine (ADR-109)

- ADR-109 amends ADR-102 with the design: `style.recipe` steps (style_line, move_dart, add_fullness, unfold, reshape, extension), anchors (seam fraction from the top / centre end, landmarks, offset), status proposed / accepted, applied inside `draftGarment` with the editor's construction code so every redraft, size, grading field, per-size BOM, flat and check replays them; a failing step is skipped with a note.
- Engine `blocks/recipe.ts`; recipe parts get template `<piece>~<id>` + `partOf` (flats and checks group by `partOf`; flats chain a seam split across parts); a part off a fold is cut as a pair; seam intakes shared between split parts; `foldFor` tolerates a centre edge running past the fold line.
- Web: Recipe list per garment in the Style tab (accept, reorder, remove).
- Tests: pattern-model 333 (9 recipe tests), all 65 lint/typecheck/test tasks green. Flats checked by eye.
- **Next:** G5 part 2 — add_panel / join, recording hand edits as steps, AI-proposed steps, C-tier eval.

### 2026-12-13 — G4 part 2: Indian bottoms, sherwani, dupatta and saree (ADR-108) — G4 BUILT

- Legs churidar, salwar, sharara, gharara (+ gathered flare at the knee), dhoti; inseams matched for deep crotch drops. Jacket kinds sherwani (side slits), bandhgala, nehru. Spec `textiles` (dupatta / saree) → bill of materials; editor form; reading turns dupatta / saree into textiles and drafts a saree's choli + petticoat.
- Fixed: a kurta's `lengthMm` is measured from the neck point.
- Tests: pattern-model 324 (9 matrix cases, 7 G4 part 2 tests), design-ai 65; all 65 lint/typecheck/test tasks green. Flats checked by eye.
- **Next:** G5 — style recipes (write the ADR first; doc 14 handoff).

### 2026-12-12 — G4 part 1: kurta, anarkali, choli, kali skirts, Indian sizes (ADR-107)

- Owner said "next" without naming an Indian size chart source: applied the documented default — Indian sizes `in` built as **provisional** (bust / chest from the label, the rest from the body chart), labelled so in the editor.
- Spec: `topType` kurta / choli, skirt `kali`, necklines `round_slit` / `v_placket`, closures `front_hooks` / `back_hooks`, optional `kalis`, `hemWidthMm`, `canCan`, `backStyle`, `cups`; `indianDefaults()`.
- Engine: kurta via the dress drafts (one piece or anarkali), side slits both seams, half placket; kali skirt (cone-slice kalis, ghera, can-can, side opening); choli (under-bust length, darts from the hem, hooks, deep U / tie back with dori, cups); seam checks for kalis; flats draw kalis as worn and waistbands across every piece; `cutQuantity` ≤ 48.
- Reading: types kurta / anarkali / choli / lehenga with aliases and cues; scorecard predicates. BOM: hooks and eyes, latkans, bust cups. Web: new options, count steps, India (provisional) sizes. OpenAPI regenerated (size standard enum).
- Tests: pattern-model 299 (10 matrix cases, 9 G4 tests), design-ai 62; all 65 lint/typecheck/test tasks green. Flats checked by eye.
- **Next:** G4 part 2 — bottoms, sherwani / bandhgala / nehru, dupatta and saree (doc 14 handoff).

### 2026-12-12 — G3 part 2: princess, corset, one-shoulder, cowl, raglan, kimono (ADR-106) — G3 BUILT

- Spec: optional `bodiceSeams`, `sleeveCut`, `shoulderSide`; necklines `one_shoulder`, `cowl`; closure `lacing`.
- Engine: `princess.ts` (split along the seam, close the bust dart by turning the upper side panel), corset (boning channels, lining, lace-up back + modesty panel, close ease), `geom.unfoldShape` + one-shoulder top line, cowl drape piece + drape lines, kimono sleeves (front / back balanced), raglan (wedge moved onto the sleeve cap, shoulder dart); empire / dropped / basque with side panels; seam checks for side panels, princess, kimono, raglan neck; flats place side panels on the princess seam, one-shoulder joins measured from the centre, cowl drape lines.
- Reading: questions and cues for shaping, sleeve cut, one-shoulder side, cowl, lacing; scorecard options for corset, princess, one-shoulder, cowl, lace-up, raglan, kimono.
- Web: editor options Shaping, Sleeve cut, Covered shoulder, Lace-up back, new necklines.
- Tests: pattern-model 270 (10 more matrix cases, 7 new G3 part 2 tests), design-ai 59; all 65 lint/typecheck/test tasks green. Flats checked by eye.
- **Next:** G4 — Indian ethnic families; ask the owner for the Indian size chart source first (doc 14 handoff).

### 2026-12-12 — G3 part 1: Western dresses and gowns (ADR-105) — PART 1 BUILT

- G3 split in two (ADR-105): part 1 now, part 2 (princess / corset, one-shoulder, cowl, raglan / kimono) next.
- Spec: necklines sweetheart, strapless, off_shoulder, halter, high_neck, plunge, keyhole; skirts gored, trumpet, mermaid, ball_gown; sleeves bell, flutter, cape; optional `straps`, `waistPosition`, `hemLine`, `train`, `slit`, `slitHeightMm`.
- Engine: `geom.clipBelow` / `lineThrough` (top lines), top facings, straps / halter ties, off-shoulder sleeves cut along the top line (`cutCapForTopLine`), high-neck band; `gown.ts` (empire / dropped / basque, high-low + trains with smooth profiles, slits, `reshapeEdge`); six-gore skirts + tulle petticoat + horsehair braid (`skirt.ts`); new seam checks (gores, top facing), skirt waists sum the gores; flats: dress straps, side gores placed on the centre gore's seam (rigid + fading bend), keyhole / slit lines.
- BOM: notions from labelled lines (horsehair braid, elastic, boning) per size.
- Reading: checklist cues and answers for all of the above; strapless / sweetheart / halter drop sleeves; scorecard options for 20 features.
- Web: editor options (Neckline values, Straps, Waist position, gown skirts, Hem line, Train, Slit, sleeve styles).
- Tests: pattern-model 243 (new `gown.test.ts` + 8 matrix cases through seam checks and flats), design-ai 58 (new `techpack-bom.test.ts`); all lint/typecheck/test tasks green. Flats checked by eye.
- **Next:** G3 part 2 (doc 14 handoff). Start phrase: **"Continue designer garments"**.

### 2026-12-12 — G7 men's tailoring (ADR-104) — G7 BUILT

- Spec (`garment-model`): jacket kinds `waistcoat`, `overcoat`; optional `lapel` (notched/peak/shawl), `breasted` (single/double), `backBelt`, `sideAdjusters`; values `two_piece` sleeve, `harem` / `extra_wide` leg, `welt` pockets, `pointed` hem.
- Engine (`pattern-model`): waistcoat (deep V, points, lining back, lined armholes, back belt), overcoat (below knee, +140 mm ease), hip welt pockets, double-breasted fronts (75 mm overlap, two button columns, wider facing), peak and shawl lapels (width square to the roll line), two-piece sleeve (top + under, seam checks), harem legs + ankle bands, extra-wide legs, side adjusters. Flats: welts drawn, under sleeve counted in the sleeve width, harem hem gathered, waistcoat back drawn. Part library options and labels.
- Reading (`design-ai`): types `waistcoat`, `overcoat`, `harem_pants` + aliases (gilet, trench, peacoat, tuxedo…); `coat` drafts an overcoat; checklist questions and cues; scorecard options for peak / shawl / double-breasted / harem / extra-wide.
- Web: editor options (Lapel, Fastening, Back belt, Side adjusters, new values), blocks Waistcoat + Overcoat + set "Suit with waistcoat", sketch hints Waistcoat / Coat.
- Tests: pattern-model 211 (new `tailoring.test.ts` + 5 matrix cases through seam checks and flats), design-ai 53; all 65 lint/typecheck/test tasks green. Flats checked by eye (waistcoat, peak / double-breasted / shawl blazers, overcoat, harem, extra wide).
- **Next:** G3 — Western dress & gown vocabulary (doc 14). Start phrase: **"Continue designer garments"**.

### 2026-12-12 — G2 reading designer inputs (ADR-103) — G2 BUILT

- Committed the pending G1 work in the owner's folder first (`feat(G1): …`).
- `design-ai/src/sketch.ts`: pass 1 adds `figure`, `designs[]` (with boxes), `textNotes[]`; prompts ignore accessories, use back views / callouts as extra views, judge age from proportions only on realistic figures and photos; new `classifySketch` (pass 1 alone), `isDesignSheet`, `SketchSheet`; `readSketch` takes `classification` (skip pass 1) and `design` (crop of a sheet). Pass 2 returns `unsupported[] { feature, where, suggestion }` (suggestions = G5 recipe steps, layer, trim, artwork, by hand); old free-text `details` still parse.
- `specFromSketch`: adult (with a note) for croquis / dress forms / flats / stylised figures unless the user chose girls or boys or the type is child-only.
- Worker (`ai-studio.ts`, sketch mode): a sheet stops after pass 1 (`mode: 'sketch_sheet'`); after the choice the box is cut from the full-resolution upload (`cropDesign`, `designCropRect`), stored, and read. API: `POST /orgs/:orgId/analyses/:id/design-choice` (contracts `chooseSketchDesignRequestSchema`); OpenAPI regenerated.
- Web: `sketch-sheet.tsx` (sheet with numbered boxes + list, "Read this design", retry after a failure); review page shows "Not in the pattern yet" with where + how, text read from the sketch, "Drawn as", the chosen design and its crop.
- Evaluation: scorecard adds "Sheet / single right".
- Tests: design-ai 50 (7 new for G2), worker crop rectangle 2; lint + typecheck + tests green (run with `--concurrency=1`).
- **Owner actions:** `pnpm install` not needed (no new packages). `pnpm dev`, upload a design sheet as a sketch, pick a design; upload a dress-form sketch. Then `pnpm eval:sketches --yes --tier S` (and the baseline if not done yet) and paste the scorecards into doc 14 "Results".
- **Next:** G7 — men's tailoring gaps (doc 14). Start phrase: **"Continue designer garments"**.

### 2026-12-12 — Owner: designer garments plan (doc 14) and G1 test set + evaluation (ADR-101) — G1 BUILT

- Owner added 198 sample images (`samples/women-sketch`, `women-outfit`, `man-sketch`, `man-outfit`) and removed `samples/sketches/01-*`. Reviewed every image: `samples/CATALOG.md` (tiers A 41 · B 43 · I 35 · C 45 · D 22 · S 12).
- Plan `docs/plan/14-designer-garments.md` (G1–G7) accepted by the owner ("yes to all"): order G1 → G2 → G7 → G3 → G4 → G5 → G6; Indian size charts needed; tier D approximate + toile; recipes direction ADR-102.
- G1: `samples/expected.json`; `packages/design-ai/src/sketch-eval.ts` + tests (5); `pnpm eval:sketches` (`packages/design-ai/scripts/eval-sketches.mjs`); `.gitignore` keeps only run summaries. `pnpm verify` green (65 tasks).
- Built in the cloud workspace (remote-session protocol) and copied back as source files only.
- **Owner action:** run the baseline `pnpm eval:sketches --yes` (about 396 Gemini calls; try `--limit 10` first) and paste the scorecard into doc 14 "Results". Free check: `pnpm eval:sketches --provider fake --limit 5`.
- **Next:** G2 — design sheets (pick one design), figure type (dress form / croquis / chibi → no age from head ratio), back views and notes, ignore accessories, structured `unsupported[]`. Step-by-step notes: doc 14 "Handoff for the next session". Start phrase: **"Continue designer garments"**.
- Work above is **not committed yet** (remote session cannot run git); commit it first if the owner has not.

### 2026-11-28 — Owner: size chart garment values for every body row; tech pack with / without cost — DONE

- Size chart: each body measurement now has its garment value per size (body + the draft's ease for bust / waist / hip; the other points follow the body the pattern is drafted on; height none) when no finished measurement matches (`techpack-sizes.ts` `body[].garment`).
- `createTechPackRequest.costing` (default true) → worker `withCosting`: Generate menu and Configuration have “with cost” / “without cost”; the options dialog has an “Include the costing” tick. Without cost the costing section is left out.
- No migration. **Owner actions:** `pnpm build`, restart `pnpm dev`.

### 2026-11-28 — Owner: configuration for all materials and generation, Generated tab, costing fix — DONE

- Configuration tab: picture pickers for fabrics / buttons / zip; every other material (labels, thread, interfacing, trims…) ticked in or out of the garment (`materialChoice.extras`, used by the BOM and costing); look style (model / line sketch), views and AI provider; tech pack sizes, cover and cutting layouts (`lookStyle`, `lookViews`, `provider`, `techpackSizes`, `cover`, `cuttingLayout`, all optional). One-click look / tech pack / body measurements / garment details (Generate menu, Configuration buttons) use them; the “with options” dialogs and the top-bar Preview look open preset with them.
- Generated tab: all looks (pictures, every version) and all tech packs, body measurements and garment details documents (links, PDFs).
- Costing: the unit cost adds up the known costs (a priced material without a quantity — e.g. buttons not marked on the pattern — no longer blanks every amount); materials left out are listed.
- No migration. Owner request: no new tests this round. **Owner actions:** `pnpm build`, restart `pnpm dev`.

### 2026-11-27 — Owner requests S1–S6: UI/UX and workflow refinements (ADR-100) — DONE

- Owner: toolbar (AI Pencil · Markings · Shape & Size + More tools), one right sidebar with wrapping tabs and Measure = Piece + Measure, piece actions (measurements / library, no pop-ups), material add flow (picture + parts), Configuration tab (fabrics per part, zip length, specifications, production per size; one-click look and tech pack; looks on the canvas), tech pack (company logo + name on page 1, size chart from page 2 with garment per size + base body, BOM of used materials without prices, costing). Answers in doc 13.
- Built (ADR-100): web `cad-chrome.tsx` (MoreTools), `library-store.ts` (`usePatternSideTab`), `pattern-right-panel.tsx` (chips, SelectedPieceActions), `pattern-workspace.tsx` (`PatternSidePanel({tab})`, `useFitIssueCount`, LookCard aside), `configuration-panel.tsx`, `studio/quick-generate.ts`, `looks/look-card.tsx`, `materials-panel.tsx` (NewMaterialCard), org settings LogoForm; `PatternCad.onOpenStyles`; garment-model `materialChoice` + `zipLengthCm`/`notes`/`production`; contracts org `logoAssetId`; API org update + logo reference; DB migration `20261127120000_organization_logo`; worker company on page 1; design-ai `usedMaterials`, `costing`, `sizeChartRows`, page-1 cover + Costing section.
- Tests: design-ai S6 tests (used materials, costing, size chart rows, company / specs / costing HTML); API integration (logo: ready image of the org, 404 / 400, delete blocked while in use, cleared); e2e `openCategory` helper (More tools), specs updated for the sidebar and Library tab, materials-look extended (new material card, canvas look, Configuration, one-click tech pack with company, size chart, costing).
- **Migration:** `pnpm db:migrate` (organization logo). **Owner actions:** `pnpm build`, `pnpm db:migrate`, restart `pnpm dev`.
- **Next step:** R4 part 2 when the owner sends it; otherwise I22.

### 2026-11-24 — Owner: swap the point pencil buttons (ADR-099 amended) — DONE

- Owner: the right-click functions should be on the left click and vice versa; everything else works.
- Changed: click adds a point, double-click completes the curve, click on the picked shape's line adds a point; right-click removes the last added point (300 ms wait), double right-click clears / deletes the shape. Tool hint, card help, ADR-099, doc 12, how-it-works updated; e2e `point-pencil.spec.ts` swapped (waits for the save before undo checks).
- **Owner actions:** `pnpm build` (or just restart `pnpm dev`).

### 2026-11-24 — Owner request R6b: point pencil right-click scheme and shape suggestions (ADR-099) — DONE

- Owner: "Point Pencil Tool – Required Updates" (points only while selecting; double right-click draws the curve; suggestions in Messages; re-order / move / add after; right-click add, double right-click finish, left-click remove last, double left-click delete).
- Built (ADR-099): `pattern-model` `point-suggest.ts` (`pointSuggestions`, `untangle`, `firstCrossing`); `sketch-tools.tsx` Point pencil right-click / left-click scheme, points-only preview, insert on the picked shape's line, Earlier / Later / Reverse in the card; `pattern-cad.tsx` routes the context menu and double-click position; `editor/messages/point-suggestions.tsx` (question per mark, Apply, stale when the shape changed); tool hint and card help updated.
- Tests: `point-suggest.test.ts` (8); e2e `point-pencil.spec.ts` rewritten for the new mouse (points only, left-click removes, double right-click curve, drag + undo, corner / reading, re-order, add on the line + remove, Alt-click, double-click delete + undo, order suggestion applied from Messages, V); sketch, garment-editor, linked-editing, draw-tools specs pass; `pnpm verify` green.
- No migration. **Owner actions:** `pnpm build`, restart `pnpm dev`.
- **Next step:** R4 part 2 when the owner sends it; otherwise I22.

### 2026-11-24 — Owner report: sketch upload spins forever — investigated, upload message improved

- Owner: uploading a sketch at the start shows a spinner that never ends. R4 part 2 skipped for now (owner's choice).
- Cause (from the owner's `logs/`): the upload itself succeeds (POST/PUT 201/200); the page then waits for the worker to check the file (`quarantined` → `ready`, job `asset.process`), but no worker log since 2026-11-23 06:11 — the worker was not running on the owner's machine. The same code starts the worker fine in the cloud sandbox; full e2e 57/57 (incl. ai-starts, assets, sketch, materials-look).
- Fix (web `use-upload.ts`, `upload-dropzone.tsx`): after 20 s of “Checking file…” the item says the background worker may not be running; after 90 s it stops waiting and shows “uploaded but not checked yet — restart the worker (pnpm dev)”. Unit test `use-upload.test.ts`.
- **Owner action:** check the `pnpm dev` terminal for `@ai-designer/worker` errors; restart `pnpm dev`. `pnpm build` for the web change.
- **Next step:** R4 part 2 when the owner sends it; otherwise I22.

### 2026-11-23 — Owner request R7: Generate menu and the build-only tech pack (ADR-098) — DONE

- Owner: "next" → R7.
- Built (ADR-098): request `kind` / `extraSizes` / `cuttingLayout` / `toBeSpecified` / `cover`; API sizing from the design's own standard; cover = the tech pack's look; worker `buildOnly` (no AI for the tech pack and body measurements); design-ai `techpack-v2.ts` + `techpack-html-v2.ts`; web Generate menu and dialog (read-only standard, extra sizes, cover, missing materials add / skip); materials, look choices and trims count as garment changes (semantic hash + diff).
- Tests: design-ai `techpack-v2.test.ts`; garment-model diff test; API integration (kind, design sizing, 400 on another size, options, look PATCH 409/403); e2e: materials-look extended (tech pack with the look cover, BOM pictures, care label to be specified, layouts per fabric, 5–7 pages, body measurements and garment details documents); ai-studio, sizes and trims specs moved to the Generate menu.
- No migration. **Owner actions:** `pnpm build`, restart `pnpm dev`.
- **Next step:** R4 part 2 when the owner sends the rest of the message; otherwise back to I22.

### 2026-11-23 — Owner request R5: materials and the preview look (ADR-097) — DONE

- Owner: "next" → R5.
- Built (ADR-097): `materials` + `materialChoice` in the design state, op `set_materials`, `materialId` on part surfaces, material pictures pinned in revisions; Materials tab; Preview look steps Model / Fabrics (one or per part group) / Closures (buttons, zip when present) written into the design before the commit; prompt with the model and closure pictures; `design_looks.used_in_tech_pack` + PATCH route, “in the tech pack” / “Use in the tech pack” in the Looks panel.
- Tests: design-operations `set_materials`; design-ai prompt with model and closures; web look-setup helpers; e2e `materials-look.spec.ts` (materials with picture, model suggested, fabric per part, buttons asked because the pattern has buttons, prompt carries model / closures / fabrics, choices kept, look used in the tech pack).
- Migration `20261123180000_look_used_in_tech_pack`. **Owner actions:** `pnpm db:migrate`, `pnpm build`, restart `pnpm dev`.
- **Next step:** R7 — Generate menu and the build-only tech pack (cover = the tech pack's look).

### 2026-11-23 — Owner request R4 part 1: piece measurements (ADR-096) — DONE

- Owner: "next" → R4 (part 1 only — the message was cut off, Q1).
- Built (ADR-096): pattern-model `measure.ts` (measurePiece, setMeasurement, setCurveDepth, setCornerAngle, setMeasurementKeeping with locks); right panel **Measure** tab with grouped values (Overall, Edges, Corners, Construction, Matching), typed changes as one undo step, padlocks, canvas highlight on hover.
- Tests: pattern-model `measure.test.ts`; e2e `measurements.spec.ts` (front edges / depth / corners / matching listed, hover highlight, locked armhole kept while the side seam grows, back asked about in Messages, locked hem refuses a width change, depth change + undo).
- No migration. **Owner actions:** `pnpm build`, restart `pnpm dev`. **Owner:** please send the rest of the R4 message ("Second would be again currently when we select…").
- **Next step:** R5 — preview look and materials.

### 2026-11-23 — Owner request R6: Point pencil (ADR-095) — DONE

- Owner: "next" → R6 (after committing R2).
- Built (ADR-095): pattern-model `point-fit.ts` (corner reading, straight / arc / centripetal Catmull-Rom runs, shape names); `Markup.anchors / corners / fit`; Point pencil tool with numbered points and direction arrow; point editing (drag, double-click to add, Alt-click to remove, corner / smooth, reading switch) for Point pencil, Point to point and Curve marks.
- Tests: pattern-model `point-fit.test.ts` (5-click scoop → smooth U without kinks through every point, 3-click V, collinear, arc, S, reading switch, closed); e2e `point-pencil.spec.ts` (numbers + arrow, U, drag point 3 + undo/redo, corner/smooth, reading switch, Alt-click remove, V, Point to point drag + double-click add).
- No migration (optional fields). **Owner actions:** `pnpm build`, restart `pnpm dev`.
- **Next step:** R4 part 1 — rich piece measurements (Q1: build part 1 only).

### 2026-11-23 — Owner request R2: save points (ADR-094) — DONE

- Owner: "next" → R2.
- Built (ADR-094): `working_copy_checkpoints` + `SavePointsService` / routes (list, make, get, rename, delete); restore as one `replace_state` operation with an automatic save point first (also before a revision restore); operation `meta { label, groupId }` → `design_operations.client_meta`; `GET …/operations/undo-history` + editor-core `rebuildCommandStack`; web: Ctrl+S = save point, Save point button (optional name), History → Save points (Restore, Compare, Rename, Delete, Automatic), automatic save points before AI sketch changes, every 10 min of edits, on tab hide; undo rebuilt after a reload with a note in Messages.
- Tests: editor-core rebuild tests; web compare/name tests, shortcuts test; API integration `save-points.int.test.ts` (idempotent make, auto dedupe, restore + undo, NO_CHANGES, undo-history labels, rename/delete, revision restore keeps a save point) + tenant isolation fixture; e2e `save-points.spec.ts` (Ctrl+S, reload → undo/redo, compare, restore, undo the restore, restore the automatic one, rename, delete). verify green, e2e 54 passed.
- Migration `20261123150000_save_points`. **Owner actions:** `pnpm db:migrate`, `pnpm build`, restart `pnpm dev`.
- **Next step:** R6 — point pencil.

### 2026-11-23 — Owner request R3: Messages panel (ADR-093) — DONE

- Owner: "next" → R3.
- Built (ADR-093): `editor_messages` table + `editor-messages` API module (list, create idempotent with `replaces`, answer/dismiss, `/history` for undo/redo); editor store `lastChangeKey` + `historyEvent` (local change ids ↔ undo steps); web `features/editor/messages/` (store, provider, panel, follow-up questions); **Messages** tab with open-count badge in the pattern editor; the seam/relativity note moved from the canvas into the panel; editor notes and sketch results logged there.
- Tests: API integration `editor-messages.int.test.ts` + tenant isolation fixture; web unit `messages-store.test.ts`, store test for undo causes; e2e linked-editing (badge, answer, undo reopens, redo, reload keeps it answered), pairs, sketch (note withdrawn by undo).
- Migration `20261123120000_editor_messages`. **Owner actions:** `pnpm db:migrate`, `pnpm build`, restart `pnpm dev`.
- **Next step:** R2 — Ctrl+S save points.

### 2026-11-23 — Owner request R1: pattern overview on A4 (ADR-092) — DONE

- Owner: "next" → R1.
- Built (ADR-092): `overviewPlan` / `overviewSheetSvg` / `overviewPrintHtml` in pattern-model (one round scale, fewest readable sheets ≤ 3, names, cut, size, seam lengths ≥ 7 pt, grain, fold, notches, trims, scale bar); editor **Pattern overview (A4)…** dialog (garment / all, A4 / Letter, cutting line on/off); tech pack pattern pages = the overview at true scale (≤ 2 pages) + a Cutting list section.
- Tests: pattern-model `overview.test.ts` (≤ 3 sheets, boxes apart and on the sheet, text ≥ 7 pt, fewer sheets → smaller scale, one page per sheet); design-ai sketch test (overview in the tech pack); e2e garment-editor (dialog summary, printed document with cut and sizes), trims (trim and sizes on the tech pack overview), ai-studio (headings). verify green, e2e 53 passed.
- No migration. **Owner actions:** `pnpm build`, restart `pnpm dev`. Existing tech packs keep their old pattern sheet; generate again for the new pages.
- **Next step:** R3 — Messages panel (then R2 save points).

### 2026-11-23 — Owner requests R9, R8, R10 (ADR-091) — DONE

- Owner: "Start" → build in the §2 order of `12-owner-requests-r1.md`.
- Built (ADR-091): feature flags (`apps/web/src/lib/flags.ts`, e2e `enableFlags`); R8 Garment flat hidden in the editor (`garmentFlat`); R9 "Actual Size Print"; R10 the review page's piece drawing replaced by a summary (`studioComponents`), `layoutCanvas` rewritten (garment bands, big → small rows, screen-shaped, wide gaps), readable first view (Fit still shows all), level of detail for dimensions in the editor, "Tidy layout".
- Tests: pattern-model `layout.test.ts` (no overlaps, garment bands, big first, screen-shaped, stored positions kept); e2e: garment-editor checks no piece overlaps; specs that use the flat or the review preview turn the flags on; specs that clicked on pieces after a fit zoom in first (the layout has more room). verify green, e2e 53 passed.
- Cloud workspace was rebuilt from the owner's folder (`logs/claude-sync.tgz`, git-ignored); the I21 work the owner had not committed yet is the baseline.
- No migration. **Owner actions:** `pnpm build`, restart `pnpm dev`. Existing designs keep their piece positions — use Arrange → **Tidy layout** to apply the new layout.
- **Next step:** R1 — Pattern overview print on A4 (1–3 sheets, dimensions), then the tech pack uses the same layout.

### 2026-11-23 — Owner requests R1–R10: requirements written (no code)

- Owner paused the iteration plan (I22 next) for ten changes and asked to turn them into requirements first: A4 pattern overview print + sizes in the tech pack (R1), Ctrl+S save points (R2), Messages panel instead of pop-ups (R3), rich piece measurements (R4), rebuilt preview look with fabrics per part, closures and a Materials section (R5), point pencil with fitted shape and point editing (R6), Generate menu + build-only tech pack (R7), hide Garment flat (R8), rename to "Actual Size Print" (R9), hide the component view after generating + readable piece layout (R10).
- Written: `docs/plan/12-owner-requests-r1.md` — each item with today's state, numbered requirements, acceptance, size; build order (R9, R8, R10, R1, R3, R2, R6, R4, R5, R7); open questions Q1–Q6 with defaults (Q1: R4's message was cut off after its first point).
- **Next step:** owner answers Q1–Q6 (or accepts the defaults), then build in the §2 order, one ADR per item (ADR-091 onwards). I22 resumes after R1–R10.

### 2026-11-20 — I21 part 2: unknown outcomes, retry by error kind, Try again (ADR-090) — DONE

- Owner: "next" → I21 part 2.
- Built (ADR-090): job status `outcome_unknown`; the sweeper ends an abandoned job that had already called the AI `outcome_unknown` (attempt `outcome_unknown`, calls in flight `unknown`, feature record failed with advice) instead of re-running it — a person decides (JOB-010); a timed-out call is recorded `unknown` (may have run and been charged); `aiErrorPolicy` in contracts (category, retry, advice per error kind); the processor treats AI errors no retry can fix as final; Try again on a failed or stopped sketch change (same marks and words); advice under failed analyses, tech packs and looks; AI activity shows "result unknown".
- Tests: contracts `ai-errors.test.ts`; worker int (abandoned job with an AI call → outcome_unknown, not re-queued); e2e sketch (Stop → Try again → Stop).
- No migration. **Owner actions:** `pnpm build`, restart `pnpm dev`.
- **Next step:** I22 — AI providers (much of it exists from the demo track, ADR-056/057/088: read the I22 file and list what is left).

### 2026-11-20 — I21 part 1: jobs overview, live job events, re-authorization (ADR-089) — DONE

- Owner: "continue to next" → I21. ADR-088 already built heartbeat, Stop, progress and the call record; this session adds what I21 still lacked.
- Built (ADR-089): `jobs.subject_type/subject_id/design_id` (+ backfill) set by every AI feature; `JobSubjectRegistry` (feature registers its resource type and Stop) and `job` resource resolver (access follows the feature record); `jobs` module: `GET /orgs/:org/jobs` (organization.update), `GET /designs/:id/jobs` (design.view), `GET /jobs/:id`, `/jobs/:id/activity`, `POST /jobs/:id/cancel` (job.cancel); SSE `GET /jobs/:id/events`, `/designs/:id/job-events`, `/job-events` (Redis pub/sub `aid:job-events:{org}` fed by the worker after each change; snapshot on connect, `retry:` first so proxies pass the headers, keep-alive every 15 s); worker re-authorizes at start (requester must still be an active member, else `cancelled` / `AUTHORIZATION_REVOKED`); sweeper ends the feature record of an abandoned job out of attempts; web: the AI run box listens to its job's events (polling drops to 10 s fallback, owners 4 s), Settings → AI activity page (live list, progress, Stop, calls).
- Tests: worker int (re-authorization, published events); pattern-edits int (job summary, activity, design/org lists, generic Stop through the feature, SSE snapshot + change); e2e sketch (box is live, AI activity page live with stopped and done runs).
- Deviations from I21: no separate `ai.job.*` events (job.finished + pub/sub), no `outcome_unknown` job state or per-category retry table yet, no `Candidate` table (I25), the dev job viewer is the AI activity page; re-authorization checks membership, not the full permission.
- Migration `20261120190000_job_subjects`. **Owner actions:** `pnpm db:migrate`, `pnpm build`, restart `pnpm dev`.
- **Next step:** I21 part 2 — `outcome_unknown` for timed-out calls that may have run (no blind resubmission), retry per error category, sweeper: abandoned AI jobs with recorded calls → outcome_unknown instead of a silent re-run.

### 2026-11-20 — AI runs: diagnosis, Stop, progress, AI call view (ADR-088) — DONE

- Owner report: "Apply changes with AI" loading ~30 min. Diagnosis from `logs/worker` (JOB-000041): gemini-2.5-flash / -pro / -flash-lite now `model_unavailable` ("no longer available to new users"); `gemini-flash-latest` timed out 3 × 3 times at 180 s (adapter retries × router busy rounds) = 27 min; no heartbeat during the call → sweeper recovered and re-queued it every minute.
- Built (ADR-088): `timeout` / `cancelled` error kinds, no retry on timeout, abort signal through Gemini/OpenAI/fake; successor model from the vendor message; retired models skipped (health `unavailable`); newer Gemini ranking and defaults; processor heartbeat every 15 s, Stop via `jobs.cancel_requested_at`, `jobs.progress`; `ai_calls` table with picture copies; activity + stop routes for pattern edits, analyses, looks, tech packs; `ai-run.tsx` (progress bar, step n of m, time so far, call in flight with its limit, Stop, calls with system/prompt/pictures/answer) in the sketch panel, analysis page, tech pack page and looks panel; failed/stopped sketch changes can be dismissed (was a 409).
- Tests: ai `abort.test.ts`; worker `durable-job.int.test.ts`; pattern-edits integration (stop queued/running, activity, dismiss); e2e sketch spec (slow run → progress, prompt, picture, Stop, dismiss; calls shown next to the proposal). verify green, integration 146 + worker 14, e2e 53 passed.
- Migration `20261120160000_ai_calls`. **Owner actions:** `pnpm db:migrate`, `pnpm build`, restart `pnpm dev` (only one worker — two were running on 2026-11-20). In `.env` replace the retired `gemini-2.5-flash` (`GEMINI_TEXT_MODEL`, `GEMINI_FALLBACK_TEXT_MODELS`) with a current model, e.g. `gemini-3.8-flash` (the successor Google named); the router also skips retired models by itself.

### 2026-11-20 — Linked editing completed (ADR-087) — DONE

- Owner chose "finish linked editing".
- Built (ADR-087): split for body pairs (shirt fronts…) with per-side flat drawing and markings; `markAcross` + "Same on" buttons on marks (Apply as drawn and AI both see them); `shapeBandToSeam` and shaped-cuff follow-ups for bent seams; flat cuffs along the drawn hem.
- Tests: pattern-model `linked.test.ts` (split front on the flat, shaped cuff + flat, mark copy); e2e `pairs.spec.ts` (shaped cuff offer, same-on mark); verify green, e2e 53 passed.
- No migration. **Owner actions:** `pnpm build`, restart `pnpm dev`.

### 2026-11-20 — Pairs, symmetry and relativity (ADR-086) — DONE

- Owner asked: pencil changes on one sleeve for both or one; matching pieces take the same change; joined pieces follow (V sleeve hem → cuff); trims on several matching seams; flat and tech pack follow.
- Built (ADR-086): `pairInfo`, `splitPair` (optional `side` on pieces), `partnersOf`, `areaAcross` / `areaEditOn`, `followUps` / `applyFollowUps` (relation kept, ≥ 2 mm moves too), sleeve hem ↔ cuff seam check; area card scope (both / left / right) and "same change on"; relativity card listing every joined piece (no ping-pong, content-based change detection); "same trim on" card after a seam trim; flat sleeves with their real hem and as two sides when split; seam checks count one side of a split pair.
- Tests: pattern-model `linked.test.ts` (pair info, split + flat, V hem on flat + band follows, same change on partner); e2e `pairs.spec.ts`; linked-editing and sketch specs still green; verify green, integration 146, e2e 53 passed.
- No migration. **Owner actions:** `pnpm build`, restart `pnpm dev`.
- Next candidates: split for shirt fronts and other paired pieces (flat bodies per side); "same change" for Apply as drawn and the AI proposal; cuff shape following a shaped hem (not only its length).

### 2026-11-20 — End-to-end flow + compact tech pack (ADR-085) — DONE

- Owner asked: pencil edits and trims must reach the flat, looks and tech pack; tech pack with few pages (overview, one look page on model / mannequin / both, size chart + body, bill of materials per size); production pages compacted (owner choice).
- Checked: looks and tech packs commit the working copy first and read that revision; the flat draws trims live; the tech pack images now come from the pattern sheet + coloured flat with trims (no original sketch), like the look preview.
- Built (ADR-085): new page layout; `images` option + dialog choice; `lookPrompt` mannequin style and presets; `gradeDesign` + `bomBySize` (fabric per size from each size's layout, trims per size with cost, buttons, zips, labels); grouped trims on the overview page; size chart on one page.
- Tests: design-ai per-size BOM + layout, sketch tech pack test updated; e2e `trims.spec.ts` (pencil edit + trim → flat → tech pack with look on model and mannequin, BOM per size), `ai-studio.spec.ts` and `sizes.spec.ts` updated; verify green, integration 146, e2e 52 passed.
- No migration. **Owner actions:** `pnpm build`, restart `pnpm dev`.

### 2026-11-20 — Trims cut from fabric, trim library, prices (ADR-084) — DONE

- Owner chose "trim follow-ups".
- Built (ADR-084): `source` (bought / cut from fabric) with strips for ruffles, binding, piping (`trimStripPieces`) in the cutting list, layout and pattern sheet; trims drawn on the tech pack pattern sheet; supplier, article and price per metre on trims; trim library on the artifact registry (`definition.trim`, list field `trim`, tag `trim`), Save to library and a library pick in the Trim tool; bill of materials with costs and a total; Library page Trims tab.
- Tests: pattern-model `trim.test.ts` (sources, strips, sheet, uses), design-ai `techpack-trims.test.ts` (strips, prices), API integration (trim library entries); e2e `trims.spec.ts` (ADR-084 test); verify green, integration 146, e2e 51 passed.
- No migration (artifact definitions are JSON). **Owner actions:** `pnpm build`, restart `pnpm dev`.
- Next candidates: trim cost in a costing section of the tech pack; revise a library trim from the editor; trims in the size grading (lengths per size).

### 2026-11-19 — Trims on the pattern (ADR-083) — DONE

- Owner chose: full flow (pattern, flat, looks, tech pack) and all four trim families.
- Built (ADR-083): `trims` on the design state + `set_trims` op; trim catalog (17 kinds) in garment-model; `trimDecor` / `trimLine` / `trimUses` / `describeTrims` and `flatTrims` (piece → flat maps) in pattern-model; Trim tool (click a seam or a mark), Trims list in the Sketch tab, trims on the editor flat; tech pack flats, bill of materials (metres + 5 %) and a sewing step; look prompts and pattern description.
- Fixed: an acknowledged change that removed the last mark or trim left it on screen (`applyEntityPatch` now replaces the design-level fields).
- Tests: pattern-model `trim.test.ts`, design-ai `techpack-trims.test.ts`, design-operations (set_trims, root patch); e2e `trims.spec.ts`; verify green, integration 145, e2e 50 passed.
- No migration. **Owner actions:** `pnpm build`, restart `pnpm dev`.
- Next candidates: trims on the pattern sheet and cutting list, trim library entries with supplier and price, gathered-ruffle strip pieces generated from the trim.

### 2026-11-19 — Sketch & AI pencil (ADR-082) — DONE

- Built (ADR-082): `markups` on the design state + `set_markups` op; Sketch & AI tools (pencil with tip size, point to point, curve, area remove/add/fill, note, eraser); Sketch tab; Apply as drawn (`followMarks`); Apply changes with AI (`pattern_edits`, job `pattern.edit`, preview → accept/discard, one undo step).
- Tests: garment-model/design-operations/pattern-model/design-ai unit tests; integration `pattern-edits.int.test.ts` + tenant isolation (145 passed); e2e `sketch.spec.ts` (fake AI) and the full suite.
- **Owner actions:** `pnpm db:migrate` (migration `20261119152807_pattern_edits`), then restart `pnpm dev`.
- Next: trims/lace on selected areas (choose a trim, attach along a mark).

### 2026-11-17 — Colours still reverted: stale API process, version-skew guard — DONE

- Report: colour applies, then disappears after 3–4 s with "would not change anything".
- Cause (reproduced): the owner's API process dates from 2026-11-16 14:28 UTC (no restart in its logs since), i.e. from before colours existed; its pattern-spec schema dropped `surface`. An old process holding port 4000 survives restarts of `pnpm dev`.
- Built (ADR-081): loose `patternSpecSchema` (unknown fields kept); `modelFingerprint()` + `/v1/health` `model`/`startedAt`; editor banner when the API's schema differs; clearer refusal message; dev runner warns when port 4000 is taken.
- Tests: garment-model `fingerprint.test.ts`; health integration checks the fingerprint; e2e `design-wizard.spec.ts` checks no warning and colours survive the save; verified the banner + message against a deliberately stale API. Integration 144 passed; verify green; e2e all passed.
- **Owner actions:** stop every `pnpm dev`; on Windows `netstat -ano | findstr :4000` and `taskkill /PID <pid> /T /F` for anything left; `pnpm build`; `pnpm db:migrate`; `pnpm dev`.

### 2026-11-17 — Flow check: colour bug, dress forms + saved sizes, fabric starts, UI detailing — DONE

- Request: fix colours being undone ("would not change anything"); check the whole flow (starts → editor → tech pack) and fix mismatches; custom sizes and dress forms saved for reuse; tech pack and looks must use part colours and attached fabrics; no horizontal scroll from side panels; remove Checks from the right panel; other detailing.
- Root cause of the colour bug: the API process predated the package rebuild and kept the old pattern-spec schema in memory. Fixed for good with `apps/api/scripts/dev.mjs` (restarts the API when `packages/*/dist` changes).
- Built (ADR-080): dress forms (`size_charts.kind/notes`, migration `20261116180315_dress_forms`; Settings → Sizes & dress forms; pick _Dress form · name_ in Sizes); Sizes → **Save as…** (dress form / chart / size in a chart, use now); fabric starts make the design of the fabric (`withFabricSurface`); right panel without Changes/Checks; side panels no longer scroll sideways; editor crash on the Sketch tab for designs without sources fixed; blank design → editor wizard works; look job logs its references.
- Checked end to end: sketch / photo / fabric / blocks / library / wizard / blank starts → editor → colours → look on a model → tech pack (coloured flats, contrast fabric in the BOM, fabric pictures as references).
- Tests: integration 144 passed (dress forms, fabric start surface); e2e: sizes (dress forms), design-wizard (blank design), ai-starts (fabric surface), ai-studio updated; verify green; e2e all passed (two halves).
- **Owner actions:** run `pnpm db:migrate` (new migration), then restart `pnpm dev` once (from then on the API restarts itself after package rebuilds).
- **Next step:** Looks line sketch = exact flat without AI; dimension callouts on the tech pack flats; generators call `similar` before the AI.

### 2026-11-16 — Colours, prints and fabrics per part + design wizard — DONE

- Request: beyond styles, give parts (sleeves, collar…) colours, prints (colour patterns on the cloth) and an attached fabric, used by the tech pack and the "on a model" images; a wizard to build a garment from scratch (who → top/bottom… → components → colours) from the blank start and inside the editor.
- Built (ADR-079): `patternSpec.surface` (garment-model `schema/surface.ts`; optional, older hashes unchanged); pattern-model `blocks/surface.ts` (`withSurface`, `describeSurface`, `PALETTE`, `colorName`) and `flat/paint.ts` (`flatPainter`, real-scale print tiles) + `flatSvg({ paint })`; colour/print library facets; fabric pictures pinned in `extractRefs`; design-ai `techpack-surface.ts` (`patternFlatViews`, `surfaceLines`), colours in `patternDescription`, BOM (contrast parts), `imagePrompt` fabric refs, `lookPrompt` colours; worker: coloured flats as tech pack drawings + AI reference, `loadFabrics`, model looks with coloured flat + fabrics; web: `SurfaceEditor` (Library tab: whole garment + per-part _Colour & print_), painted flat panel, `DesignWizard` (New design → Design wizard; editor header Wizard button).
- Tests: pattern-model `paint.test.ts` (7), design-ai `techpack-surface.test.ts` (4), api `change-summary.test.ts` (fabric pin); integration 143 passed; e2e `design-wizard.spec.ts` (new); verify green; e2e all passed (two halves).
- **Owner actions:** none (no migration); restart `pnpm dev` (packages rebuilt).
- **Next step:** Looks line sketch = exact flat without AI; dimension callouts on the tech pack flats; generators call `similar` before the AI.

### 2026-11-16 — Pattern library: private / shared, auto-saved AI patterns, search, reuse — DONE

- Request: let the team save parts and garments privately or for the organization; save every AI-generated pattern by default; organize them so they can be searched and reused (later: generators reuse similar designs instead of calling the AI).
- Built (ADR-078): module `pattern-library` + table `pattern_library_items` (migration `20261116144439_pattern_library`); contracts `studio/library.ts`; pattern-model `library-items.ts` (`libraryFacets`, `facetSimilarity`, `libraryPayload`, `libraryPreview`, `applyLibraryItem`); auto-save in `createPatternDesign`; `block-designs` takes `libraryItemId`; web: Library tab saved garments/parts + Save dialogs, Library page → Saved patterns, New design → From the library.
- Tests: pattern-model `library-items.test.ts` (5); integration `pattern-library.int.test.ts`, ai-studio (auto-save), tenant isolation; full integration 143 passed; e2e `pattern-library.spec.ts`, `library.spec.ts` updated; verify green; e2e all passed (two halves; `flats.spec.ts` once flaky, passed on rerun).
- **Owner actions:** run `pnpm db:migrate` (new migration), then restart `pnpm dev`.
- **Next step:** generators call `similar` before the AI and offer the saved pattern (reuse); flats session 4 (Looks line sketch, tech pack flats page).

### 2026-11-16 — Part library everywhere, part dependencies, flat ↔ editor — DONE

- Request: library in the editor's left panel and an updated Library page; parts depend on each other (a collar changes the front); clicking the flat highlights/selects the part in the editor and back.
- Built (ADR-077): `libraryParts`/`partEffects` (pattern-model); Pieces · Library tabs in the pattern editor; flat highlight + click-to-select-and-open-styles; Library page = garment parts catalogue (old artifacts UI removed, owner decision; `features/library/library-page.tsx` deleted).
- Tests: part-library unit tests (5); e2e `library.spec.ts` rewritten, `flats.spec.ts` extended (flat click, Library tab, add a collar); verify green; e2e all passed (two halves).
- **Owner actions:** none (no migration). Restart `pnpm dev`. `apps/web/src/features/library/library-page.tsx` was deleted.
- **Next step:** flats session 4 (Looks line sketch = exact flat, tech pack flats page); organisation part library (save an edited part and reuse it).

### 2026-11-16 — Pattern flats session 3: trousers, shorts, jumpsuits, dungarees — DONE

- Request: “next”.
- Built (ADR-076): `flat/legs.ts` (seat + straight legs, exact leg opening, piece→flat warp); fly, waistband button/eyelets/belt loops/elastic, back patch/welt/cargo pockets (+flap), front patch and bib pockets, dungaree bib and straps, wrap ties. Drafting: placement marks for front patch pockets (trousers, skirts) and the bib pocket.
- Tests: `flat.test.ts` (30) — the matrix now requires every visible piece drawn; verify green; e2e all passed (two halves: 25 + 19).
- **Owner actions:** none. Restart `pnpm dev`.
- **Next step:** flats session 4 — Looks line sketch = exact flat (no AI), tech pack flats page with dimensions, flat as the guide image for the model look.

### 2026-11-16 — Pattern flats session 2: collars, hoods, lapels, plackets — DONE

- Request: “next”.
- Built (ADR-075): `flat/details.ts` (shirt / roll / flat / notched collars, stands, hood, topstitch inset); lapels mirrored back along the roll line; button and sleeve plackets; kangaroo pocket; buttons always on top. Tops, dresses, jackets and hoodies of the matrix now draw every visible piece.
- Tests: `flat.test.ts` (28); verify green; e2e flats, garment-editor, ai-studio passed (web unchanged).
- **Owner actions:** none. Restart `pnpm dev`.
- **Next step:** flats session 3 — trousers, shorts, jumpsuits, dungarees (legs, waistband, fly, belt loops, front/back/cargo/welt pockets, bib, straps, ties); then session 4 (Looks line sketch = flat, tech pack flats page).

### 2026-11-16 — Pattern flats: engine + live garment flat in the editor — DONE

- Request: “next” — the live line sketch from the patterns (flats plan, `11-pattern-flats.md`).
- Built (ADR-074): `pattern-model/src/flat/` (recipes, piece preparation, seam-to-seam placement, ease, bands, sleeves, pockets, markings, unfold/mirror, `flatSvg`); editor _Garment flat_ panel (live, front/back, per garment, SVG download, not-drawn list; the sketch reference now sits in the same panel). Matrix moved to `blocks/matrix.fixture.ts`.
- Tests: `flat.test.ts` (24: matrix, accuracy, edit propagation, ease, overlap, SVG); e2e `flats.spec.ts`; verify green; e2e all passed (two halves: 25 + 19).
- **Owner actions:** none (no migration). Restart `pnpm dev`.
- **Next step:** flats session 2 rest (collars, stands, hoods, plackets, lapels, kangaroo pockets, topstitching), then session 3 (trousers, shorts, jumpsuits, dungarees), then Looks line sketch / tech pack flats (session 4).

### 2026-11-16 — Garment-aware editor (roadmap phase 6) — DONE

- Request: blank-canvas start, right-click menu, print on A4, part library with hover/click styles (no AI), one tab per garment of a set; later: prompt edits on a selection and a live line sketch.
- Built (ADR-073): part library (`pattern-model/src/blocks/part-library.ts`, canvas card), garment tabs, right-click menu, A4 print dialog (`printPlan`, assembly map), start from garment blocks (`POST …/block-designs`, `studio/block-start.tsx`).
- Tests: `part-library.test.ts` (3), `cad.test.ts` print; integration ai-studio (block designs) + tenant isolation; e2e `garment-editor.spec.ts`; two set specs now open _All garments_; verify green; e2e all passed (two halves).
- **Owner actions:** none (no migration). Restart `pnpm dev`; regenerate the API client if you use one (`docs/api/openapi.json` changed).
- **Next step:** live line sketch from the patterns ("Start pattern flats"), organisation part library, prompt edits on a selection (AI), graded exports.

### 2026-11-16 — Sizes: grading and the all-sizes view (editor roadmap phase 5) — DONE

- Request: “next” — roadmap phase 5 (the last phase).
- Built (ADR-072): `pattern-model/src/cad/grading.ts` (grade field from drafted pieces, `gradePiece`, `nestedOutlines`); `draftToState` grades kept edited/cut pieces on size or measurement changes (`gradeFrom`, passed by `useRedraft`); View & output → All sizes with size chips and legend; edited-pieces banner explains grading.
- Tests: pattern-model `grading.test.ts` (4); e2e `grading.spec.ts`; verify green; e2e all passed (two halves: 24 + 18 incl. setup).
- **Owner actions:** none (no migration). Restart `pnpm dev`.
- **Next step:** all editor roadmap phases are shipped. Candidates: graded DXF / print, "Start pattern flats", more garment families.

### 2026-11-16 — Markings tools (editor roadmap phase 4) — DONE

- Request: “next” — roadmap phase 4.
- Built (ADR-071): mark kinds `drill`/`text`/`stitch` (garment-model) drawn in the editor, tech pack, print, DXF; `pattern-model/src/cad/markings.ts` (button layout on the centre line, drill suggestions, placement, label spot, notes, topstitch/gather); Markings category (`web/features/patterns/cad/mark-tools.tsx`); button size in the tech pack BOM.
- Tests: pattern-model `markings.test.ts` (3); e2e `markings.spec.ts`; verify green; e2e all passed (run in two halves: 24 + 17 incl. setup).
- **Owner actions:** none (no migration). Restart `pnpm dev`.
- **Next step:** roadmap phase 5 — sizes (grading hand-edited pieces, all sizes drawn on top of each other). Or "Start pattern flats".

### 2026-11-16 — Garment construction tools (editor roadmap phase 3) — DONE

- Request: “next” — roadmap phase 3.
- Built (ADR-070): `pattern-model/src/cad/construct.ts` (move/split/resize/gather/remove/add darts, slash-and-spread fullness, pleats and tucks, facing, extension, ease, unfold, cut on the fold); Construction category (`web/features/patterns/cad/construct-tools.tsx`, cards with previews + one number), rail Unfold / Cut on the fold; seam note cleared on tool change; edge labels carry `data-seam-x/y` (tests).
- Tests: pattern-model `construct.test.ts` (6); e2e `construction.spec.ts`; verify green; e2e 39 passed (full run ≈ 7.6 min — close to the 10-minute tool limit: run in two halves next time).
- **Owner actions:** none (no migration). Restart `pnpm dev`.
- **Next step:** roadmap phase 4 — markings (buttons and buttonholes with spacing, drill holes, pocket/label placement, text notes, gather/stitch marks).

### 2026-11-16 — Linked editing (editor roadmap phase 2) — DONE

- Request: “next” — roadmap phase 2.
- Built (ADR-069): `pattern-model/src/cad/seams.ts` (seam pairs, linked pieces, walking, notches, match length, square corners, blend); `PatternPiece.partOf` for cut parts (seam checks count them); Linked switch in the canvas bar; seam nudge after edits; Match seams category — walk (Q), square corners (T), blend (I) (`web/features/patterns/cad/match-tools.tsx`). Suggestion cards: Enter applies the suggested option (hover previews only).
- Tests: pattern-model `seams.test.ts` (7); e2e `linked-editing.spec.ts`; verify green; e2e 38 passed.
- **Owner actions:** none (no migration). Restart `pnpm dev`.
- **Next step:** roadmap phase 3 — garment construction (darts, pleats, fullness, facings, extensions, unfold, ease).

### 2026-11-16 — Smart drawing tools (editor roadmap phase 1) — DONE

- Request: start the editor tools; made for normal users — the editor should understand what the user is drawing and suggest it.
- Built (ADR-068): Draw & cut category — pencil (B), pen (Y), cut (K), join (J); `pattern-model/src/cad/draw.ts` (stroke cleanup, shape recognition, `readDrawing` intents) and `ops.ts` (split, join, reshape, parallel line, facing, piece from shape, marking); suggestion card with previews (`web/features/patterns/cad/draw-tools.tsx`); `useChangePieces` (one undo group); `PatternPiece.replaces` + redraft keeps hand-made pieces.
- Tests: pattern-model `draw.test.ts` (21), e2e `draw-tools.spec.ts`; verify green, e2e 37 passed.
- Roadmap: phase 1 ticked in `docs/plan/10-editor-tools-roadmap.md` (trim/extend partly).
- **Owner actions:** none (no migration). Restart `pnpm dev` to pick up the rebuilt packages.
- **Next step:** owner tries the drawing tools; then phase 2 — linked editing (Linked switch, seam pairs, walk seams).

### 2026-11-10 — Size standards + premium tech pack (owner request) — DONE

- Request: UK/US/EU/International and custom sizes; choose standard and sizes when generating the tech pack; remove clutter and make the PDF premium.
- Built (ADR-067): standards and conversion/grading in `pattern-model/src/blocks/sizes.ts`; `patternSpec.sizeSystem` + `customChart`; organization size charts (table `size_charts`, module `size-charts`, Settings → Size charts); Sizes tab "Size standard" picker; tech pack dialog sizing (standard, base size, size chips) → `sizeChartSection` (graded POMs + body); premium `techpack-html.ts` (cover, numbered sections, header/footer, grouped open items, no ids/AI record/component dumps); more POMs.
- Tests: pattern-model sizes (5), design-ai graded chart + HTML, integration size charts (CRUD, validation, permissions, tenants) + tech pack sizing validation, e2e `sizes.spec.ts`; full suites green (verify, integration 154, e2e 36).
- **Owner actions:** **`pnpm db:migrate`** (migration `20261110100000_size_charts`), restart `pnpm dev`.
- **Next step:** owner reviews the new tech pack; then "Start pattern flats" (flats will fill the cover/views with exact drawings).

### 2026-11-10 — Start from a garment photo or a fabric (owner request) — DONE

- Request: complete the three starting points. Photo/design (worn or not) → line sketch → sketch flow. Fabric → wearer (or AI decides) → garment suggestions → design (reference) + line sketch → sketch flow.
- Built (ADR-066): analysis modes `photo` and `fabric` (no migration); worker steps with tasks `image_line_sketch`, `image_fabric_design`, `fabric_suggest` (`design-ai/src/starts.ts`); `POST /analyses/:id/fabric-choice`; start page modes, fabric suggestions page, review shows the generated sketch/design; design sources include them. `readSketch` takes image labels. Also: start phrase "Start pattern flats" for ADR-065.
- Tests: design-ai starts (prompts, suggestions for a chosen/AI-decided wearer), integration (modes, limits, choose step: 409 before suggestions / while running, 400 bad index, 403 viewer, 404 other tenant), e2e `ai-starts.spec.ts` (photo → sketch → editor; fabric → suggestions → set → editor). `pnpm verify` green.
- **Owner actions:** restart `pnpm dev` (no migration). Try both starts with a real provider (Gemini/OpenAI image model needed for the photo → sketch and fabric design steps).
- **Next step:** owner tries the new starts; then "Start pattern flats" (ADR-065 session 1).

### 2026-11-09 — Plan: garment flats from the patterns (owner request) — PLANNED

- Request: AI drawings (looks, line sketch, tech pack) are not accurate to the patterns; can we build the garment from the patterns without AI, live? Answer: yes — Option 1 (deterministic flats) now, Option 2 (3D cloth simulation) deferred.
- Written: ADR-065 and `docs/plan/11-pattern-flats.md` (outputs, where they appear, the assembly algorithm, accuracy rules and tests, limits, 5-session build order, defaults). No code.
- **Next step:** session 1 of the flats plan — engine core in `packages/pattern-model/src/flat/` (piece preparation, recipe registry + edge-align solver, tops without sleeves, dresses, skirts, markings, SVG, matrix tests).

### 2026-11-09 — Tool roadmap + look preview (owner request) — DONE

- Request: record the agreed tool list/order for future tool work; build a "see the final look" button that draws the garment from the on-screen patterns (front, back, left, right) and keeps each look with its patterns so earlier variations can be reopened.
- Built: ADR-063 roadmap in `docs/plan/10-editor-tools-roadmap.md` (linked from CLAUDE.md + plan README). ADR-064: `design_looks` + module `looks` (POST/GET looks, GET look), job `look.generate` (`apps/worker/src/jobs/look.ts`, prompt in `design-ai/src/look.ts`), task `image_look_view`; editor Preview look button (commits first) and Looks tab (views, viewer, current/restored, compare, use these patterns). **Fix:** pattern spec/pieces now count in `semanticView` and `diffDesignStates` (pattern-only edits could not be committed before; tech pack commit-first was affected too).
- Tests: design-ai look prompt, garment-model semantic hash + diff with patterns, integration (looks API, permissions, tenant isolation, asset reference), e2e "look preview" (commit, 4 views, viewer, second look, restore). `pnpm verify`, integration (152) and e2e (33) green.
- **Owner actions:** `pnpm install`, **`pnpm db:migrate`** (migration `20261109100000_design_looks`), restart `pnpm dev`. Use a real image provider to judge the drawings (the demo provider draws placeholders).
- Follow-up (same day): the user chooses the views (Front / Back / Left side / Right side chips, "All four", live "N AI images" count; front only by default). API `views` 1–4 → preflight counts that many; worker draws only those, first drawn = reference. No new migration.
- Follow-up 2 (same day): two kinds of look — **on a model** (real model from the audience, front/back/left/right) and **line sketch** (flat drawing of each garment on its own, no model/dummy, front/back; a set gives one drawing per garment). Dialog: kind first, then its views and the image count. `realistic` style removed (old rows read as model). No new migration.
- Follow-up 3 (same day): **patterns only** — the sketch/reference images are no longer sent; the prompt is built from the patterns (pieces with seam lengths, edited flags, settings, finished measurements, sewing order). Line sketches: black lines only, no colour. Model looks: plain off-white fabric.
- **Next step:** owner tries looks with a real provider and tunes the prompt; then Phase 1 of the tool roadmap (pencil tools).

### 2026-11-09 — Pattern editor tools (owner request) — DONE

- Request: tools must behave exactly as named and switch cleanly; more tools; categories on top with a left tool rail; a space-optimised rearrangement; expand a whole structure (30 → 40 cm) not only points; restore history and the other right-panel features.
- Built (ADR-062): 15 tools in 7 categories (`cad/tools.ts`), rewritten canvas with per-tool pointer behaviour and a reset on every tool switch; scale (handles/typed), spread at chosen lines, size by measurement with redraft (`blocks/levers.ts`), rotate/flip, seam length + SA, notches, grain; pack on fabric width / tidy (`packCanvas`, one undo step); right panel tabs Pattern · History · Changes · Validation · Sketch.
- Tests: pattern-model levers (fit by measurement, anchored scale + 2-line spread, packing without overlap); e2e "pattern editor tools" (categories, keys, scale + undo, spread, switch cancels, fit, seam SA, notch, rotate, pack, panels). `pnpm verify` green; ai-studio e2e 4/4.
- **Owner actions:** restart `pnpm dev` (no migration).
- **Next step:** owner tries the tools; tune packing (nesting/rotation 180°) and lever suggestions from feedback.

### 2026-11-08 — "How it works" guide for the owner — DONE

- Request: a docs folder explaining how the product works today — the journey, each component, the services they use and how each works — so the owner can propose strategy against the existing model.
- Built: `docs/how-it-works/` (README + 8 pages: journey, sketch reading, pattern engine, pattern editor, tech pack, platform services, data structures, limits and levers), linked from CLAUDE.md. No code changes.

### 2026-11-08 — Component 1: accurate patterns from the sketch (owner request) — DONE

- Request: the sketch reading was inaccurate (sample 01 in `samples/sketches/`: a boy's shirt + shorts became a shirt dress without belt loops, zip or waistband). Owner's strategy: decide man/woman, adult/child, upper/lower/both, then a garment-specific checklist. Owner chose: two passes; extend the engine so every checklist item drafts pieces; cover the 4 families + jumpsuits/co-ords, jackets/outerwear, kids-specific.
- Built (ADR-061): two-pass reading (`sketch_classify` → `sketch_details`) with garment taxonomy, aliases, per-family checklists and cues, per-garment `unsure`, age → kids' size; co-ord sets (`patternSpec.garments`, `set_garment` components, prefixed keys/templates, per-garment checks/sewing order/tech pack); new families jumpsuit/romper, jacket (shirt-jacket, blazer, hoodie, bomber, sweatshirt), dungarees; bottoms details (waistband types, belt loops, slant/scoop pockets with side front + bag, back patch/welt, cargo, pleats, turn-ups); shirt details (separate/hidden placket, sleeve plackets, back pleat, camp collar, chest pockets, hem shape); dress/skirt extras (frock yoke, tiered, pleated, ruffles, wrap + ties, peplum); review shows the classification and one options section per garment; editor Style tab per garment (add/remove set garments), piece list grouped by garment; new start hints (set, shorts, jumpsuit, dungarees, jacket, hoodie).
- Tests: pattern-model 56 (18-garment matrix: valid, all pieces present, no seam-check errors; set structure), design-ai 13 (sample-01 set reading → all pieces, tolerant parsing, aliases/ages), e2e: set flow (classification, per-garment options, unsure, editor grouping, remove belt loops).
- **Owner actions:** restart `pnpm dev` (no migration). Try sample 01 again with a real provider; add more samples to `samples/sketches/` with notes for tuning.
- **Next step:** owner check with real sketches; tune checklists/cues from failures.

### 2026-11-08 — All three components aligned: sketch → patterns → tech pack (owner request) — DONE

- Request: fix the whole model (sketch start only) so the AI's patterns, the upgraded CAD editor and the tech pack line up, with dimensions visible properly in the editor, and a finished working flow.
- Built (ADR-060): sketch prompt cues + `unsureOptions` ("check" badges); per-seam `allowances` with hem allowance and zero on folds; shared `cutOutline` everywhere (canvas, sheets, DXF, print, tech pack); initial canvas layout by part; new piece drawing (cut line, PLACE ON FOLD, grain arrows, notch ticks, seam labels along each seam, dimension toggle); review page uses the read-only CAD view; SA per seam in the seam table; step indicator and "Create tech pack" that commits the working copy first; tech pack cutting layout per fabric with yardage, sewing order from the parts, allowance notes. Removed the old `patterns/pattern-canvas.tsx` (replaced by `cad/pattern-preview.tsx`).
- Tests: pattern-model 37 (+allowances/fold, cuff-joined sleeve hem, layout without overlap, marker inside the fabric and non-overlapping, sewing order); design-ai (+unsure options, marker/BOM/sewing order/allowance notes in the tech pack); e2e AI studio (+check badge, cut line/fold/seam labels on review, steps, per-seam SA, commit-and-generate, cutting layout in the tech pack). verify 65/65, integration api 139 + worker 13, e2e 30/30.
- **Owner actions:** restart `pnpm dev` (no migration). On the device, delete `apps/web/src/features/patterns/pattern-canvas.tsx` if it is still there.
- **Next step:** owner review of the full flow; then other starting points (photo, existing pattern).

### 2026-11-08 — Pattern CAD editor (owner request) — DONE

- Request: the pattern editor should work like CAD (AutoCAD/Photoshop-style sizing) — accurate, editable pieces; lengthening, widening and reshaping. Owner chose all tool groups (rulers/grid/snap/1:1, exact point & curve editing, lengthen/widen, measure/move/rotate/mirror) and true-size output.
- Built (ADR-059): piece `path` (Bézier) + `canvas`; Schneider fitting of drafted outlines; path ops (move/insert/delete nodes, handles, corner/smooth, curve/straight, slash-and-spread lengthen/widen, exact seam length, rotate/mirror/scale); DXF R12 + tiled 1:1 print; CAD canvas (rulers, grid, zoom, calibrated 1:1, snapping, select/point/measure/lengthen/widen/pan tools, box select, nudge, live spread preview); inspector (exact width/height, point X/Y, transforms, seam lengths, numeric lengthen/widen); shortcut crash fix (`keyOf` with missing `event.code`).
- Tests: pattern-model 31 (+fitting keeps seam lengths, lengthen/widen/shorten, exact seam length, node ops, rotate/mirror, DXF, tiled print); e2e AI studio extended (rulers, 1:1, lengthen 5 cm, exact seam length, point X, resize + rotate, DXF download).
- **Owner actions:** none beyond restarting `pnpm dev` (no migration). For true size: toolbar → Calibrate once per screen.
- **Next step:** owner feedback on the editor; then Components 1 and 3 changes.

### 2026-11-04 — Pattern-first studio: sketch → patterns → pattern editor → tech pack (owner request) — DONE

- Request: new approach after the owner reverted the measured-reconstruction work. Three components: (1) model reads a sketch (the user chooses how to start; sketch only for now) and we get the flat patterns, (2) editor with only the patterns (editable, dimensioned) and the sketch as a side reference, (3) model turns the patterns into the dress / tech pack. Owner chose: AI reads + system drafts; size chart + editable measurements; dresses, tops/shirts, skirts, trousers/shorts; edits by measurements, piece resize, points/curves and style options.
- Built (ADR-058): `patternSpec` + piece `edges`/`markings` (garment-model); pattern engine `pattern-model/src/blocks` (size charts, bodice/top, sleeve, collars/facings, skirts, trousers, waistband, pockets, seam checks, draft → state, resize, key-point moves); op `set_pattern_draft`; `sketch_reading` task + `readSketch`/`specFromReading` + fake; analysis `mode`/`size` columns; API sketch mode + pattern design creation; worker sketch job; start page with start modes; sketch review with live preview; pattern editor workspace; tech pack pattern specification, BOM estimate, dimensioned piece pages with markings and seam lengths.
- Tests: pattern-model 25 (16 garments sew together, measurements drive sizes, redraft keeps ids/hand edits, cap misfit detected, key-point moves), design-operations 25, design-ai 11 (sketch → pattern → tech pack), API integration (sketch analysis → pattern design), e2e AI studio rewritten (sketch → review → editor sizes/style/resize → commit → tech pack + PDF).
- **Owner actions:** `pnpm install`, **`pnpm db:migrate`** (migration `…_analysis_sketch_mode`), restart `pnpm dev`. Start from _New design with AI → From a sketch_.
- **Next step:** owner feedback on the drafted patterns; then photo / pattern-piece starts.

### 2026-11-02 — AI studio v2: editable reconstruction, model registry, tech pack PDF (owner request) — DONE

- Request: reconstruct the garment as editable vector artifacts (not crops), editable flat patterns kept in sync, original vs reconstruction comparison, dynamic model discovery/selection with capability-safe fallback, the Gemini 2.5 errors, and a working tech pack PDF. Owner chose: keys in Settings per organization, vector artifacts canvas, simple model-image presets.
- Root causes found in the owner's logs: Gemini 404 `models/gemini-3.1-flash is not found for API version v1beta` and 400 `unexpected model name format` (configured ids not available for the key) → fixed by discovery + routing (only listed, capable models are called); PDF `Executable doesn't exist … chrome-headless-shell` (no Playwright browser on Windows) → installed Chrome/Edge auto-detection, re-print endpoint and browser fallback.
- Built: component `shapes` + `set_component_shapes`; reconstruction from traced outlines / technical-flat panels / boxes, mirrored backs, image placement; editor views Original · Reconstruction · Technical flat · Patterns with shape editing, overlay/side-by-side, export/import, Shape properties; pattern editing; shape → measurement → pattern sync; `packages/ai` models/catalog/router; `packages/secrets`; Settings → AI models; usage rows with operation/subject/attempt/error; tech pack v2 (references, final geometry, piece pages, presets, page numbers, pdfStatus, re-print). ADR-057, docs updated.
- Tests: ai 17, design-ai 9, design-operations 24, secrets 1; integration 138 (+ai-settings), e2e ai-studio (reconstruction edit → pattern sync → commit R002 → tech pack + PDF download).
- **Owner actions (Windows):**
  1. `pnpm install` (new package `@ai-designer/secrets`).
  2. **`pnpm db:migrate`** — migrations `…_ai_models` (provider keys, AI settings, usage columns) and `…_techpack_pdf_status`.
  3. To manage keys in the app: Settings → Members → give yourself the **Credential admin** role (two-step verification required), then Settings → **AI models** → paste the Gemini/OpenAI key → _Save & discover_. `.env` keys keep working as the server fallback; you can remove `GEMINI_TEXT_MODEL`/`GEMINI_IMAGE_MODEL` overrides that are not listed for your key.
  4. PDFs: nothing to do if Chrome or Edge is installed; otherwise `pnpm e2e:install` or set `PDF_CHROMIUM_PATH`. Old tech packs: open one and click **Print the PDF again**.
  5. Restart `pnpm dev`. Designs created earlier without shapes: open the Reconstruction view → **Create editable shapes**.
- **Next step:** I21 — generation job management & progress (SSE).

### 2026-11-02 — AI studio demo track (owner request) — DONE

- Request: present the complete flow — Component 1 (AI design analyzer + component library reuse), editor integration (garment + pattern views), Component 3 (tech pack generator). Owner chose Gemini + OpenAI, shirts/T-shirts + generic families, in-app page + PDF.
- Built: `packages/ai` (provider interface; Gemini, OpenAI, fake), `packages/design-ai` (decomposition, attribute/geometry library matching, detail pass only for new parts, design-state builder, tech pack document + printable HTML), `packages/pattern-model` (provisional parametric pattern pieces, SVG sheets); garment-model pattern pieces/sources, five more garment templates; op `replace_pattern_pieces`; API modules `ai`, `analysis`, `techpacks`; worker jobs `design.analysis`, `techpack.generate` (crops, AI images, PDF via Chromium); web: New design with AI, review page, editor Garment/Patterns/Reference views + Visual & pattern section + Tech pack button, tech pack page. Docs: ADR-056, `docs/architecture/ai-studio.md`.
- Tests: unit (ai 6, design-ai 6, pattern-model 5, garment-model 140, design-operations 23), integration `ai-studio` + tenant isolation fixtures, e2e `ai-studio.spec.ts` (full flow through the worker incl. library reuse).
- **Owner actions (Windows):**
  1. `pnpm install` (new workspace packages; `sharp`, `playwright-core` in the worker).
  2. **`pnpm db:migrate`** — migration `…_demo_ai_studio` (tables `design_analyses`, `tech_packs`, `ai_usage_records`; artifact categories).
  3. Add to `.env` (see `.env.example`): `AI_PROVIDER=gemini` (or `openai`, or `fake` for an offline demo), `GEMINI_API_KEY=…` and/or `OPENAI_API_KEY=…`; optional model overrides `GEMINI_TEXT_MODEL`, `GEMINI_IMAGE_MODEL`, `OPENAI_TEXT_MODEL`, `OPENAI_IMAGE_MODEL`; `AI_DAILY_REQUEST_LIMIT=300`.
  4. For PDFs: `pnpm e2e:install` once (Chromium), or set `PDF_CHROMIUM_PATH` to a Chrome/Chromium executable.
  5. `pnpm dev` → project → Designs → **New design with AI** → upload sketch/photo/pattern/fabric → Analyze → review → Create design → editor (Patterns view, Visual & pattern) → **Tech pack** → Download PDF.
- **Next step:** I21 — generation job management & progress (SSE) (polling in the AI studio can move to SSE then).

### 2026-10-27 — I20 Design validation engine & findings UI (session 1) — DONE, **M3 reached**

- Plan: engine + rules + `design-structure@1.0.0` in garment-model → `validation` module (tables, runs, staleness, reuse, pruning, event) → commit summary from the engine → editor panel, inline findings, tree icons, canvas badges, auto re-run → tests → docs.
- Built: design-structure validation (required parts, cuff needs a sleeve, pairs, collar vs hood, conflicting values, dimension ranges, defining options, trims on knits, approximate placements, unconfirmed critical values); Validation tab with counts/filters/Show/Re-run and "not production readiness" label; stale marking; revision validation summaries record the constraint set.
- Tests: garment-model 140, design-operations 22, garment-render 22, web unit 84, api unit 101, integration api 132 + worker 13, e2e 29.
- **Owner actions (Windows):**
  1. `pnpm install` (no new packages).
  2. **`pnpm db:migrate`** — new migration `…_i20_validation` (tables `constraint_sets`, `validation_runs`, `validation_findings`).
  3. `pnpm dev` → open a design, open the **Validation** tab at the bottom; set a sleeve to "Sleeveless" to see a blocking finding, click **Show**, remove the cuff to clear it.
  4. Tag the milestone after pushing: `git tag m3-editor-alpha && git push origin m3-editor-alpha`.
- **Next step:** I21 — generation job management & progress (SSE).

### 2026-10-27 — I19 Revision history, commit & comparison UI (session 1) — DONE

- Plan: classify diffs in garment-model → compare API entries → store inspect state → history tab, commit dialog, restore dialog → revision viewer and compare (side by side / overlay, shared camera, highlights, grouped diff list) → tests → docs.
- Built: Commit… in the header and History tab (change list since the latest revision, description, validation snapshot, idempotent); History with working copy card, lineage, markers, paging; read-only revision view with integrity badge; compare any revision with another or the working copy; restore with clear consequences and a "Restored from Rn" badge until the next commit.
- Tests: garment-model 131, design-operations 22, garment-render 22, web unit 81, api unit 101, integration api 128 + worker 13, e2e 28.
- **Owner actions (Windows):**
  1. `pnpm install` (no new packages).
  2. No migration.
  3. `pnpm dev` → open a design, change something, **Commit…** (header), open **History** in the right panel: View / Compare / Restore a revision.
- **Next step:** I20 — design validation engine & findings UI (→ M3).

### 2026-10-27 — I18 Artifact browser & structured attachment (session 1) — DONE

- Plan: operations (placement rotation/scale, patch, component values, fabric ref) → API (`artifact.use`, render-info pins, from-component) → renderer placements + component previews → editor Library tab, drag-and-drop, Artifacts section, Save as artifact → tests → docs.
- Built: revision-pinned attach/replace/detach with explicit "Update to Rn"; component artifacts propose their values (confirmed kept), fabrics set the fabric ref; placement controls (region, offset, scale, rotation, coordinate space); unavailable/deactivated/approximate chips; library panel with fit badges and "only what fits"; drag a card onto the drawing; "Save as artifact…" from the hierarchy; editor capability flags for artifacts.
- Tests: design-operations 22, garment-render 22, web unit 77, api unit 101, integration api 128 + worker 13, e2e 27.
- **Owner actions (Windows):**
  1. `pnpm install` (the API now depends on `@ai-designer/garment-render`).
  2. No migration.
  3. `pnpm dev` → open a design, select a sleeve, open **Library** in the left panel, attach "Scalloped lace border" (or drag it onto the drawing), adjust its placement in Properties → Artifacts; use a hierarchy row's ⋯ menu → "Save as artifact…".
- **Next step:** I19 — revision history, commit & comparison UI.

### 2026-10-27 — I17 Hierarchy, selection & contextual properties (session 1) — DONE

- Plan: property metadata + dependency rules in garment-model → hierarchy tree → schema-driven properties panel (controls, units, validation, status/provenance, review actions, rules, bulk edit) → store refusals → tests → docs.
- Built: `garment-model` `ui.advanced` + `evaluatePropertyRules`; editor hierarchy (ARIA tree, keyboard, show/hide, lock, rename, add/remove components); properties panel (design summary, type-specific grouped properties, unit preference mm/cm/in, enum/number/colour/boolean/text/composition controls, provenance popover with Confirm / Needs review / Not applicable / Clear, conflicts with Clear, multi-select bulk edit with scope confirmation, inline refusals); "Updating drawing…" indicator; dev debug panel removed.
- Tests: garment-model 127, web unit 72, api unit 101, integration api 123 + worker 13, e2e 26.
- **Owner actions (Windows):**
  1. `pnpm install` (no new packages, but the workspace changed).
  2. No migration.
  3. `pnpm dev` → open a design: pick parts in the hierarchy or the drawing, edit properties (lengths in cm by default — switch unit at the top of the panel), click a status badge to confirm a value, select both sleeves with Ctrl+click and use "Edit all 2".
- **Next step:** I18 — artifact browser & structured attachment.

### 2026-10-27 — I16 Parametric 2D garment renderer (session 1) — DONE

- Plan: ADR-024 accepted → `packages/garment-render` (frame, components, fills, trims, scene, SVG export) with golden/property/perf tests → render-info endpoint → canvas in the editor viewport → gallery → docs.
- Built: pure package `packages/garment-render` (woven shirt + knit T-shirt templates; body, panels, sleeves incl. raglan/drop/dolman/sleeveless, cuffs, collars, necklines, plackets, pockets, hems, yoke; stripe/check/texture fills; lace/trim along boundaries with approximate fallback; artwork placeholders; placeholders & warnings; memoized per component; deterministic `sceneToSvg`); `GET /v1/orgs/:orgId/artifacts/render-info`; editor canvas (`GarmentCanvas`: zoom/pan/fit/100 %, Front/Back/Split, layers, click-to-select by component id, hover/selection overlay, capability badge + "drawn with defaults" chip); dev gallery `/dev/garment-gallery`.
- Tests: garment-render 19, editor-core 28, web unit 66, api unit 101, integration api 123 + worker 13, e2e 25. OpenAPI regenerated.
- **Owner actions (Windows):**
  1. `pnpm install` (new package `@ai-designer/garment-render`).
  2. No migration.
  3. `pnpm dev` → open a design in the editor: the flat appears in the centre; click a sleeve, zoom with the wheel, hold Space to pan, switch Front/Back/Split; set a sleeve length in the Debug panel and watch the drawing change. Gallery: `http://localhost:3000/dev/garment-gallery`.
- **Next step:** I17 — hierarchy, selection & contextual properties panels.

### 2026-10-27 — I15 Editor shell, editor-core & autosave (session 1) — DONE

- Plan: ADR-015 default (Zustand) → `packages/editor-core` → editor-state endpoint → store + workspace → tests → docs.
- Built: pure package `packages/editor-core` (command stack with server operation ids, selection, viewport, tools, pending queue, save-state reducer); `GET /v1/orgs/:orgId/designs/:designId/editor-state` + `PolicyEnforcer.can()`; web editor at `/projects/{projectId}/designs/{designId}`: Zustand store (optimistic apply, 500 ms batches, idempotent retries with backoff, conflict dialog Reload / Re-apply / Cancel, server-side undo/redo, offline + unsaved-changes guards), header with working copy / latest / approved badges and save chip, undo/redo toolbar, shortcuts, hierarchy list, history & findings tabs, status bar, dev-only debug panel; "Open editor" links on the design page and designs tab.
- Tests: editor-core 27, web unit 60, api unit 101, integration api 122 + worker 13, e2e 23. OpenAPI regenerated.
- **Owner actions (Windows):**
  1. `pnpm install` (new package `@ai-designer/editor-core`, new web dependency `zustand` 5.0.15).
  2. No migration this time.
  3. `pnpm dev` → open a project → Designs → **Open editor**. Use the Debug panel (right side, dev builds only) to set a property, watch the save chip go Saving… → Saved, try Ctrl+Z / Ctrl+Shift+Z, and open the same design in a second window to see the conflict dialog.
  4. Please confirm or override ADR-015 (Zustand) — applied as the documented default.
- **Next step:** I16 — parametric 2D garment renderer (SVG) in the viewport region.

### 2026-10-26 — I14 Design operation router (session 1) — DONE

- Built: pure package `packages/design-operations` (operation schemas, appliers, inverse, entity patches, strategy registry), table `design_operations` (migration `20261026161534_i14_design_operations`), contracts `packages/contracts/src/operations`, `OperationsModule` (submit / dry-run validate / history / detail, row-locked atomic apply, audit of rejections, server-side undo/redo, commit linking via `DesignCommitHooks`), `ArtifactsService.revisionInfos`, removal of `PUT …/working-copy`, design page quick-edit panel, `ops:demo` script.
- Operation types: set_property, reset_property, set_property_status, add_component, remove_component, set_component_visibility, set_component_lock, rename_component, attach_artifact, replace_artifact, detach_artifact, update_placement, add_relationship, remove_relationship, batch, revert_operation; AI-only (refused until I25): regenerate_region, interpret_reference; internal: restore_entities, replace_state.
- Tests: design-operations 18, api unit 101, integration api 121 + worker 13, e2e 21. OpenAPI regenerated.
- **Owner actions (Windows):**
  1. `pnpm install` (new package `@ai-designer/design-operations`).
  2. `pnpm db:migrate` (adds `design_operations`).
  3. `pnpm dev` → open a design: use **Quick edit** (rename, set a property, undo), then Save as revision. Optional: `pnpm --filter @ai-designer/api ops:demo -- <designId>`.
- **Next step:** I15 — editor shell.

### 2026-10-26 — I13 Artifact registry & built-in library (session 1) — DONE

- Built: `garment-model` artifacts (definition/properties schemas, derived capability + validation status, `checkCompatibility`, `validateArtifactRevision`), tables `artifacts` + `artifact_revisions` (migration `20261026153208_i13_artifacts`, CHECKs, immutability trigger), contracts `packages/contracts/src/artifacts`, `ArtifactsModule` (browse/search/filter, create, revise, rename, deactivate/reactivate, publish, duplicate, where-used, delete-if-unused, compatibility check, SVG preview), built-in library of 46 items synced at start, PDP scope hooks, `DesignReferencesService` (where-used + asset reference checks), web Library page with detail drawer and create/revise dialog.
- Tests: garment-model 123, api unit 99, integration api 112 + worker 13, e2e 21. OpenAPI regenerated.
- **Owner actions (Windows):**
  1. `pnpm db:migrate` (adds `artifacts`, `artifact_revisions`). No new dependencies.
  2. `pnpm dev` — the built-in library appears automatically on the first API start (log line "built-in artifact library synced"). Open **Library**.
- **Next step:** I14 — design operation router (deterministic structured edits through `WorkingCopyService`).

### 2026-10-26 — I12 Designs, working copies & immutable revisions (session 1) — DONE

- Built: tables `designs`, `working_copies`, `design_revisions` (migration `20261026145017_i12_designs` with CHECKs and the immutability trigger), contracts `packages/contracts/src/designs`, `DesignsModule` (create from template/blank with R001, list, get, working copy get/save, commit with lock + hash + refs + generated summary, history, revision by id with integrity check, compare, restore, duplicate, project dependents + duplication hook), PDP restriction inheritance + `PolicyEnforcer`, web Designs tab, new-design dialog and design page (draft JSON editor, history, compare, restore).
- Tests: api unit 95, integration api 104 + worker 13, e2e 20. OpenAPI regenerated.
- **Owner actions (Windows):**
  1. `pnpm install` (the API now depends on `@ai-designer/garment-model`).
  2. `pnpm db:migrate` (adds the three tables and the trigger).
  3. `pnpm dev` → open a project → **Designs** → New design → edit the draft → Save as revision → History → Compare / Restore.
- **Next step:** I13 — artifact registry & built-in library (pins artifact revisions that designs bind to).

### 2026-10-26 — I11 Canonical garment model package (session 1) — DONE

- Built: new pure package `packages/garment-model` (README inside): zod schemas (PropertyValue, DesignComponent, DesignRelationship, Placement, Constraint, ValidationFinding, GarmentDesignState), registries (20 component types, 27 property definitions, 13 relationship types, 2 categories) with `extendCatalog`, units (mm canonical), status rules + `promote`, structural validation, canonical JSON + `contentHash`/`semanticHash`, `diffDesignStates`, versioning/migration framework, `cloneWithNewIds`, templates `woven_shirt` and `knit_tshirt`.
- Tests: 114 in the package (property-based canonicalization, jsdom hash, migration guard, registry self-consistency, dependency boundary).
- **ADR-008 flagged:** default categories (woven shirt, knit T-shirt) applied without owner confirmation. Tell me if you want others (e.g. kurta, dress, trousers).
- **Owner actions (Windows):** `pnpm install` (new package `@ai-designer/garment-model`; new deps `@noble/hashes`, `fast-check`, `jsdom` — all ≥ 2 weeks old). No migration, no `.env` change.
- **Next step:** I12 — designs, working copies and immutable revisions (stores `GarmentDesignState`, uses `contentHash`/`diffDesignStates`).

### 2026-10-26 — I10 Projects & lifecycle core (session 1) — DONE

- Built: `projects` table (migration `20261026135858_i10_projects` + CHECKs), contracts (`packages/contracts/src/projects`: schemas, events, shared lifecycle table), `ProjectsModule` (CRUD with `expectedVersion`, list/search/filter/sort with keyset paging, hold/resume/complete/reopen/archive/restore/delete, dependents + completion registry, duplicate, visibility + grants), PDP restricted-visibility hook, web Projects dashboard (grid/list), create dialog, project overview (Details / Access tabs, lifecycle dialogs).
- Tests: contracts 38, api unit 86, web 37, integration api 89 + worker 13, e2e 19. OpenAPI regenerated.
- **Owner actions (Windows):**
  1. `pnpm db:migrate` (adds `projects`; no new dependencies, no `.env` changes).
  2. `pnpm dev`, open **Projects**: create one, edit, archive it, find it under Status → Archived, restore. Try Access → Restricted with a second member.
- **Next step:** I11 — canonical garment model package (confirm ADR-008 first: shirt + T-shirt).

### 2026-10-26 — I09 Asset & storage service (session 1) — DONE

- Built: `assets` table (migration `…_i09_assets`, CHECKs incl. `org/{org}/` key prefix), contracts (`packages/contracts/src/assets`), new `packages/media` (S3 storage port, sniffing, SVG sanitizer, Sharp WebP derivatives, scanner port, `processAsset`, `storeGeneratedAsset`), API module `modules/assets` (create upload, PUT bytes, get/list, signed URL, streaming content, soft delete with reference registry, resolver `asset`), worker job `asset.process`, web `features/assets` (dropzone with progress, thumbnail, `useUpload`) and the **Files** dev page.
- Tests: media 9, api unit 86, worker unit 8, integration api 79 (assets 8, security 28) + worker 13, e2e 18 (Playwright now also starts the worker).
- Limits: images 25 MB, SVG 2 MB, PDF 50 MB, 50 MP, signed URLs 300 s (`ASSET_*`).
- **Owner actions (Windows):**
  1. `pnpm install` (new package `@ai-designer/media`, `sharp`, `dompurify`, `jsdom`, AWS SDK).
  2. `pnpm db:migrate` (adds `assets`). Also commit the two device-made migrations `20261023054921` / `20261023184251` if not yet committed.
  3. If the buckets don't exist yet: `pnpm --filter @ai-designer/api storage:init`.
  4. `pnpm dev` — the **worker must run** for uploads to become ready. Try it on the new **Files** page.
  5. Optional `.env`: `ASSET_MAX_*`, `ASSET_SCANNER=none`, and `S3_PUBLIC_ENDPOINT` if the browser reaches the object store under another host than the API does.
- **Next step:** I10 — projects & lifecycle core (attach uploads to projects, move Files into project sources).

### 2026-10-23 — I08 MFA, step-up, sessions & security audit (session 1) — DONE, **M2 reached**

- Built: TOTP second factor (setup with QR/key, confirm → 10 recovery codes, disable with password + code, regenerate with step-up), two-phase login (`mfa_pending` sessions), step-up endpoint + PDP obligations, sensitive-permission MFA rule + org `requireMfa`, org session limits, versioned security policy API, sessions list/revoke, security notice emails, audit search API (`audit` module), minimal `SecretsService` (ADR-007); web sign-in code step, global step-up dialog, Settings → Your security / Security policy / Audit log, org MFA gate.
- Tests: api unit 86, integration api 71 (security 28) + worker 13, e2e 17. Tag `m2-secure-base`.
- **Owner actions (Windows):**
  1. `pnpm install` (web gets `qrcode`), `pnpm db:migrate`, `pnpm dev`.
  2. Optional in development, **required in production**: add `SECRETS_MASTER_KEY=` + `openssl rand -base64 32` to `.env` (encrypts authenticator secrets). Without it, development uses a key derived from `BETTER_AUTH_SECRET` — if you set it later, existing authenticator setups must be redone.
  3. Managing members/roles, the security policy and the audit log now need two-step verification: Settings → Your security → "Set up authenticator app".
- **Next step:** I09 — asset & storage service (first resource type with its own resolver + isolation coverage).

### 2026-10-23 — I07 Authorization engine & tenant isolation (session 1) — DONE

- Built: permission catalog (81 keys incl. planned ones) + 11 baseline roles with the §23 mapping (`packages/contracts`); `permissions`/`role_permissions`/`resource_grants`/`security_policies` (migration `…_i07_authorization`), catalog sync at API start / `pnpm db:seed`; global `AuthorizationGuard` + PDP (reason codes, fail closed), resource resolvers, Redis membership cache with immediate invalidation; role assignment with delegation, effective permissions, `/v1/me/permissions`; every I05/I06 route retrofitted; `packages/test-utils` + security suites; web role editor, permissions drawer, `can()` / `<Can>`.
- Tests: contracts 32, api unit 71, integration api 63 (security 20) + worker 13, e2e 16.
- **Owner actions (Windows):** `pnpm install` (new package `@ai-designer/test-utils`), `pnpm db:migrate`, then `pnpm dev` — the API fills the roles/permissions tables itself at start (or run `pnpm db:seed`). Existing owners keep full admin rights; to see billing/credential/approval features later, an owner gives themselves the matching role in Settings → Members → Edit roles.
- **Next step:** I08 — MFA, step-up (wire `STEP_UP_REQUIRED` obligations for sensitive permissions), session management and security audit → milestone M2 (tag `m2` after I08).

### 2026-10-23 — I06 Organizations, memberships & invitations (session 1) — DONE

- Built: `organizations`/`workspaces`/`roles`/`memberships`/`membership_roles`/`invitations` (migration `…_i06_organizations`: partial unique indexes for live membership, default workspace, pending invitation; status CHECKs; seeded placeholder roles); `organizations` module (create in one tx, list mine, rename, members suspend/reactivate/revoke with last-owner protection, invitations create/list/cancel/resend/preview/accept, ownership transfer), `@OrgAccess()` guard; worker sweeper expires invitations; web onboarding, org switcher, Settings → General / Members, invitation acceptance page.
- Tests: api unit 63, integration api 43 + worker 12, e2e 15.
- **Owner actions (Windows):** `pnpm install`, `pnpm db:migrate` (adds the organization tables and seeds the three roles), `pnpm dev`. Existing accounts will be sent to **/onboarding** to create their first organization. To try invitations: Settings → Members → Invite, then open the email in Mailpit (http://localhost:8025) in another browser/profile.
- **Next step:** I07 — authorization engine & permission catalog; replace `@OrgAccess(...roles)` role lists with permissions (see I06 completion record and ADR-041).

### 2026-10-22 — I05 Accounts & authentication (session 1) — DONE

- ADR-006 evaluated (npm metadata + source; web search disabled for the org): Better Auth 1.7.7, MIT, Prisma 7 supported → used as an in-process library behind our `/v1/auth/*` (details + accepted gaps: `docs/architecture/identity.md`).
- Built: `users`/`sessions`/`identity_credentials`/`verification_tokens` (migration `…_i05_identity`, status CHECK), argon2id, our single-use email-verification tokens, register/verify/resend/login/logout/forgot/reset/change, `/v1/me`, lockout, Redis rate limits, Origin CSRF, session middleware (absolute timeout, active-only), audit + outbox events, Mailpit emails; web sign-in/up/verify/forgot/reset pages, `proxy.ts` + RouteGuard, user menu.
- Tests: api unit 56, integration 33 (identity 13 + log secrecy), web 37, e2e 14.
- **Owner actions (Windows):**
  1. Add to your `.env` (the API refuses to start without it): `BETTER_AUTH_SECRET=` + a random value (`openssl rand -base64 32`, or any 32+ random characters). Optional keys are in `.env.example` (section "Authentication").
  2. `pnpm install`, `pnpm db:migrate` (adds the identity tables), `pnpm dev`. Mailpit must be running (`pnpm infra:up`) — open http://localhost:8025 to see the confirmation emails.
  3. Try it: http://localhost:3000 → redirected to sign-in → "Create an account" → confirm via the Mailpit email → sign in.
  4. Integration tests now also need the test Mailpit (`pnpm infra:test:up`; your compose file got the `mailpit-test` service).
- **Next step:** I06 — organizations, memberships & invitations (uses `currentUserId()`, the mailer and `RequestContext.organizationId`).

### 2026-10-22 — I04 Web app shell & design system (session 1) — DONE, **M1 reached**

- Tailwind 4 tokens (dark default, light/system), owned shadcn-style components, app shell (collapsible sidebar, top bar with org/user placeholders, Ctrl/⌘+K palette), placeholder pages, `(public)/sign-in` placeholder, `(editor)` full-viewport layout with six resizable/collapsible regions (`/editor/demo`, dev only).
- Typed API client (`ApiError`, friendly messages, toast with copyable reference), TanStack Query provider + key factory, shortcut registry (ignores inputs), `/system` status page (web → `/v1` proxy → API).
- Tests: web unit 27; Playwright 10 (`pnpm e2e`). `docs/architecture/frontend-guidelines.md` written.
- Owner's own edits kept: `.gitignore` comment; **`infra/compose/docker-compose.dev.yml` with PostgreSQL services commented out is left as the owner has it on the Windows machine** (cloud copy keeps the profile-based version; do not overwrite the owner's file when syncing).
- **Owner actions (Windows):** `pnpm install`, `pnpm e2e:install` (once, downloads Chromium), `pnpm dev`, open http://localhost:3000 (try Ctrl+K, the theme menu, /system, /editor/demo); `pnpm e2e` runs the browser tests (API + infra must be reachable).
- **Next step:** I05 — accounts & authentication with **Better Auth** (ADR-006, owner decision). First verify version/licence/Prisma 7 + NestJS integration.

### 2026-10-22 — I03 Platform primitives (session 1) — DONE

- Extra owner requests first: git-ignored `logs/` folder with rotating files for api/worker/web (+ browser errors via `POST /api/client-logs`), viewer `pnpm logs [api|worker|web] [-f] [--errors]` (ADR-036); `INFRA_LOCAL_POSTGRES=true` to use a locally installed PostgreSQL (ADR-037).
- `packages/db` (ADR-038): Prisma schema, migrations (`…_i03_platform_primitives`: id_sequences, audit_events + append-only trigger, outbox_events, processed_events, idempotency_keys, jobs, job_attempts), client, platform helpers, `@ai-designer/db/testing`.
- `packages/contracts`: error codes + envelope, display-id prefixes, event envelope/`defineEvent`, platform events, jobs, pagination cursors, health schemas.
- API `platform/`: RequestContext (ALS, log mixin), `AppError` + global filter, `@Endpoint` (zod validation + OpenAPI), `@Idempotent()`, IdSequence/Audit/Outbox/Job services, `assertVersion`, OpenAPI (`/v1/openapi.json`, `pnpm api:openapi` → `docs/api/openapi.json`). Dev reference module `modules/dev-examples`.
- Worker: outbox dispatcher → `events` queue → idempotent consumers; `jobs` queue → `runDurableJob`; maintenance sweeper.
- How-to for later sessions: `docs/architecture/platform-primitives.md`.
- **Owner actions (Windows):** `git pull` (or use the synced folder), `pnpm install`, then `pnpm db:migrate` (applies the I03 migration; with local PostgreSQL keep `INFRA_LOCAL_POSTGRES=true`), `pnpm dev`; try `curl -X POST http://localhost:4000/v1/_dev/echo-idempotent -H "content-type: application/json" -H "Idempotency-Key: k1" -d "{\"message\":\"hi\"}"` and open http://localhost:4000/v1/openapi.json. For `pnpm test:integration` with local PostgreSQL set `AID_IT_DATABASE_URL=postgresql://postgres:<password>@localhost:5432/ai_designer_test` in `.env` (Redis/object store test containers via `pnpm infra:test:up`).
- **Next step:** I04 — web app shell & design system (read `apps/web/AGENTS.md` / `node_modules/next/dist/docs` first: Next.js 16).

### 2026-10-22 — I02 Local infrastructure (session 1) — DONE

- Compose (`infra/compose/docker-compose.dev.yml`): postgres 17, redis 7.4, SeaweedFS S3, Mailpit + isolated `test` profile; all ports on 127.0.0.1. Cross-platform `infra/scripts/infra.mjs` (`pnpm infra:up|down|reset --yes|test-up|test-down`).
- API platform: zod `AppConfig`, nestjs-pino logging with redaction + X-Request-Id, Prisma 7 (adapter-pg, first migration `20261022041649_i02_init`), Redis, BullMQ `system` queue producer, `ObjectStorage` (S3), `/v1/health` + `/v1/health/ready` (503 when degraded). Worker: config, pino, BullMQ `system` worker (`ping`).
- `packages/contracts` created early (queue contracts).
- Tests: unit (env schema, redaction, request id, health controller, worker config/processor) + integration (api 10, worker 1) all green against sandbox infra.
- Sandbox blockers & workarounds documented in playbook §5 (Docker Hub/Prisma binaries blocked).
- **Owner action:** on Windows run `pnpm install`, `cp .env.example .env`, `pnpm infra:up`, `pnpm db:migrate`, `pnpm db:seed`, `pnpm dev`, open http://localhost:4000/v1/health/ready (expects all `ok`). Report back if anything fails (AC1).
- **Next step:** I03 — platform primitives (extend contracts: errors, ids, events; audit, outbox, idempotency, durable jobs, OpenAPI).

### 2026-10-22 — I01 Monorepo bootstrap (session 1) — DONE

- Built pnpm 10 + Turborepo workspace: `apps/api` (NestJS 12, ESM, `GET /v1/health`), `apps/web` (Next.js 16 placeholder page), `apps/worker` (Node/tsx skeleton), `packages/config` (tsconfig bases, ESLint flat config with boundary rules, Prettier, Vitest preset).
- `pnpm verify` green (12 tasks: lint 0 warnings, typecheck, 14 tests); `pnpm build` green; `pnpm dev` verified (web :3000, api :4000/v1/health, worker ready).
- Toolchain decisions recorded in ADR-022; deviations in the I01 completion record.
- Working mode used: code built/tested in the cloud workspace, source synced into the owner's folder (no `node_modules`). Docker works in the cloud workspace (start `dockerd` first) — use it for I02 compose + integration tests.
- **Next step:** I02 — decide ADR-021 (object store) at start, then compose infra, env schema, Prisma, logging, health checks, worker ↔ Redis.

### 2026-10-22 — Planning session (no code)

- Analyzed all 11 documents in `docs/init/` and produced `docs/plan/` (architecture, conventions, domain model, roadmap with 49 iterations, decision log, traceability, playbook, environment setup, backlog) plus `CLAUDE.md` and slash-command sources in `docs/plan/claude-commands/` (`.claude/` could not be written remotely; I01 installs them).
- Found: `docs/init/02-subsystem-breakdown.md` duplicates `08-tech-pack.md`; ARCH-GDP-002 (subsystem breakdown) is missing — subsystem map reconstructed in `01-architecture.md` §2.
- **Next step:** start I01 (`docs/plan/iterations/I01-monorepo-bootstrap.md`).
