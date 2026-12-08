/**
 * THE JOB MAP MUST OPEN IN THE VIEW ITS BUTTON LIVES IN.
 *
 * On 5 Dec 2026 the map moved "into the Jobs view bar" -- the BUTTON moved.
 * The box it opens, #mapBox, stayed where it had always been: inside
 * `<div id="tab-cal" style="display:none">`, the calendar panel.
 *
 * Nothing threw. renderJobsMap() ran, geocoded, fetched sixteen tiles, drew
 * every pin and wrote its own note -- all inside a container the browser was
 * not rendering. #vtabMap even took the `on` class, so the bar showed Map as
 * the active view while the screen below it did not change. Measured in a
 * browser pane on the Jobs view: 0 x 0, offsetParent null.
 *
 * That is the worst shape a bug can take. There is no error to search for,
 * the console is clean, the network tab is busy, and the only person who can
 * see anything wrong is the one looking at the screen -- who concludes the
 * map does not work, which is exactly what was reported.
 *
 * WHY a241 DID NOT CATCH IT. a241 checks that #vtabMap is not a .tab and
 * carries no data-tab, because the delegated listener would call
 * switchTab(undefined). Both were true then and are true now. It checked the
 * button's WIRING and never asked whether the thing the button reveals is
 * reachable from the view the button sits in. A control and its target can
 * each be perfectly formed and still be in different rooms.
 *
 * So this file checks containment, structurally: it walks the container
 * nesting of the tab markup and reads #mapBox's real ancestor chain. A
 * positional test ("mapBox appears before tab-cal in the file") would pass
 * the day it was written and say nothing about nesting.
 *
 * Section 4 is the canary. A scanner that silently matched nothing would
 * report a clean chain for every element and so "prove" the page correct,
 * which is the failure this repo has been bitten by before -- a refusal that
 * passes because its haystack was empty. It is therefore made to find
 * containers that ARE hidden, one div and one aside, before its silence
 * about #mapBox is believed.
 */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok    ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? " -- " + detail : ""}`); }
};

const page = readFileSync("website/dashboard.html", "utf8");

/* THE MARKUP REGION ONLY.
   The page's own scripts build HTML with innerHTML, so a nesting scan over
   the whole file would count a `<div>` out of a JavaScript string and
   unbalance the stack. Every tab container lives in one stretch of real
   markup, from #tab-dash to the first <script> after #tab-billing; the slice
   is checked to be script-free below before it is trusted. Comments are
   blanked rather than removed so offsets stay comparable, and because this
   page's comments are long prose full of angle brackets. */
const regionStart = page.indexOf('<div id="tab-dash">');
const billingAt = page.indexOf('<div id="tab-billing"');
const regionEnd = page.indexOf("<script", billingAt);   // the page has no </main>
const src = regionStart < 0 || billingAt < 0 || regionEnd < 0 ? "" :
  page.slice(regionStart, regionEnd).replace(/<!--[\s\S]*?-->/g, m => " ".repeat(m.length));

/* Containers that can hide their contents. Not only div: an `aside` or a
   `section` with display:none hides a div inside it just as completely, and
   #calSide is exactly such an aside. A div-only walk would miss it. */
const BOXES = ["div", "aside", "section", "details"];
const TAG = new RegExp(`<(${BOXES.join("|")})\\b([^>]*)>|</(${BOXES.join("|")})>`, "g");

/** Every open container ancestor of the first element with this id, outermost first. */
function chainTo(id) {
  TAG.lastIndex = 0;
  const stack = [];
  let m;
  while ((m = TAG.exec(src))) {
    if (m[3]) { stack.pop(); continue; }           // a closing tag
    const attrs = m[2];
    stack.push({
      tag: m[1],
      id: (attrs.match(/id="([^"]*)"/) || [])[1] || "",
      style: (attrs.match(/style="([^"]*)"/) || [])[1] || "",
    });
    if (stack[stack.length - 1].id === id) return stack.slice();
  }
  return null;
}
/** The ids of this element's ancestors that are display:none -- null if not found. */
const hiddenAncestorsOf = id => {
  const c = chainTo(id);
  return c === null ? null
    : c.slice(0, -1).filter(d => /display\s*:\s*none/.test(d.style)).map(d => d.id || `(${d.tag})`);
};

console.log("\n0. THE FILE AND THE REGION WERE REALLY READ");
ok("0a the page is the office",
   page.length > 1_000_000, `${page.length} bytes`);
ok("0b the tab markup region was located",
   regionStart > 0 && regionEnd > regionStart, `${regionStart}..${regionEnd}`);
ok("0c the region holds no <script>, so the walk cannot read markup out of a JS string",
   src.length > 10_000 && !/<script/i.test(src), `${src.length} bytes`);
ok("0d and no container in it is self-closed, which the walk would count as still open",
   !new RegExp(`<(${BOXES.join("|")})[^>]*/>`).test(src));
/* The walk assumes every container it tracks is closed. div runs two closes
   long because the slice begins inside .wrap and ends past its closers; the
   rest must balance exactly, or the stack drifts and a chain is nonsense. */
const balance = BOXES.map(t => ({
  t,
  open: (src.match(new RegExp(`<${t}\\b`, "g")) || []).length,
  close: (src.match(new RegExp(`</${t}>`, "g")) || []).length,
}));
ok("0e every tracked container balances, bar the two outer closes the slice ends inside",
   balance.every(b => b.t === "div" ? b.close - b.open === 2 : b.open === b.close),
   balance.map(b => `${b.t} ${b.open}/${b.close}`).join(", "));

console.log("\n1. THE BUTTON IS IN THE JOBS VIEW BAR");
/* Not a restatement of a241: that file proves what the button is NOT (a .tab
   carrying a data-tab). This proves WHERE it is, which is the half that
   decides where its box has to be. The bars sit ABOVE the tab panels, so
   this reads the whole page, not the region. */
const barAt = page.indexOf('<div class="vbar" data-ws="jobs"');
const jobsBar = barAt < 0 ? "" : page.slice(barAt, page.indexOf("</div>", page.indexOf('id="vtabMap"', barAt)));
ok("1a the jobs view bar exists and holds #vtabMap",
   barAt > 0 && jobsBar.includes('id="vtabMap"'),
   "if the button moved again, this file is checking the wrong room");
ok("1b and that bar offers no calendar view, so a hidden #tab-cal is never what the user is looking at",
   jobsBar !== "" && !/data-tab="cal"/.test(jobsBar));

console.log("\n2. THE BOX OPENS WHERE THE BUTTON IS");
const chain = chainTo("mapBox");
ok("2a #mapBox was found by the walk",
   chain !== null && chain.length > 0,
   "nothing was found, so every check below would pass on an empty chain");
const ancestorIds = chain ? chain.slice(0, -1).map(d => d.id).filter(Boolean) : [];
ok("2b it is inside #tab-jobs, the view whose bar carries the Map button",
   ancestorIds.includes("tab-jobs"),
   `ancestors: ${ancestorIds.join(" > ") || "(none carrying an id)"}`);
ok("2c it is NOT inside #tab-cal, which is display:none whenever Jobs is on screen",
   chain !== null && !ancestorIds.includes("tab-cal"),
   "the box would un-hide itself inside a container the browser is not " +
   "drawing: 0 x 0, offsetParent null, and no error anywhere");
/* Every tab panel but the dashboard carries display:none in the markup --
   switchTab un-hides the one it is showing. So the panel itself is the one
   hidden ancestor the box is allowed; anything else is a container nothing
   on the Jobs view will ever open. */
const hidden = hiddenAncestorsOf("mapBox");
ok("2d and its only display:none ancestor is #tab-jobs, which switchTab un-hides",
   hidden !== null && hidden.length === 1 && hidden[0] === "tab-jobs",
   `hidden ancestors: ${hidden === null ? "(walk found nothing)" : hidden.join(", ") || "(none)"}`);

console.log("\n3. THE HANDLER BRINGS THE PANEL THE BOX LIVES IN ON SCREEN");
/* Putting the box in #tab-jobs fixes the List view and nothing else. The
   same bar offers Pipeline and Production, and from either of those a bare
   reveal un-hides the box inside a panel the browser is not drawing -- the
   identical invisible failure, one view along. Measured from Pipeline
   before this: 0 x 0 again. So the button must switch to the panel its box
   lives in, and that panel must be the one section 2 found it in. */
const handlerAt = page.indexOf("$('vtabMap').addEventListener");
const handler = handlerAt > 0 ? page.slice(handlerAt, handlerAt + 420) : "";
ok("3a the handler was found",
   handler.includes("renderJobsMap"), "the wiring moved; 3b to 3d would mean nothing");
ok("3b it brings #tab-jobs forward, so Map works from Pipeline and Production too",
   /switchTab\('jobs'\)/.test(handler),
   "without this the button does nothing at all on two of the bar's three views");
ok("3c and it switches to no OTHER panel, which would take the map off screen with it",
   (handler.match(/switchTab\('([a-z]+)'\)/g) || []).every(s => s === "switchTab('jobs')"),
   `switchTab calls: ${JSON.stringify(handler.match(/switchTab\('[a-z]+'\)/g))}`);
/* The panel it switches to must be the panel the box is actually in. These
   are two separate facts in two separate places, and a move that updated
   only one of them is exactly how this bug happened. */
ok("3d the panel it opens is the panel #mapBox lives in",
   ancestorIds.includes("tab-jobs") && /switchTab\('jobs'\)/.test(handler),
   `box is in ${JSON.stringify(ancestorIds)}, handler opens ` +
   `${JSON.stringify(handler.match(/switchTab\('[a-z]+'\)/g))}`);
ok("3e and renderJobsMap un-hides the box itself, so the handler need not",
   /async function renderJobsMap\(\)\{\s*\$\('mapBox'\)\.style\.display='';/.test(
     page.replace(/\r\n/g, "\n")));

console.log("\n4. THE WALK CAN ACTUALLY FIND A HIDDEN ANCESTOR (canary)");
/* #cal is a plain div sitting directly inside the hidden calendar panel.
   #calUnsched sits inside #calSide, an ASIDE that is itself display:none,
   inside that same panel -- so it must come back with BOTH. If either of
   these reported a clean chain, section 2 would be vacuous. */
const calHidden = hiddenAncestorsOf("cal");
ok("4a a div inside the hidden calendar panel is reported as hidden",
   calHidden !== null && calHidden.includes("tab-cal"),
   `got ${JSON.stringify(calHidden)} -- the walk is blind, so 2c and 2d prove nothing`);
const unschedHidden = hiddenAncestorsOf("calUnsched");
ok("4b and a div inside a hidden ASIDE reports the aside too, not only the panel",
   unschedHidden !== null &&
   unschedHidden.includes("tab-cal") && unschedHidden.includes("calSide"),
   `got ${JSON.stringify(unschedHidden)} -- a non-div container that hides ` +
   "its contents would be invisible to this file");
/* #acTabs is a div inside #actionCenter inside #tab-dash, and not one of
   the three carries display:none. If even that came back hidden, the walk
   would be calling everything hidden and 2d could not mean anything.
   (Not #jobRows: that is a <tbody>, which this walk does not track, so it
   answers null -- a nothing the canary would have read as a verdict.) */
ok("4c while a div inside two panels that are both on screen has no hidden ancestor",
   JSON.stringify(hiddenAncestorsOf("acTabs")) === "[]",
   `#acTabs: ${JSON.stringify(hiddenAncestorsOf("acTabs"))} -- if everything ` +
   "looks hidden, 2d is passing for the wrong reason");

console.log(`\n${fail === 0 ? "PASS" : "FAIL"}  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
