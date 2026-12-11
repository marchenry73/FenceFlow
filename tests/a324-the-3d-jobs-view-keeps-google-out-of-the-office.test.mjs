/**
 * THE 3D JOBS VIEW IS A SEPARATE DOCUMENT, AND THAT IS THE SAFETY PROPERTY.
 *
 * March wanted the Jobs map to show photorealistic 3D earth, or at least to
 * offer it. The obvious build -- load the Maps 3D API into dashboard.html --
 * is the one thing that must not happen: the Maps API fetches its own modules
 * from Google at run time and cannot be vendored, and dashboard.html creates a
 * Supabase client and holds a signed-in session. tests/a233 exists because
 * this site already shipped third-party code on its session pages once, with
 * floating versions resolved from a CDN on the day.
 *
 * So the 3D view lives in website/jobs3d.html, which holds no session, and the
 * office embeds it in an iframe. Two properties hold the whole design up, and
 * neither is visible by reading either file alone:
 *
 *   the office loads no third-party code    (so the session stays clean)
 *   the pins travel by postMessage, not URL (so a customer's address and name
 *                                            never enter a query string, which
 *                                            proxies log and referrers leak)
 *
 * Both are pinned below, with canaries that are RUN against pages broken one
 * way at a time. a233 holds the general rule for any session page; this file
 * holds this feature's end of it, including the part a233 cannot see -- that
 * the frame itself is wired safely.
 *
 *   node tests/a324-the-3d-jobs-view-keeps-google-out-of-the-office.test.mjs
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";

const DASH_PATH = process.env.A324_DASH || "website/dashboard.html";
const JOBS_PATH = process.env.A324_JOBS3D || "website/jobs3d.html";
const dashSrc = readFileSync(DASH_PATH, "utf8");
const jobsSrc = readFileSync(JOBS_PATH, "utf8");

let passed = 0, failed = 0;
const ok = (id, what, cond, detail = "") => {
  if (cond) { passed++; console.log(`  ok    ${id} ${what}`); }
  else { failed++; console.log(`  FAIL  ${id} ${what}${detail ? ` -- ${detail}` : ""}`); }
};

/* Comments stripped before every must-not-contain question, and `[^:]` before
   the slashes so `https://maps.googleapis.com` is not read as a comment and
   erased from the text being searched. Writing this check the naive way
   already cost one wrong verdict in tests/a256. */
const strip = (s) => s
  .replace(/<!--[\s\S]*?-->/g, "")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .split("\n").map((l) => l.replace(/(^|[^:])\/\/.*$/, "$1")).join("\n");
const dash = strip(dashSrc);
const jobs = strip(jobsSrc);

console.log("\n1. THE FRAME MAY LOAD GOOGLE, BECAUSE IT CARRIES NO SESSION");
ok("1a", "jobs3d.html creates no Supabase client", !/createClient\s*\(/.test(jobs));
ok("1b", "and makes no auth call",
   !/\bauth\s*\.\s*(getSession|signIn|setSession|onAuthStateChange)/.test(jobs));
/* If this one ever goes false the whole file is vacuous: it would be proving
   that a page which loads nothing loads nothing safely. */
ok("1c", "and it really does load the Maps API (or nothing here is being tested)",
   /createElement\s*\(\s*['"]script['"]\s*\)/.test(jobs) &&
   /maps\.googleapis\.com/.test(jobs));
{
  const atKey = jobs.indexOf("if (!MAPS_KEY)");
  const atScript = jobs.indexOf("maps.googleapis.com");
  ok("1d", "and requests nothing from Google before the key is checked",
     atKey >= 0 && atScript >= 0 && atKey < atScript,
     atScript < 0 ? "the Google URL is not in the stripped source -- this check cannot see what it judges"
       : atKey < 0 ? "there is no `if (!MAPS_KEY)` guard" : `guard ${atKey}, script ${atScript}`);
}

console.log("\n2. THE FRAME'S EDGE: WHO MAY TALK TO IT, AND WHAT IT TRUSTS");
ok("2a", "it refuses messages that are not from this origin",
   /e\.origin\s*!==\s*location\.origin/.test(jobs));
ok("2b", "and posts back to this origin, never '*'",
   /postMessage\([^)]*,\s*location\.origin\s*\)/.test(jobs) &&
   !/postMessage\([^)]*,\s*['"]\*['"]\s*\)/.test(jobs));
ok("2c", "a pin with no usable coordinates is dropped, not drawn",
   /Number\.isFinite\(Number\(p\.lat\)\)/.test(jobs) &&
   /Number\.isFinite\(Number\(p\.lon\)\)/.test(jobs));
ok("2d", "it announces itself so the office does not post into a loading frame",
   /FENCEFLOW_JOBS3D_READY/.test(jobs));
ok("2e", "it derives no footage, price or corner count",
   !/(linearFeet|cornerCount|classifyRunVertices|price|contract_total)/.test(jobs));

console.log("\n3. THE OFFICE STAYS CLEAN, AND THE PINS STAY OUT OF THE URL");
ok("3a", "dashboard.html builds no script element at all",
   !/createElement\s*\(\s*['"]script['"]\s*\)/.test(dash));
/* THE MAPS HOSTS, not "any Google host". The office has loaded a Google Fonts
   STYLESHEET from fonts.googleapis.com since long before this feature, and
   a233 says in as many words that a stylesheet is not code. Written the wide
   way this check failed on correct, pre-existing markup -- a guard that reds
   on something harmless gets deleted, and takes the real rule with it.

   It is also the only check that catches the worst version of this mistake:
   `<script src="https://maps.googleapis.com/maps/api/js?key=...">` written by
   hand. That path has no `.js` EXTENSION, so a233's literal URL scan does not
   match it, and it uses no createElement, so 3a does not either. */
ok("3b", "and never names a Maps host, by script tag or any other means",
   !/maps\.googleapis\.com|maps\.gstatic\.com/.test(dash));
{
  /* The markup must not carry src=: an iframe with a src loads the instant it
     is parsed, so the office would bill a Google load for a map nobody asked
     to see, every time the Jobs tab was opened. */
  const markupSrc = /<iframe[^>]*\bsrc\s*=/.test(dashSrc);
  ok("3c", "the 3D frame is created in code, not parsed with a src", !markupSrc);
  ok("3d", "and when created, its URL carries no query string",
     /\.src\s*=\s*'jobs3d\.html'/.test(dash),
     "a query string would put a customer's address in proxy logs and referrers");
}
ok("3e", "the pins are POSTED, with this origin as the target",
   /postMessage\(\s*\n?\s*\{\s*type:'FENCEFLOW_JOBS_PINS'[\s\S]{0,120}?location\.origin\s*\)/.test(dash) ||
   (/FENCEFLOW_JOBS_PINS/.test(dash) && /location\.origin\)/.test(dash)));
/* SCOPED TO THIS FEATURE'S OWN LISTENER. dashboard.html has two message
   handlers since the 3D studio landed -- the studio's and this one -- and a
   check that merely found "e.origin !== location.origin" SOMEWHERE in the file
   was satisfied by the studio's while this one's was mutated away. The canary
   caught it. Judge the handler that answers FENCEFLOW_JOBS3D_READY. */
{
  const at = dash.indexOf("FENCEFLOW_JOBS3D_READY");
  const from = dash.lastIndexOf("addEventListener('message'", at);
  const mine = from >= 0 && at >= 0 ? dash.slice(from, at) : "";
  ok("3f", "and this feature's own handler refuses messages from any other origin",
     /e\.origin\s*!==\s*location\.origin/.test(mine),
     mine ? "its origin check is gone" : "could not find this handler -- the check cannot see what it judges");
  ok("3g", "and refuses any sender but the frame it built",
     /e\.source\s*!==\s*map3dFrame\.contentWindow/.test(mine),
     "same origin is not the same sender: another frame could feed pins or open a job by id");
  /* The chain, not just the endpoint: the studio's handler drops anything
     whose source is not studio3d.win, so a view opened from the Jobs map was
     sent, matched a type, and counted nowhere. */
  ok("3h", "a view started in the jobs frame reaches the counter",
     /FENCEFLOW_3D_OPENED'\)\{\s*recordMap3dView\(\)/.test(mine.replace(/\s+/g, " ").replace(/ \{/g, "{")) ||
     /d\.type===.FENCEFLOW_3D_OPENED.\)\{ recordMap3dView\(\)/.test(mine),
     "the jobs frame's start is not recorded by this handler, and the studio's refuses its source");
}

console.log("\n4. ONE SET OF JOBS, ONE SET OF STAGE COLOURS");
ok("4a", "the 3D pins come from the same stage colours as the flat map",
   /CAL_STAGE\[stageOf\(j\)\]/.test(dash));
ok("4b", "and from the same coordinate filter the flat map uses",
   /jobs\.filter\(j=>j\.site_lat&&j\.site_lon\)/.test(dash));
ok("4c", "the flat map is still there and is still the default",
   /renderJobsMap/.test(dash) && /id="mapCanvasWrap"/.test(dashSrc) &&
   /id="map3dWrap"[^>]*display:none/.test(dashSrc));

console.log("\n5. NO KEY MEANS THE MAP THAT WORKS, AND A REASON");
ok("5a", "an unavailable frame falls back to the flat map",
   /FENCEFLOW_JOBS3D_UNAVAILABLE[\s\S]{0,400}?show3dMap\(false\)/.test(dash));
ok("5b", "and says why rather than showing an empty panel",
   /FENCEFLOW_JOBS3D_UNAVAILABLE[\s\S]{0,400}?map3dNoKeyNote/.test(dash));
/* Measured on 10 Dec 2026, not assumed: loaded from a host the key's referrer
   list does not allow, the script loads fine, onerror never fires, Google logs
   RefererNotAllowedMapError and the library then throws from inside itself --
   leaving the frame on "Waiting for the office to send your jobs" for ever and
   the office showing an empty 3D panel with no reason given. */
ok("5d", "a key Google refuses is handled, not left waiting",
   /window\.gm_authFailure\s*=/.test(jobs),
   "onerror does not fire for RefererNotAllowedMapError");
ok("5c", "the frame is the one that reports it, since only it knows",
   /FENCEFLOW_JOBS3D_UNAVAILABLE/.test(jobs));

/* ------------------------------------------------------------------ the money
 * 3D tiles are PAID per load. main already carries a live key, a per-view
 * counter (supabase_map3d_views.sql) and a monthly stop that refuses once the
 * month nears Google's free allowance (supabase_map3d_cap.sql), and
 * fence3d.html asks that stop before it fetches anything.
 *
 * This page is a SECOND route to the same metered service. Written without the
 * gate -- as it first was -- every press of the office's 3D button would have
 * loaded paid tiles, uncounted, straight past the stop the other route
 * respects. Two routes to one meter must pass the same gate. */
console.log("\n5M. THE 3D VIEW IS METERED, AND BOTH ROUTES PASS THE SAME GATE");
{
  const atAsk = jobs.indexOf("rpc/map3d_start");
  const atScript = jobs.indexOf("maps.googleapis.com");
  ok("5m-a", "the frame asks the monthly stop before it loads Google",
     atAsk >= 0 && atScript >= 0 && atAsk < atScript,
     atAsk < 0 ? "it never calls map3d_start -- paid tiles with no stop" : `ask ${atAsk}, script ${atScript}`);
  ok("5m-b", "and the load is INSIDE the allowed branch, not merely after the ask",
     /askForStart\(\)\.then\([\s\S]{0,200}?if \(!start\.allowed\)[\s\S]{0,120}?return;/.test(jobs));
  /* THE CATCH BLOCK ITSELF, not "the file mentions a refusal somewhere".
     askForStart() contains that same refusal twice -- once for !r.ok -- so
     matching it anywhere left the catch free to return allowed:true, and the
     canary for this check duly failed on a different line instead. */
  {
    const cat = jobs.slice(jobs.indexOf("async function askForStart"));
    const catchBody = cat.slice(cat.indexOf("} catch"), cat.indexOf("} catch") + 160);
    ok("5m-c", "it fails closed: a thrown request means no map",
       /allowed:\s*false/.test(catchBody) && !/allowed:\s*true/.test(catchBody),
       `the catch block reads: ${catchBody.replace(/\s+/g, " ").slice(0, 90)}`);
  }
  ok("5m-d", "a started view is reported so the office counts it",
     /FENCEFLOW_3D_OPENED/.test(jobs));
  ok("5m-e", "and it uses the SAME message the other route uses, so there is one counter",
     /FENCEFLOW_3D_OPENED/.test(readFileSync("website/fence3d.html", "utf8")));
  /* fence3d.html is the other route. If it ever stops asking the stop, this
     page's gate is no longer "the same gate as the first" and the claim above
     is false -- so it is checked here too, in the file that makes the claim. */
  const other = strip(readFileSync("website/fence3d.html", "utf8"));
  ok("5m-f", "the other route still asks the same stop",
     other.indexOf("rpc/map3d_start") >= 0 &&
     other.indexOf("rpc/map3d_start") < other.indexOf("maps.googleapis.com"));
  /* The REASON must be what picks the note. Checking only that the key is
     mentioned let `false ? 'map3dPausedNote' : ...` pass -- the words were
     still in the file, just unreachable. */
  ok("5m-g", "the office tells paused apart from unconfigured",
     /d\.reason\s*===\s*'cap'\s*\?\s*'map3dPausedNote'/.test(dash) &&
     /d\.reason\s*===\s*'unreachable'\s*\?\s*'map3dUnreachableNote'/.test(dash));
}

/* a313 caught this one: the toggle carried data-t AND set its own textContent,
   so a language change rewrote it from its key and the button said "3D earth"
   while the 3D view was open. Pinned here too, beside the feature it belongs
   to, because a313 judges the whole page and would not say which button. */
ok("6z", "the toggle's label moves with its key, so a language change keeps it",
   /setT\(\$\('map3dBtn'\),\s*on\?'map2dBtn':'map3dBtn'\)/.test(dash),
   "a plain textContent is reverted by the translation pass");

console.log("\n6. ALL FOUR LABELS, IN ALL THREE LANGUAGES");
{
  const KEYS = ["map3dBtn", "map2dBtn", "map3dFrameTitle", "map3dNoKeyNote",
                "map3dPausedNote", "map3dUnreachableNote"];
  for (const lang of ["en", "es", "fr"]) {
    const t = readFileSync(`website/js/i18n/${lang}.mjs`, "utf8");
    const missing = KEYS.filter((k) => !new RegExp(`\\b${k}\\s*:`).test(t));
    ok(`6-${lang}`, `${lang}.mjs defines all six`, missing.length === 0,
       `missing: ${missing.join(", ")}`);
  }
  /* Every key the page asks for must exist, or tr() returns '' and the button
     ships with no words on it. */
  const used = [...new Set([...dash.matchAll(/\btr\('(map[0-9A-Za-z]+)'/g)].map((m) => m[1]))];
  const en = readFileSync("website/js/i18n/en.mjs", "utf8");
  const undefinedKeys = used.filter((k) => !new RegExp(`\\b${k}\\s*:`).test(en));
  ok("6d", `every map key the office uses is defined (${used.length} seen)`,
     undefinedKeys.length === 0, `undefined: ${undefinedKeys.join(", ")}`);
}

/* ------------------------------------------------------------- the canaries
 * Each breaks one file one way, spawns this test against it, and requires the
 * NAMED check to go red. Red on its own would also be true of a crash. */
if (!process.env.A324_CHILD) {
  console.log("\n7. CANARIES -- EACH ONE RUN");
  const dir = mkdtempSync(join(tmpdir(), "a257-mutants-"));
  const MUTATIONS = [
    ["dash", "3a", "the office loads the Maps API itself",
      "  $('map3dBtn').classList.toggle('on',on);",
      "  const __s=document.createElement('script'); __s.src='https://maps.googleapis.com/maps/api/js'; document.head.append(__s);"],
    /* The hand-written tag, which has no `.js` extension and no createElement:
       3b is the only check in the project that sees it. */
    ["dash", "3b", "a plain script tag to the Maps API is added by hand",
      "<div id=\"map3dWrap\"", "<script src=\"https://maps.googleapis.com/maps/api/js?key=x\"></script><div id=\"map3dWrap\""],
    ["dash", "3d", "the pins are passed in the frame's URL instead",
      "    map3dFrame.src='jobs3d.html';",
      "    map3dFrame.src='jobs3d.html?pins='+encodeURIComponent(JSON.stringify(jobsMapPins()));"],
    ["dash", "3f", "this handler trusts a message from any origin",
      "  if(e.origin!==location.origin) return;", "  if(0) return;"],
    ["dash", "3g", "this handler trusts any sender on this site",
      "  if(!map3dFrame || e.source!==map3dFrame.contentWindow) return;", "  if(0) return;"],
    ["dash", "6z", "the toggle writes its label past the translation pass",
      "  setT($('map3dBtn'), on?'map2dBtn':'map3dBtn');",
      "  $('map3dBtn').textContent=tr(on?'map2dBtn':'map3dBtn');"],
    ["dash", "3h", "a view from the jobs frame is counted nowhere",
      "  if(d.type==='FENCEFLOW_3D_OPENED'){ recordMap3dView(); return; }", "  void 0;"],
    ["dash", "5a", "an unavailable frame leaves a blank 3D panel up",
      "    show3dMap(false);", "    return;"],
    ["dash", "4a", "the 3D pins invent their own stage colours",
      "    color:CAL_STAGE[stageOf(j)]||'#8A93A3',", "    color:'#ff0000',"],
    ["jobs", "2a", "the frame accepts messages from anywhere",
      "  if (e.origin !== location.origin) return;", "  if (false) return;"],
    ["jobs", "2c", "pins with broken coordinates are drawn",
      "  const usable = d.pins.filter((p) => p &&\n    Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lon)));",
      "  const usable = d.pins.slice();"],
    ["jobs", "5d", "a refused key leaves the frame waiting for ever",
      "  window.gm_authFailure = () => {", "  window.__unused = () => {"],
    ["jobs", "1d", "the frame loads Google before checking for a key",
      "if (!MAPS_KEY) {", "if (false) {"],
    ["jobs", "5m-a", "the frame loads paid tiles without asking the monthly stop",
      "    const r = await fetch(CFG.SUPABASE_URL + '/rest/v1/rpc/map3d_start', {",
      "    const r = await fetch(CFG.SUPABASE_URL + '/rest/v1/nope', {"],
    ["jobs", "5m-b", "the stop is asked but its answer is ignored",
      "  if (!start.allowed) { showPaused(start.why); return; }", "  void start;"],
    ["jobs", "5m-c", "an unreachable stop is treated as permission",
      "    return { allowed: false, why: 'unreachable' };\n  }\n}",
      "    return { allowed: true };\n  }\n}"],
    ["jobs", "5m-d", "a started view is never reported, so Reports under-counts",
      "  try { post({ type: 'FENCEFLOW_3D_OPENED' }); } catch (_) { /* counting must never stop the map */ }", "  void 0;"],
    ["dash", "5m-g", "the office calls a paused month a missing key",
      "    msg('mapNote', tr(d.reason === 'cap' ? 'map3dPausedNote'",
      "    msg('mapNote', tr(false ? 'map3dPausedNote'"],
  ];

  for (const [which, id, what, from, to] of MUTATIONS) {
    const base = which === "dash" ? dashSrc : jobsSrc;
    const n = base.split(from).length - 1;
    if (n !== 1) {
      ok(`7-${which}-${id}`, `CANARY: ${what}`, false,
         `anchor found ${n} times in ${which}, expected 1 -- stale canary, proves nothing`);
      continue;
    }
    const p = join(dir, `mutant-${which}-${id}.html`);
    writeFileSync(p, base.split(from).join(to), "utf8");
    const env = { ...process.env, A324_CHILD: "1" };
    env[which === "dash" ? "A324_DASH" : "A324_JOBS3D"] = p;
    let out = "", red = false;
    try {
      out = execFileSync(process.execPath, [process.argv[1]], { env, encoding: "utf8" });
    } catch (e) { red = true; out = String(e.stdout || ""); }
    const named = out.split("\n").filter((l) => l.startsWith("  FAIL"))
      .some((l) => l.includes(`  ${id} `));
    ok(`7-${which}-${id}`, `CANARY: ${what} -- ${id} goes red`, red && named,
       red ? `it failed, but not on ${id}` : "the file still passed");
  }
}

console.log(`\n${failed === 0 ? "PASS" : "FAIL"}  ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
