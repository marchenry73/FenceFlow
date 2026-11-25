#!/usr/bin/env node
/**
 * Build website/vendor/supabase-js.bundle.js.
 *
 * WHY THIS EXISTS
 * ---------------
 * dashboard.html, admin.html and welcome.html used to carry:
 *
 *     import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.0';
 *
 * Measured in a real browser on 24 Nov 2026, that one line cost seventeen
 * further requests to that CDN, and -- the part that matters -- the versions
 * underneath it are resolved from semver RANGES at request time:
 *
 *     asked for   supabase-js  2.39.0
 *     executed    gotrue-js    2.119.2     (manifest says ^2.56.0)
 *                 postgrest-js 1.21.4      (manifest says ^1.8.6)
 *                 realtime-js  2.119.2
 *                 storage-js   2.119.2
 *                 functions-js 2.119.2
 *
 * So the pin in the source was cosmetic. The code that holds the session
 * token and runs every database read could change with no commit and no
 * deploy, and an outage at that host locks the owner out of his own office.
 *
 * WHAT THIS CHANGES, AND WHAT IT DELIBERATELY DOES NOT
 * ----------------------------------------------------
 * npm resolves EXACTLY the same versions that CDN serves today -- checked, one
 * by one, before this script was written. So the bundle freezes what is
 * already running rather than upgrading it. That is the point: the smallest
 * change that removes the third party, with no behaviour to re-test.
 *
 * Verified before wiring it in: the bundle and the npm module, driven side by
 * side against the live project with the publishable key, agreed on all seven
 * observations -- the four namespaces present, an anonymous session reading
 * null, a policy-filtered read returning zero rows, and PGRST205 for a table
 * that does not exist. That last one is the positive control: without it,
 * "zero rows" could equally mean the client never reached the server.
 *
 * esm.sh's own `?bundle` build does NOT solve this. It still emits
 * `import ... from "/@supabase/gotrue-js@^2.56.0/..."` -- the same floating
 * range, one hop later. Only a real bundler produces a self-contained file,
 * which is why this script shells out to esbuild rather than downloading one.
 *
 * USAGE
 * -----
 *   node scripts/build-vendor-supabase.mjs          build it
 *   node scripts/build-vendor-supabase.mjs --check  is an update waiting?
 *
 * --check rebuilds and compares. It goes red when upstream publishes a new
 * patch release of any of these packages, because npm then resolves it -- so
 * it is a question you ask, NOT a CI gate. Putting it on the deploy path
 * would mean the website fails to publish on a day nobody here changed
 * anything. The deploy gate is a233, which asks what the deploy actually
 * needs: is the committed bundle self-contained, and does it export what the
 * pages import.
 *
 * The build runs in a temporary directory and installs nothing into this
 * repository; node_modules here is untouched.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync, rmSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'website', 'vendor');
const OUT = join(OUT_DIR, 'supabase-js.bundle.js');

/** The one version this project states. Everything below it is whatever npm
 *  resolves at build time -- recorded in the banner so the file says what is
 *  actually in it. */
const SUPABASE_JS = '2.39.0';

const check = process.argv.includes('--check');

const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });

const work = mkdtempSync(join(tmpdir(), 'ff-vendor-sb-'));
let built;
try {
  writeFileSync(join(work, 'package.json'), JSON.stringify({ name: 'ff-vendor', private: true, type: 'module' }));
  console.log(`installing @supabase/supabase-js@${SUPABASE_JS} and esbuild ...`);
  run('npm', ['install', '--no-audit', '--no-fund', '--silent', `@supabase/supabase-js@${SUPABASE_JS}`, 'esbuild'], work);

  // Record what actually got resolved. This is the whole point of the
  // exercise, so it goes in the file rather than in a log nobody keeps.
  const resolved = [];
  for (const p of ['supabase-js', 'gotrue-js', 'postgrest-js', 'realtime-js', 'storage-js', 'functions-js']) {
    const pj = join(work, 'node_modules', '@supabase', p, 'package.json');
    resolved.push(`@supabase/${p}@${JSON.parse(readFileSync(pj, 'utf8')).version}`);
  }
  console.log('  resolved: ' + resolved.join(', '));

  writeFileSync(join(work, 'entry.mjs'), "export { createClient } from '@supabase/supabase-js';\n");
  run('npx', ['--no-install', 'esbuild', 'entry.mjs', '--bundle', '--format=esm',
              '--target=es2020', '--minify', '--define:global=globalThis',
              '--outfile=out.js'], work);

  const code = readFileSync(join(work, 'out.js'), 'utf8');

  // A bundle that still imports is not a bundle. Refuse rather than ship it.
  const leftover = [...code.matchAll(/\bfrom\s*["']([^"']+)["']/g)].map((m) => m[1]);
  if (leftover.length) {
    throw new Error(`esbuild left ${leftover.length} external imports: ${leftover.slice(0, 5).join(', ')}`);
  }
  if (!/\bas createClient\b/.test(code) && !/\bexport\s+(const|function)\s+createClient\b/.test(code)) {
    throw new Error('the bundle does not export createClient');
  }

  const banner =
    `/* FenceFlowApp vendored Supabase client -- DO NOT EDIT BY HAND.\n` +
    ` * Rebuild: node scripts/build-vendor-supabase.mjs\n` +
    ` * Contains: ${resolved.join(', ')}\n` +
    ` * Vendored because three session-holding pages were fetching this at run\n` +
    ` * time from a third-party CDN, which resolved these same packages from\n` +
    ` * floating semver ranges. See tests/a233-no-third-party-client-on-session-pages.test.mjs\n` +
    ` */\n`;
  built = banner + code;
} finally {
  rmSync(work, { recursive: true, force: true });
}

const digest = (s) => createHash('sha256').update(s.replace(/\r\n/g, '\n')).digest('hex').slice(0, 16);

if (check) {
  if (!existsSync(OUT)) { console.error('MISSING: ' + OUT); process.exit(1); }
  const have = readFileSync(OUT, 'utf8');
  // Compare the code, not the banner: the banner carries resolved versions,
  // and a version bump SHOULD be visible as a difference.
  if (digest(have) !== digest(built)) {
    console.error(`STALE: ${OUT}\n  on disk ${digest(have)}\n  rebuilt ${digest(built)}`);
    process.exit(1);
  }
  console.log(`current: ${OUT} (${digest(have)}, ${have.length} bytes)`);
  process.exit(0);
}

mkdirSync(OUT_DIR, { recursive: true });
if (existsSync(OUT)) copyFileSync(OUT, OUT + '.prev');
writeFileSync(OUT, built);
console.log(`wrote ${OUT}  (${built.length} bytes, ${digest(built)})`);
if (existsSync(OUT + '.prev')) rmSync(OUT + '.prev');
