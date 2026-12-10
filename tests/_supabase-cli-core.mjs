/**
 * THE PINNED SUPABASE CLI, WITHOUT PAYING NPX FOR IT EVERY TIME.
 *
 * ## Which file to import
 *
 * Almost always `./_supabase-cli.mjs`, NOT this one. That file is this one plus
 * the live-test guard (`_live-only.mjs`): without FENCE_LIVE_TESTS=1 it stops
 * the test before its first query, so a bare `node --test tests/` cannot reach
 * production.
 *
 * Import THIS file directly only if the test gates every live call itself and
 * has offline checks worth keeping in a bare run, e.g.
 *
 *     const LIVE = process.env.A26_LIVE === "1";
 *     test("LIVE: ...", { skip: !LIVE }, () => { spawnSync(CLI_CMD, ...) });
 *
 * tests/a271 holds every direct importer to that: each must read its own
 * `*_LIVE === "1"` switch.
 *
 * ## The measurement that made this file
 *
 * Every live test here shells out to the CLI once per query. They all did it
 * as `npx --no-install supabase@2.115.0 ...`, and `--no-install` does NOT mean
 * "do not touch the network": npx still resolves the version specifier, and on
 * 24 Nov 2026 that cost the following, measured interleaved so both forms met
 * the same network conditions:
 *
 *     trivial `select 1`      npx            direct binary
 *     run 1                   70,936 ms          8,774 ms
 *     run 2                   29,352 ms          5,458 ms
 *     run 3                   17,814 ms          7,148 ms
 *
 * The runner's budget is 180 s per test (scripts/run-website-tests.mjs), and a
 * live test makes several queries. So the npx toll alone put the live tests
 * over the limit: a165 (cancellation figure frozen), a167 (customer email
 * mirror), a173 (restore deleted) and a174 (first month free) all TIMED OUT in
 * the same run, having proved nothing.
 *
 * That is the dangerous part, and the reason this is worth a file. A timed-out
 * check is not a failing check -- it is an ABSENT one, and an absent check
 * reads as clean. Four guarantees about money and customer identity were
 * silently unverified, with nothing red to show for it.
 *
 * ## Why this still honours the pin
 *
 * The project's rule is that every CLI call names an exact version, because an
 * unpinned `npx supabase` once followed the registry to a broken release and a
 * publish shipped the previous APK while reporting success
 * (tests/a158-supabase-cli-is-pinned.test.mjs has the history).
 *
 * Calling a binary by path could quietly break that rule -- a path is not a
 * version -- so this does not trust the path. It reads the `package.json` beside
 * each candidate and uses the binary ONLY if its version is exactly PIN. If no
 * candidate matches, it returns the npx form unchanged, so the worst case is
 * today's behaviour and never a wrong version.
 *
 * Usage:
 *     import { cli } from './_supabase-cli.mjs';
 *     const { cmd, args } = cli('db', 'query', '--linked', ...);
 *     spawnSync(cmd, args, { ... });
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, platform } from 'node:os';

/** The one version this project is allowed to run. Keep the literal here so
 *  it is greppable, and so a158's reasoning still applies to this file. */
export const PIN = '2.115.0';

/** Where npx unpacks what it downloads. Each entry is a content hash, so the
 *  pinned CLI's directory name is unpredictable and must be looked up. */
function npxCacheRoots() {
  return [
    join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx'),
    join(homedir(), '.npm', '_npx'),
    join(homedir(), 'AppData', 'Local', 'npm-cache', '_npx'),
  ].filter(p => p && existsSync(p));
}

/** The CLI executable inside one npx cache entry, or null.
 *
 *  Version is read from the `supabase` package's own package.json -- never
 *  inferred from the directory name, which is a hash, nor from the binary's
 *  own `--version`, which would cost a process launch per candidate and defeat
 *  the point of this file. */
function candidateIn(dir) {
  const pkg = join(dir, 'node_modules', 'supabase', 'package.json');
  if (!existsSync(pkg)) return null;

  let version;
  try {
    version = JSON.parse(readFileSync(pkg, 'utf8')).version;
  } catch {
    return null;
  }
  if (version !== PIN) return null;

  const exe = platform() === 'win32' ? 'supabase.exe' : 'supabase';
  for (const rel of [
    ['node_modules', '@supabase', `cli-${platform() === 'win32' ? 'windows' : platform()}-x64`, 'bin', exe],
    ['node_modules', 'supabase', 'bin', exe],
  ]) {
    const p = join(dir, ...rel);
    if (!existsSync(p)) continue;

    // Every call site spawns with `shell: process.platform === 'win32'`, and a
    // shell splits an unquoted path on whitespace: a machine whose user folder
    // is "C:\Users\John Smith\..." would try to run "C:\Users\John". Quoting
    // here would then break the call sites that do NOT use a shell. So a path
    // with whitespace is simply declined, and npx handles that machine as
    // before -- slower, but right, and only on machines this cannot serve.
    if (/\s/.test(p)) return null;

    return p;
  }
  return null;
}

/** Resolved once per process: scanning the cache costs a few stats, and a live
 *  test calls this many times. */
let resolved;

/** The pinned CLI binary's path, or null if no cached copy is exactly PIN. */
export function cliPath() {
  if (resolved !== undefined) return resolved;
  resolved = null;
  for (const root of npxCacheRoots()) {
    let entries;
    try { entries = readdirSync(root); } catch { continue; }
    for (const e of entries) {
      const hit = candidateIn(join(root, e));
      if (hit) { resolved = hit; return resolved; }
    }
  }
  return resolved;
}

/**
 * Build the command for a CLI invocation.
 *
 * Returns the direct binary when a cached copy is exactly PIN, and otherwise
 * the original npx form -- same arguments either way, so a caller cannot tell
 * which path it got except by how long it waits.
 */
export function cli(...args) {
  const direct = cliPath();
  return direct
    ? { cmd: direct, args, direct: true }
    : { cmd: 'npx', args: ['--no-install', `supabase@${PIN}`, ...args], direct: false };
}

/**
 * The same thing as two values, for migrating an existing call site without
 * restructuring it.
 *
 * Every live test already reads `spawnSync("npx", ["--no-install",
 * "supabase@2.115.0", "db", "query", ...], opts)`, with the argument list
 * spanning several lines. Rewriting 40 of those into `const c = cli(...)` form
 * means editing multi-line expressions in bulk, and a half-applied bulk edit to
 * the verification suite is a worse outcome than the slowness being fixed. With
 * these two exports the change is one line and local:
 *
 *     spawnSync("npx", ["--no-install", "supabase@2.115.0", "db", "query", ...
 *     spawnSync(CLI_CMD, [...CLI_PREFIX,                   "db", "query", ...
 *
 * so the arguments, the options object and the error handling are untouched.
 */
export const CLI_CMD = cliPath() || 'npx';

/** Empty when calling the binary directly; the npx preamble otherwise. */
export const CLI_PREFIX = cliPath() ? [] : ['--no-install', `supabase@${PIN}`];
