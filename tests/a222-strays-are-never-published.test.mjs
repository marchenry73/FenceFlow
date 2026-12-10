/**
 * A BACKUP FILE IN website/ MUST NOT BE PUBLISHED.
 *
 * scripts/build-dev-site.mjs copies every file under website/ into the
 * deployment. Right for pages and assets; wrong for the debris beside them.
 *
 * Sitting in website/ on 24 Nov 2026: `dashboard.html.bak-office-recipient`,
 * 1.75 MB, dated 2 Oct -- a complete, superseded copy of the contractor's
 * office page. It is untracked, so it was not live; it would have been the
 * moment anyone ran `git add` on it, served at a guessable URL with that day's
 * office code and whatever it had wired up.
 *
 * This repo has already shipped the wrong artifact once, when a failed upload
 * fell back silently and announced the PREVIOUS APK as the new one. The lesson
 * taken from that was to refuse at the funnel rather than trust the habits of
 * whoever is at the keyboard, so the refusal belongs in the one place every
 * file passes through.
 *
 * This is a BEHAVIOURAL test: it plants a stray, runs the real build into a
 * temporary directory, and looks at what came out. A structural check that the
 * regex exists would pass while the copy loop ignored it.
 *
 * IT NEVER WRITES INTO THE REAL website/. Until 10 Dec 2026 it planted its
 * probes there for the length of a build, and a217 -- which walks website/ --
 * saw the extra page whenever the two ran side by side in a full suite (red
 * about one full run in three, never alone). It now copies website/ and the
 * build script into a temporary root and plants there. The build script finds
 * its site beside itself (`<script dir>/../website`), so the copy runs the
 * very same code over the very same pages.
 *
 *   node tests/a222-strays-are-never-published.test.mjs
 */
import { existsSync, writeFileSync, rmSync, mkdtempSync, readdirSync, cpSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

const REAL_SITE = 'website';
const REAL_BUILD = 'scripts/build-dev-site.mjs';
ok('the site folder and the build script are both here',
   existsSync(REAL_SITE) && existsSync(REAL_BUILD));

/* The private copy everything below plants into and builds from. */
const root = mkdtempSync(join(tmpdir(), 'a222-root-'));
const SITE = join(root, 'website');
const BUILD = join(root, 'scripts', 'build-dev-site.mjs');

/* Planted files, each a shape that really does appear beside source:
   an editor backup, a git merge leftover, a hand-made .bak, a vim swap. */
const PLANTED = [
  'zz-a222-probe.html.bak',
  'zz-a222-probe.html.orig',
  'zz-a222-probe.html~',
  '.zz-a222-probe.html.swp',
];
/* And one that must still publish, so this test cannot pass by refusing
   everything -- the failure mode that would take the real pages down. */
const CONTROL = 'zz-a222-control.html';

const out = mkdtempSync(join(tmpdir(), 'a222-build-'));
let planted = [];

try {
  cpSync(REAL_SITE, SITE, { recursive: true });
  mkdirSync(join(root, 'scripts'), { recursive: true });
  cpSync(REAL_BUILD, BUILD);

  for (const name of PLANTED) {
    writeFileSync(join(SITE, name), '<!-- a222 stray probe -->', 'utf8');
    planted.push(name);
  }
  writeFileSync(join(SITE, CONTROL), '<!doctype html><title>a222 control</title>', 'utf8');
  planted.push(CONTROL);

  let buildOut = '';
  let ran = true;
  try {
    buildOut = execFileSync(process.execPath, [BUILD, '--out', out],
      { encoding: 'utf8', timeout: 180_000 });
  } catch (e) {
    ran = false;
    buildOut = `${e.stdout || ''}${e.stderr || ''}`;
  }
  ok('the build ran', ran, buildOut.slice(-600));

  // Checked while the probes are still planted: the real folder never saw them,
  // so nothing that walks website/ in parallel can trip over this test.
  const leaked = planted.filter((n) => existsSync(join(REAL_SITE, n)));
  ok('nothing was planted in the real website/ folder', leaked.length === 0,
     `found in ${REAL_SITE}/: ${leaked.join(', ')}`);
  ok('the planted files really are in the private copy',
     planted.every((n) => existsSync(join(SITE, n))));

  const produced = new Set(readdirSync(out));
  const devDir = join(out, 'dev');
  const producedDev = existsSync(devDir) ? new Set(readdirSync(devDir)) : new Set();

  // The control first: if this is missing, every assertion below is vacuous.
  ok('a normal page IS published (so the build is not simply refusing everything)',
     produced.has(CONTROL),
     `${CONTROL} did not reach the output; the rest of this test proves nothing`);

  for (const name of PLANTED) {
    ok(`stray not published: ${name}`, !produced.has(name),
       `${name} reached the deployment root. A committed backup of the office ` +
       `page would be served at a guessable URL.`);
    ok(`stray not published under /dev/: ${name}`, !producedDev.has(name));
  }

  // And the build must SAY what it left out. A silent omission is how a
  // genuinely missing page gets misdiagnosed.
  ok('the build names the files it left out as strays',
     /stray/i.test(buildOut) && PLANTED.some((n) => buildOut.includes(n)),
     buildOut.slice(-800) || '(no output)');

  // ------------------------------------------------------------ teeth -------
  // The stray pattern must actually discriminate, not match everything.
  const STRAY = /(\.bak[^/\\]*|\.orig|\.rej|\.swp|\.swo|~|\.tmp|\.old|\.save)$/i;
  ok('the pattern catches each planted shape', PLANTED.every((n) => STRAY.test(n)));
  ok('the pattern spares the real pages',
     !['index.html', 'quote.html', 'dashboard.html', 'admin.html', 'robots.txt',
       'sitemap.xml', 'config.js', 'legacy/index.html', 'fence-solutions/index.html']
       .some((n) => STRAY.test(n)),
     'the stray pattern would delete real pages from the deployment');
} finally {
  // The probes live only in the private copy, so removing it removes them.
  try { rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ }
  try { rmSync(out, { recursive: true, force: true }); } catch { /* best effort */ }
  if (existsSync(root)) console.log(`\nWARNING: could not remove the temporary copy ${root}`);
  else console.log('\n(temporary copy cleaned up)');
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
