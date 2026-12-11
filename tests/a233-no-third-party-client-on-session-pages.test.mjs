/**
 * THE PAGES THAT HOLD A SESSION MUST NOT FETCH THEIR CLIENT FROM SOMEONE ELSE.
 *
 * Measured on the live site, 24 Nov 2026, loading dashboard.html in a real
 * browser and reading the Resource Timing entries:
 *
 *   the page asks for   @supabase/supabase-js@2.39.0   (from esm.sh)
 *   the browser runs    gotrue-js    2.119.2
 *                       postgrest-js 1.21.4
 *                       realtime-js  2.119.2
 *                       storage-js   2.119.2
 *                       functions-js 2.119.2
 *                       tslib 2.8.1, phoenix 0.4.5, iceberg-js 0.8.1,
 *                       node/buffer.mjs
 *
 * Seventeen further requests to a third party, resolved from semver RANGES in
 * that package's manifest (`^2.56.0`, `^1.8.6`), so the version pinned in our
 * source is cosmetic: what executes is whatever that CDN resolves on the day.
 * It can change with no commit, no deploy and no notice.
 *
 * Three pages do this, and they are the three that matter most:
 *
 *   dashboard.html  the owner's office -- quotes, invoices, crew pay
 *   admin.html      the platform admin console
 *   welcome.html    signup and checkout
 *
 * quote.html, the customer's page, does not, and must not start.
 *
 * TWO THINGS GO WRONG, not one:
 *   availability -- if that CDN is slow, blocked or down, nobody can sign in,
 *                   nobody can be paid and nobody can subscribe. It is a
 *                   single point of failure outside this project, with no
 *                   status page anyone here watches.
 *   integrity    -- the code that handles the session token and every database
 *                   read is fetched at run time from a host we do not control,
 *                   with no subresource integrity (a module graph cannot carry
 *                   an SRI hash), and with floating versions underneath it.
 *
 * The fix is the pattern this site already uses for DOMPurify and three.js:
 * vendor the file. scripts/build-vendor-supabase.mjs bundles the SAME versions
 * npm resolves today -- verified identical to what esm.sh serves -- into one
 * self-contained file with no external imports.
 *
 *   node tests/a233-no-third-party-client-on-session-pages.test.mjs
 */
// OFFLINE-BY-DECLARATION: reads website/*.html off disk; every https:// here is
// a string being matched against, never a request. Nothing is fetched.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'website');

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

/* ------------------------------------------------------------------ rules */

/** Hosts that may serve code this site executes. Fonts are a stylesheet and
 *  cannot run; everything that runs comes from our own origin. */
const ALLOWED_CODE_HOSTS = new Set(['fenceflowapp.com']);

/** Every absolute URL that the browser would fetch AND EXECUTE: a script src,
 *  or any `import ... from "https://..."` inside a module script. A
 *  stylesheet link is not code and is not collected. */
const codeUrlsIn = (html) => {
  const urls = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    const attrs = m[1], body = m[2];
    const src = /\bsrc\s*=\s*["']([^"']+)["']/.exec(attrs);
    if (src && /^https?:\/\//.test(src[1])) urls.push(src[1]);
    for (const i of body.matchAll(/\bimport\b[^;'"]*["'](https?:\/\/[^"']+)["']/g)) urls.push(i[1]);
    for (const i of body.matchAll(/\bimport\s*\(\s*["'](https?:\/\/[^"']+)["']\s*\)/g)) urls.push(i[1]);
  }
  return urls;
};

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

/** codeUrlsIn only sees import specifiers written as LITERALS. dashboard.html
 *  loads pdf.js through a variable --
 *
 *      const PP_PDFJS_LIB_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@...';
 *      ... await import(PP_PDFJS_LIB_URL)
 *
 *  -- so the first detector reports zero for it, which is the exact shape of
 *  blind spot that makes an audit read clean. This second pass catches any
 *  absolute URL to a script file anywhere in a module body, however it is
 *  later used.
 *
 *  The first version of this check simply failed on every such URL, and it
 *  accused pdf.js. That was WRONG, and it is worth recording why rather than
 *  quietly deleting it: those two URLs each carry a pinned SHA-384 beside
 *  them, and ppPdfFetchVerified() refuses bytes that do not hash to it before
 *  a line of them runs. That is what a subresource-integrity attribute does,
 *  written by hand because a dynamic import cannot carry one -- a stronger
 *  defence than the auth client had. The rule is not "no third-party URL".
 *  It is "no third-party code runs unverified". */
const scriptUrlLiteralsIn = (html) => {
  const found = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    const body = m[2];
    for (const s of body.matchAll(/["'](https?:\/\/[^"'\s]+\.(?:m?js|cjs))(?:\?[^"'\s]*)?["']/g)) {
      // Is a SHA-384 fingerprint pinned within sight of this URL? The hash
      // sits on the next line or two, as a sibling constant. 400 characters
      // either way covers that without reaching the next unrelated block.
      const from = Math.max(0, s.index - 400);
      const near = body.slice(from, s.index + s[0].length + 400);
      // NOT /\bsha384\b/ -- the constant is PP_PDFJS_LIB_SHA384 and `_` is a
      // word character, so there is no boundary before "SHA". Written that
      // way it reported the pdf.js loader as unprotected, which it is not.
      const verified = /sha-?384/i.test(near) && /["'][A-Za-z0-9+/]{60,}={0,2}["']/.test(near);
      found.push({ url: s[1], verified });
    }
  }
  return found;
};

/** A page that holds a signed-in session: it creates a Supabase client AND
 *  signs somebody in or reads a session. Derived from the file, not a
 *  hardcoded list, so a NEW privileged page is covered the day it lands --
 *  the failure this suite keeps finding is a guard pinned to names. */
const holdsASession = (html) =>
  /createClient\s*\(/.test(html) &&
  /\bauth\s*\.\s*(getSession|signIn|setSession|onAuthStateChange)/.test(html);

/* ------------------------------------------------------------- the pages */

const pages = readdirSync(WEB)
  .filter((f) => f.endsWith('.html'))
  .filter((f) => statSync(join(WEB, f)).isFile())
  .map((f) => ({ file: f, html: readFileSync(join(WEB, f), 'utf8') }));

ok('there are pages to check at all', pages.length >= 5, `found ${pages.length}`);

const sessionPages = pages.filter((p) => holdsASession(p.html));
ok('and some of them hold a session', sessionPages.length >= 3,
   `detected ${sessionPages.length}: ${sessionPages.map((p) => p.file).join(', ') || 'none'} ` +
   `-- if this is 0 the detector has stopped matching and every check below is vacuous`);

console.log(`\n     session-holding pages: ${sessionPages.map((p) => p.file).join(', ')}\n`);

/* A SCRIPT ELEMENT BUILT IN CODE IS STILL A SCRIPT TAG.
 *
 * codeUrlsIn reads `<script src>` attributes and literal import specifiers. It
 * cannot see
 *
 *     const s = document.createElement('script');
 *     s.src = 'https://maps.googleapis.com/maps/api/js?' + params;
 *     document.head.append(s);
 *
 * which is how the Google Maps API arrives, and how most third-party SDKs
 * arrive. Note also that `/maps/api/js?key=...` has no `.js` EXTENSION, so even
 * written as a plain `<script src>` the literal scan would have missed it.
 *
 * Two of this site's pages load Maps exactly that way on purpose --
 * fence3d.html and jobs3d.html -- and that is allowed precisely because they
 * hold no session. The moment someone does the same on dashboard.html to put a
 * map in the office, the session token shares a window with code fetched from
 * a host we do not control, and until this check existed nothing would have
 * said a word. Added 10 Dec 2026 while deliberately keeping Maps OUT of the
 * office page: a design decision with no checker is a comment, not a rule. */
const injectedCodeUrlsIn = (html) => {
  const urls = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    const body = m[2];
    /* Scoped to bodies that actually build a script element, so an <img src>
       or a link to our own docs is not accused of being code. */
    if (!/createElement\s*\(\s*["']script["']\s*\)/.test(body)) continue;
    for (const u of body.matchAll(/["'](https?:\/\/[^"'\s]+)["']/g)) urls.push(u[1]);
  }
  return urls;
};

for (const { file, html } of sessionPages) {
  const offenders = [...new Set(codeUrlsIn(html).filter((u) => !ALLOWED_CODE_HOSTS.has(hostOf(u))))];
  ok(`${file}: runs no code from a third party`, offenders.length === 0,
     offenders.map((u) => `  ${u}`).join('\n') +
     `\n       -- this page holds the session token. Code fetched from another ` +
     `host at run time can read it, and an outage there locks the owner out. ` +
     `Vendor it: node scripts/build-vendor-supabase.mjs`);

  const injected = [...new Set(injectedCodeUrlsIn(html).filter((u) => !ALLOWED_CODE_HOSTS.has(hostOf(u))))];
  ok(`${file}: and appends no third-party script element in code`, injected.length === 0,
     injected.map((u) => `  ${u}`).join('\n') +
     `\n       -- a script built with createElement is a script. If this is a ` +
     `map or a widget, put it in its own page that holds no session and embed ` +
     `that in an iframe (website/jobs3d.html is the worked example).`);
}

ok('teeth: the injected-script detector fires',
   injectedCodeUrlsIn(
     `<script type="module">const s=document.createElement('script');` +
     `s.src='https://maps.googleapis.com/maps/api/js?key=x';</script>`
   ).length === 1);
ok('teeth: and does not accuse a body that builds no script element',
   injectedCodeUrlsIn(
     `<script>const i=new Image();i.src='https://example.com/a.png';</script>`
   ).length === 0);
ok('teeth: it sees the Maps URL that the literal scan cannot',
   codeUrlsIn(`<script>const s=document.createElement('script');s.src='https://maps.googleapis.com/maps/api/js?key=x';</script>`).length === 0 &&
   injectedCodeUrlsIn(`<script>const s=document.createElement('script');s.src='https://maps.googleapis.com/maps/api/js?key=x';</script>`).length === 1);

/* The customer's page is not a session page, and the rule still applies to it
 * -- it renders a quote and takes a deposit. Checked separately so that
 * reclassifying it cannot quietly drop it. */
const quote = pages.find((p) => p.file === 'quote.html');
if (quote) {
  const offenders = [...new Set(codeUrlsIn(quote.html).filter((u) => !ALLOWED_CODE_HOSTS.has(hostOf(u))))];
  ok('quote.html: the customer page runs no third-party code', offenders.length === 0,
     offenders.map((u) => `  ${u}`).join('\n'));
}

/* ------------------------------- the same rule, for URLs built in a variable */

/* Not folded into the loop above: these are a different risk and deserve to be
 * named rather than averaged in. A zero here must mean "none found", not "the
 * detector only reads literals". */
const unverified = [], verified = [];
for (const { file, html } of pages) {
  for (const hit of scriptUrlLiteralsIn(html)) {
    if (ALLOWED_CODE_HOSTS.has(hostOf(hit.url))) continue;
    (hit.verified ? verified : unverified).push(`${file}  ${hit.url}`);
  }
}
ok('every third-party script fetched by URL is hash-verified first', unverified.length === 0,
   unverified.map((f) => `  ${f}`).join('\n') +
   `\n       -- fetched at run time from a host we do not control, with nothing ` +
   `checking what came back. Pin a SHA-384 and refuse bytes that do not match, ` +
   `as the pdf.js loader on this page already does, or vendor the file.`);

// Not a silent pass: say what was found and accepted, so a zero above cannot
// also mean "the detector matched nothing at all".
ok('and the detector is looking at something', verified.length + unverified.length > 0,
   'no third-party script URLs were found anywhere, which would be surprising ' +
   'and more likely means the scan stopped matching');
if (verified.length) console.log(`\n     hash-verified, accepted:\n${verified.map((f) => `       ${f}`).join('\n')}\n`);

/* ------------------------------------------- the vendored file is usable */

let bundle = '';
try { bundle = readFileSync(join(WEB, 'vendor', 'supabase-js.bundle.js'), 'utf8'); } catch { /* absent */ }

ok('the vendored client exists', bundle.length > 50_000,
   `website/vendor/supabase-js.bundle.js is ${bundle.length} bytes ` +
   `-- build it with: node scripts/build-vendor-supabase.mjs`);

if (bundle) {
  // A "bundle" that still imports from elsewhere has moved the problem, not
  // solved it. esm.sh's own ?bundle build does exactly that: it still carries
  // `import ... from "/@supabase/gotrue-js@^2.56.0/..."`, a floating range.
  const stillExternal = [...bundle.matchAll(/\bfrom\s*["']([^"']+)["']/g)].map((m) => m[1]);
  ok('and it imports nothing at run time', stillExternal.length === 0,
     `${stillExternal.length} external imports remain, e.g. ${stillExternal.slice(0, 3).join(', ')}`);

  ok('and it exports createClient', /\bexport\s*\{[^}]*\bas createClient\b[^}]*\}/.test(bundle)
     || /\bexport\s+(const|function)\s+createClient\b/.test(bundle),
     'nothing named createClient is exported, so the import would throw');
}

/* ---------------------------------------------------------------- teeth */

/* Each detector run against the fault it exists to catch, so a green run
 * cannot mean the checks are inert. */
const BAIT_THIRD_PARTY = `<script type="module">
  import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.0';
  const sb = createClient(u, k); await sb.auth.getSession();
</script>`;
const BAIT_CLEAN = `<script type="module">
  import { createClient } from '/vendor/supabase-js.bundle.js';
  const sb = createClient(u, k); await sb.auth.getSession();
</script>`;
const BAIT_STYLESHEET = `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=X">`;

ok('teeth: the detector flags a third-party module import',
   codeUrlsIn(BAIT_THIRD_PARTY).some((u) => hostOf(u) === 'esm.sh'));
ok('teeth: and passes a vendored one',
   codeUrlsIn(BAIT_CLEAN).filter((u) => !ALLOWED_CODE_HOSTS.has(hostOf(u))).length === 0);
ok('teeth: a stylesheet is not counted as code',
   codeUrlsIn(BAIT_STYLESHEET).length === 0,
   'a Google Fonts link was counted as executable code, which would fail every page forever');
ok('teeth: the session detector fires on a session page and not on a static one',
   holdsASession(BAIT_THIRD_PARTY) === true && holdsASession('<p>hello</p>') === false);

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
