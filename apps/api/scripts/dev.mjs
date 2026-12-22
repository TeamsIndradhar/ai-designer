// Dev runner for the API: `nest start --watch`, restarted when a workspace package is rebuilt.
//
// Nest's watch mode only follows the API's own sources. The API also runs the workspace packages'
// compiled output (`packages/*/dist`, rebuilt by their `tsc --watch` under `pnpm dev`); without a
// restart it keeps the old modules in memory — e.g. an old `patternSpecSchema` silently drops new
// fields and every change to them is refused as "would not change anything".
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, watch } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const packages = join(root, 'packages');
const win = process.platform === 'win32';
let child = null;
let timer = null;
let stopping = false;

function start() {
  child = spawn('nest start --watch --preserveWatchOutput', {
    cwd: join(dirname(fileURLToPath(import.meta.url)), '..'),
    stdio: 'inherit',
    shell: true,
    // Own process group on POSIX, so a restart stops nest and the API it started, not just the shell.
    detached: !win,
  });
  child.on('exit', (code) => {
    if (!stopping && !timer) process.exit(code ?? 0);
  });
}

function stop() {
  if (!child || child.exitCode !== null) return;
  if (win) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
  }
}

// What each compiled file looked like when the running API loaded it (ADR-123). A file event alone is
// no reason to restart: every package's `tsc --watch` rewrites its output unchanged when `pnpm dev`
// starts, and on Windows an event also fires when a file is only read (last access time) — e.g. when
// Next.js compiles a page. Each needless restart takes the API away (ECONNREFUSED on port 4000).
const known = new Map(); // path → { mtimeMs, size, hash }

function remember(path) {
  try {
    const { mtimeMs, size } = statSync(path);
    known.set(path, {
      mtimeMs,
      size,
      hash: createHash('sha1').update(readFileSync(path)).digest('hex'),
    });
  } catch {
    known.delete(path);
  }
}

/** Whether the file's contents differ from what the API loaded. Reads it only when it was written. */
function reallyChanged(path) {
  const before = known.get(path);
  let now;
  try {
    now = statSync(path);
  } catch {
    return false; // Removed, or being rewritten: its next event decides.
  }
  if (before && before.mtimeMs === now.mtimeMs && before.size === now.size) return false;
  remember(path);
  return known.get(path)?.hash !== before?.hash;
}

const touched = new Map(); // path → package
let checkTimer = null;

/** Collects events until the compiler is quiet, then restarts once if something really changed. */
function check(path, name) {
  touched.set(path, name);
  clearTimeout(checkTimer);
  checkTimer = setTimeout(() => {
    const changed = new Set();
    for (const [file, pkg] of touched) if (reallyChanged(file)) changed.add(pkg);
    touched.clear();
    if (changed.size) restart([...changed].map((n) => `packages/${n}`).join(', '));
  }, 1500);
}

function restart(why) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    console.warn(`\n[api dev] ${why} changed — restarting the API\n`);
    stopping = true;
    stop();
    const go = () => {
      stopping = false;
      timer = null;
      // An API left running from an earlier `pnpm dev` keeps the port and keeps answering with old code
      // (the new one cannot start): say so loudly instead of letting changes be refused quietly.
      const port = Number(process.env.API_PORT ?? process.env.PORT ?? 4000);
      const probe = connect({ port, host: '127.0.0.1' });
      probe.once('connect', () => {
        probe.destroy();
        console.error(
          `\n[api dev] Port ${port} is already in use — an older API is probably still running and will` +
            ` keep answering with old code.\n  Windows: netstat -ano | findstr :${port}  then  taskkill /PID <pid> /T /F` +
            `\n  macOS/Linux: lsof -i :${port}  then  kill <pid>\n`,
        );
        start();
      });
      probe.once('error', () => start());
    };
    if (child && child.exitCode === null) child.once('exit', go);
    else go();
  }, 0);
}

for (const name of existsSync(packages) ? readdirSync(packages) : []) {
  const dist = join(packages, name, 'dist');
  if (!existsSync(dist)) continue;
  for (const file of readdirSync(dist, { recursive: true }))
    if (/\.(js|json)$/.test(String(file))) remember(join(dist, String(file)));
  try {
    watch(dist, { recursive: true }, (_e, file) => {
      if (file && /\.(js|json)$/.test(String(file))) check(join(dist, String(file)), name);
    });
  } catch {
    // Recursive watching unsupported here: restart the API by hand after rebuilding packages.
  }
}

for (const sig of ['SIGINT', 'SIGTERM'])
  process.on(sig, () => {
    stopping = true;
    stop();
    process.exit(0);
  });

// An API left running from an earlier `pnpm dev` keeps the port and keeps answering with old code
// (the new one cannot start): say so loudly instead of letting changes be refused quietly.
const port = Number(process.env.API_PORT ?? process.env.PORT ?? 4000);
const probe = connect({ port, host: '127.0.0.1' });
probe.once('connect', () => {
  probe.destroy();
  console.error(
    `\n[api dev] Port ${port} is already in use — an older API is probably still running and will` +
      ` keep answering with old code.\n  Windows: netstat -ano | findstr :${port}  then  taskkill /PID <pid> /T /F` +
      `\n  macOS/Linux: lsof -i :${port}  then  kill <pid>\n`,
  );
  start();
});
probe.once('error', () => start());
