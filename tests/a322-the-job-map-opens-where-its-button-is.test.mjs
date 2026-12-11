/**
 * THE JOB MAP MUST OPEN IN THE CONTAINER ITS BUTTON REVEALS.
 *
 * On 5 Dec 2026 the map "moved into the Jobs view bar" -- the BUTTON moved.
 * The box it opens, #mapBox, stayed inside `<div id="tab-cal">`, the Schedule
 * panel, which is display:none whenever Jobs is on screen. Clicking Map
 * un-hid a box inside a container the browser was not drawing.
 *
 * Nothing failed. renderJobsMap() geocoded, fetched sixteen tiles, painted
 * every pin and wrote its own note, all in a hidden subtree -- clean console,
 * busy network, and #vtabMap lit as the active view above a page that had not
 * changed. Measured in a browser pane on the Jobs view: 0 x 0, offsetParent
 * null. The only person who could see anything wrong was the one looking at
 * the screen, which is how it was reported.
 *
 * It was fixed twice, independently. This file first pinned the smaller fix
 * -- the box moved into #tab-jobs and the handler switched to that panel --
 * and then main landed the better one on 10 Dec: Map became a view like its
 * three neighbours, with its own #jobsMapView container, shown in place of
 * List, Pipeline or Production and closed again by switchTab(). The checks
 * below were rewritten to pin THAT design, because it is the one that
 * shipped. What survives unchanged is the invariant, which is older than
 * either fix and belongs to neither:
 *
 *     the box must live inside the container its button reveals,
 *     and that container must not be buried in a hidden panel.
 *
 * WHY a241 DID NOT CATCH IT. a241 checks that #vtabMap is not a .tab and
 * carries no data-tab, because the delegated .tab listener would call
 * switchTab(undefined). That was true before the bug, during it, and after.
 * It tested the button's WIRING and never asked whether the thing the button
 * reveals is reachable. A control and its target can each be perfectly formed
 * and still be in different rooms.
 *
 * So this file checks containment structurally: it walks the container
 * nesting and reads #mapBox's real ancestor chain, and it takes the container
 * name OUT OF THE HANDLER rather than hard-coding it, so the two cannot drift
 * apart without a failure. A positional test ("#mapBox appears before
 * #tab-cal in the file") would have passed the day it was written and said
 * nothing about nesting.
 *
 * Check 2e exists because of a mistake this file's own branch made: merging
 * the smaller fix into main produced TWO #mapBox elements, one in each
 * author's container. Duplicate ids do not throw -- $('mapBox') silently
 * returns the first, which the surviving handler never reveals, and the map
 * goes blank again for a third reason. Nothing else in the suite looks for
 * that.
 *
 * Section 4 is a canary. A walk that silently matched nothing would report a
 * clean chain for every element and so "prove" the page correct, which is the
 * failure this repo has been bitten by before: a refusal that passes because
 * its haystack was empty. It is therefore made to find containers that ARE
 * hidden -- one div and one aside -- before its silence about #mapBox counts.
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
   unbalance the stack. Every tab container and the map view live in one
   stretch of real markup, from #tab-dash to the first <script> after
   #tab-billing; the slice is checked to be script-free below before it is
   trusted. Comments are blanked rather than removed so offsets stay
   comparable, and because this page's comments are long prose full of angle
   brackets. */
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
   decides where its container has to be. The bars sit ABOVE the panels, so
   this reads the whole page, not the region. */
const barAt = page.indexOf('<div class="vbar" data-ws="jobs"');
const jobsBar = barAt < 0 ? "" : page.slice(barAt, page.indexOf("</div>", page.indexOf('id="vtabMap"', barAt)));
ok("1a the jobs view bar exists and holds #vtabMap",
   barAt > 0 && jobsBar.includes('id="vtabMap"'),
   "if the button moved again, this file is checking the wrong room");
ok("1b and that bar offers no Schedule view, so a hidden #tab-cal is never what the user is looking at",
   jobsBar !== "" && !/data-tab="cal"/.test(jobsBar));

console.log("\n2. THE BOX LIVES IN THE CONTAINER THE BUTTON REVEALS");
/* The container is read OUT OF THE HANDLER. Hard-coding "jobsMapView" here
   would let the markup and the handler drift apart in exactly the way that
   caused the original bug, and this file would keep passing while they did. */
const handlerAt = page.indexOf("$('vtabMap').addEventListener");
const handler = handlerAt > 0 ? page.slice(handlerAt, handlerAt + 700) : "";
const revealed = (handler.match(/\$\('([A-Za-z0-9_]+)'\)\.style\.display\s*=\s*'(?:block|flex|grid|)'/) || [])[1] || null;
ok("2a the handler was found and names the container it reveals",
   handler.includes("renderJobsMap") && revealed !== null,
   `handler ${handlerAt > 0 ? "found" : "MISSING"}, reveals ${JSON.stringify(revealed)}`);

const chain = chainTo("mapBox");
const ancestorIds = chain ? chain.slice(0, -1).map(d => d.id).filter(Boolean) : [];
ok("2b #mapBox was found by the walk",
   chain !== null && chain.length > 0,
   "nothing was found, so every check below would pass on an empty chain");
ok("2c it sits inside the very container the handler reveals",
   revealed !== null && ancestorIds.includes(revealed),
   `handler reveals #${revealed}; box's ancestors are ${JSON.stringify(ancestorIds)}`);
ok("2d it is NOT inside #tab-cal, the Schedule panel this bug started in",
   chain !== null && !ancestorIds.includes("tab-cal"),
   "the box would un-hide itself inside a container the browser is not " +
   "drawing: 0 x 0, offsetParent null, and no error anywhere");
/* A container that is display:none until something shows it is fine -- that
   is what the Map button is for. What is not fine is a SECOND hidden
   ancestor, because nothing on this screen opens that one. */
const hidden = hiddenAncestorsOf("mapBox");
ok("2e and the container the handler reveals is its ONLY display:none ancestor",
   hidden !== null && hidden.length === 1 && hidden[0] === revealed,
   `hidden ancestors: ${hidden === null ? "(walk found nothing)" : JSON.stringify(hidden)}, ` +
   `handler reveals ${JSON.stringify(revealed)}`);
/* Merging the two independent fixes for this bug produced two #mapBox
   elements, one per author's container. $('mapBox') takes the first; the
   surviving handler reveals the other. The map goes blank for a third
   reason and no test in this repo was looking. */
ok("2f there is exactly one #mapBox and one container revealing it in the whole page",
   (page.match(/id="mapBox"/g) || []).length === 1 &&
   (page.match(new RegExp(`id="${revealed}"`, "g")) || []).length === 1,
   `#mapBox x${(page.match(/id="mapBox"/g) || []).length}, ` +
   `#${revealed} x${(page.match(new RegExp(`id="${revealed}"`, "g")) || []).length}`);

console.log("\n3. OPENING IT PUTS THE OTHER VIEWS AWAY, AND LEAVING CLOSES IT");
/* Map is a view among List, Pipeline and Production. Showing it without
   hiding them stacks two views down one page; hiding them without a way back
   strands the user on a map. Both halves, or neither. */
ok("3a opening the map hides the other three views in the same bar",
   /\['jobs','pipe','prod'\][\s\S]{0,120}display\s*=\s*'none'/.test(handler),
   "the map would appear under or over whichever view was already open");
ok("3b and switchTab closes the map view again, so leaving Jobs does not carry it along",
   new RegExp(`\\$\\('${revealed}'\\)\\.style\\.display\\s*=\\s*'none'`).test(page) &&
   page.indexOf(`$('${revealed}').style.display='none'`) < handlerAt,
   `a #${revealed} left open would sit under the next tab the user picks`);
ok("3c the bar's own buttons give up their mark when the map takes it",
   /classList\.remove\('on'\)/.test(handler) && /\$\('vtabMap'\)\.classList\.add\('on'\)/.test(handler),
   "two views marked at once is the state that made this look like it worked");
ok("3d renderJobsMap is called, and a throw in it cannot leave the note blank",
   /renderJobsMap\(\)/.test(handler) && /\.catch\(/.test(handler),
   "an unhandled rejection here is a blank map with a clean screen, which is " +
   "this bug's whole signature");

console.log("\n4. THE WALK CAN ACTUALLY FIND A HIDDEN ANCESTOR (canary)");
/* #cal is a plain div sitting directly inside the hidden Schedule panel.
   #calUnsched sits inside #calSide, an ASIDE that is itself display:none,
   inside that same panel -- so it must come back with BOTH. If either
   reported a clean chain, section 2 would be vacuous. */
const calHidden = hiddenAncestorsOf("cal");
ok("4a a div inside the hidden Schedule panel is reported as hidden",
   calHidden !== null && calHidden.includes("tab-cal"),
   `got ${JSON.stringify(calHidden)} -- the walk is blind, so 2d and 2e prove nothing`);
const unschedHidden = hiddenAncestorsOf("calUnsched");
ok("4b and a div inside a hidden ASIDE reports the aside too, not only the panel",
   unschedHidden !== null &&
   unschedHidden.includes("tab-cal") && unschedHidden.includes("calSide"),
   `got ${JSON.stringify(unschedHidden)} -- a non-div container that hides ` +
   "its contents would be invisible to this file");
ok("4c while a div inside two panels that are both on screen has no hidden ancestor",
   JSON.stringify(hiddenAncestorsOf("acTabs")) === "[]",
   `#acTabs: ${JSON.stringify(hiddenAncestorsOf("acTabs"))} -- if everything ` +
   "looks hidden, 2e is passing for the wrong reason");

console.log(`\n${fail === 0 ? "PASS" : "FAIL"}  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
