# Pattern library (ADR-078)

Saved **garments and parts with their pattern pieces** — not pictures — so a team reuses what it has
already made instead of drafting or generating it again.

## What is stored

`pattern_library_items` (module `apps/api/src/modules/pattern-library`, owner of the table):

| Field                         | Meaning                                                                                                                                |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`                        | `garment` (one garment, never a whole set) or `part` (`part_id`: collar, sleeve, legs…)                                                |
| `owner_scope`                 | `user` = private to `owner_user_id` (nobody else sees it, 404) · `organization` = shared                                               |
| `payload`                     | `{ patternSpec, patternPieces }` — single-garment spec, pieces with the set prefix taken off                                           |
| `facets`                      | `family:top`, `audience:men`, `kind:part`, `part:collar`, `collar:mandarin`, `sleeve:long`, `color:navy`, `print:stripes` (ADR-079), … |
| `search_text`                 | lower-case name, description, tags and readable style names (“Mandarin collar”)                                                        |
| `source`                      | `generated` (saved automatically from an AI pattern) or `saved` (by a person)                                                          |
| `content_hash`                | the same pattern is stored once per organization; saving it again returns the existing item                                            |
| `preview`                     | a few simplified outlines for cards                                                                                                    |
| `usage_count`, `last_used_at` | counted on every use (sorting by “most used”)                                                                                          |
| `status`                      | `active` · `archived` (removing archives; designs started from it keep their copy)                                                     |

Facets and labels come from `libraryFacets` in `packages/pattern-model/src/blocks/library-items.ts`.

## Rules

- Read: `artifact.view`. Save privately: `artifact.create`. Save for the organization or share a private
  item: `artifact.publish` (design lead, admin, owner). Rename/remove: the author (always for their
  private items) or `artifact.edit` / `artifact.delete` for shared ones.
- **Every AI-generated pattern is saved automatically** (`AnalysisService.createPatternDesign` →
  `PatternLibraryService.saveGenerated`): one shared item per garment of the design, `source:
generated`. Saving never fails the generation.
- Search (`GET …/pattern-library`): words (all must match `search_text` or the display id), `kind`,
  `family`, `audience`, `partId`, `facets` (all of them, GIN index), `scope` (all / mine /
  organization), `source`, sort recent / popular / name, cursor pages.
- Similar (`POST …/pattern-library/similar`): same family, ranked by `facetSimilarity` (Jaccard over the
  style facets — colours and prints are searchable but not counted, similarity is about the cut, a little less for another audience). The generators will call this before asking the AI
  and reuse a close enough saved pattern (planned).

## Reuse

- `applyLibraryItem(state, spec, garment, item)` (pattern-model): takes over the item's style settings
  (the part's, or the whole garment's), redrafts the garment — so dependent parts follow — and puts the
  saved pieces in place of the drafted ones of the same template, **graded** to the design's size
  (`gradePiece`). Pieces from the library are marked `source: library`.
- Editor (Library tab): _Saved garments_ (search, Use) and, per part, _Saved collar / sleeve / …_ (Use)
  plus _Save this garment / part…_ (only me, or everyone).
- New design → _From the library_: a saved garment starts the design with its exact pieces
  (`POST …/block-designs` with `libraryItemId`).
- Library page (sidebar): _Saved patterns_ (search, filters, share, rename, remove) and _Parts & styles_.
