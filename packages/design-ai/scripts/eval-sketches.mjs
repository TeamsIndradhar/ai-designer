#!/usr/bin/env node
/**
 * Sketch-reading evaluation (G1, ADR-101): reads the sample images in `samples/` with the real
 * analysis (`readSketch`) and scores each reading against `samples/expected.json`.
 *
 *   pnpm eval:sketches --provider fake                    # free smoke run (fake answers)
 *   pnpm eval:sketches --yes                              # every sample, provider from .env
 *   pnpm eval:sketches --yes --folder women-sketch --limit 10
 *   pnpm eval:sketches --yes --ids "women-sketch/7,man-outfit/5"
 *   pnpm eval:sketches --yes --tier B
 *
 * A developer tool run by the owner on their own machine: real AI calls (two per image) are
 * metered by the provider and need `--yes`. Keys come only from `.env` and are never printed.
 * Results: `samples/eval-runs/<date>-<provider>/` (`summary.md` + one reading per sample).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { createProvider, readAiEnv, resilientProvider } from '@ai-designer/ai';

import {
  evalExpectationsSchema,
  failedScore,
  fakeResponders,
  readSketch,
  scoreSketchReading,
  scorecardMarkdown,
  topMissingFeatures,
} from '../dist/index.js';

/** Plain output for the person running the tool. */
const say = (text) => process.stdout.write(`${text}\n`);

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const samplesDir = join(root, 'samples');

const { values: args } = parseArgs({
  // `pnpm eval:sketches -- --x` passes the `--` through.
  args: process.argv.slice(2).filter((a) => a !== '--'),
  options: {
    provider: { type: 'string' },
    folder: { type: 'string' },
    tier: { type: 'string' },
    ids: { type: 'string' },
    limit: { type: 'string' },
    out: { type: 'string' },
    'delay-ms': { type: 'string', default: '1500' },
    yes: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (args.help) {
  say(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]);
  process.exit(0);
}

const env = readAiEnv();
const providerName = args.provider ?? env.AI_PROVIDER;
if (!['gemini', 'openai', 'fake'].includes(providerName)) {
  console.error(`Unknown provider "${providerName}" (gemini, openai or fake).`);
  process.exit(2);
}

const expected = evalExpectationsSchema.parse(
  JSON.parse(readFileSync(join(samplesDir, 'expected.json'), 'utf8')),
);
const ids = args.ids
  ?.split(',')
  .map((s) => s.trim())
  .filter(Boolean);
let selected = expected.samples.filter(
  (s) =>
    (!args.folder || s.id.startsWith(`${args.folder}/`)) &&
    (!args.tier || s.tier === args.tier.toUpperCase()) &&
    (!ids || ids.includes(s.id)),
);
if (args.limit) selected = selected.slice(0, Number(args.limit));
if (selected.length === 0) {
  console.error('No samples match the filters.');
  process.exit(2);
}

const calls = selected.length * 2;
say(`${selected.length} sample(s), about ${calls} AI calls, provider: ${providerName}.`);
if (providerName !== 'fake') {
  const key = providerName === 'gemini' ? env.GEMINI_API_KEY : env.OPENAI_API_KEY;
  if (!key) {
    console.error(`No ${providerName.toUpperCase()}_API_KEY in .env — nothing was sent.`);
    process.exit(2);
  }
  if (!args.yes) {
    console.error('These calls are billed by the provider. Run again with --yes to start.');
    process.exit(2);
  }
}

const base = createProvider(env, providerName, fakeResponders);
const provider =
  providerName === 'fake'
    ? base
    : resilientProvider(base, {
        busyRetries: env.AI_BUSY_RETRIES,
        busyWaitMs: env.AI_BUSY_WAIT_MS,
        onBusy: async ({ waitMs }) => say(`  provider busy — waiting ${waitMs / 1000} s`),
      });

const stamp = new Date()
  .toISOString()
  .slice(0, 16)
  .replace(/[-:T]/g, '')
  .replace(/^(\d{8})/, '$1-');
const outDir = resolve(args.out ?? join(samplesDir, 'eval-runs', `${stamp}-${providerName}`));
mkdirSync(outDir, { recursive: true });

/** Media type from the file's first bytes (one sample has no extension). */
function mediaTypeOf(data) {
  if (data[0] === 0xff && data[1] === 0xd8) return 'image/jpeg';
  if (data[0] === 0x89 && data[1] === 0x50) return 'image/png';
  if (data[8] === 0x57 && data[9] === 0x45) return 'image/webp';
  return 'image/jpeg';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const usage = { input: 0, output: 0, calls: 0 };
const scores = [];
let n = 0;
for (const exp of selected) {
  n++;
  const data = new Uint8Array(readFileSync(join(samplesDir, exp.file)));
  process.stdout.write(`[${n}/${selected.length}] ${exp.id} (${exp.tier}) … `);
  try {
    const analysis = await readSketch(
      { images: [{ mediaType: mediaTypeOf(data), data }] },
      {
        provider,
        recordUsage: async (u) => {
          usage.calls++;
          usage.input += u.inputTokens ?? 0;
          usage.output += u.outputTokens ?? 0;
        },
      },
    );
    const score = scoreSketchReading(exp, analysis);
    scores.push(score);
    const fileOut = join(outDir, `${exp.id.replace('/', '__')}.json`);
    writeFileSync(fileOut, JSON.stringify({ expected: exp, score, analysis }, null, 2));
    const missing = Object.entries(score.features)
      .filter(([, o]) => o === 'missing')
      .map(([f]) => f);
    say(
      `${score.audience.ok ? 'audience ok' : `audience ${score.audience.read}`}, ` +
        `${score.garments.read_families.join('+')}` +
        (missing.length ? `, dropped: ${missing.join(', ')}` : ''),
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    scores.push(failedScore(exp, message));
    say(`failed: ${message}`);
  }
  if (providerName !== 'fake' && n < selected.length) await sleep(Number(args['delay-ms']));
}

const outcomeMark = { option: '✓', flagged: '~', described: '?', missing: '✗' };
const perSample = scores.map((s) => {
  const f = Object.entries(s.features)
    .map(([k, o]) => `${outcomeMark[o]}${k}`)
    .join(' ');
  const st = s.steps?.proposed ? `${s.steps.applied}/${s.steps.proposed}` : '—';
  return `| ${s.id} | ${s.tier} | ${s.error ? `failed: ${s.error.slice(0, 60)}` : `${s.audience.read}${s.audience.ok ? '' : ' ✗'}`} | ${s.garments.read_families.join(' + ')} (want ${[...s.garments.nearest, ...s.garments.unsupported].join(' + ')}) | ${st} | ${f} |`;
});
const summary = [
  `# Sketch evaluation — ${new Date().toISOString().slice(0, 16).replace('T', ' ')} — ${providerName}`,
  '',
  `${scores.length} samples · ${usage.calls} AI calls · ${usage.input} input / ${usage.output} output tokens.`,
  'Feature outcomes: ✓ option (drafted) · ~ flagged (add by hand) · ? described only · ✗ silently dropped.',
  `AI recipe steps (G5): ${scores.reduce((t, s) => t + (s.steps?.applied ?? 0), 0)} applied of ${scores.reduce((t, s) => t + (s.steps?.proposed ?? 0), 0)} proposed.`,
  '',
  '## Scorecard',
  '',
  scorecardMarkdown(scores),
  '',
  '## Features most often dropped',
  '',
  '| Feature | Dropped | Expected |',
  '| ------- | ------- | -------- |',
  ...topMissingFeatures(scores).map((m) => `| ${m.feature} | ${m.missing} | ${m.expected} |`),
  '',
  '## Per sample',
  '',
  '| Sample | Tier | Audience | Garments read | AI steps (applied/proposed) | Features |',
  '| ------ | ---- | -------- | ------------- | --------------------------- | -------- |',
  ...perSample,
  '',
].join('\n');
writeFileSync(join(outDir, 'summary.md'), summary);
say(`\n${scorecardMarkdown(scores)}\n\nSummary: ${outDir}/summary.md`);
