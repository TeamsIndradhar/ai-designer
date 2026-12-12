#!/usr/bin/env node
/**
 * Design reading evaluation (doc 14, part 4): reads every case of tests/eval/reading with the
 * configured AI provider and scores it against what a designer expects.
 *
 *   pnpm eval:reading                    # AI_PROVIDER from .env (fake by default)
 *   pnpm eval:reading -- --provider gemini --case saree_nivi,caped_look
 *
 * Needs `pnpm build` first (it uses the built packages). Real providers cost 2 calls per case.
 * Results go to tests/eval/reading/results/<timestamp>-<provider>.json (git-ignored).
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const { createProvider, readAiEnv } = await import(join(root, 'packages/ai/dist/index.js'));
const ai = await import(join(root, 'packages/design-ai/dist/index.js'));
const { fakeResponders, readDesign, readingCaseSetSchema, readingReport, scoreReading } = ai;

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const dir = join(root, 'tests/eval/reading');
const set = readingCaseSetSchema.parse(JSON.parse(readFileSync(join(dir, 'cases.json'), 'utf8')));
const only = opt('case')?.split(',');
const cases = set.cases.filter((c) => !only || only.includes(c.id));
const env = readAiEnv(process.env);
const providerName = opt('provider') ?? env.AI_PROVIDER;
const provider = createProvider(env, providerName, fakeResponders);
const TYPES = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const results = [];
for (const c of cases) {
  const file = join(dir, 'images', c.image);
  if (!existsSync(file)) {
    results.push({
      caseId: c.id,
      title: c.title,
      score: 0,
      passed: 0,
      total: 0,
      checks: [],
      error: `missing image ${c.image}`,
    });
    continue;
  }
  const image = {
    mediaType: TYPES[extname(file).toLowerCase()] ?? 'image/jpeg',
    data: new Uint8Array(readFileSync(file)),
    label: c.mode === 'photo' ? 'garment photo (the design to read)' : 'sketch',
  };
  process.stdout.write(`${c.id} … `);
  try {
    const reading = await readDesign(
      { images: [image], garmentHint: c.hint, audience: c.audience, notes: c.notes },
      { provider },
    );
    const score = scoreReading(reading, c);
    results.push({ ...score, title: c.title, reading });
    console.log(`${Math.round(score.score * 100)} %`);
  } catch (e) {
    results.push({
      caseId: c.id,
      title: c.title,
      score: 0,
      passed: 0,
      total: 0,
      checks: [],
      error: String(e?.message ?? e),
    });
    console.log('error');
  }
}
console.log(`\n${readingReport(results)}`);
const out = join(dir, 'results');
mkdirSync(out, { recursive: true });
const file = join(out, `${new Date().toISOString().replace(/[:.]/g, '-')}-${providerName}.json`);
writeFileSync(file, JSON.stringify({ provider: providerName, results }, null, 2));
console.log(`\nSaved ${file}`);
