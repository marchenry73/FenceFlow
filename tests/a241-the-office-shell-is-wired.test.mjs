/**
 * THE WEB OFFICE SHELL: a restyle that moved things must not have dropped any.
 *
 * On 3 Dec 2026 the office was restyled to the app's own design: a fixed dark
 * column on the left, a 56px white bar along the top, flat single-elevation
 * cards, monospaced figures. The brand anchor and the whole tab strip were
 * MOVED out of `.wrap`'s first grid column and into an `<aside>`; the five
 * job/quote status pills lost their lozenges; two translation keys were added
 * to all three languages.
 *
 * Every one of those is a chance to lose something silently:
 *
 *  - a moved element that lands outside the sidebar still works, so nothing
 *    fails -- it just sits in the wrong place, and only a person looking at
 *    the page would ever know;
 *  - a palette written as "close enough" reads as finished work. The whole
 *    point was that the office and the phone are the same product, which is
 *    an exact-hex claim, so it is checked as one;
 *  - the sidebar's "+ New Job" is the office's loudest button. It is wired by
 *    deferring to the control that already exists (data-new="job"); a second
 *    copy of "make a job" would work on the day it was written and drift
 *    afterwards, which is this file's own recorded mistake;
 *  - the drawer's POSITION must not be the transition's job. Measured in a
 *    browser pane that was not compositing, the transform stayed at the
 *    transition's start value and the drawer read as stuck open. A browser
 *    honouring prefers-reduced-motion is the same situation on purpose.
 *
 * What this does NOT check: that the page looks right. a84 proves every tab
 * still has its panel, office-language-parity proves no data-t key was left
 * undefined, and dashboard-syntax proves it parses. This one proves the
 * restyle's own claims.
 */
import { readFileSync } from "node:fs";
import { pageWithTable } from "./a27-pricelist-lib.mjs";

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok    ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? " -- " + detail : ""}`); }
};

const page = pageWithTable(readFileSync("website/dashboard.html", "utf8"));
const has = t => page.includes(t);
const count = t => page.split(t).length - 1;

/* The stylesheet alone, so a colour mentioned in a comment or inside the
   translation tables cannot answer a question about the palette. */
const styleStart = page.indexOf("<style>");
const styleEnd = page.indexOf("</style>", styleStart);
const css = page.slice(styleStart, styleEnd)
  .replace(/\/\*[\s\S]*?\*\//g, "");   // comments are prose, not rules

console.log("\n0. THE FILE WAS REALLY READ");
ok("0a the page is the office and the stylesheet was found",
   page.length > 1_000_000 && styleStart > 0 && styleEnd > styleStart,
   `${page.length} bytes, style ${styleStart}..${styleEnd}`);
ok("0b and stripping comments left the rules behind",
   css.includes("#officeSide") && css.length > 20_000 && !css.includes("Barlow Condensed carries"),
   `${css.length} bytes of rules`);

console.log("\n1. THREE FACES, EACH DOING ONE JOB");
{
  const link = (page.match(/<link[^>]+fonts\.googleapis\.com\/css2[^>]*>/) || [""])[0];
  ok("1a one request carries all three families",
     /Barlow\+Condensed/.test(link) && /DM\+Sans/.test(link) && /IBM\+Plex\+Mono/.test(link),
     link.slice(0, 160));
  // A face that is loaded and never used is dead weight; a face that is used
  // and never loaded falls back silently to whatever the system has.
  ok("1b the body reads in DM Sans", /--font-body:"DM Sans"/.test(css) &&
     /body\{font-family:var\(--font-body\)\}/.test(css));
  ok("1c headings and the bar's section title read in Barlow Condensed",
     /--font-display:"Barlow Condensed"/.test(css) &&
     /\.top-title\{[^}]*var\(--font-display\)/.test(css) &&
     /h1,h2,h3[^{]*\{font-family:var\(--font-display\)\}/.test(css));
  ok("1d figures in a column are monospaced AND tabular",
     /--font-mono:"IBM Plex Mono"/.test(css) &&
     /\.num[^{]*\{font-family:var\(--font-mono\);font-variant-numeric:tabular-nums\}/.test(css));
  ok("1e and the big KPI totals stay in the display face, not the mono one",
     /\.stat \.n,\.cal-sum b\{font-family:var\(--font-display\)/.test(css));
}

console.log("\n2. THE PALETTE IS THE APP'S, TO THE HEX");
{
  // Each is a claim the brand doc makes about Color.kt. "Close enough" on any
  // one of them is the thing this check exists to refuse.
  const want = {
    "deep graphite navy":   "--brand-ink:#0F1826",
    "active surface":       "--brand-ink-2:#1E2A3D",
    "darkest accent":       "--ink-deep:#090E17",
    "safety orange":        "--orange:#FF5A1F",
    "orange hover":         "--orange-dk:#B23800",
    "steel teal":           "--teal:#0E8C7B",
    "error red":            "--red:#E5484D",
    // Deepened from #F7F8FA on 3 Dec 2026: --paper (still #F7F8FA) now
    // sits a step ABOVE the canvas, so table headers and resting fields
    // read as paper instead of as holes in the page.
    "canvas":               "--bg:#F1F4F8",
    "card border":          "--line:#D7DEE8",
    "primary ink":          "--text:#0F1826",
    "secondary ink":        "--muted:#5A6577",
    "table divider":        "--divider:#E7ECF2",
    "row hover":            "--row-hover:#F7F8FA",
    "sidebar text":         "--side-text:#B8C4D4",
    "sidebar muted text":   "--side-muted:#8C98AA",
  };
  const missing = Object.entries(want).filter(([, decl]) => !css.includes(decl)).map(([n]) => n);
  ok("2a every one of the fifteen tokens carries its exact value",
     missing.length === 0, `wrong or missing: ${missing.join(", ")}`);
  ok("2b CANARY: this check can fail -- a hex nobody chose is not in the sheet",
     !css.includes("--line:#D7DEE9"));
  // The sidebar is dark in BOTH themes, so its three colours must not be
  // among the tokens the dark blocks redefine.
  const darkBlocks = css.split('prefers-color-scheme: dark').slice(1).join('') +
                     css.split(':root[data-theme="dark"]').slice(1).join('');
  ok("2c the sidebar's own colours are not flipped by the dark theme",
     !/--side-text:|--side-muted:|--ink-deep:|--brand-ink:/.test(darkBlocks));
}

console.log("\n3. THE MOVE DROPPED NOTHING");
{
  const open = page.indexOf('<aside id="officeSide">');
  // The FIRST close after the sidebar opens, not the page's only one: the
  // Schedule tab has an aside of its own now, and counting </aside> over the
  // whole page said "two sidebars" about a page with one. The real statement
  // is that this aside closes before anything else opens one.
  const close = page.indexOf("</aside>", open);
  const aside = open > 0 && close > open ? page.slice(open, close) : "";
  ok("3a there is exactly one sidebar and it closes",
     count('<aside id="officeSide">') === 1 && close > open && aside.length > 500 &&
     aside.indexOf("<aside", 1) < 0,   // the slice opens with the tag itself
     `${aside.length} bytes between the tags`);

  ok("3b the brand anchor moved INTO it, same id and same title key",
     count('id="brandHome"') === 1 && aside.includes('id="brandHome"') &&
     aside.includes('data-t-title="brandHomeTitle"'),
     `${count('id="brandHome"')} anchors; inside the aside: ${aside.includes('id="brandHome"')}`);

  ok("3c the whole tab strip moved into it",
     count('<div class="tabs">') === 1 && aside.includes('<div class="tabs">'));

  // The real question. Counting the strip is not the same as counting the
  // tabs: a nav-group left behind in .wrap would still render, just in the
  // wrong place, and every other gate would stay green.
  const TABRE = /<button class="tab(?: [a-z]+)*" data-tab="([a-z]+)"/g;
  const allTabs = [...page.matchAll(TABRE)].map(m => m[1]);
  const inSide = [...aside.matchAll(TABRE)].map(m => m[1]);
  /* SEVEN PLACES TO BE. Eight destinations left this column on 5 Dec 2026, so
     "every tab is in the aside" is no longer the invariant -- but "a tab is in
     the aside OR in a view bar, and nowhere else" is, and it is the one that
     catches a nav-group left behind in .wrap, which was the original fear.
     No " -- " in these labels: the harness joins a label to its detail with
     that, so a label carrying one is indistinguishable from a detail. */
  const bars = [...page.matchAll(/<div class="vbar" data-ws="([a-z]+)"[\s\S]*?<\/div>/g)];
  const inBars = bars.flatMap(([b]) => [...b.matchAll(TABRE)].map(m => m[1]));
  ok("3d the column holds its nine buttons and nothing more",
     // Nine since 12 Dec 2026: Messages (crew chat), hidden like Mail until the server has it.
     inSide.length === 9,
     `${inSide.length} in the aside: ${inSide.join(",")}`);
  ok("3e and every OTHER tab on the page is in a view bar, none loose in .wrap",
     inSide.length + inBars.length === allTabs.length,
     `${inSide.length} aside + ${inBars.length} bars, ${allTabs.length} on the page`);
  /* Mail is the eighth button and is not a destination you choose: it is
     hidden until can_use_company_mail answers true. Six visible + Mail +
     Reports/Settings pinned is the "seven" the brief asked for. */
  ok("3f two groups now, no headings over them, and the pinned pair is last",
     count('class="nav-group" data-group="main"') === 1 &&
     count('class="nav-group nav-pinned" data-group="pinned"') === 1 &&
     count('class="nav-head"') === 0 &&
     aside.indexOf('data-group="pinned"') > aside.indexOf('data-group="main"'),
     `${count('class="nav-head"')} headings left`);

  /* THE VIEW BARS. Four of them, one per workspace with more than one view,
     and the panel ids they name have to be the panel ids switchTab knows --
     a data-tab is a key into four things at once. */
  const panels = [...page.matchAll(/id="tab-([a-z]+)"/g)].map(m => m[1]);
  ok("3g four bars, and every view they offer has a panel behind it",
     bars.length === 4 &&
     bars.map(m => m[1]).join(",") === "jobs,materials,crew,settings" &&
     inBars.every(t => panels.includes(t)),
     `${bars.length} bars: ${bars.map(m => m[1]).join(",")}; orphans ` +
     inBars.filter(t => !panels.includes(t)).join(",")) ;
  ok("3h every panel is still reachable from one of the two",
     panels.every(p => inSide.includes(p) || inBars.includes(p)),
     `unreachable: ${panels.filter(p => !inSide.includes(p) && !inBars.includes(p)).join(",")}`);
  /* The bar buttons KEEP class="tab" on purpose: applyPlanGates hides a
     destination with querySelector('.tab[data-tab=X]'), switchTab redirects
     off a plan-hidden tab, and one listener per .tab turns a click into
     switchTab(dataset.tab). A new class would have left Pipeline and
     Production reachable on a Solo plan that does not include them. */
  ok("3i a bar button is still a .tab, so the plan gate and the click still find it",
     bars.every(([b]) => /<button class="tab vtab" data-tab=/.test(b)),
     "a view the plan gate cannot see is a view Solo can still open");
  /* Map is the exception and must NOT be a .tab: it opens a box inside the
     Jobs panel, and the per-.tab listener would call switchTab(undefined). */
  ok("3j and Map, which is not a panel, is deliberately not one",
     /<button type="button" class="vtab" id="vtabMap">/.test(page) &&
     !/class="tab(?: [a-z]+)*" id="vtabMap"/.test(page) &&
     !/id="vtabMap"[^>]*data-tab=/.test(page));
  ok("3k the same key is never in two bars, only ever in the column as well",
     new Set(inBars).size === inBars.length &&
     inBars.filter(t => inSide.includes(t)).join(",") === "jobs,materials,crew,settings",
     `bars: ${inBars.join(",")}`);

  ok("3l CANARY: the slice really is a slice -- the top bar's title is NOT in it",
     !aside.includes('id="topTitle"') && page.includes('id="topTitle"'));
}

console.log("\n4. THE LOUD BUTTON DEFERS TO THE CONTROL THAT EXISTS");
/* The sidebar's orange CTA is gone (5 Dec 2026) and the header's + New menu
   is the one filled button. What has to survive that move is not the button:
   it is the rule that NOTHING here creates anything itself. Each item routes
   through the control that already exists and is already gated. */
ok("4a the header menu's job item is the + New hook, not a second copy",
   /<button type="button" class="hmenu-item" role="menuitem" data-new="job"/.test(page) &&
   count('data-new="job"') === 1);
ok("4b so one delegated listener handles it and syncNewMenu hides it with the rest",
   has("e.target.closest('[data-new]')") && has("document.querySelectorAll('[data-new]')"));
ok("4c and the page still calls $('newJob').click() exactly once",
   count("$('newJob').click()") === 1);
/* THE REASON #newJob STAYS A BUTTON IN THE JOBS PANEL. The crew read-only
   sweep disables that id, and a disabled button's .click() does nothing --
   so the header's Job item inherits the crew gate by routing through it.
   Delete the button and the menu opens the wizard for a crew login. */
ok("4d and the control it routes through is the one the crew sweep disables",
   /'saveSettings','newJob','newEmp'/.test(page) &&
   count('id="newJob"') === 1);
ok("4e the CTA that used to be in the column is gone, markup and CSS together",
   count('id="sideNewJob"') === 0 && !/#sideNewJob/.test(css),
   "a rule for an element that no longer exists is a rule nobody can test");

console.log("\n5. WHERE YOU ARE, IN THE BAR");
ok("5a the title is read from whichever tab is active",
   has("tabs.querySelector('.tab.on')"));
ok("5b from the tab's translated label, so it follows the language picker",
   has("on.querySelector('[data-t]')"));
ok("5c and an observer keeps it true after a switch or a language change",
   /new MutationObserver\(syncTitle\)\.observe\(tabs/.test(page) &&
   /attributeFilter: \['class'\]/.test(page));
ok("5d the Email tab's unread count is not mistaken for the section's name",
   has("would read \"Email12\""));

console.log("\n6. THE DRAWER");
ok("6a off canvas by default below the sidebar breakpoint",
   /@media \(max-width:1023\.98px\)\{[\s\S]{0,400}#officeSide\{[^}]*transform:translateX\(-100%\)/.test(css));
ok("6b and on canvas when it is open", /#officeSide\.open\{transform:none\}/.test(css));
// The position must survive a browser that runs no animation.
ok("6c the position does not depend on the transition running",
   /@media \(prefers-reduced-motion:reduce\)\{#officeSide\{transition:none\}\}/.test(css));
ok("6d the button, the scrim and Escape all close it",
   has("btn.addEventListener('click', () => setDrawer(!side.classList.contains('open')))") &&
   has("scrim.addEventListener('click', () => setDrawer(false))") &&
   has("if (e.key === 'Escape') setDrawer(false)"));
ok("6e choosing a section closes it too, on capture so a stopped event cannot trap it",
   /tabs\.addEventListener\('click'[\s\S]{0,90}setDrawer\(false\); \}, true\)/.test(page));
ok("6f the button says whether it is open, for anyone not looking at it",
   has("btn.setAttribute('aria-expanded', open ? 'true' : 'false')") &&
   /id="officeMenuBtn"[\s\S]{0,180}aria-controls="officeSide"/.test(page));
ok("6g and neither the button nor the scrim exists on a desktop width",
   /@media \(min-width:1024px\)\{[\s\S]{0,400}#officeMenuBtn\{display:none\}/.test(css));

console.log("\n7. THE SHELL IS INSIDE #app, SO IT CANNOT APPEAR OVER THE SIGN-IN FORM");
{
  const appStart = page.indexOf('<div id="app">');
  const wrapStart = page.indexOf('<div class="wrap">', appStart);
  const shell = page.slice(appStart, wrapStart);
  ok("7a the sidebar, the drawer button and the scrim all sit inside it",
     appStart > 0 && wrapStart > appStart &&
     shell.includes('id="officeMenuBtn"') && shell.includes('id="officeSide"') &&
     shell.includes('id="officeScrim"'));
  ok("7b and #app is still hidden until boot decides who is signed in",
     /#app\{display:none\}/.test(css));
}

console.log("\n8. FLAT, SINGLE ELEVATION");
/* Still ONE elevation -- it is just not zero for the two surfaces that
   have to read as objects. The shared rule below is what makes it one:
   sheets, calendar summaries and the mail-account rows stay flat, and
   .panel/.stat take a single hairline shadow from --elev, which is the
   only shadow value in the sheet. */
ok("8a cards are a 6px radius and the shared rule still zeroes the shadow",
   /\.panel,\.stat,\.sheet,\.cal-sum div,\.ms-acct\{border-radius:6px;box-shadow:none\}/.test(css));
ok("8a2 panels and KPI tiles then lift by exactly one token, defined in both themes",
   /\.panel,\.stat\{box-shadow:var\(--elev\)\}/.test(css) &&
   /--elev:0 1px 2px rgba\(15,24,38,\.05\)/.test(css) &&
   (css.match(/--elev:/g) || []).length === 3,
   `${(css.match(/--elev:/g) || []).length} --elev definitions, want 3 (light + two dark)`);
/* First written as "no literal shadow anywhere in the sheet", which was
   never true and never meant to be: the today marker, two menus, two
   dropdowns and the toast are floating things, and a floating thing casts a
   shadow. The claim that belongs here is about CARD surfaces -- the rules
   that mention .panel, .stat, .sheet or .auth may only ever say `none` or
   `var(--elev)`, so one token stays the only card elevation in the page. */
{
  /* Split on `}` rather than one big regex: a selector list cannot be matched
     backwards past the previous rule's brace, and the first attempt here
     found zero rules while reporting zero offenders -- an empty sweep reads
     exactly like a clean one. The count is asserted for that reason. */
  const cardRules = css.split("}")
    .map(p => p.split("{"))
    .filter(x => x.length >= 2)
    .map(x => ({ sel: x[0].trim(), dec: x.slice(1).join("{") }))
    .filter(r => r.dec.includes("box-shadow:") &&
                 /(^|[\s,])\.(panel|stat|sheet|auth)\b/.test(r.sel));
  const literal = cardRules.filter(r => !/box-shadow:(none|var\(--elev\))/.test(r.dec));
  ok("8a3 CANARY: every card rule's shadow is none or --elev, and there are some",
     cardRules.length === 5 && literal.length === 0,
     `${cardRules.length} card rules (want 5), ${literal.length} with a literal shadow: ` +
     literal.map(r => (r.sel + "{" + r.dec).slice(0, 70).replace(/\s+/g, " ")).join(" | "));
}
ok("8b no thick left accent bar is left on the setup panel",
   !/id="setupPanel" style="display:none;border-left:3px/.test(page));
ok("8c table headers are a quiet uppercase 12px (the text floor, a382) on the canvas colour",
   /th\{background:var\(--paper\);font-size:12px/.test(css));
ok("8d rows are divided by the divider token, not the card border",
   /td\{[^}]*border-bottom:1px solid var\(--divider\)/.test(css));
/* STATUS IS STILL METADATA, and on 3 Dec 2026 it got its ground back.
   The morning's restyle stripped the lozenge to a bare coloured word; the
   owner read a thirty-row table and could not find a state in it. What
   replaced it is a compact tint with a 6px dot -- and the dot is
   currentColor, which is the point: the five states keep the exact hexes
   they already carry in all three theme forms, so this adds no sixth
   value that could drift, and the earlier dark-theme rules that used to
   outrank a bare .pill.DRAFT no longer have to be fought at all --
   nothing here touches background or color. */
ok("8e the five statuses are one compact tinted badge rule, not five",
   /\.pill\.DRAFT,\.pill\.SENT,\.pill\.ACCEPTED,\.pill\.COMPLETED,\.pill\.DECLINED\{\s*display:inline-flex;align-items:center;gap:6px;border-radius:6px;/.test(css));
ok("8f each carries a 6px dot in its own text colour, so both themes follow",
   /\.pill\.DECLINED::before\{\s*content:"";flex:none;width:6px;height:6px;border-radius:50%;background:currentColor\}/.test(css));
ok("8f2 and the badge rule sets no colour of its own, so the tints survive",
   !/\.pill\.DRAFT,\.pill\.SENT,\.pill\.ACCEPTED,\.pill\.COMPLETED,\.pill\.DECLINED\{[^}]*(background:(?!none)|[^-]color:)/.test(css));
ok("8f3 the per-state tints are still there, all three theme forms",
   /\.pill\.DECLINED\{background:#FBD3D4;color:#8C1114\}/.test(css) &&
   /:root\[data-theme="dark"\] \.pill\.DECLINED\{background:#3E1A1A/.test(css) &&
   /:root:not\(\[data-theme="light"\]\) \.pill\.DECLINED\{background:#3E1A1A/.test(css));
ok("8f4 CANARY: the old flattening really is gone, not merely outranked",
   !/\.pill\.DECLINED\{\s*background:none/.test(css) && !css.includes("background:none;border-radius:0;padding:0"));
ok("8g while the Email tab's unread count stays a badge (on the CTA pair since cycle 13, a333)",
   /\.tab \.mail-badge,\.pill\.mail-badge\{background:var\(--cta\);color:var\(--on-cta\)/.test(css));
/* MONEY IN A TABLE IS A COLUMN. `.num` already said so and already existed;
   it was simply on 7 of the 32 cells that render money(). This asks the
   question of the templates rather than of the stylesheet, so a new table
   added next month with a bare <td>${money(...)}</td> fails here instead of
   quietly printing a proportional figure in a column of monospaced ones. */
{
  const cells = [...page.matchAll(/<td\b([^>]*)>((?:[^<]|<(?!\/td))*)/g)];
  const moneyCells = cells.filter(([, , b]) => /\bmoney\(|\bmoneyBreakdown\(/.test(b));
  const bare = moneyCells.filter(([, a]) => !/class="[^"]*\bnum\b/.test(a));
  ok("8h every table cell that renders money is right-aligned and monospaced",
     moneyCells.length >= 30 && bare.length === 0,
     `${bare.length} of ${moneyCells.length} money cells lack class="num": ` +
     bare.slice(0, 3).map(m => m[0].slice(0, 60).replace(/\s+/g, " ")).join(" | "));
  ok("8i CANARY: that sweep really found the money cells, and can tell a bare one",
     moneyCells.length > cells.filter(([, a]) => /\bnum\b/.test(a)).length - 25 &&
     cells.length > 200 &&
     [['<td>${money(x)}', false], ['<td class="num">${money(x)}', true]]
       .every(([s, want]) => /class="[^"]*\bnum\b/.test(s) === want),
     `${moneyCells.length} money cells of ${cells.length} cells`);
}
/* ONE RULE for "this one is selected", shared by the filter chips and the
   Settings sub-tabs, reading two tokens. It began as a dark override per
   component, and the second component had already copied the same hex twice
   before anyone noticed -- which is how 13d below found it. */
ok("8j a selected chip or sub-tab fills from the shared tokens",
   /\.chip\.on,\.set-sub\.on\{background:var\(--sel-on-bg\);border-color:var\(--sel-on-line\);color:#fff\}/.test(css));
ok("8k a field turns white with a navy border on focus, and keeps a focus ring",
   /input:focus-visible,select:focus-visible,textarea:focus-visible\{\s*background:var\(--surface\);border-color:var\(--brand-ink-2\);\s*outline:2px solid/.test(css));

console.log("\n9. A CUSTOMER'S PAPERWORK PRINTS AS PAPER");
{
  const m = css.match(/@media print\{[\s\S]*?\n  \}/);
  const print = m ? m[0] : "";
  ok("9a there is a print block", print.length > 200, `${print.length} bytes`);
  for (const gone of ["#officeSide", "#officeScrim", "#officeMenuBtn", "header", ".sheet-foot", ".tabs"])
    ok(`9b ${gone} does not go on the paper`, new RegExp(gone.replace(".", "\\.") + "[,\\s]").test(print));
  ok("9c the ground is white and the offset is gone",
     /background:#fff!important/.test(print) && /padding-left:0!important/.test(print));
  ok("9d and an open quote sheet lies flat instead of printing as a modal",
     /\.overlay\{position:static!important/.test(print));
}

console.log("\n10. THE TWO NEW KEYS ARE IN ALL THREE LANGUAGES");
for (const k of ["officeSub", "newJobCta"])
  ok(`10a ${k} is defined three times, once per table`, count(`${k}:'`) === 3,
     `${count(`${k}:'`)} definitions`);
ok("10b and none of the three is the English copied over",
   count("officeSub:'Web Office'") === 1 && count("newJobCta:'+ New Job'") === 1);

console.log("\n11. THE OFFSET BELONGS TO A PAGE THAT HAS A SIDEBAR");
/* The bug this section exists for: the desktop rule was on bare `body`, so
   the sign-in card -- drawn with #app still display:none and no sidebar on
   screen -- sat 240px right of centre on every desktop. It had been that way
   since the sidebar landed, and no gate here asked, because every check in
   this file reads the SIGNED-IN page. */
{
  ok("11a the 240px offset is conditional, and nothing still sets it on bare body",
     /body\.signed-in\{padding-left:240px\}/.test(css) &&
     !/\n\s*body\{padding-left:240px\}/.test(css));
  ok("11b the drawer button's gutter is conditional too, for the mobile sign-in",
     /body\.signed-in header\{padding-left:62px\}/.test(css));
  // Five places write $('app').style.display. The class must not be set at
  // any of them -- that is the drift a sixth one would introduce.
  /* Exactly five, and the number is asserted: the first run of this check
     read SIX, because the observer's own comment quoted the call it was
     describing and a quotation is indistinguishable from a call site. If a
     real sixth writer appears this goes red, which is the point -- the class
     must stay derived rather than gain a sixth place to be forgotten. */
  const writers = (page.match(/\$\('app'\)\.style\.display/g) || []).length;
  ok("11c the class is DERIVED by watching #app, not set at each display write",
     writers === 5 &&
     page.includes("new MutationObserver(syncSignedIn).observe(appEl,") &&
     page.includes("getComputedStyle(appEl).display !== 'none'") &&
     !/classList\.(add|toggle)\('signed-in'[^)]*\)\s*;?\s*\n[\s\S]{0,40}\$\('app'\)\.style/.test(page),
     `${writers} writes of $('app').style.display`);
  ok("11d and it is read from the computed style, so the CSS rule counts too",
     /attributeFilter: \['style', 'class', 'hidden'\]/.test(page));
  ok("11e CANARY: the sign-in card is still OUTSIDE #app, which is why it needed this",
     page.indexOf('<div class="auth" id="auth">') < page.indexOf('<div id="app">'));
}

console.log("\n12. THE SIGN-IN CARD SAYS WHOSE OFFICE IT IS");
ok("12a a badge and a wordmark, in markup rather than an image request",
   /<span class="auth-badge" aria-hidden="true">FF<\/span>/.test(page) &&
   /<span class="auth-name">FenceFlowApp<\/span>/.test(page));
// Reusing officeSub rather than adding a key: it is already defined three
// times (section 10), and applyStaticText uses querySelectorAll, so both
// elements carrying the key are filled.
ok("12b the subtitle borrows an EXISTING key, so no language gained a gap",
   /<span class="auth-where" data-t="officeSub">/.test(page) &&
   count("officeSub:'") === 3 &&
   /document\.querySelectorAll\('\[data-t\]'\)/.test(page));
ok("12c and nothing was put INSIDE a data-t element, which applyStaticText erases",
   !/data-t="officeSub"[^>]*>\s*<[a-z]/.test(page));

console.log("\n13. THE DARK THEME'S OWN CONTRAST");
/* Both of these were given --brand-ink-2, which is FIXED dark navy in both
   themes because the header and the sheet bands need it to be. On the dark
   canvas that made an active filter chip and a focused field navy-on-navy --
   the focus ring, the one thing a keyboard user steers by, was the hardest
   thing on the page to see. Checked in BOTH dark forms: the system-dark one
   and the explicit toggle, because a fix in one reads as done. */
for (const [sel, label] of [['input:focus-visible', 'a focused field shows an orange ring']]) {
  ok(`13a ${label} -- system dark`,
     new RegExp(`:root:not\\(\\[data-theme="light"\\]\\) ${sel}`).test(css));
  ok(`13b ${label} -- explicit toggle`,
     new RegExp(`:root\\[data-theme="dark"\\] ${sel}`).test(css));
}
ok("13c the ring is the brand orange, not another new hex",
   /:root\[data-theme="dark"\] input:focus-visible[\s\S]{0,200}outline:2px solid var\(--orange\)/.test(css));
/* THE SELECTED SURFACE IS STATED ONCE PER THEME FORM, as a token, and
   nowhere else. This check first asked for exactly two literal #263854 and
   got FOUR: the Settings sub-tabs had copied the dark override instead of
   sharing it, three days after the override was written. The duplication was
   the finding; the token pair is the fix, and these two counts are what stop
   a third component copying it again. */
/* It asks the stylesheet what the dark value IS, rather than naming it.
   Written as the literal #263854, this check went red the day that colour
   was measured at 1.32:1 against an unselected chip and replaced -- not
   because a component had copied the hex again, which is the whole
   finding, but because the palette had legitimately moved. A guard that
   fails on the fix it was meant to allow gets loosened by whoever is
   holding the fix. */
const darkSel = (css.match(/--sel-on-bg:(#[0-9A-Fa-f]{3,8});--sel-on-line:#FF7A45/) || [])[1];
const litUses = darkSel ? (css.match(new RegExp(darkSel, "g")) || []).length : -1;
ok("13d the selected surface is a token, not a hex repeated per component",
   (css.match(/--sel-on-bg:/g) || []).length === 3 && litUses === 2,
   `${(css.match(/--sel-on-bg:/g) || []).length} token definitions (want 3), ` +
   `dark value ${darkSel}, ${litUses} literal uses (want 2, both of them those definitions)`);
ok("13e and in the light theme it is still the navy it always was",
   /--sel-on-bg:#1E2A3D;--sel-on-line:#1E2A3D/.test(css));
ok("13f CANARY: both dark forms give it the same value, not just one of them",
   !!darkSel &&
   (css.match(new RegExp(`--sel-on-bg:${darkSel};--sel-on-line:#FF7A45`, "g")) || []).length === 2,
   `${darkSel}: ${darkSel ? (css.match(new RegExp(`--sel-on-bg:${darkSel};--sel-on-line:#FF7A45`, "g")) || []).length : 0} dark definitions`);

console.log("\n14. NO RAW HEX IS LEFT ON A BAND OR A TILE");
ok("14a the sandbox strip takes the warn tokens, so it is readable in dark",
   !page.includes("#fff3cd") && !page.includes("#5a4500") &&
   /id="sandboxStrip"[\s\S]{0,220}background:var\(--warn-bg\)/.test(page));
/* The logo tile is the ONE place that must not follow the theme: a customer
   logo is often a dark wordmark on a transparent ground, and on a dark tile
   it disappears. Tokenised so there is one place to change it -- and the
   token is deliberately the same value in all three theme forms. */
ok("14b every logo tile reads one token instead of an inline white",
   (page.match(/background:var\(--logo-tile\)/g) || []).length === 3 &&
   !/style="[^"]*background:#fff[;"]/.test(page),
   `${(page.match(/background:var\(--logo-tile\)/g) || []).length} tiles`);
ok("14c and that token is the same in every theme form, on purpose",
   (css.match(/--logo-tile:#ffffff/g) || []).length === 3,
   `${(css.match(/--logo-tile:#ffffff/g) || []).length} definitions, want 3`);

console.log("\n15. A GLYPH PER SECTION, AND THE COLUMN AS A RAIL");
{
  const sideOpen = page.indexOf('<aside id="officeSide">');
  const sideEnd = page.indexOf("</aside>");
  const col = page.slice(sideOpen, sideEnd);
  const tabBtns = [...col.matchAll(/<button class="tab(?: [a-z]+)*" data-tab="([a-z]+)"[^>]*>([\s\S]*?)<\/button>/g)];
  ok("15a every tab in the column carries one 16px glyph",
     tabBtns.length === 9 &&
     tabBtns.every(([, , inner]) => (inner.match(/<svg class="ti" viewBox="0 0 16 16"/g) || []).length === 1),
     `${tabBtns.filter(([, , i]) => !i.includes('<svg class="ti"')).length} of ${tabBtns.length} without one`);

  /* THE DEFECT THIS WHOLE SHAPE EXISTS TO AVOID, and it is silent:
     applyStaticText() does `el.textContent = tr(k)` on every [data-t], so an
     <svg> inside a [data-t] element is DESTROYED on load -- not at build, not
     in a console, just an icon that is never there. Every label key therefore
     has to sit on a span INSIDE the button, which is how the Email tab always
     did it. A tab whose key went back onto the button would still render, and
     would lose its icon the first time a language was applied. */
  const keyOnButton = tabBtns.filter(([whole]) => /<button class="tab(?: [a-z]+)*" data-tab="[a-z]+"[^>]*\sdata-t="/.test(whole));
  ok("15b and NO tab carries data-t on the button, where it would erase the glyph",
     keyOnButton.length === 0,
     keyOnButton.map(m => m[1]).join(", "));
  ok("15c each still has its label key, on a span inside",
     tabBtns.every(([, , inner]) => /<span data-t="tab[A-Za-z]+">/.test(inner)),
     `${tabBtns.filter(([, , i]) => !/<span data-t="tab/.test(i)).length} without one`);
  ok("15d CANARY: that sweep can tell the two shapes apart",
     /<button class="tab(?: [a-z]+)*" data-tab="[a-z]+"[^>]*\sdata-t="/.test('<button class="tab" data-tab="x" data-t="k">L</button>') &&
     !/<button class="tab(?: [a-z]+)*" data-tab="[a-z]+"[^>]*\sdata-t="/.test('<button class="tab" data-tab="x"><svg class="ti"/><span data-t="k">L</span></button>'));
  // One grid and one stroke weight, or it is fifteen borrowed pictures.
  ok("15e one stroke rule serves all of them, from currentColor",
     /#officeSide \.tab \.ti\{flex:none;width:16px;height:16px;stroke:currentColor;fill:none;\s*stroke-width:1\.5/.test(css));
}

console.log("\n16. THE RAIL IS SMALLER, NOT QUIETER TO A SCREEN READER");
ok("16a the labels are clipped out of the picture, never display:none",
   /body\.side-collapsed #officeSide \.tab > span:not\(\.mail-badge\),[\s\S]{0,320}clip-path:inset\(50%\)/.test(css) &&
   !/body\.side-collapsed[^{]*\{[^}]*display:none[^}]*\}[\s\S]{0,40}span/.test(css));
ok("16b the column and the document's offset narrow together",
   /body\.side-collapsed #officeSide\{width:64px\}/.test(css) &&
   /body\.signed-in\.side-collapsed\{padding-left:64px\}/.test(css));
ok("16c and that offset is STILL gated on signed-in, like the 240px one",
   !/\n\s*body\.side-collapsed\{padding-left:64px\}/.test(css));
ok("16d collapsing is desktop only -- below 1024px the column is already a drawer",
   /#sideCollapse\{display:none\}/.test(css) &&
   /@media \(min-width:1024px\)\{\s*#sideCollapse\{display:flex\}/.test(css));
ok("16e the choice is remembered, and read before the first paint of the class",
   page.includes("const KEY = 'ff_side_collapsed'") &&
   /localStorage\.getItem\(KEY\) === '1'[\s\S]{0,260}paint\(\);/.test(page));
ok("16f the button says whether the column is open",
   /btn2\.setAttribute\('aria-expanded', on \? 'false' : 'true'\)/.test(page) &&
   /id="sideCollapse"[\s\S]{0,160}aria-controls="officeSide"/.test(page));
/* The rail used to have a CTA to shrink. It has not since 5 Dec 2026, and
   what matters now is that the rail did not keep its special-case rules for
   it -- see 4e -- and that the thing it DOES still have to shrink, the
   pinned pair at the foot, stays reachable when the column is 64px wide. */
ok("16g the pinned pair survives the rail, labels clipped like the rest",
   /#officeSide \.nav-pinned\{margin-top:auto/.test(css) &&
   !/body\.side-collapsed[^{]*\.nav-pinned[^{]*\{[^}]*display:none/.test(css));

console.log("\n17. ONE PRIMARY BUTTON ON THE PAGE");
/* The count is the invariant, not the location. It moved to the header on
   5 Dec 2026; there is still exactly one filled button, it still keeps its
   three items, and the Jobs panel's own + New Job went grey rather than
   away (4d says why it cannot go away). */
ok("17a the header's quick-create is the filled one, and keeps its three items",
   /class="btn btn-sm" id="newBtn"/.test(page) &&
   !/btn-ghost" id="newBtn"/.test(page) &&
   count('class="hmenu-item" role="menuitem" data-new=') === 3);
ok("17b nothing else in the bar is a filled .btn",
   !/class="btn btn-sm" id="(refresh|acctBtn)"/.test(page) &&
   !/class="btn" id="(refresh|acctBtn)"/.test(page));
ok("17c and the Jobs panel's own create button stopped shouting",
   /class="btn btn-sm btn-grey" id="newJob"/.test(page));
/* CANARY FOR 17a. "exactly one filled button" is a claim about the whole
   page, and a regex per id cannot make it. This counts them: a .btn with no
   modifier class is filled, and there must be one in the header bar. */
{
  const barOpen = page.indexOf('<header>');
  const bar = page.slice(barOpen, page.indexOf('</header>', barOpen));
  const filled = [...bar.matchAll(/class="btn(?: btn-sm)?" id="([a-zA-Z]+)"/g)].map(m => m[1]);
  ok("17d CANARY: counted, not asserted -- one filled button in the bar",
     filled.length === 1 && filled[0] === 'newBtn',
     `filled in the bar: ${filled.join(",") || "none"}`);
}

console.log("\n18. THE SEARCH KEYSTROKE");
ok("18a Ctrl+K on Windows, Cmd+K on a Mac, from one handler",
   /if \(!\(mac \? e\.metaKey : e\.ctrlKey\)/.test(page) &&
   /e\.key !== 'k' && e\.key !== 'K'/.test(page));
/* Guarded on the box being VISIBLE, not merely present: before sign-in there
   is nothing to search, and a shortcut that focuses a hidden field has
   swallowed the browser's own Ctrl+K for nothing. */
ok("18b and it does nothing at all before sign-in",
   /if \(getComputedStyle\(box\)\.display === 'none'\) return;/.test(page));
ok("18c the hint is a picture of a keystroke, not a control in the way",
   /<kbd class="osearch-kbd" id="osearchKbd" aria-hidden="true">/.test(page) &&
   /\.osearch-kbd\{[^}]*pointer-events:none/.test(css) &&
   /\.osearch-wrap input\{padding-right:64px\}/.test(css));
ok("18d it gets out of the way of what you type, on its own listener",
   /box\.classList\.toggle\('has-text', !!inp\.value\)/.test(page) &&
   /\.osearch-wrap\.has-text \.osearch-kbd\{opacity:0\}/.test(css));

console.log("\n19. APPEARANCE IN ONE CLICK, WITHOUT LYING TO THE MENU");
ok("19a the toggle goes through setTheme, the only writer of ff_theme",
   /tbtn\.addEventListener\('click'[\s\S]{0,420}setTheme\(next\);/.test(page) &&
   count('localStorage.setItem("ff_theme"') === 1);
ok("19b and puts the account menu's picker in step",
   /setTheme\(next\);\s*\n\s*const tp = document\.getElementById\('themePicker'\);\s*\n\s*if \(tp\) tp\.value = next;/.test(page));
ok("19c system is still reachable, in the picker that can offer three states",
   /<option value="system" data-t="themeSystem">/.test(page));
ok("19d the collapse tooltip is defined in all three languages",
   count("sideCollapseTitle:'") === 3,
   `${count("sideCollapseTitle:'")} definitions`);
ok("19e and none of the three is the English copied over",
   count("sideCollapseTitle:'Collapse the sidebar'") === 1);

console.log("\n20. SEVENTEEN HEADINGS BECOME SIX QUESTIONS");
{
  const open = page.indexOf('<div id="tab-settings"');
  const close = page.indexOf('<div id="tab-billing"', open);
  const set = open > 0 && close > open ? page.slice(open, close) : "";
  const panels = [...set.matchAll(/<div class="panel"([^>]*)>/g)].map(m => m[1]);
  /* ELEVEN, and every one of them tagged. An untagged panel is not hidden by
     any sub-tab, so it would appear under all six -- which looks like a layout
     bug and reads like a feature. The count is asserted because the number is
     how a panel added next month announces itself here, and it did exactly
     that: it went red the moment the data-export panel landed. Was 10; the
     eleventh is data-set="alerts", the "& Data" half of that tab's name. The
     fourteenth is what the crew sees on a job (a641). The fifteenth is
     location at clock in and out (a721), tagged "look" beside it. */
  ok("20a every settings panel is tagged with the group it belongs to",
     panels.length === 15 && panels.every(a => /\bdata-set="(brand|look|est|pay|mail|alerts)"/.test(a)),
     `${panels.filter(a => !/data-set=/.test(a)).length} untagged of ${panels.length}`);
  ok("20b all six groups exist and each has at least one panel",
     ["brand", "look", "est", "pay", "mail", "alerts"].every(g =>
       panels.some(a => a.includes(`data-set="${g}"`)) &&
       set.includes(`data-set-go="${g}"`)));

  /* THE CHOICE THE WHOLE SECTION RESTS ON. Four of these panels carry their
     own inline display:none from a permission or a plan gate. The sub-tab
     HIDES THE OTHERS from the stylesheet and never SHOWS the active one, so
     a gated panel's inline rule still has the last word. A "show" rule would
     need !important and would un-gate all four -- payment methods, the
     mailbox, the test-data switch and the dismissed reminders. */
  ok("20c a sub-tab hides the other groups and never un-hides its own",
     /#tab-settings\[data-sub="brand"\]  > \.panel\[data-set\]:not\(\[data-set="brand"\]\)/.test(css) &&
     /\{\s*display:none!important\}/.test(css) &&
     !/#tab-settings\[data-sub[^{]*\{[^}]*display:(block|revert|flex)/.test(css));
  ok("20d CANARY: the four gated panels still carry their own inline rule",
     ["payMethodsPanel", "mailSettingsPanel", "showTestPanel", "setupHiddenPanel"]
       .every(id => new RegExp(`id="${id}"[^>]*style="display:none"`).test(set)),
     ["payMethodsPanel", "mailSettingsPanel", "showTestPanel", "setupHiddenPanel"]
       .filter(id => !new RegExp(`id="${id}"[^>]*style="display:none"`).test(set)).join(", "));

  /* A tab that opens an empty page is the same broken promise as a button
     that does nothing -- and it is the NORMAL case here, not an edge one:
     Payments and Email each have exactly one panel and both are gated. */
  ok("20e a group whose every panel is gated off hides its own button",
     page.includes("b.hidden = !ok;") &&
     page.includes("el.style.display !== 'none'"));
  ok("20f and an open group gated away underneath you falls back, never blank",
     /if \(!live\(active\) && first\) \{ active = first; setSettingsSub\(active\); \}/.test(page));
  /* ONE observer, over the subtree. The first version used one per panel and
     this check could not tell them apart -- a canary that disabled only the
     container one still passed. Worse than the blind spot: a panel added to
     this tab later would never have been given an observer, and its group's
     button would have been wrong with nothing to say so. The count is
     asserted so it cannot quietly become per-panel again. */
  ok("20g which is kept true by watching the panels rather than being told",
     (page.match(/new MutationObserver\(syncSettingsSubtabs\)/g) || []).length === 1 &&
     /new MutationObserver\(syncSettingsSubtabs\)\.observe\(box, \{\s*childList: true, subtree: true, attributes: true, attributeFilter: \['style'\],\s*\}\)/.test(page),
     `${(page.match(/new MutationObserver\(syncSettingsSubtabs\)/g) || []).length} observers, want 1`);
  ok("20h the bar is a real tablist, with arrow keys and aria-selected",
     /id="setSubs" role="tablist"/.test(page) &&
     /e\.key !== 'ArrowRight' && e\.key !== 'ArrowLeft'/.test(page) &&
     (set.match(/aria-selected=/g) || []).length === 6);
  ok("20i the chosen group is remembered",
     page.includes("localStorage.setItem('ff_set_sub', g)"));
}

console.log("\n21. APPEARANCE WHERE PEOPLE LOOK FOR IT, AND UNSAVED WORK SAID OUT LOUD");
/* Both pickers are MIRRORS, not second implementations: each writes through
   the function that already owns the setting and then puts its twin in step,
   so there is one answer given in whichever of the two places you looked. */
ok("21a the settings copies write through setTheme and setLang",
   /st\.addEventListener\('change', \(\) => \{ setTheme\(st\.value\); ht\.value = st\.value; \}\)/.test(page) &&
   /sl\.addEventListener\('change', \(\) => \{ setLang\(sl\.value\); \}\)/.test(page));
ok("21b and the header's copies keep the settings ones in step the other way",
   /ht\.addEventListener\('change', \(\) => \{ st\.value = ht\.value; \}\)/.test(page) &&
   /hl\.addEventListener\('change', \(\) => \{ sl\.value = hl\.value; \}\)/.test(page));
ok("21c there is still exactly one writer of ff_theme",
   count('localStorage.setItem("ff_theme"') === 1);
/* SCOPED TO THE SET MAP, AND THE EMAIL BOX, ON PURPOSE. Those are the exact fields saveSettings()
   sends, so the bar cannot claim a field is unsaved that Save would not have
   written, nor miss one that it would. The alert toggles and the payment
   methods save themselves on change; a bar calling them unsaved would be the
   wrong kind of true. */
ok("21d the dirty check reads the same field list that Save writes",
   /\[\.\.\.Object\.keys\(SET\), 's_email'\]\.forEach\(id => \{ const el = \$\(id\); if \(el\) o\[id\] = el\.value; \}\)/.test(page) &&
   /if \(e\.target\.id in SET \|\| e\.target\.id === 's_email'\) settingsDirtyPaint\(\)/.test(page));
ok("21e Discard re-reads the server copy, not the boxes' opening values",
   /\$\('setDirtyDiscard'\)\?\.addEventListener\('click', \(\) => \{ loadSettings\(true\); \}\)/.test(page));
ok("21f Save defers to the button that already exists, so there is one save",
   /\$\('setDirtySave'\)\?\.addEventListener\('click', \(\) => \$\('saveSettings'\)\?\.click\(\)\)/.test(page) &&
   count('id="saveSettings"') === 1);
ok("21g the snapshot is taken after BOTH paths of loadSettings",
   /if \(typeof settingsMarkClean === 'function'\) settingsMarkClean\(\);\n\}\n\nasync function saveSettings/.test(page));
ok("21h and the bar stays down for anyone who could not save anyway",
   /function settingsIsDirty\(\)\{\n  if \(!SET_CLEAN \|\| !canEdit\(\)\) return false;/.test(page) && /bar\.hidden = !settingsIsDirty\(\)/.test(page));
ok("21i the ten new keys are in all three languages",
   ["setSubBrand", "setSubLook", "setSubEst", "setSubPay", "setSubMail", "setSubAlerts",
    "setLookHead", "setLookBody", "setDirtyMsg", "setDirtyDiscard"]
     .every(k => count(`${k}:'`) === 3),
   ["setSubBrand", "setSubLook", "setSubEst", "setSubPay", "setSubMail", "setSubAlerts",
    "setLookHead", "setLookBody", "setDirtyMsg", "setDirtyDiscard"]
     .filter(k => count(`${k}:'`) !== 3).map(k => `${k}=${count(`${k}:'`)}`).join(", "));
ok("21j and none of the thirty is the English copied over",
   count("setSubBrand:'Business & Brand'") === 1 &&
   count("setDirtyMsg:'Unsaved changes'") === 1);

// ======================= 22. THE BELL IS A VIEW, NOT A SECOND FEED ==========

/* The office already computes attentionItems, already knows which are seen,
   already snoozes for three hours and already opens a job. A bell that
   recomputed any of that would be a second answer to the same question and
   would drift from the Needs Attention panel within a month. Every check
   here is aimed at keeping it a VIEW. */

ok("22a the bell reads the array the Needs Attention panel reads",
   /function bellUnreadCount\(\)\{\n\s*return attentionItems\.filter\(it => !isAlertSeen\(it\)\)\.length;/.test(page) &&
   /const all = sortAttentionItems\(attentionItems\.slice\(\)\);/.test(page),
   "it is building its own list, which will disagree with the panel");

/* One definition, two callers: the bell and the Needs Attention panel. It is
   a const arrow, not a declaration -- the check asked for `function` first
   and went red against correct code. */
ok("22b it sorts with the page's own comparator rather than its own",
   count("const sortAttentionItems = ") === 1 &&
   (page.match(/sortAttentionItems\(/g) || []).length === 3 &&
   count("sortAttentionItems(attentionItems.slice())") === 1,
   "a second sort order means the bell and the panel rank the same items " +
   "differently, and the reader cannot tell which is right. Expected one " +
   "definition and two call sites (the bell's and renderAlerts'); found " +
   `${(page.match(/sortAttentionItems\(/g) || []).length} occurrences.`);

ok("22c snoozing is the existing three-hour dismiss, not a fourth state",
   /dismissAlert\(/.test(page) && count("ALERT_SNOOZE_MS") >= 1 &&
   !/BELL_SNOOZE|bellSnoozeMs/i.test(page),
   "the bell invented its own snooze; there is already one");

/* THE FILTER MUST NOT LOSE A DETECTOR. A hand-written topic list quietly
   drops an alert the day a new detector is added: the item still shows under
   All, so nothing looks broken, and the one filter somebody uses to find it
   no longer has it. So compare the two lists rather than trusting the map. */
{
  const defsAt = page.indexOf("const ALERT_DEFS = [");
  let i = page.indexOf("[", defsAt), d = 0, end = -1;
  for (let j = i; j < page.length; j++) {
    if (page[j] === "[") d++;
    else if (page[j] === "]") { d--; if (d === 0) { end = j; break; } }
  }
  const defs = [...page.slice(i + 1, end).matchAll(/key\s*:\s*'([^']+)'/g)].map(m => m[1]);

  const topAt = page.indexOf("const ALERT_TOPIC = {");
  const topEnd = page.indexOf("};", topAt);
  const topicSrc = page.slice(topAt, topEnd);
  const topics = [...topicSrc.matchAll(/([A-Za-z0-9_]+)\s*:\s*'(money|field|dig)'/g)]
    .map(m => m[1]);

  ok("22d both lists were actually found",
     defs.length > 20 && topics.length > 20,
     `ALERT_DEFS=${defs.length} ALERT_TOPIC=${topics.length} -- 22e cannot fail`);

  const unmapped = defs.filter(k => !topics.includes(k));
  ok("22e every detector has a filter topic",
     unmapped.length === 0,
     `these appear under All and under no filter: ${unmapped.join(", ")}. ` +
     `Add each to ALERT_TOPIC when you add the detector.`);

  /* The other direction is a typo check: a topic for a detector that does not
     exist is a line that can never match. 'punch' is the one deliberate
     extra -- renderDash() pushes punch-list items onto the same array with
     no ALERT_DEFS entry. */
  const ghosts = topics.filter(k => !defs.includes(k) && k !== "punch");
  ok("22f and no topic names a detector that does not exist",
     ghosts.length === 0, `misspelled or removed: ${ghosts.join(", ")}`);
}

/* A CONTROL THAT IS NEVER SHOWN. #bellBox ships display:none like every
   other header control, and the first cut of this patch never cleared it:
   the markup, the handlers and the keys were all correct and the bell did
   not exist on screen. Found by grepping for the READER of the flag. */
ok("22g something actually un-hides the bell",
   /\$\('bellBox'\)\.style\.display = '';/.test(page),
   "#bellBox is display:none in the markup and nothing clears it, so none of " +
   "the checks above describe anything a user can see");

ok("22h and it is shown beside the other signed-in header controls",
   /\$\('acctBox'\)\.style\.display = '';\n\s*\$\('newBox'\)\.style\.display = '';\n(?:\s*\/\/[^\n]*\n)*\s*\$\('bellBox'\)\.style\.display = '';/.test(page),
   "shown from somewhere of its own, which will drift from the others");

ok("22i the header's three popovers close each other",
   /if \(typeof bellClose === 'function'\) bellClose\(\);\n\s*\['newMenu', 'acctMenu'\]/.test(page) &&
   /if \(typeof closeHeaderMenus === 'function'\) closeHeaderMenus\(\);/.test(page),
   "the bell and the New menu can be open at the same time");

/* MEASURED AT 390px: the drawer ran 104px off the left edge, clipped, with
   no page scroll to give it away. .hmenu is position:relative, so right:0
   anchored it to the 36px bell BUTTON. Below 640px the wrapper goes static
   and <header> -- already position:sticky, already a containing block --
   takes over, so top:100% is the header's real height however it wraps.
   The first fix measured the header in JS and kept it current with a
   ResizeObserver; forcing the header to 180px showed --hdr-h stuck at 104,
   because nothing held a reference to the observer. This version has no
   moving part to hold. */
ok("22m0 the phone rule exists at all",
   /@media \(max-width:640px\)\{\n\s*#bellBox\{position:static\}/.test(page),
   "without it the drawer hangs off a 36px button in the middle of a narrow " +
   "header and a quarter of it is off-screen");

ok("22m and it anchors to the header, with nothing to measure",
   /#bellBox\{position:static\}\n\s*\.bell-pop\{left:12px;right:12px;width:auto;top:calc\(100% \+ 6px\)/.test(page) &&
   !page.includes("--hdr-h") && !page.includes("syncHeaderHeight"),
   "a measured offset and the observer that kept it current are both back; " +
   "the observer was collectable and silently stopped firing");

ok("22j an empty drawer says which empty it is",
   /bellFilter === 'all' \? tr\('bellEmptyAll'\) : tr\('bellEmptyFiltered'\)/.test(page),
   "'nothing here' under a filter is usually just the filter, and reads as " +
   "good news when it is not");

ok("22k the unread badge is hidden at zero rather than showing a 0",
   /count\.hidden = unread === 0;/.test(page));

/* SCOPED TO renderBell's OWN BODY, for the reason 23d had to be: the same
   three-state block exists in renderAlertPrefs(), so a page-wide check was
   satisfied by the Settings copy while the drawer's own had been gutted. */
{
  const at = page.indexOf("function renderBell(){");
  let i = page.indexOf("{", at), d = 0, end = -1;
  for (let j = i; j < page.length; j++) {
    if (page[j] === "{") d++;
    else if (page[j] === "}") { d--; if (d === 0) { end = j; break; } }
  }
  const bell = at < 0 ? "" : page.slice(i + 1, end);

  ok("22l0 renderBell's body was found",
     bell.length > 500 && bell.includes("bellRows"),
     `body is ${bell.length} chars; 22l would pass over anything`);

  ok("22l the drawer's desktop-alerts switch reads the browser, not a copy",
     /if \(!desktopAlertsSupported\(\)\)/.test(bell) &&
     /Notification\.permission === 'denied'/.test(bell) &&
     /desktopAlertsEnabled\(\)/.test(bell),
     "it caches a state the browser can change behind it, so the drawer and " +
     "Settings would disagree about whether alerts are on");
}

// ============================ 23. THE TOAST IS WIRED AT THE FUNNEL ==========

ok("23a the toast is raised inside msg(), not at the call sites",
   /if \(kind === 'ok' \|\| kind === 'err'\) \{\n\s*if \(typeof showToast === 'function'\) showToast\(shown, kind\);/.test(page),
   "a list of call sites is out of date the day after it is written -- msg() " +
   "is how all of this page's reports are made");

/* The point of the funnel is that it is the ONLY caller. A second call site
   would mean some action toasts twice and the next one not at all. */
{
  /* COUNTED IN CODE, NOT IN PROSE. This asked the whole file and so counted
     a comment that merely NAMED showToast( -- one written, as it happens,
     to explain why the code beside it calls msg() instead. A check that a
     correct explanation can turn red is a check that teaches people to
     stop writing explanations. */
  const codeOnly = page.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const calls = (codeOnly.match(/showToast\(/g) || []).length;
  ok("23b and showToast has exactly one caller plus its definition",
     calls === 2,
     `showToast( appears ${calls} times in code; expected 2 (the definition ` +
     `and the one call inside msg). A second call site is a double toast.`);
  /* CANARY, planted rather than observed: a stripper that removed nothing,
     or that ate the whole file, would both leave this check looking fine.
     Two mentions are added, one in each comment form, and neither may
     reach the count -- while the real definition must survive. */
  const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const planted = strip(page + "\n/* showToast( named in prose */\n// and showToast( again\n");
  ok("23b-canary the stripper drops comments and keeps the code",
     (planted.match(/showToast\(/g) || []).length === calls &&
     codeOnly.includes("function showToast(text, kind){") &&
     codeOnly.length > page.length * 0.5,
     `planted ${(planted.match(/showToast\(/g) || []).length} vs ${calls}; ` +
     `${codeOnly.length} of ${page.length} chars left`);
}

ok("23c an 'info' message is not moved to the corner",
   !/kind === 'info'[^\n]*showToast/.test(page) &&
   /Only 'ok' and 'err'/.test(page),
   "info messages are instructions placed beside the control they are about");

/* SCOPED TO showToast's OWN BODY. The first version of this check asked the
   whole page for /t\.textContent = text;/ and was satisfied by
   `opt.textContent = text;` in an unrelated function 12,000 lines away --
   so swapping the toast to innerHTML passed. The canary caught it. */
{
  const at = page.indexOf("function showToast(text, kind){");
  let i = page.indexOf("{", at), d = 0, end = -1;
  for (let j = i; j < page.length; j++) {
    if (page[j] === "{") d++;
    else if (page[j] === "}") { d--; if (d === 0) { end = j; break; } }
  }
  const raw = at < 0 ? "" : page.slice(i + 1, end);
  /* COMMENTS OUT FIRST. The line beside t.textContent says "never innerHTML",
     so a bare must-not-contain was satisfied by its own explanation and went
     red against correct code. A scanner reads the code, not the note. */
  const body = raw.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");

  ok("23d0 showToast's body was found and its comments stripped",
     body.length > 300 && body.includes("createElement") &&
     !body.includes("never innerHTML"),
     `body is ${body.length} chars; the extractor or the stripper missed`);

  ok("23d the toast carries text, never markup",
     /\bt\.textContent = text;/.test(body) && !/innerHTML/.test(body),
     "it carries database text and error strings straight from the server");
}

ok("23e an error waits to be dismissed; a success tidies itself",
   /if \(kind !== 'err'\) setTimeout\(kill, 2500\);/.test(page),
   "2500 is the same delay the inline message uses, so the two agree");

ok("23f the stack is capped so it cannot grow without bound",
   /while \(box\.children\.length > 6\) box\.firstElementChild\.remove\(\);/.test(page));

ok("23g the sound is off until it is asked for",
   /localStorage\.getItem\('ff_toast_sound'\) === '1'/.test(page) &&
   /function setToastSound/.test(page),
   "a page that beeps unasked is one the volume gets turned down on");

ok("23h and the switch for it has a reader",
   /snd\.onchange = \(\) => setToastSound\(snd\.checked\);/.test(page) &&
   count('id="toastSoundToggle"') === 1,
   "a preference nothing writes, or a writer nothing reads");

ok("23i the stack is announced politely, not over the top of the reader",
   /<div class="toasts" id="toasts" aria-live="polite"/.test(page));

ok("23j the sixteen new keys are in all three languages",
   ["bellTitle", "bellHead", "bellAllRead", "bellAll", "bellUnread", "bellMoney",
    "bellField", "bellDig", "bellAria", "bellSnooze", "bellSnoozeTitle",
    "bellEmptyAll", "bellEmptyFiltered", "toastDismiss", "toastSoundLabel"]
     .every(k => count(`${k}:'`) === 3),
   ["bellTitle", "bellHead", "bellAllRead", "bellAll", "bellUnread", "bellMoney",
    "bellField", "bellDig", "bellAria", "bellSnooze", "bellSnoozeTitle",
    "bellEmptyAll", "bellEmptyFiltered", "toastDismiss", "toastSoundLabel"]
     .filter(k => count(`${k}:'`) !== 3).map(k => `${k}=${count(`${k}:'`)}`).join(", "));

ok("23k and the count in the bell's label is interpolated, not glued on",
   count("bellAria:'Notifications: %s unread'") === 1 &&
   /tr\('bellAria', unread\)/.test(page),
   "%s is this page's own interpolation token; a concatenated count cannot " +
   "be reordered by a translator");

// ================= 24. THE EXPORT IS A BACKUP OR IT IS NOTHING =============

/* An export is filed and forgotten. Whatever is wrong with it is found in a
   year, by somebody who needs it. So every check here is about the ways a
   partial export can look like a complete one. */

/* ONE QUOTING RULE. downloadCsv's formula-neutralising took thought -- a
   plain negative number has to stay a number a spreadsheet can add up. The
   ZIP must not grow a second opinion about it. */
ok("24a the CSV quoting rule was extracted, not copied",
   count("function csvText(header,rows)") === 1 &&
   count("function downloadCsv(name,header,rows)") === 1 &&
   /const url=URL\.createObjectURL\(new Blob\(\[csvText\(header,rows\)\]/.test(page),
   "downloadCsv no longer defers to csvText, so there are two quoting rules " +
   "and they will disagree about something");

ok("24b and there is exactly one of it",
   (page.match(/\^\[=\+\\-@\\t\\r\]/g) || []).length === 1,
   "the formula-neutralising test appears more than once; a second copy is a " +
   "second rule");

/* NO HARDCODED TABLE LIST. One of those went thirteen tables behind and the
   backup it produced looked complete. */
/* SCOPED TO discoverTables' BODY, and asserting what it RETURNS rather than
   what it contains. The first version only checked that the fetch existed --
   so `if (true) return ['jobs','customers'];` inserted above it passed,
   with the fetch sitting there unreached. The canary caught that. */
{
  const at = page.indexOf("async function discoverTables(){");
  let i = page.indexOf("{", at), d = 0, end = -1;
  for (let j = i; j < page.length; j++) {
    if (page[j] === "{") d++;
    else if (page[j] === "}") { d--; if (d === 0) { end = j; break; } }
  }
  const disc = at < 0 ? "" : page.slice(i + 1, end)
    .replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");

  ok("24c0 discoverTables' body was found",
     disc.length > 200 && disc.includes("export_tables"),
     `body is ${disc.length} chars; 24c would pass over anything`);

  /* Every value this function can hand back, and there must be exactly one:
     the names the database answered with. */
  const returns = [...disc.matchAll(/\breturn\b([^;]*);/g)].map(m => m[1].trim());
  ok("24c the table list is asked of the database, and is the only thing returned",
     /const \{ data, error \} = await db\.rpc\('export_tables'\);/.test(disc) &&
     /if \(error\) throw/.test(disc) &&
     returns.length === 1 && returns[0] === "data.map(t => t.name).sort()",
     `it can return ${returns.length} different things: [${returns.join(" | ")}]. ` +
     `A literal list anywhere in here is already going stale, and one placed ` +
     `above the question leaves it sitting there unreached.`);
}

ok("24d a failed discovery STOPS the export",
   /tables = await discoverTables\(\);\n\s*\} catch \(e\) \{/.test(page) &&
   /expNoList/.test(page) &&
   !/catch[\s\S]{0,400}?tables = \[/.test(page),
   "it falls back to a guessed list. A partial export filed as a backup is " +
   "worse than no backup, because nobody knows to take another one.");

/* PAST THE CAP. An unpaged PostgREST read stops at 1000 rows and says
   nothing about it. */
ok("24e every table is paged rather than read once",
   /const EXPORT_PAGE = 1000;/.test(page) &&
   /\.range\(from, from \+ EXPORT_PAGE - 1\)/.test(page) &&
   /if \(!data \|\| data\.length < EXPORT_PAGE\) break;/.test(page),
   "a single unpaged select truncates at 1000 rows in silence");

/* REFUSED, NOT DROPPED. */
ok("24f a table RLS refuses is named, not skipped",
   /refused\.push\(`\$\{t\}: \$\{error\.message \|\| error\.code \|\| 'refused'\}`\)/.test(page) &&
   /tables refused: \$\{refused\.length\}/.test(page),
   "a table that could not be read is simply absent from the ZIP, which is " +
   "indistinguishable from a company that never had one");

ok("24g and the on-screen summary says so too",
   /expDoneRefused/.test(page) &&
   /refused\.length\n\s*\? tr\('expDoneRefused'/.test(page),
   "the manifest admits it and the screen says 'done'");

/* THE SAME DOOR AS EVERY OTHER READ. */
ok("24h the export uses the signed-in session and no other credential",
   /await db\.rpc\('export_tables'\)/.test(page) &&
   !/SERVICE_ROLE|service_role|SUPABASE_SERVICE/.test(page),
   "a service key on this page would hand every company's data to whoever " +
   "opened the file -- and would put one in public source");

ok("24i it reads through db.from, so RLS applies unchanged",
   /let q = db\.from\(table\)\.select\(exportCols\.get\(table\) \|\| '\*'\);[\s\S]{0,160}?await q\.range\(from/.test(page),
   "a raw fetch past the client is a second read path to keep in step");

/* A VIEW CAN RETURN A DIFFERENT SHAPE PER ROW. */
ok("24j the header is the union of every row's keys, not the first row's",
   /rows\.forEach\(r => Object\.keys\(r\)\.forEach\(k => \{/.test(page),
   "a header taken from row 0 drops later columns without a word");

/* THE ZIP ITSELF. Proved outside this file by building one and opening it
   with a real unzipper; these only hold the pieces in place. */
ok("24k the archive is written here rather than pulled from a CDN",
   /const CRC_TABLE = \(\(\) => \{/.test(page) &&
   /0xEDB88320/.test(page) &&
   /u32\(0x04034b50\)/.test(page) && /u32\(0x02014b50\)/.test(page) &&
   /u32\(0x06054b50\)/.test(page),
   "local header, central directory and end-of-directory signatures must all " +
   "be present; a ZIP missing one opens in nothing");

ok("24l the button cannot be set going twice at once",
   /if \(exportRunning\) return;/.test(page) &&
   /exportRunning = false;/.test(page),
   "two overlapping exports would interleave their status lines and double " +
   "the reads");

ok("24m the thirteen new keys are in all three languages",
   ["expHead", "expBody", "expScope", "expBtn", "expDiscovering", "expReading",
    "expZipping", "expDone", "expDoneRefused", "expNoList", "expNoSession",
    "expNoSchema", "expEmpty"].every(k => count(`${k}:'`) === 3),
   ["expHead", "expBody", "expScope", "expBtn", "expDiscovering", "expReading",
    "expZipping", "expDone", "expDoneRefused", "expNoList", "expNoSession",
    "expNoSchema", "expEmpty"]
     .filter(k => count(`${k}:'`) !== 3).map(k => `${k}=${count(`${k}:'`)}`).join(", "));

ok("24n and the panel's prose matches its English key, so it is not rewritten on load",
   /data-t="expScope">It contains exactly what you can see\./.test(page),
   "applyStaticText() assigns textContent from the table, so markup that " +
   "says something else is visible for one frame and then gone");

console.log(`\n${fail === 0 ? "PASS" : "FAIL"}  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
