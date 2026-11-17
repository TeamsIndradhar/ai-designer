// Dev runner for the API: `nest start --watch`, restarted when a workspace package is rebuilt.
//
// Nest's watch mode only follows the API's own sources. The API also runs the workspace packages'
// compiled output (`packages/*/dist`, rebuilt by their `tsc --watch` under `pnpm dev`); without a
// restart it keeps the old modules in memory — e.g. an old `patternSpecSchema` silently drops new
// fields and every change to them is refused as "would not change anything".
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, watch } from 'node:fs';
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

function restart(why) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    console.warn(`\n[api dev] ${why} changed — restarting the API\n`);
    stopping = true;
    stop();
    const go = () => {
      stopping = false;
      timer = null;
      start();
    };
    if (child && child.exitCode === null) child.once('exit', go);
    else go();
  }, 1500);
}

for (const name of existsSync(packages) ? readdirSync(packages) : []) {
  const dist = join(packages, name, 'dist');
  if (!existsSync(dist)) continue;
  try {
    watch(dist, { recursive: true }, (_e, file) => {
      if (file && /\.(js|json)$/.test(String(file))) restart(`packages/${name}`);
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

start();
