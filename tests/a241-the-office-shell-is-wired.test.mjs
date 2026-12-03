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

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok    ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? " -- " + detail : ""}`); }
};

const page = readFileSync("website/dashboard.html", "utf8");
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
    "canvas":               "--bg:#F7F8FA",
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
  const close = page.indexOf("</aside>");
  const aside = open > 0 && close > open ? page.slice(open, close) : "";
  ok("3a there is exactly one sidebar and it closes",
     count('<aside id="officeSide">') === 1 && count("</aside>") === 1 && aside.length > 500,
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
  const allTabs = [...page.matchAll(/<button class="tab[^"]*" data-tab="([a-z]+)"/g)].map(m => m[1]);
  const inSide = [...aside.matchAll(/<button class="tab[^"]*" data-tab="([a-z]+)"/g)].map(m => m[1]);
  // No " -- " in this label: the harness uses that to join a label to its
  // detail, so a label carrying one is indistinguishable from a detail.
  ok("3d and EVERY tab on the page is inside it, none left behind in .wrap",
     allTabs.length >= 14 && inSide.length === allTabs.length,
     `${inSide.length} of ${allTabs.length} inside`);
  const groups = [...aside.matchAll(/class="nav-group" data-group="([a-z]+)"/g)].map(m => m[1]);
  ok("3e with all seven groups and their headings",
     groups.length === 7 && count('class="nav-head"') === 6,
     `groups ${groups.join(",")}; ${count('class="nav-head"')} headings`);

  ok("3f CANARY: the slice really is a slice -- the top bar's title is NOT in it",
     !aside.includes('id="topTitle"') && page.includes('id="topTitle"'));
}

console.log("\n4. THE LOUD BUTTON DEFERS TO THE CONTROL THAT EXISTS");
ok("4a the sidebar CTA is the + New menu's own hook, not a second copy",
   /<button[^>]*id="sideNewJob"[^>]*data-new="job"/.test(page));
ok("4b so one delegated listener handles it and syncNewMenu hides it with the rest",
   has("e.target.closest('[data-new]')") && has("document.querySelectorAll('[data-new]')"));
ok("4c and the page still calls $('newJob').click() exactly once",
   count("$('newJob').click()") === 1);
ok("4d it carries a translated label rather than hard-coded English",
   /id="sideNewJob"[^>]*data-t="newJobCta"/.test(page));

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
ok("8a cards are a 6px radius with no shadow",
   /\.panel,\.stat,\.sheet,\.cal-sum div,\.ms-acct\{border-radius:6px;box-shadow:none\}/.test(css));
ok("8b no thick left accent bar is left on the setup panel",
   !/id="setupPanel" style="display:none;border-left:3px/.test(page));
ok("8c table headers are a quiet uppercase 11px on the canvas colour",
   /th\{background:var\(--paper\);font-size:11px/.test(css));
ok("8d rows are divided by the divider token, not the card border",
   /td\{[^}]*border-bottom:1px solid var\(--divider\)/.test(css));
// Status is metadata. The dark-theme copies of those rules come EARLIER in
// the sheet and outrank a bare .pill.DRAFT, so all three theme states have
// to be named or the pills come back in dark mode only.
ok("8e the five job/quote statuses lost their lozenge in the light theme",
   /\.pill\.DRAFT,\.pill\.SENT,\.pill\.ACCEPTED,\.pill\.COMPLETED,\.pill\.DECLINED,/.test(css));
ok("8f and in BOTH dark-theme forms, not just the light one",
   /:root\[data-theme="dark"\] \.pill\.DECLINED\{\s*background:none/.test(css) &&
   /:root:not\(\[data-theme="light"\]\) \.pill\.DECLINED\{\s*background:none/.test(css));
ok("8g while the Email tab's unread count stays a badge",
   /\.tab \.mail-badge,\.pill\.mail-badge\{background:var\(--orange\)/.test(css));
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
ok("8j segmented filters fill dark navy when active",
   /\.chip\.on\{background:var\(--brand-ink-2\);border-color:var\(--brand-ink-2\);color:#fff\}/.test(css));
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

console.log(`\n${fail === 0 ? "PASS" : "FAIL"}  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
