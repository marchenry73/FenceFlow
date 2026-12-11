// a242: THE ACTION CENTRE IS ONE CARD, AND ITS THREE LISTS ARE ONE LIST.
//
// Home used to be five panels -- the daily briefing, the metric tiles,
// Follow-up priority, Needs attention, This week -- and three of them were
// asking the same question in three shapes. They are now four cards, one
// tabbed card of things to do, and the week.
//
// WHAT THIS FILE IS ACTUALLY GUARDING, because the layout is the least of it:
//
//   1. No alert can go missing. The tabs are a FILTER over one array, the
//      All tab is the union, and every detector on the page is explicitly
//      filed in the briefing's section map -- so a new detector added next
//      month lands in a named tab rather than inheriting a fallback nobody
//      reads.
//   2. There is exactly ONE classification. The buckets are derived from
//      BRIEFING_SECTION_BY_KEY rather than written out again, so the
//      briefing and the action centre cannot file the same alert under two
//      headings on the same screen.
//   3. An empty tab and an empty page say different sentences. "All clear"
//      over a filtered list is this page's oldest bug class.
//   4. The two tiles that left the KPI row did not take their numbers with
//      them.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pageWithTable } from "./a27-pricelist-lib.mjs";

const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)),
                       "..", "website", "dashboard.html");
const page = pageWithTable(fs.readFileSync(PAGE, "utf8"));
const css = page.slice(page.indexOf("<style>"), page.indexOf("</style>"));
const count = (s) => page.split(s).length - 1;
const has = (s) => page.includes(s);

let pass = 0, fail = 0;
const ok = (what, cond, detail) => {
  if (cond) { pass++; console.log(`  ok    ${what}`); }
  else { fail++; console.log(`  FAIL  ${what}${detail ? " -- " + detail : ""}`); }
};

/** The action centre card, as a slice, so "inside it" is a real question. */
const acOpen = page.indexOf('<div class="panel" id="actionCenter">');
const acEnd = page.indexOf('<div class="panel" id="thisWeekPanel">');
const ac = acOpen > 0 && acEnd > acOpen ? page.slice(acOpen, acEnd) : "";

console.log("\n1. ONE CARD WHERE THERE WERE THREE");
ok("1a the action centre exists and the slice is a slice",
   ac.length > 400 && !ac.includes('id="thisWeek"'),
   `${ac.length} bytes`);
ok("1b the ranked follow-up list is inside it, not in a panel of its own",
   count('id="chaseList"') === 1 && ac.includes('id="chaseList"'));
ok("1c so is the alert list, and its old panel wrapper is gone",
   count('id="attention"') === 1 && ac.includes('id="attention"') &&
   count('id="attentionPanel"') === 0);
ok("1d the daily briefing is inside it and SHUT, not deleted",
   ac.includes('id="briefingPanel"') && /<details class="ac-brief" id="briefingPanel">/.test(page) &&
   !/<details class="ac-brief" id="briefingPanel" open/.test(page) &&
   count('id="briefingBody"') === 1,
   "a <details open> is just the old panel with a triangle on it");
ok("1e and renderBriefing still runs, so folding it shut did not stop it",
   has("function renderBriefing(){") && count("renderBriefing();") === 1,
   "the declaration reads renderBriefing(){, which is not the call");
/* The two-line instructional paragraphs under each heading were the other
   half of the noise. They are gone with their panels; these keys would be
   rendered into nothing if any survived. */
for (const k of ["chaseBody", "thisWeekBody", "briefingBody"])
  ok(`1f no section still prints its instruction paragraph (${k})`,
     !new RegExp(`data-t="${k}"`).test(page));

console.log("\n2. THE TABS");
const tabs = [...ac.matchAll(/<button class="vtab[^"]*" type="button" data-ac="([a-z]+)"/g)].map(m => m[1]);
ok("2a four of them, in the order the brief asked for",
   tabs.join(",") === "follow,money,prod,all", tabs.join(","));
ok("2b not a .vbar, which switchTab shows and hides by workspace",
   /<div class="acbar" id="acTabs">/.test(page) &&
   !/<div class="vbar[^"]*" id="acTabs"/.test(page),
   "a .vbar with no data-ws is hidden the first time any nav tab is clicked");
/* applyStaticText() does el.textContent = tr(k) on every [data-t], so a count
   written inside the labelled span is erased on the first language pass --
   the same trap the nav icons and the Email badge sit beside. */
ok("2c every label key is on an inner span, and the count is OUTSIDE it",
   [...ac.matchAll(/data-ac="[a-z]+"><span data-t="(acTab[A-Za-z]+)"><\/?span/g)].length === 0 &&
   count('<span class="ac-n" id="acN') === 4 &&
   !/<span data-t="acTab[A-Za-z]+"[^>]*>[^<]*<span class="ac-n"/.test(page));
ok("2d they are bound once, at load, not rebuilt on every repaint",
   /document\.querySelectorAll\('#acTabs \.vtab'\)\.forEach\(b =>\s*\n\s*b\.addEventListener\('click'/.test(page),
   "a listener added inside a render runs four times after four repaints");

console.log("\n3. ONE CLASSIFICATION, NOT TWO");
const secBlock = page.slice(page.indexOf("const BRIEFING_SECTION_BY_KEY"),
                            page.indexOf("};", page.indexOf("const BRIEFING_SECTION_BY_KEY")));
const mapped = [...new Set([...secBlock.matchAll(/([a-z_]+):'([a-z]+)'/g)].map(m => m[1]))];
const sections = [...new Set([...secBlock.matchAll(/[a-z_]+:'([a-z]+)'/g)].map(m => m[1]))].sort();
const tabOfBlock = page.slice(page.indexOf("const AC_TAB_OF_SECTION"),
                              page.indexOf("};", page.indexOf("const AC_TAB_OF_SECTION")));
const covered = [...new Set([...tabOfBlock.matchAll(/([a-z]+):'/g)].map(m => m[1]))].sort();
ok("3a the bucket map is derived from the briefing's sections, key for key",
   covered.join(",") === sections.join(","),
   `sections ${sections.join(",")} / covered ${covered.join(",")}`);
ok("3b and every section lands in one of the three tabs",
   [...tabOfBlock.matchAll(/[a-z]+:'([a-z]+)'/g)].every(m => ["follow", "money", "prod"].includes(m[1])));
/* THE CHECK WITH THE TEETH. A detector added next month with no entry in the
   section map falls to the 'risks' fallback and appears under Deposits &
   risks -- which is survivable, but silent, and silence is how an alert ends
   up somewhere nobody looks. Every detector on this page is filed. */
const detectors = [...new Set([...page.matchAll(/key:'([a-z_]+):/g)].map(m => m[1]))].sort();
const unfiled = detectors.filter(k => !mapped.includes(k));
ok("3c every detector the page raises is FILED, none riding the fallback",
   detectors.length >= 30 && unfiled.length === 0,
   `${detectors.length} detectors; unfiled: ${unfiled.join(", ") || "none"}`);
ok("3d CANARY: that sweep really reads the map -- a name not in it is detected",
   !mapped.includes("no_deposit_typo") && mapped.includes("no_deposit"));
ok("3e the fallback is still there for the one it cannot know about",
   /BRIEFING_SECTION_BY_KEY\[String\(it\.key \|\| ''\)\.split\(':'\)\[0\]\] \|\| 'risks'/.test(page));

console.log("\n4. NO ALERT CAN BE FILTERED AWAY");
ok("4a All is the whole visible array, not a fourth bucket",
   /const inTab = acTab === 'all' \? visible : visible\.filter\(it => acBucketOf\(it\) === acTab\)/.test(page));
ok("4b the counts are counted from the same array the rows come from",
   /acCounts\.money = visible\.filter/.test(page) &&
   /acCounts\.prod  = visible\.filter/.test(page) &&
   /acCounts\.all   = visible\.length/.test(page));
ok("4c empty-in-this-tab and empty-everywhere are different sentences",
   /visible\.length \? tr\('acNoneInTab'\) : tr\('alertAllClearMsg'\)/.test(page),
   "saying all clear over a filter is the bug this page keeps re-learning");
ok("4d the card does NOT hide itself when the alert list is empty",
   !/attentionPanel'\)[\s\S]{0,80}style\.display/.test(page),
   "a card that vanishes takes the follow-up list and the tabs with it");

console.log("\n5. TOP FIVE, BY ONE RULE");
ok("5a five, named once", /const AC_TOP = 5;/.test(page) && count("AC_TOP") === 4,
   `AC_TOP appears ${count("AC_TOP")} times`);
ok("5b both lists cut with the same function, so Show all means one thing",
   /function acCut\(list, tab\)/.test(page) &&
   count("acCut(") === 3,
   "one definition and two call sites");
ok("5c the chase list's bars are scaled BEFORE the cut, so opening it does not rescale them",
   page.indexOf("const maxScore = Math.max(1,") < page.indexOf("const chaseCut = acCut(rows, 'follow')"),
   "a bar that changes width when you press Show all is a different chart");
ok("5d expanding is remembered per tab",
   /const acExpanded = \{ follow:false, money:false, prod:false, all:false \}/.test(page) &&
   /acExpanded\[acTab\] = b\.dataset\.acMore === '1'/.test(page));
ok("5e the info-collapse it replaced is gone, both halves of it",
   !has("INFO_COLLAPSE_ABOVE") && !has("attnInfoExpanded = el.dataset"),
   "two rules for what is hidden interact; one does not");

console.log("\n6. THE FOUR CARDS, AND WHERE THE OTHER TWO WENT");
const statsBlock = page.slice(page.indexOf("$('stats').innerHTML="),
                              page.indexOf("document.querySelectorAll('.stat.click')"));
const tiles = [...statsBlock.matchAll(/tile\('[a-z]+',/g)].length;
ok("6a four tiles, flat -- no groups, no headings over them",
   tiles === 4 && !has("statGroup(") && !has("stats-row"),
   `${tiles} tiles`);
ok("6b and they are the four the brief named",
   /dashTileJobsToday/.test(statsBlock) && /dashTileOnClock/.test(statsBlock) &&
   /dashTileCollected/.test(statsBlock) && /dashTileOwed/.test(statsBlock));
/* A number deleted from a dashboard is a number somebody goes looking for.
   Both of the two that left this row still exist somewhere a click away. */
ok("6c 'next 7 days' moved to the panel that lists those seven days",
   /id="thisWeekN"/.test(page) && /if \(twn\) twn\.textContent = soon\.length/.test(page) &&
   !/dashTileNext7'/.test(statsBlock),
   "the same `soon` array, counted where it is listed");
ok("6d and the count sits outside the heading's data-t span",
   /<span data-t="thisWeekHead">This week<\/span><span class="ac-n" id="thisWeekN">/.test(page));
ok("6e 'jobs won this month' left the row but `won` is still computed",
   !/dashTileWon/.test(statsBlock) && has("dashSnapshot = { todaysJobs, onTheClock, soon, won,"),
   "the daily briefing reads dashSnapshot.won");
ok("6f the grid came back when the group wrappers left",
   /#tab-dash \.stats\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/.test(css) &&
   !/#tab-dash \.stats\{display:block/.test(css),
   "display:block was for the wrappers; four cards in it would be four rows");
ok("6g CANARY: that CSS check can fail -- the dead group rules really are gone",
   !/\.stat-group\{/.test(css) && !/\.stat-group-h\{/.test(css) && !/\.stats-row\{/.test(css));

console.log("\n7. THE WORDS");
const KEYS = ["acHead", "acTabFollow", "acTabMoney", "acTabProd", "acTabAll",
              "acShowAll", "acShowLess", "acNoneInTab", "dashNext7Short"];
ok("7a every new key is in all three languages",
   KEYS.every(k => count(`${k}:'`) === 3),
   KEYS.filter(k => count(`${k}:'`) !== 3).map(k => `${k}=${count(`${k}:'`)}`).join(", "));
ok("7b the counted ones carry their placeholder in all three",
   count("acShowAll:'") === 3 &&
   [...page.matchAll(/acShowAll:'([^']*)'/g)].every(m => m[1].includes("%s")) &&
   [...page.matchAll(/dashNext7Short:'([^']*)'/g)].every(m => m[1].includes("%s")));
/* applyStaticText writes the key's English over whatever the markup says, so
   the two have to agree or the label is visible for one frame and then
   changes under the reader. */
ok("7c the markup matches the English for every new label",
   /data-t="acHead">Action center</.test(page) &&
   /data-t="acTabFollow">Follow-ups</.test(page) &&
   /data-t="acTabMoney">Deposits &amp; risks</.test(page) &&
   /data-t="acTabProd">Production</.test(page) &&
   /data-t="acTabAll">All</.test(page));

console.log(`\n${fail === 0 ? "PASS" : "FAIL"}  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
