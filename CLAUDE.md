# CLAUDE.md — AI Designer (Garment Design & Development Platform)

You are building this entire product, iteration by iteration, across many sessions, machines and possibly accounts. **The repository is your memory.** Read this file first in every session.

## What this is

A self-hosted, AI-powered garment design platform: users start from a sketch/photo/fabric, edit a **structured garment model** visually (components, properties, reusable artifacts), request AI generation deliberately, approve **immutable revisions**, and produce **validated, versioned tech packs**. AI usage is metered and billed (platform keys or customer keys).

Stack: TypeScript · pnpm + Turborepo · Next.js (web) · NestJS modular monolith (api) · BullMQ worker · PostgreSQL + Prisma · Redis · S3-compatible storage · SVG/Konva 2D · React Three Fiber 3D viewer · Docker Compose.

## Where things are

- `docs/init/` — original requirement specs (read-only baseline). `02-subsystem-breakdown.md` is a duplicate of `08-tech-pack.md`.
- `docs/plan/` — **the implementation plan** (start at `docs/plan/README.md`).
  - `PROGRESS.md` — live tracker: current iteration, statuses, session log. **Read it now.**
  - `08-session-playbook.md` — the protocol you follow every session.
  - `iterations/I<NN>-*.md` — what to build in each iteration.
  - `10-editor-tools-roadmap.md` — **the pattern editor tools to build and their order (ADR-063). Read before adding a tool; tick it off when shipped.**
  - `11-pattern-flats.md` — **garment flats drawn from the patterns without AI (ADR-065): the plan and build order. Start phrase: "Start pattern flats".**
  - `12-owner-requests-r1.md` — **owner requests R1–R10 (A4 overview print, save points, messages panel, measurements, new preview look + materials, point pencil, Generate menu + build-only tech pack…): requirements and build order. These come before I22.**
  - `13-owner-requests-r2.md` — **owner requests S1–S6 (toolbar groups, one sidebar, piece actions, material add flow, Configuration tab with one-click look / tech pack, tech pack company, size chart, BOM and costing; ADR-100).**
  - `14-designer-garments.md` — **designer garments G1–G7 (owner, 2026-12-12): Western gowns, Indian ethnic wear, style recipes, layers; test set `samples/CATALOG.md` + `samples/expected.json`, scorecard `pnpm eval:sketches` (ADR-101); G2 designer inputs (ADR-103), G7 men's tailoring (ADR-104) G3 gowns (ADR-105/106) and G4 Indian wear (ADR-107/108) built. G5 style recipes (ADR-109/110/111) built. G6 layers, ruching and trims (ADR-112/113) built — the G series is complete. Next: the owner's evaluation runs decide the next round.**
  - `15-owner-requests-r3.md` — **owner requests U1–U5 (2026-12-18): blue buttons, sidebar follows the selection, mirror images of pieces, size tables + custom sizes, AI prompt box (ADR-114–118). Next round: renaming (owner lists the buttons). Start phrase: "Continue owner requests".**
  - `16-owner-requests-r4.md` — **owner requests V1–V9 (2026-12-18 evening): button gaps, dialogs, print copies, renames (Edit, Measurement, Fit defects, Edit output, Global configuration, Generated output), size first, tech pack set-up, simple top strip (ADR-119, ADR-120).**
  - `17-owner-requests-r5.md` — **owner requests X1–X6 (2026-12-22): start steps and prompt start, garment types, central libraries, editor layout (one top bar, two-group sidebar), production order, tech pack for one piece and production (ADR-123–127).**
  - `18-owner-requests-r6.md` — **owner requests Y1–Y6 (2026-12-22): material quantities, cost preview, named costs, tech pack model choice, piece card, reference viewer (ADR-128).**
  - `19-owner-requests-r7.md` — **owner requests Z1–Z12 (2026-12-24): navigation, start steps, prompt loop, one sidebar, Product costing, tech pack sizes (ADR-129).**
  - `20-owner-requests-r8.md` — **owner requests T1–T3 (2026-12-25): the tech pack draws its picture, fabric photos are read instead of repeated, garment details apart (ADR-130).**
  - `21-owner-requests-r9.md` — **owner requests Q1–Q10 (2026-12-28): AI conversation, BoM and costing with verified quantities, project details at the final commit, body against pattern, printing parts (ADR-131).**
  - `22-owner-requests-r10.md` — **owner requests P1–P5 (2026-12-29): the prompt decides who wears the garment, prompt conversation, piece measurements for the whole garment, tech pack AI model (ADR-132).**
  - `23-owner-requests-r11.md` — **owner requests N1–N8 (2027-01-01): locked choices, references, material details in the costing, purchase orders, Markings with materials, admin panel (ADR-133).**
  - `24-owner-requests-r12.md` — **owner requests M1–M3 (2027-01-02): accessories with class, picture, supplier, price and quantity in Markings; Accessory library (ADR-134).**
  - `01-architecture.md`, `02-conventions.md`, `03-domain-model.md`, `05-decisions.md` — rules you must follow.
- `docs/plan/claude-commands/` — source of the `/next-iteration`, `/finish-iteration`, `/handoff` slash commands (copy into `.claude/commands/`; I01 does this).
- Code layout (as it gets created): `apps/web`, `apps/api`, `apps/worker`, `packages/*` (`contracts`, `db`, `logger`, `config`, …), `infra/*`, `tests/*`.
- `docs/architecture/platform-primitives.md` — **how to use errors, validation, ids, audit, outbox, idempotency, durable jobs.** Read before writing any module.
- `docs/architecture/identity.md` — **authentication design (Better Auth), sessions, CSRF, rate limits; `currentUserId()`.**
- `docs/architecture/authorization.md` — **permissions, roles, `@RequirePermission()` & friends, resource resolvers, tenant isolation tests. Every route must declare one.**
- `docs/architecture/assets.md` — **storing files: upload flow, `packages/media`, `storeGeneratedAsset`, reference checks before delete.**
- `docs/architecture/projects.md` — **project lifecycle table, dependents/completion registry, restricted visibility.**
- `packages/garment-model/README.md` — **the canonical design state (components, property values/status, units, hashing, diff, templates, migrations).** Read before touching anything about designs.
- `docs/architecture/designs.md` — **designs, working copies (single writer, versioned saves) and immutable revisions (commit, restore, compare, integrity).**
- `docs/architecture/artifacts.md` — **artifact registry: scopes (built-in/org/private), immutable revisions, compatibility, built-in library sync.**
- `docs/architecture/operations.md` + `packages/design-operations/README.md` — **every draft change is a design operation (types, router, undo, single writer).**
- `docs/architecture/editor.md` + `packages/editor-core/README.md` — **the editor workspace: Zustand store, optimistic changes (`apply`), autosave batches, conflicts, server-side undo/redo.**
- `packages/garment-render/README.md` — **the 2D technical-flat renderer: coordinates (mm, origin CF neck), property→geometry mapping, placeholders, trims, `sceneToSvg`.**
- `docs/architecture/validation.md` — **design-structure validation: engine and constraint sets in garment-model, runs/findings API, staleness, editor panel. Never production readiness.**
- `docs/architecture/ai-studio.md` — **AI studio (ADR-056/057/058): pattern-first flow (sketch → AI reading → `pattern-model` drafting → pattern editor → tech pack), editable vector reconstruction (component `shapes`), model discovery + capability routing + org keys (`packages/ai`, `packages/secrets`), analyzer + library reuse (`packages/design-ai`), pattern pieces (`packages/pattern-model`), tech packs + PDF, worker jobs.**
- `docs/architecture/pattern-library.md` — **saved garments and parts (private / organization), AI patterns saved automatically, search, similarity, reuse (ADR-078).**
- `docs/how-it-works/` — **plain-language walkthrough of the current product for the owner**: the journey, the three components, pattern engine, platform services, data structures, limits and where to change things. Keep it current when behaviour changes.
- `docs/architecture/frontend-guidelines.md` — **web conventions (folders, API client, query keys, tokens, shortcuts).** Read before writing UI; for Next.js APIs read `apps/web/node_modules/next/dist/docs/`.

## Default behaviour when the human says "continue" (or runs /next-iteration)

1. `git pull`; check for uncommitted work.
2. Read `docs/plan/PROGRESS.md` → pick the `in_progress` iteration, else the lowest `todo` whose dependencies are `done`.
3. Read that iteration file fully + the spec sections it cites + relevant ADRs. Resolve any Open ADR (ask the human briefly, or apply the documented default and flag it).
4. Mark it `in_progress`, write a short plan in the session log, then build following the checklist.
5. Before the session ends: update PROGRESS.md (session log, next step), commit, push. When the iteration is complete, run the finish protocol (playbook §4).

## Non-negotiable rules

1. The structured garment model is the source of truth; images/SVG/3D are derived representations.
2. Revisions, approvals, released specs/exports, finalized usage, invoices, audit events are **immutable** — corrections create new records.
3. Never invent manufacturing facts. Values carry status `confirmed | inferred | proposed | missing | needs_review | not_applicable`; AI output is never auto-`confirmed`.
4. AI runs only on explicit user action, only via backend orchestration, only after entitlement/budget preflight. Provider credentials never reach the browser or logs.
5. Deny by default; every route declares a permission; server-side authorization; tenant isolation in DB, storage, cache, jobs, exports (404 for cross-tenant).
6. Durable Postgres records for every important async operation; idempotent retries; `outcome_unknown` is never treated as zero cost.
7. Respect module boundaries (no reading another module's tables); pure packages stay framework-free.
8. No real AI/payment/email calls in tests — use fakes. Never commit secrets or `.env`.
9. Keep `main` green (`pnpm verify`). Small commits: `feat(I07): …`.
10. Don't edit `docs/init/*`. Record deviations and decisions in `docs/plan`.

## Useful commands (available once the relevant iteration is done)

| Command                                    | Purpose                                              | From    |
| ------------------------------------------ | ---------------------------------------------------- | ------- |
| `pnpm install`                             | install workspace                                    | I01     |
| `pnpm dev`                                 | run web + api + worker                               | I01     |
| `pnpm verify`                              | lint + typecheck + unit tests                        | I01     |
| `pnpm infra:up` / `infra:down`             | start/stop Postgres, Redis, object store, Mailpit    | I02     |
| `pnpm db:migrate` / `db:seed` / `db:reset` | Prisma migrations & seeds                            | I02/I03 |
| `pnpm test:integration`                    | integration tests against compose infra              | I02     |
| `pnpm logs` (`-f`, `--errors`, `api`)      | view local log files in `logs/` (git-ignored)        | ADR-036 |
| `pnpm api:openapi`                         | regenerate `docs/api/openapi.json` after API changes | I03     |
| `pnpm e2e` (`pnpm e2e:install` once)       | Playwright browser tests (`tests/e2e`)               | I04     |
| `pnpm eval:sketches` (`--yes`, `--limit`)  | score sketch readings of `samples/` (real AI, owner) | ADR-101 |
