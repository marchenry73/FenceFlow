// a243: THE TWO BOARDS ARE ONE ROW THAT SCROLLS, AND THEIR COLUMNS SAY WHAT
// THEY ARE WORTH.
//
// The pipeline and production boards used to WRAP. Eight stages at 230px
// minimum landed as two rows on a laptop, so "Paid in Full" sat under "New
// Lead" where it reads as a second section rather than the far end of the
// same board, and left-to-right order -- the only thing a pipeline means --
// was gone. They are now one nowrap row with fixed-width columns and a
// sideways scroll.
//
// Each column head now carries a MONEY TOTAL as well as a count, and that is
// an aggregate claim: contractTotalOf falls back to summing line items, so a
// board that states a column's worth without loading them states a smaller
// number as if it were the whole. Both renderers await ensureItemsForJobs and
// mark what they could not read, and this file pins that.
//
// Sections:
//   1. one row, not two
//   2. the column head: one function, both boards
//   3. the total is loaded before it is stated
//   4. the card: who, what, where, how long
//   5. one clock, shared with the follow-up list
//   6. the reference table is shut, not deleted
//   7. the words

import { src, load, loadTL, grab } from "./a27-pricelist-lib.mjs";

let passed = 0, failed = 0;
const ok = (id, what, cond, detail) => {
  if (cond) { passed++; console.log(`  ok    ${id} ${what}`); }
  else { failed++; console.log(`  FAIL  ${id} ${what}${detail ? " -- " + detail : ""}`); }
};
const has = (s) => src.includes(s);
const count = (s) => src.split(s).length - 1;

// The stylesheet alone, so a rule is never confused with markup that happens
// to contain the same words, and the script alone for the reverse.
const CSS = src.slice(src.indexOf("<style>"), src.indexOf("</style>"));
const JS = src.slice(src.indexOf("</style>"));

const PIPE = grab("renderPipe");
const PROD = grab("renderProduction");
const HEAD = grab("colHead");
const CARD = grab("boardCard");

console.log("\n1. ONE ROW, NOT TWO");
{
  const rule = /\.pipe\{([^}]*)\}/.exec(CSS);
  ok("1a", "the board is a flex row that does not wrap", !!rule && /flex-wrap:nowrap/.test(rule[1]),
    rule && rule[1].slice(0, 90));
  ok("1b", "and scrolls sideways instead", !!rule && /overflow-x:auto/.test(rule[1]));
  const col = /\n\s*\.col\{([^}]*)\}/.exec(CSS);
  const basis = col && /flex:0 0 (\d+)px/.exec(col[1]);
  ok("1c", "columns are a FIXED width, between 240 and 270px, so the eye can count them",
    !!basis && +basis[1] >= 240 && +basis[1] <= 270, col && col[1].slice(0, 80));
  ok("1d", "and the old wrapping min-width/max-width pair is gone",
    !!col && !/min-width/.test(col[1]) && !/max-width/.test(col[1]), col && col[1].slice(0, 80));
  // A narrow phone cannot show a 256px column AND the edge of the next one as
  // a hint that the row continues, so the width changes there.
  ok("1e", "a phone gets a column it can read, with the next one peeking",
    /@media\(max-width:\d+px\)\{\.col\{flex-basis:\d+vw/.test(CSS.replace(/\s+/g, " ").replace(/ \{/g, "{")),
    "no narrow-screen .col rule");
  /* CANARY on the slice: 1a-1d read CSS, so if CSS stopped containing the
     stylesheet they would all fail loudly rather than pass vacuously -- but
     this says so out loud rather than leaving it to luck. */
  ok("1f", "CANARY: the slice above really is the stylesheet",
    CSS.includes("<style>") && CSS.includes(".panel{") && !CSS.includes("<div class=\"pipe\""),
    CSS.length + " chars");
}

console.log("\n2. THE COLUMN HEAD: ONE FUNCTION, BOTH BOARDS");
{
  ok("2a", "there is a colHead, and both boards call it",
    PIPE.includes("colHead(") && PROD.includes("colHead("));
  ok("2b", "the head states the count", /list\.length/.test(HEAD));
  ok("2c", "and what the column is worth", /contractTotalOf\(j\)/.test(HEAD) && /money\(sum\)/.test(HEAD));
  // Two boards writing their own <h3> is how the two drift apart.
  ok("2d", "neither board builds its own heading any more",
    !/<h3>/.test(PIPE) && !/<h3>/.test(PROD), "a board still writes <h3> itself");
  ok("2e", "money is hidden from a login that may not see it",
    /seeMoney/.test(HEAD) && /canSeeMoney\(\)/.test(PIPE) && /canSeeMoney\(\)/.test(PROD));
}

console.log("\n3. THE TOTAL IS LOADED BEFORE IT IS STATED");
{
  for (const [id, name, fn] of [["3a", "renderPipe", PIPE], ["3b", "renderProduction", PROD]]) {
    const awaitAt = fn.indexOf("await ensureItemsForJobs");
    const drawAt = fn.indexOf("colHead(");
    ok(id, `${name} loads the line items BEFORE it draws a total`,
      awaitAt > 0 && drawAt > 0 && awaitAt < drawAt,
      `await at ${awaitAt}, draw at ${drawAt}`);
    ok(id + "'", `${name} is async, so that await is real`, /^async function/.test(fn));
  }
  // The whole point: a job whose total could not be read must not vanish into
  // a smaller sum presented as complete.
  ok("3c", "a job that could not be totalled is COUNTED, not dropped",
    /failedIds/.test(PIPE) && /failedIds/.test(PROD) && /unsureIn/.test(PIPE) && /unsureIn/.test(PROD));
  ok("3d", "and the head says so, rather than looking certain",
    /unsure/.test(HEAD) && /boardValuePartialTitle/.test(HEAD));
  ok("3e", "the unreadable test is the same one the rest of the page uses",
    /billableTotalOf\(j, anchorOrdersOf\(j\)\) == null/.test(PIPE) &&
    /billableTotalOf\(j, anchorOrdersOf\(j\)\) == null/.test(PROD));
}

console.log("\n4. THE CARD: WHO, WHAT, WHERE, HOW LONG");
{
  ok("4a", "one boardCard, called by both boards",
    PIPE.includes("boardCard(") && PROD.includes("boardCard("));
  ok("4b", "it names the customer", /customer_name/.test(CARD));
  ok("4c", "states the job's worth when money is visible",
    /seeMoney \? `<div class="card-v">/.test(CARD));
  ok("4d", "and shortens the address rather than printing the whole postal line",
    /shortAddress\(j\.address\)/.test(CARD));
  ok("4e", "the full address is still reachable, as the title",
    /title="\$\{esc\(j\.address\|\|''\)\}"/.test(CARD.replace(/\s*\|\|\s*/g, "||")),
    "no title on the short address");
  const SHORT = grab("shortAddress");
  ok("4f", "shortAddress takes the street line only", /split\(','\)\[0\]/.test(SHORT));
  ok("4g", "both boards show a waiting pill", /wpill/.test(PIPE) && /wpill/.test(PROD));
}

console.log("\n5. ONE CLOCK, SHARED WITH THE FOLLOW-UP LIST");
{
  /* The pipeline pill and the follow-up ranking both answer "how long has
     this been sitting", and if they read different fields the same job says
     two different things on two tabs. */
  const CHASE = grab("renderChase");
  const WAIT = grab("stageWaitFrom");
  ok("5a", "there is one stageWaitFrom", !!WAIT);
  /* EVERY branch, not merely one of them. The first version of 5b read
     "stageWaitFrom appears somewhere in renderChase", which three branches
     satisfy while two of them do it -- putting j.created_at back in the New
     Lead arm left this green. renderChase has exactly three stages that set
     a wait, so all three assignments must be the helper and the count is
     the check. */
  const sets = (CHASE.match(/waitFrom = /g) || []).length;
  const viaHelper = (CHASE.match(/waitFrom = stageWaitFrom\(j, stage\);/g) || []).length;
  ok("5b", "EVERY wait the follow-up list computes comes from it",
    sets > 0 && sets === viaHelper, viaHelper + " of " + sets + " assignments");
  ok("5c", "and so does the board, through waitDaysOf", /waitDaysOf\(j, s, nowMs\)/.test(PIPE));
  ok("5d", "renderChase keeps no copy of the date fields themselves",
    !/waitFrom = j\./.test(CHASE), "a field is still read directly in renderChase");
  /* Past Approved there is no stamp saying when the job entered the stage,
     and updated_at is a SYNC timestamp. No clock is the honest answer; an
     invented one would put a confident "waiting 0d" on every sold job. */
  ok("5e", "a stage with no stamp gets no pill rather than a made-up one",
    /return null;/.test(WAIT) && /days === null \? ''/.test(PIPE));
  ok("5f", "and nothing reaches for updated_at to fill the gap", !/updated_at/.test(WAIT));
}

console.log("\n6. THE REFERENCE TABLE IS SHUT, NOT DELETED");
{
  const panel = /<details class="panel foldp" id="prodTimePanel">([\s\S]*?)<\/details>/.exec(src);
  ok("6a", "time-in-stage is a <details>, not an always-open panel", !!panel);
  ok("6b", "it is CLOSED by default",
    !!panel && !/<details class="panel foldp" id="prodTimePanel" open/.test(src));
  ok("6c", "the table itself is still inside it",
    !!panel && panel[1].includes('id="prodTimeRows"'));
  ok("6d", "and is still filled on every production render",
    /renderProdTimeTable\(byJobEvents, soldJobs\);/.test(PROD));
  ok("6e", "its heading is still the heading, so the tab reads the same when shut",
    !!panel && /<summary><span data-t="prodTimeHead">/.test(panel[0]));
  ok("6f", "the summary is styled, so it does not read as a bare browser triangle",
    /\.foldp > summary\{/.test(CSS));
}

console.log("\n7. THE WORDS");
{
  const TL = loadTL();
  for (const k of ["boardWaiting", "boardValuePartialTitle"]) {
    ok("7a:" + k, "is written in all three languages",
      ["en", "es", "fr"].every((l) => TL[l] && TL[l][k]),
      ["en", "es", "fr"].filter((l) => !(TL[l] || {})[k]).join(",") + " missing");
    ok("7b:" + k, "and keeps its %s in each, or the number is silently dropped",
      ["en", "es", "fr"].every((l) => String((TL[l] || {})[k] || "").includes("%s")));
  }
  // A pill reading "waiting 14" says nothing; the unit is the message.
  ok("7c", "the waiting pill carries a unit", /%s\s*d/.test(TL.en.boardWaiting), TL.en.boardWaiting);
  ok("7d", "the partial-total note says WHICH WAY the figure is wrong",
    /lower/.test(TL.en.boardValuePartialTitle), TL.en.boardValuePartialTitle);
  ok("7e", "and the markup's English for the folded heading matches its key",
    has('<summary><span data-t="prodTimeHead">' + TL.en.prodTimeHead + "</span></summary>"),
    TL.en.prodTimeHead);
  /* applyStaticText does el.textContent = tr(k) on EVERY [data-t], which
     destroys whatever elements that element contains. So a translated
     element may hold text and nothing else -- a label that sits beside an
     icon, a count or a triangle puts its key on an inner span. This is the
     general rule, checked over the whole page rather than over this one
     heading; the folded heading above is one instance of it.
     (It is deliberately NOT "a summary may not carry data-t": a summary
     holding only text is fine, because the disclosure triangle is a marker
     and not a child node.) */
  /* The body's markup. NOT src.slice(after </style>) -- the theme script
     starts on the next line but one, and that slice came out 25 characters
     long, which made the scan below pass over nothing at all. 7g is here
     because that is exactly what it did on the first run. */
  const MARKUP = src.slice(src.indexOf("<body>"), src.indexOf('<script src="vendor/purify'));
  /* Void elements have no closing tag, so "everything up to the next </"
     would run on into the markup after them and read as nested. An input
     and a textarea are exempt for a second reason as well: they get
     .placeholder, not .textContent, so nothing of theirs is destroyed. */
  const VOID = new Set(["input", "img", "br", "hr", "option", "meta", "link",
                        "source", "area", "col", "textarea"]);
  const nested = [];
  for (const m of MARKUP.matchAll(/<([a-zA-Z0-9]+)[^>]*\sdata-t="([^"]+)"[^>]*>/g)) {
    if (VOID.has(m[1].toLowerCase())) continue;
    const body = MARKUP.slice(m.index + m[0].length);
    const end = body.indexOf("</");
    if (end > 0 && body.slice(0, end).includes("<")) nested.push(m[2]);
  }
  ok("7f", "no translated element contains markup the first language pass would destroy",
    nested.length === 0, nested.join(", "));
  ok("7g", "CANARY: that scan really did read the page's markup",
    MARKUP.includes('data-t="prodTimeHead"') && MARKUP.includes('data-t="acTabFollow"'),
    MARKUP.length + " chars scanned");
  /* CANARY on the exemption: the rule above skips void elements, and a skip
     is how a check goes quiet. Plant the shape it is meant to catch and
     prove the scan still sees it. */
  {
    const planted = MARKUP.replace('<div class="wrap">',
      '<div class="wrap"><label data-t="plantedKey">x <b>y</b></label>');
    let caught = 0;
    for (const m of planted.matchAll(/<([a-zA-Z0-9]+)[^>]*\sdata-t="([^"]+)"[^>]*>/g)) {
      if (VOID.has(m[1].toLowerCase())) continue;
      const body = planted.slice(m.index + m[0].length);
      const end = body.indexOf("</");
      if (end > 0 && body.slice(0, end).includes("<")) caught++;
    }
    ok("7h", "CANARY: a label wrapping a child element IS caught by that scan",
      caught === 1, caught + " caught");
  }
}

console.log("\n8. IT RUNS");
{
  /* The two functions every card and heading on both boards goes through,
     run for real. Source checks above say the right names appear; this says
     the output is the markup the stylesheet above was written for. */
  const scope = {
    esc: (x) => String(x == null ? "" : x),
    tr: (k, a) => (k === "boardValuePartialTitle" ? a + " unreadable" : "waiting " + a + "d"),
    money: (n) => "$" + Number(n || 0).toFixed(2),
    contractTotalOf: (j) => j.contract_total || 0,
    shortAddress: null,
  };
  const P = load(["colHead", "boardCard", "shortAddress"], scope);
  scope.shortAddress = P.shortAddress;
  const jobs = [
    { id: "a", customer_name: "Makayla Brown", address: "14 Oak Ridge Dr, Riverview, FL 33578", contract_total: 1800 },
    { id: "b", customer_name: "Dan Ruiz", address: "902 Kingsway Ct, Gibsonton, FL 33534", contract_total: 2700 },
  ];
  const head = P.colHead("Quote Sent", jobs, 0, true);
  ok("8a", "the head adds the column up", head.includes("$4500.00"), head);
  ok("8b", "and states how many", /class="col-n">2</.test(head), head);
  const unsure = P.colHead("Quote Sent", jobs, 1, true);
  ok("8c", "an unreadable job puts a ? beside the total", unsure.includes(">?<"), unsure);
  ok("8d", "which the clean head does NOT carry", !head.includes(">?<"));
  const blind = P.colHead("Quote Sent", jobs, 0, false);
  ok("8e", "a login that cannot see money is told no figure at all",
    !blind.includes("$") && /class="col-n">2</.test(blind), blind);
  const empty = P.colHead("Installed", [], 0, true);
  ok("8f", "an empty column shows its 0 and no $0.00",
    !empty.includes("$") && /class="col-n">0</.test(empty), empty);
  const card = P.boardCard(jobs[0], true, '<span class="wpill">waiting 3d</span>');
  ok("8g", "a card names the customer, the money, the street and the wait",
    card.includes("Makayla Brown") && card.includes("$1800.00") &&
    card.includes(">14 Oak Ridge Dr<") && card.includes("waiting 3d"), card);
  ok("8h", "and does NOT print the city, state and zip",
    !card.includes("Riverview") || card.indexOf("Riverview") > card.indexOf('title='), card);
  ok("8i", "the full address is on the card as its title",
    card.includes('title="14 Oak Ridge Dr, Riverview, FL 33578"'), card);
  const poor = P.boardCard(jobs[0], false, "");
  ok("8j", "a card shows no money to a login that cannot see it", !poor.includes("$"), poor);
}

console.log(`\n${failed === 0 ? "PASS" : "FAIL"}  ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
