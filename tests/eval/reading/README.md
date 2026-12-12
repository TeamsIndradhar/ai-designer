# Design reading evaluation set (doc 14, part 4)

Reference looks with what a professional designer expects the AI design reading to contain.
`cases.json` holds the expectations; the pictures go in `images/` under the file names below.

```
pnpm build
pnpm eval:reading                                   # provider from .env (AI_PROVIDER)
pnpm eval:reading -- --provider gemini              # every case with Gemini
pnpm eval:reading -- --case saree_nivi,caped_look   # some cases only
```

Each case costs 2 AI calls (the reading and its check). The report lists every check (✓ / ✗) and
an average score; the full readings are saved in `results/` (not committed), so two runs — before
and after a prompt change — can be compared. CI runs the scorer with the fake provider
(`packages/design-ai/src/reading-eval.test.ts`); it never calls a real model.

## Images

Freely licensed photos (Wikimedia Commons, CC BY / CC BY-SA / CC0 / public domain) or our own
drawings. Record each picture's source page, licence and author in its case's `source` field in
`cases.json` (CC BY / BY-SA require the credit). One full-length view of the whole look per image.

| File                         | What it should show                                                        |
| ---------------------------- | -------------------------------------------------------------------------- |
| `saree_nivi.jpg`             | Saree in the nivi drape, pleats at the front, pallu over the left shoulder |
| `lehenga_dupatta.jpg`        | Lehenga skirt, choli and a dupatta draped over it                          |
| `corset_tulle_gown.jpg`      | Corset (boned) bodice with a full tulle skirt in layers                    |
| `caped_look.jpg`             | Runway look with a cape over a dress or suit                               |
| `asymmetric_drape_dress.jpg` | One-shoulder or asymmetric draped dress                                    |
| `toga_drape.jpg`             | Toga / chiton / himation style draped cloth                                |
| `avant_garde_layers.jpg`     | Avant-garde layered or sculptural runway piece                             |
| `shirt_shorts_set.jpg`       | Everyday shirt and shorts (regression check)                               |
| `blouse_skirt.jpg`           | Everyday blouse and skirt (regression check)                               |

Missing pictures are reported as missing; the other cases still run.

To add a case: add its picture and an entry in `cases.json` (`expect.elements`: kind, a name
pattern, the pattern block expected or `null` when it must not be forced into one, treatment,
words its instructions must mention; `forbidEngineTypes`, `drafted`, `symmetry`, `minQuestions`).
