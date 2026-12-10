// Preload (`--import`) that makes every way OUT of the process impossible,
// while leaving everything a local test legitimately does alone.
//
// Why a loader and not a monkeypatch: `import { spawnSync } from
// 'node:child_process'` binds to the builtin's named export, which is
// snapshotted when the builtin's ESM facade is first created. Reassigning
// `cp.spawnSync` afterwards does NOT change that binding, so a monkeypatch
// silently misses exactly the tests that matter. A resolve hook replaces the
// module the test actually imports.
import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
// Not about the network, but every sandboxed run should have it: a test file
// whose code swallowed a TypeError/ReferenceError into console.error fails.
import './swallowed-errors.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
register(pathToFileURL(join(HERE, 'loader.mjs')));

// `fetch` is a global, so it has no named-export problem.
globalThis.fetch = () => { throw new Error('NO-NETWORK: fetch was called'); };

// Children inherit the sandbox, so a spawned `node` is not a way around it.
const SELF = `--import ${pathToFileURL(join(HERE, 'register.mjs')).href}`;
const nested = process.env.SANDBOX_ACTIVE === '1';
if (!nested) {
  process.env.SANDBOX_ACTIVE = '1';
  process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS || ''} ${SELF}`.trim();
}

// POSITIVE CONTROL, top-level process only. If the loader did not take
// effect, exit 97 rather than let a live test pass for the wrong reason.
//
// It spawns NOTHING: an earlier version proved "not too wide" by spawning
// `node -e 0`, whose own preload ran this control, which spawned another
// node -- an unbounded fork. The width check below uses a command that does
// not exist, so the real spawnSync returns an ENOENT result object instead of
// starting anything.
if (!nested) {
  const cp = await import('node:child_process');
  let ok = 0;
  const caught = (fn) => {
    try { fn(); } catch (e) { if (/NO-NETWORK/.test(e.message)) return true; }
    return false;
  };
  if (caught(() => globalThis.fetch('https://example.com'))) ok++;
  if (caught(() => cp.spawnSync('C:/x/supabase.exe', ['db', 'query']))) ok++;
  if (caught(() => cp.execFileSync('curl', ['https://example.com']))) ok++;
  const tooWide = caught(() => cp.spawnSync('__sandbox_width_probe__', []));
  if (ok !== 3 || tooWide) {
    console.error(`sandbox: ${ok}/3 blocks live, tooWide=${tooWide} - refusing to vouch for this run`);
    process.exit(97);
  }
}
