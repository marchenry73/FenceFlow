// a244: THE UNDATED WORK SITS BESIDE THE CALENDAR, NOT UNDER IT.
//
// "Sold with no date yet" is the one list on the Schedule tab that nobody
// has acted on, and it lived UNDER the month grid -- which on a month view
// is below the fold. The thing you had to scroll to find was the thing that
// needed doing. It is now a column beside the calendar, collapsible, with
// its count on the summary so a shut drawer still says how many are waiting.
//
// The risks worth pinning:
//   - a drawer that stays on screen empty, which is a box asking to be
//     opened for nothing (zero here is genuinely good news);
//   - a count written INSIDE a [data-t] span, which applyStaticText wipes;
//   - a 232px column clipping a name with no way to read the rest;
//   - the filter quietly changing, so a job with a date starts appearing in
//     the undated list or an undated one stops.
//
// Sections:
//   1. two columns, one of them the calendar
//   2. the drawer
//   3. nothing undated means no drawer at all
//   4. the list itself, run for real
//   5. the words

import { src, load, loadTL, grab } from "./a27-pricelist-lib.mjs";

let passed = 0, failed = 0;
const ok = (id, what, cond, detail) => {
  if (cond) { passed++; console.log(`  ok    ${id} ${what}`); }
  else { failed++; console.log(`  FAIL  ${id} ${what}${detail ? " -- " + detail : ""}`); }
};
const has = (s) => src.includes(s);

const CSS = src.slice(src.indexOf("<style>"), src.indexOf("</style>"));
const TAB = src.slice(src.indexOf('<div id="tab-cal"'), src.indexOf('<div id="tab-pipe"'));
const REN = grab("renderUnscheduled");

console.log("\n1. TWO COLUMNS, ONE OF THEM THE CALENDAR");
{
  ok("1a", "the tab has a layout with a main column and an aside",
    /<div class="cal-layout">/.test(TAB) && /<div class="cal-main">/.test(TAB) &&
    /<aside class="cal-side" id="calSide"/.test(TAB));
  ok("1b", "the month grid is inside the main column, not the aside",
    TAB.indexOf('<div class="cal-main">') < TAB.indexOf('<div class="cal" id="cal">') &&
    TAB.indexOf('<div class="cal" id="cal">') < TAB.indexOf('<aside class="cal-side"'));
  ok("1c", "and the undated list is inside the aside",
    TAB.indexOf('<aside class="cal-side"') < TAB.indexOf('id="calUnsched"'));
  /* flex, not grid, ON PURPOSE: the aside is hidden outright when there is
     nothing undated, and a grid column would stay reserved for it. */
  const lay = /\.cal-layout\{([^}]*)\}/.exec(CSS);
  ok("1d", "the layout is flex, so hiding the aside gives the width back",
    !!lay && /display:flex/.test(lay[1]), lay && lay[1]);
  const main = /\.cal-main\{([^}]*)\}/.exec(CSS);
  ok("1e", "the calendar column can shrink below its content width",
    !!main && /min-width:0/.test(main[1]), main && main[1]);
  const side = /\.cal-side\{([^}]*)\}/.exec(CSS);
  ok("1f", "the drawer column is a fixed, narrow width", !!side && /flex:0 0 \d+px/.test(side[1]),
    side && side[1]);
  // One column beside a month grid does not fit on a phone.
  const flat = CSS.replace(/\s+/g, " ");
  ok("1g", "below 900px the two stack instead",
    /@media\(max-width:900px\)\{ \.cal-layout\{display:block\}/.test(flat), "no stacking rule");
  ok("1h", "and the stacked chips go back to wrapping rather than one per 739px row",
    /@media\(max-width:900px\)\{[^@]*\.cal-side \.chip\{width:auto/.test(flat));
  ok("1i", "CANARY: the slice above really is the Schedule tab",
    TAB.includes('id="calTitle"') && TAB.includes('id="calUnsched"') && TAB.length > 1500,
    TAB.length + " chars");
}

console.log("\n2. THE DRAWER");
{
  ok("2a", "it is a <details>, so it can be shut", /<details class="cal-drawer" id="calUnschedDrawer"/.test(TAB));
  ok("2b", "and starts OPEN -- shut by default is a list nobody would find",
    /<details class="cal-drawer" id="calUnschedDrawer" open>/.test(TAB));
  ok("2c", "the summary names it and carries the count",
    /<summary><span data-t="calUnschedTitle">[^<]*<\/span><span class="ac-n" id="calUnschedN"><\/span><\/summary>/.test(TAB));
  /* applyStaticText does el.textContent = tr(k) on every [data-t]. A count
     inside that span is destroyed on the first language pass, and this page
     has shipped that bug before. */
  ok("2d", "the count is OUTSIDE the translated span",
    TAB.indexOf('id="calUnschedN"') > TAB.indexOf('data-t="calUnschedTitle"') &&
    !/data-t="calUnschedTitle">[^<]*<span/.test(TAB));
  ok("2e", "the renderer writes that count", /\$\('calUnschedN'\)/.test(REN));
  ok("2f", "the summary is styled, not a bare browser triangle", /\.cal-drawer > summary\{/.test(CSS));
}

console.log("\n3. NOTHING UNDATED MEANS NO DRAWER AT ALL");
{
  ok("3a", "the empty case hides the whole column, not just its contents",
    /if \(side\) side\.style\.display = 'none';/.test(REN));
  ok("3b", "and the non-empty case puts it back",
    /if \(side\) side\.style\.display = '';/.test(REN));
  // The count has to be cleared too, or a drawer reading "3" would linger.
  const clearAt = REN.indexOf("calUnschedN");
  const emptyAt = REN.indexOf("if (!list.length)");
  ok("3c", "the count is written BEFORE the empty case returns, so it is cleared too",
    clearAt > 0 && emptyAt > 0 && clearAt < emptyAt, `count at ${clearAt}, return at ${emptyAt}`);
}

console.log("\n4. THE LIST ITSELF, RUN FOR REAL");
{
  const els = {};
  const el = (id) => (els[id] = els[id] || {
    id, innerHTML: "", textContent: "", style: {},
    querySelectorAll: () => [], addEventListener: () => {},
  });
  const job = (o) => ({ id: o.id, sync_id: o.id, status: "ACCEPTED",
    customer_name: o.name, address: o.address || null,
    scheduled_date: o.when || null,
    quote_approved_at: o.sold, created_at: o.sold, ...o });
  let asked = false;
  const jobs = [
    job({ id: "new", name: "Jo Nguyen", address: "55 Sandpiper Way, Riverview, FL 33578", sold: "2026-11-20T00:00:00Z" }),
    job({ id: "old", name: "Makayla Brown", address: "14 Oak Ridge Dr, Riverview, FL 33578", sold: "2026-09-02T00:00:00Z" }),
    job({ id: "dated", name: "Has A Date", address: "1 Done St", sold: "2026-08-01T00:00:00Z", when: "2026-12-10" }),
    job({ id: "draft", name: "Not Sold Yet", status: "SENT", sold: "2026-07-01T00:00:00Z" }),
  ];
  const scope = {
    $: el, esc: (x) => String(x == null ? "" : x), tr: (k) => k,
    d: (x) => new Date(x), jobs, showJob: () => {}, askedToCancel: (j) => j.id === "old" && asked,
    // The first open day on a chip has its own test (a750).
    openDayBooked: () => new Map(), storedOpenDay: () => null, storedOpenDayWords: () => "",
  };
  const P = load(["renderUnscheduled"], scope);
  P.renderUnscheduled();
  const h = els.calUnsched.innerHTML;

  ok("4a", "a sold job with no date is listed", h.includes("Makayla Brown"));
  ok("4b", "a job that HAS a date is not", !h.includes("Has A Date"), h.slice(0, 200));
  ok("4c", "and neither is a quote that was never sold", !h.includes("Not Sold Yet"));
  ok("4d", "oldest first -- the one sold longest ago is the forgotten one",
    h.indexOf("Makayla Brown") < h.indexOf("Jo Nguyen"),
    `${h.indexOf("Makayla Brown")} vs ${h.indexOf("Jo Nguyen")}`);
  ok("4e", "the count on the summary is the real number", els.calUnschedN.textContent.trim() === "2",
    JSON.stringify(els.calUnschedN.textContent));
  ok("4f", "the column is shown", els.calSide.style.display === "");
  /* A 232px chip clips a long name, and a clipped half with no title is
     simply gone. */
  ok("4g", "every chip carries the whole name and address as its title",
    h.includes('title="Makayla Brown · 14 Oak Ridge Dr, Riverview, FL 33578"'), h.slice(0, 400));
  /* The title holds the whole address, so a plain "does the page contain
     Riverview" would pass on the title alone. Read the VISIBLE span. */
  const visible = h.replace(/ title="[^"]*"/g, "");
  ok("4h", "the visible text is the street line only",
    visible.includes("14 Oak Ridge Dr") && !visible.includes("Riverview"),
    visible.slice(0, 300));
  ok("4i", "each chip opens its job", /data-unsched="old"/.test(h));

  asked = true;
  P.renderUnscheduled();
  const held = els.calUnsched.innerHTML.replace(/ title="[^"]*"/g, "");
  ok("4i2", "somebody who asked to cancel is marked, not offered as a job to book",
    (held.match(/alertCancelRequested/g) || []).length === 1 && !held.includes("14 Oak Ridge Dr") && held.includes("55 Sandpiper Way"), held);
  asked = false;

  // Now with nothing undated at all.
  const els2 = {};
  const el2 = (id) => (els2[id] = els2[id] || {
    id, innerHTML: "x", textContent: "9", style: { display: "" },
    querySelectorAll: () => [], addEventListener: () => {},
  });
  const P2 = load(["renderUnscheduled"], { ...scope, $: el2, jobs: [jobs[2], jobs[3]] });
  P2.renderUnscheduled();
  ok("4j", "with nothing undated the column is hidden outright",
    els2.calSide.style.display === "none", els2.calSide.style.display);
  ok("4k", "its contents are cleared", els2.calUnsched.innerHTML === "");
  ok("4l", "and the stale count goes with it", els2.calUnschedN.textContent === "",
    JSON.stringify(els2.calUnschedN.textContent));
}

console.log("\n5. THE WORDS");
{
  const TL = loadTL();
  ok("5a", "calUnschedTitle is written in all three languages",
    ["en", "es", "fr"].every((l) => TL[l] && TL[l].calUnschedTitle),
    ["en", "es", "fr"].filter((l) => !(TL[l] || {}).calUnschedTitle).join(","));
  /* The old key took the count as %s and was the <h2> above the list. The
     count now lives on the summary in its own span, so a %s left in this
     title would print a literal "%s" beside it. */
  ok("5b", "and takes no %s, because the count is no longer part of the sentence",
    ["en", "es", "fr"].every((l) => !String((TL[l] || {}).calUnschedTitle).includes("%s")));
  ok("5c", "the key it replaced is gone from every language, not just English",
    ["en", "es", "fr"].every((l) => !(TL[l] || {}).calUnschedHead),
    ["en", "es", "fr"].filter((l) => (TL[l] || {}).calUnschedHead).join(","));
  ok("5d", "and nothing still asks for it", !src.includes("calUnschedHead"));
  ok("5e", "the markup's English matches the key's English",
    has('<span data-t="calUnschedTitle">' + TL.en.calUnschedTitle + "</span>"), TL.en.calUnschedTitle);
}

console.log(`\n${failed === 0 ? "PASS" : "FAIL"}  ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
