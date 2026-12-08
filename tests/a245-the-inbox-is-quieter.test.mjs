// a245: THE EMAIL TAB SAYS LESS, AND LOSES NOTHING IT MEANT.
//
// Five things sat between the toolbar and the first email, or between the
// subject and the message: a full card saying no mailbox was connected, a
// line counting today's sending allowance, a four-sentence note about which
// mail appears here, a relay warning, and a hidden-pictures note. The first
// three are reference, not news. The last two are both true of the same
// message and were stacked as two blocks.
//
// What this file is really guarding is the SUBTRACTION. Removing text is
// easy to get wrong in one direction only -- something that mattered goes
// quiet -- so each removal is pinned to where the text went instead:
//
//   - the allowance and the window note are IN Settings, not deleted;
//   - the connect bar is dismissible, but the server-error case never is;
//   - the relay sentence keeps the reason and the stakes (mail-render
//     pins the words themselves; here it is the routing);
//   - the forged-own-address case stays a loud note, outside the quiet bar.
//
// Sections:
//   1. the connect bar
//   2. what left the tab, and where it went
//   3. one bar for the two quiet notices
//   4. the job chips, run for real
//   5. assigned, inline
//   6. the words

import { src as pageOnly, load, loadTL, grab, pageWithTable } from "./a27-pricelist-lib.mjs";
/* The page WITH the translation table appended: the table left the page for
   website/js/i18n/, and the checks below read its text. */
const src = pageWithTable(pageOnly);

let passed = 0, failed = 0;
const ok = (id, what, cond, detail) => {
  if (cond) { passed++; console.log(`  ok    ${id} ${what}`); }
  else { failed++; console.log(`  FAIL  ${id} ${what}${detail ? " -- " + detail : ""}`); }
};

const CSS = src.slice(src.indexOf("<style>"), src.indexOf("</style>"));
const MAILTAB = src.slice(src.indexOf('<div id="tab-mail"'), src.indexOf('<div id="tab-trash"'));
const SETPANEL = src.slice(src.indexOf('id="mailSettingsPanel"'), src.indexOf('id="ms_connectBox"'));
const BODY = grab("renderMailBody");

console.log("\n1. THE CONNECT BAR");
{
  ok("1a", "it is a bar, not a panel", /<div class="mail-bar" id="mailNoAccount"/.test(MAILTAB));
  ok("1b", "and it is no longer a .panel", !/<div class="panel" id="mailNoAccount"/.test(src));
  ok("1c", "it can be put away", /id="mailNoAccountX"/.test(MAILTAB));
  ok("1d", "the dismiss control is named for a screen reader as well as a mouse",
    /id="mailNoAccountX"[^>]*aria-label="Dismiss"/.test(MAILTAB) &&
    /id="mailNoAccountX"[^>]*data-t-title="dismissTitle"/.test(MAILTAB));
  /* Per company. A decision about one company's mailbox must not silence
     the bar for the next company loaded in the same browser. */
  const key = grab("mailBarDismissKey");
  ok("1e", "what is remembered is keyed to the company", /company_id/.test(key), key);
  /* The Email tab's own code may not touch browser storage -- it handles
     app passwords and message bodies, and mail-render enforces that over
     the whole section. The preference lives outside it. */
  const SECTION = src.slice(src.indexOf("/* ===================== Company email"),
                            src.indexOf("/* ---------- nav ---------- */"));
  ok("1f", "and it is remembered OUTSIDE the mail section, which may not use storage",
    !/localStorage/.test(SECTION) && /localStorage/.test(grab("mailBarDismissed")),
    "storage inside the mail section");
  ok("1g", "CANARY: that slice really is the mail section",
    SECTION.includes("function initMail(") && SECTION.length > 5000, SECTION.length + " chars");
  /* WHAT DISMISSAL MAY NOT REACH. The same element carries two different
     messages: "no mailbox is connected", which is a standing fact, and
     "the mail server could not be reached", which is about right now.
     Only the first is dismissible. Hiding the second because of a click
     made last week turns a broken mailbox into a silent one -- and a
     silent inbox looks exactly like an empty one.
     The error branch returns before the line that consults the flag, and
     that ORDER is the guarantee. */
  const show = grab("renderMailNoAccount");
  const errAt = show.indexOf("if (!s) {");
  const flagAt = show.indexOf("mailBarDismissed()");
  ok("1h", "the server-error bar is shown without consulting the dismissal at all",
    errAt > 0 && flagAt > errAt &&
    show.slice(errAt, show.indexOf("return;", errAt)).indexOf("mailBarDismissed()") < 0,
    `error at ${errAt}, flag at ${flagAt}`);
  ok("1i", "and only the no-mailbox bar consults it",
    /box\.style\.display = none && !mailBarDismissed\(\) \? '' : 'none';/.test(src));
}

console.log("\n2. WHAT LEFT THE TAB, AND WHERE IT WENT");
{
  // Each of these is a pair: gone from there AND present here. A check for
  // only the first half would pass on a deletion.
  ok("2a", "the allowance line is out of the Email tab", !MAILTAB.includes('id="mailAllowance"'));
  ok("2b", "and into Settings -> Company email", SETPANEL.includes('id="mailAllowance"'));
  ok("2c", "the 30-day window note is out of the Email tab", !MAILTAB.includes('data-t="mailWindowNote"'));
  ok("2d", "and into the same panel", SETPANEL.includes('data-t="mailWindowNote"'));
  ok("2e", "both texts still exist -- moved, not deleted",
    /mailWindowNote:'/.test(src) && /mailAllowanceDay:'/.test(src));
  /* initMail asks once per sign-in. On a page left open all day that is a
     number from this morning, sitting in a panel the owner opens to check
     exactly that. */
  ok("2f", "and the number is asked for again whenever Settings is opened",
    /if\(name==='settings' && canUseMail\) refreshMailAllowance\(\);/.test(src));
  ok("2g", "the renderer still writes into that id", /\$\('mailAllowance'\)/.test(grab("refreshMailAllowance")));
}

console.log("\n3. ONE BAR FOR THE TWO QUIET NOTICES");
{
  ok("3a", "there is a single quiet bar", /mm-banner mm-quiet/.test(BODY));
  ok("3b", "the relay warning goes into it", /if \(relayWarn\) parts\.push/.test(BODY));
  ok("3c", "and so does the hidden-pictures note", /if \(imagesHidden\) parts\.push/.test(BODY));
  ok("3d", "the Show pictures button is in the same bar, not a block of its own",
    /mm-quiet[\s\S]{0,400}data-act="images"/.test(BODY));
  /* THE ONE THAT MUST NOT BE QUIETENED. "This says it is from one of your
     own addresses, but it came through the relay" is the forged case. It
     keeps a loud note of its own, above, and is NOT folded into the muted
     bar with everything else. */
  ok("3e", "the forged-own-address case stays a LOUD note",
    /if \(warn === 'own_address'\) note\(tr\('mailSenderOwnAddress'\), true\);/.test(BODY));
  ok("3f", "and only the ordinary unverified case is quiet",
    /const relayWarn = warn === 'unverified';/.test(BODY));
  // A bar with nothing in it must not be drawn.
  ok("3g", "nothing is drawn when neither applies", /if \(relayWarn \|\| imagesHidden\) \{/.test(BODY));
  /* imagesHidden is only known AFTER the body is sanitised, which is after
     the relay check -- so the bar has to be built last or it would never
     carry the pictures half. */
  const flag = BODY.indexOf("imagesHidden = true");
  const bar = BODY.indexOf("if (relayWarn || imagesHidden)");
  ok("3h", "the bar is built after the body is sanitised, or it could never know",
    flag > 0 && bar > flag, `flag at ${flag}, bar at ${bar}`);
  ok("3i", "the old always-stacked picture banner is gone",
    !src.includes("mailImagesBlocked"), "the replaced key is still referenced");
}

console.log("\n4. THE JOB CHIPS, RUN FOR REAL");
{
  const P = load(["mailChipLabels"], {});
  const names = new Map([
    ["a", "Marco"], ["b", "Marco"], ["c", "Priya Shah"], ["d", "Marco"],
  ]);
  const jobs = [
    { sync_id: "a", address: "14 Oak Ridge Dr, Riverview, FL 33578" },
    { sync_id: "b", address: "902 Kingsway Ct, Gibsonton, FL 33534" },
    { sync_id: "c", address: "7 Palmetto Row, Apollo Beach, FL 33572" },
    { sync_id: "d", address: null },
  ];

  const two = P.mailChipLabels(["a", "b"], names, jobs);
  ok("4a", "two jobs for one customer are two chips, not one",
    two.length === 2, JSON.stringify(two));
  ok("4b", "and they are told apart by where the work is",
    two[0].label === "Marco · 14 Oak Ridge Dr" && two[1].label === "Marco · 902 Kingsway Ct",
    JSON.stringify(two.map((x) => x.label)));
  ok("4c", "each still carries its OWN job id, so the x removes the right link",
    two[0].id === "a" && two[1].id === "b");

  const one = P.mailChipLabels(["c"], names, jobs);
  ok("4d", "a name nobody shares is left exactly as it was",
    one.length === 1 && one[0].label === "Priya Shah", JSON.stringify(one));
  const mixed = P.mailChipLabels(["a", "b", "c"], names, jobs);
  ok("4e", "and is still left alone when another name on the thread IS shared",
    mixed.find((x) => x.id === "c").label === "Priya Shah",
    JSON.stringify(mixed.map((x) => x.label)));

  const noAddr = P.mailChipLabels(["a", "d"], names, jobs);
  ok("4f", "a shared name with no address keeps the bare name, not a dangling separator",
    noAddr.find((x) => x.id === "d").label === "Marco",
    JSON.stringify(noAddr.map((x) => x.label)));

  const dup = P.mailChipLabels(["a", "a", "b"], names, jobs);
  ok("4g", "the SAME job linked twice is one chip -- that duplicate says nothing",
    dup.length === 2 && dup.filter((x) => x.id === "a").length === 1,
    JSON.stringify(dup.map((x) => x.id)));
  ok("4h", "and deduping it does not make the two real jobs look like one",
    dup.find((x) => x.id === "b") && dup[0].label !== dup[1].label,
    JSON.stringify(dup.map((x) => x.label)));

  ok("4i", "a job the page does not know about is dropped rather than drawn blank",
    P.mailChipLabels(["a", "zzz"], names, jobs).length === 1);
  ok("4j", "no links at all is no chips, not a throw",
    P.mailChipLabels([], names, jobs).length === 0 &&
    P.mailChipLabels(undefined, names, jobs).length === 0);

  // The reader uses it, rather than keeping its own copy.
  ok("4k", "and the reader builds its chips from it",
    /mailChipLabels\(t\.links, names, jobs\)/.test(src));
  ok("4l", "each chip carries its label as a title, for a name too long for the row",
    /data-act="openjob" data-job="\$\{esc\(c\.id\)\}" title="\$\{esc\(c\.label\)\}"/.test(src));
}

console.log("\n5. ASSIGNED, INLINE");
{
  const rule = /\.mr-assign\{([^}]*)\}/.exec(CSS);
  ok("5a", "the row is a baseline-aligned line, not a stacked block",
    !!rule && /display:flex/.test(rule[1]) && /align-items:baseline/.test(rule[1]), rule && rule[1]);
  ok("5b", "the label reads as a prefix to the value", /\.mr-assign label::after\{content:":"\}/.test(CSS));
  ok("5c", "and it is still a real <label> bound to the select, not decoration",
    /<label class="sub" for="masg_pick">/.test(src) && /id="masg_pick"/.test(src));
}

console.log("\n6. THE WORDS");
{
  const TL = loadTL();
  const L = ["en", "es", "fr"];
  for (const k of ["mailRelayBar", "mailImagesHiddenShort", "dismissTitle", "mailAssignLabel"]) {
    ok("6a:" + k, "is written in all three languages", L.every((l) => TL[l] && TL[l][k]),
      L.filter((l) => !(TL[l] || {})[k]).join(","));
  }
  /* A key with one reader that was removed is dead weight, and a dead
     string is one somebody later translates for nothing. */
  ok("6b", "the replaced picture sentence is gone from every language, not just English",
    L.every((l) => !(TL[l] || {}).mailImagesBlocked),
    L.filter((l) => (TL[l] || {}).mailImagesBlocked).join(","));
  ok("6c", "the assignee label is a field name now, not a question",
    !/\?|answering/i.test(TL.en.mailAssignLabel), TL.en.mailAssignLabel);
  ok("6d", "the markup's English for the connect button matches its key",
    src.includes('data-t="mailConnectBtn">' + TL.en.mailConnectBtn + "</button>"), TL.en.mailConnectBtn);
}

console.log(`\n${failed === 0 ? "PASS" : "FAIL"}  ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
