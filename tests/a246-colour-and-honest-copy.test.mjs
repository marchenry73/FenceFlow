// a246: COLOUR MEANS SOMETHING, AND A COPY THAT FAILED SAYS SO.
//
// Two unrelated-looking things, both of them "the page told you something
// that was not true".
//
// COLOUR. Safety Orange is the primary action and the active state. Eleven
// rules spent it on a hover -- a pointer resting somewhere is neither --
// and eight more orange numbers sat across the top of the boards. Orange
// everywhere is orange nowhere. The focus ring stays orange on purpose:
// it IS an active state, it is the same ring everywhere, and a keyboard
// user needs it to be the loudest thing on the page.
//
// CONTRAST is computed here, not judged. The dark theme's selected chip was
// measured at 1.32:1 against an unselected one; the numbers below are the
// check, so a future palette edit that quietly fails is caught by
// arithmetic rather than by somebody squinting at a screenshot.
//
// THE COPY BUTTON said "Copied" whether or not anything had been copied.
// navigator.clipboard.writeText is refused on an insecure origin, by
// permission, and by browsers without it; all three callers caught that and
// then claimed success. It also wrote the English word back over a label
// that carries a translation key.
//
// Sections:
//   1. orange is action, not decoration
//   2. the numbers (both themes, computed)
//   3. a copy that failed says so
//   4. the label comes back in the right language
//   5. the bell marks what it opened
//   6. the words

import { src, loadTL, grab, tlRegionText } from "./a27-pricelist-lib.mjs";

let passed = 0, failed = 0;
const ok = (id, what, cond, detail) => {
  if (cond) { passed++; console.log(`  ok    ${id} ${what}`); }
  else { failed++; console.log(`  FAIL  ${id} ${what}${detail ? " -- " + detail : ""}`); }
};

const CSS = src.slice(src.indexOf("<style>"), src.indexOf("</style>"));

console.log("\n1. ORANGE IS ACTION, NOT DECORATION");
{
  const hovers = CSS.match(/:hover\{[^}]*var\(--orange\)[^}]*\}/g) || [];
  ok("1a", "no rule turns something orange just because the pointer is over it",
    hovers.length === 0, hovers.slice(0, 3).join(" | "));
  /* CANARY on that scan: a regex over a slice that stopped containing the
     stylesheet would report zero and look like a pass. Plant the shape. */
  const planted = (CSS + "\n  .x:hover{border-color:var(--orange)}")
    .match(/:hover\{[^}]*var\(--orange\)[^}]*\}/g) || [];
  ok("1b", "CANARY: that scan does catch an orange hover when there is one",
    planted.length === 1, planted.length + " found");
  ok("1c", "and there really are hover rules to have scanned",
    (CSS.match(/:hover\{/g) || []).length > 20,
    (CSS.match(/:hover\{/g) || []).length + " hover rules");

  // The count at the head of a board column is a number, not a button.
  ok("1d", "the board column counts are not orange",
    /\.col-n\{color:var\(--text\)/.test(CSS), /\.col-n\{([^}]*)\}/.exec(CSS)?.[1]);

  /* WHAT ORANGE KEEPS. Stripping it everywhere would be the opposite
     mistake, so the three jobs it still does are pinned: the primary
     button, the active destination, and the focus ring. */
  /* Since a325 the button paints with --cta, its own orange pair (the
     brand --orange is too light to carry a readable label). Still orange:
     every --cta value must be an orange hue (red channel highest, blue
     lowest, green between). */
  const ctaVals = [...CSS.matchAll(/--cta:#([0-9A-Fa-f]{6})/g)].map((m) => m[1]);
  const isOrange = (h) => { const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); return r > g && g > b && r - b > 150; };
  ok("1e", "the primary button is still orange",
    /\.btn\{background:var\(--cta\)/.test(CSS) && ctaVals.length >= 3 && ctaVals.every(isOrange),
    ctaVals.join(" "));
  ok("1f", "the active sidebar destination is still marked in orange",
    /#officeSide \.tab\.on::before\{[^}]*background:var\(--orange\)/.test(CSS));
  ok("1g", "and the focus ring is still orange, in quantity",
    (CSS.match(/outline:2px solid var\(--orange\)/g) || []).length >= 10,
    (CSS.match(/outline:2px solid var\(--orange\)/g) || []).length + " focus rings");
}

console.log("\n2. THE NUMBERS (BOTH THEMES, COMPUTED)");
{
  /* Tokens as the page declares them, then real WCAG arithmetic. Judging
     a palette by eye is how the dark theme ended up with a selected chip
     1.32:1 away from an unselected one. */
  const readTokens = (block) => {
    const out = {};
    for (const m of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9A-Fa-f]{3,8})/g)) out["--" + m[1]] = m[2];
    return out;
  };
  const light = readTokens(CSS.slice(0, CSS.indexOf("prefers-color-scheme")));
  const dStart = CSS.indexOf(':root[data-theme="dark"]');
  const dark = { ...light, ...readTokens(CSS.slice(dStart, CSS.indexOf("}", CSS.indexOf("{", dStart)) + 1)) };

  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const L = (hex) => {
    let h = hex.replace("#", "");
    if (h.length === 3) h = [...h].map((c) => c + c).join("");
    const [r, g, b] = [0, 2, 4].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [x, y] = [L(a), L(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const of = (t, set) => (t.startsWith("#") ? t : set[t]);

  ok("2a", "CANARY: the token blocks really were read, both of them",
    light["--paper"] && dark["--paper"] && light["--paper"] !== dark["--paper"],
    `${light["--paper"]} / ${dark["--paper"]}`);
  ok("2b", "CANARY: and the arithmetic is right -- black on white is 21:1",
    Math.round(ratio("#000000", "#ffffff")) === 21, ratio("#000000", "#ffffff").toFixed(2));

  const PAIRS = [
    // A selected filter must be visibly selected, in both themes. This is
    // the one the dark palette failed.
    ["a selected chip's fill against an unselected one", "--sel-on-bg", "--paper", 3.0],
    ["a selected chip's own label on it",                "#ffffff",     "--sel-on-bg", 4.5],
    ["the quiet board pill's text",                      "--muted",     "--paper", 4.5],
    ["the body text of an email",                        "--text",      "--paper", 4.5],
    ["ordinary secondary text",                          "--text-secondary", "--paper", 4.5],
  ];
  for (const [what, a, b, need] of PAIRS) {
    for (const [theme, set] of [["light", light], ["dark", dark]]) {
      const ha = of(a, set), hb = of(b, set);
      const r = ha && hb ? ratio(ha, hb) : 0;
      ok(`2:${theme}`, `${what} is at least ${need}:1`, r >= need,
        `${r.toFixed(2)}:1  ${ha} on ${hb}`);
    }
  }
  /* The dark palette is written TWICE -- once for viewers who never chose a
     theme, once for those who did. A token changed in only one of them is a
     theme that depends on how you arrived at it. */
  ok("2c", "the fixed selection colour is in BOTH dark blocks, not one",
    (src.match(/--sel-on-bg:#54739F/g) || []).length === 2,
    (src.match(/--sel-on-bg:#54739F/g) || []).length + " occurrences");
}

console.log("\n3. A COPY THAT FAILED SAYS SO");
{
  const H = grab("copyLinkOrSay");
  ok("3a", "there is one helper every copy goes through", !!H);
  ok("3b", "it returns false when the clipboard refused", /return false;/.test(H));
  ok("3c", "and true only after the write actually resolved",
    H.indexOf("await navigator.clipboard.writeText") < H.indexOf("return true;"));
  ok("3d", "a browser with no clipboard at all is a failure, not a silent success",
    /!navigator\.clipboard \|\| !navigator\.clipboard\.writeText/.test(H));
  ok("3e", "it says which way it went, both ways",
    /msg\(el, tr\('jobLinkCopiedMsg'\), 'ok'\)/.test(H) &&
    /msg\(el, tr\('jobLinkCopyFailedMsg'\), 'err'\)/.test(H));
  /* THROUGH THE FUNNEL. msg() writes the line into the sheet in front of
     the person AND raises the toast; a direct showToast would be a second
     call site, which is how one action toasts twice and the next not at
     all (a241 23b holds that line). */
  ok("3e2", "it reports through msg(), not around it",
    !/showToast\(/.test(H) && /async function copyLinkOrSay\(link, el\)/.test(H));
  /* msg() with an id that is not on the page warns to the console and says
     NOTHING to the person -- no line, no toast. So the ids are pinned. */
  const els = [...src.matchAll(/copyLinkOrSay\(.*?, '([A-Za-z_]+)'\)/g)].map((m) => m[1]);
  ok("3e3", "every caller names a message element that exists",
    els.length === 3 && els.every((id) => src.includes(`id="${id}"`)),
    els.join(",") + " -- " + els.filter((id) => !src.includes(`id="${id}"`)).join(",") + " missing");
  /* No caller may keep its own swallow-and-claim. The old shape was a
     bare catch beside a writeText, and it must be gone from all three. */
  const swallow = src.match(/catch\s*\(e\)\s*\{\s*\/\* the readout/g) || [];
  ok("3f", "no caller still swallows the refusal on its own", swallow.length === 0,
    swallow.length + " left");
  ok("3g", "all three quote-link buttons go through the helper",
    (src.match(/copyLinkOrSay\(/g) || []).length >= 4,
    (src.match(/copyLinkOrSay\(/g) || []).length + " references");
  // The button must not say Copied on a path the helper said no to.
  ok("3h", "the job sheet only shows Copied when it copied",
    /const copied = await copyLinkOrSay\(quoteLinkFor\(openJob\), 'jobMsg'\);\s*if \(copied\) \{/.test(src));
  ok("3i", "and so does the wizard",
    /const copied = await copyLinkOrSay\(quoteLinkFor\(wiz\.job\), 'wizMsg'\);/.test(src) &&
    /if \(btn && copied\) \{/.test(src));
  /* Handing the link over is "sent" whether it reached the clipboard or
     was read off the screen, so the stamp must NOT be inside the branch.
     This is a question about nesting, so count the nesting: a regex either
     way would pass on text that merely looks right. */
  const hStart = src.indexOf("$('wz_q_copy').addEventListener");
  const H2 = src.slice(hStart, src.indexOf("\n  });", hStart));
  const depthAt = (s, i) => {
    let d = 0;
    for (let k = 0; k < i; k++) { if (s[k] === "{") d++; else if (s[k] === "}") d--; }
    return d;
  };
  const dCopied = depthAt(H2, H2.indexOf("const copied = await copyLinkOrSay"));
  const dStamp = depthAt(H2, H2.indexOf("wizMarkSent"));
  ok("3j", "the quote-sent stamp sits at the handler's own level, not inside the copied branch",
    H2.includes("if (btn && copied)") && dStamp === dCopied && dStamp > 0,
    `copied at depth ${dCopied}, stamp at depth ${dStamp}`);
}

console.log("\n4. THE LABEL COMES BACK IN THE RIGHT LANGUAGE");
{
  /* #q_copy carries data-t="jobCopyLinkBtn". The handler used to restore
     the literal 'Copy link', so one press on a Spanish page left an
     English button until the next language pass. */
  ok("4a", "no handler writes an English button label back",
    !/textContent\s*=\s*'Copy link'/.test(src) && !/textContent\s*=\s*'Copied'/.test(src),
    "a hardcoded English label is still written");
  ok("4b", "the restore reads the same key the markup carries",
    /\$\('q_copy'\)\.textContent = tr\('jobCopyLinkBtn'\)/.test(src) &&
    /<button class="btn btn-sm" id="q_copy" data-t="jobCopyLinkBtn">/.test(src));
  ok("4c", "and the wizard's button, built in JS, has the key too",
    /id="wz_q_copy"[^>]*>\$\{esc\(tr\('jobCopyLinkBtn'\)\)\}<\/button>/.test(src));
  /* Two keys, two jobs: jobLinkCopiedBtn is the word that replaces the button
     for a second, jobLinkCopiedMsg is the sentence the message line and the
     toast say. Swapped, the button reads "Link copied." and the line that
     is meant to be a sentence reads "Copied". */
  ok("4d", "the pressed label takes the button word, the report the sentence",
    /\$\('q_copy'\)\.textContent = tr\('jobLinkCopiedBtn'\)/.test(src) &&
    /btn\.textContent = tr\('jobLinkCopiedBtn'\)/.test(src) &&
    /msg\(el, tr\('jobLinkCopiedMsg'\), 'ok'\)/.test(src));
}

console.log("\n5. THE BELL MARKS WHAT IT OPENED");
{
  const B = grab("renderBell");
  ok("5a", "opening a job from the bell marks that row read",
    /if \(it\.key\) dismissAlert\(it\.key, it\.fp\);/.test(B));
  ok("5b", "and still opens the job", /showJob\(it\.id\)/.test(B));
  /* A row with no key cannot be marked; it must still open rather than
     throw or do nothing. */
  ok("5c", "a row with no key still opens the job", /if \(it\.key\) dismissAlert/.test(B));
  /* "Read" here means what the snooze beside it means -- seen, back in
     three hours if still true -- and NOT resolved. The same function does
     both, which is what keeps the two meanings from drifting apart. */
  ok("5d", "read and snooze are the same mechanism, so they cannot disagree",
    (B.match(/dismissAlert\(/g) || []).length === 2,
    (B.match(/dismissAlert\(/g) || []).length + " calls");
}

console.log("\n6. THE WORDS");
{
  const TL = loadTL();
  const L = ["en", "es", "fr"];
  for (const k of ["jobLinkCopiedBtn", "jobLinkCopiedMsg", "jobLinkCopyFailedMsg"]) {
    ok("6a:" + k, "is written in all three languages", L.every((l) => TL[l] && TL[l][k]),
      L.filter((l) => !(TL[l] || {})[k]).join(","));
  }
  /* A failure message with no remedy leaves somebody staring at a button.
     Every one of these sits beside a readout of the same link. */
  for (const [lang, remedy] of [["en", /select it/i], ["es", /selecci/i], ["fr", /sélectionnez/i]]) {
    ok("6b:" + lang, "the failure message says what to do instead",
      remedy.test(TL[lang].jobLinkCopyFailedMsg), TL[lang].jobLinkCopyFailedMsg);
  }
  ok("6c", "and it does not claim the link was copied",
    !/copied\.|copiado\.|copié\./i.test(TL.en.jobLinkCopyFailedMsg));
  ok("6d", "the button word is shorter than the sentence, in every language",
    L.every((l) => TL[l].jobLinkCopiedBtn.length < TL[l].jobLinkCopiedMsg.length),
    L.map((l) => `${l}:${TL[l].jobLinkCopiedBtn}/${TL[l].jobLinkCopiedMsg}`).join(" "));
}

console.log("\n7. ONE KEY, ONE DEFINITION");
{
  /* WRITTEN BECAUSE IT HAPPENED. jobLinkCopiedBtn already existed in all
     three dictionaries, next to reapprovalCopyLinkBtn, and area 6 added a
     second copy of it to each. JS keeps the last one and says nothing, so
     the page looked right and the suite stayed green -- while two
     definitions of one label sat there waiting to drift apart. loadTL()
     cannot see this: eval collapses the duplicate before the test gets it.
     So this reads the SOURCE TEXT, with the strings taken out first, since
     a translation may well contain "Note:" or ", total:". */
  /* tlRegionText() hands back the table in the one shape this scan reads --
     `{ en: {...}, es: {...}, fr: {...} }` -- whether it is still a literal on
     the page or the three website/js/i18n/<lang>.mjs files reassembled. */
  const REGION = tlRegionText();
  const dupesIn = (text) => {
    const out = [];
    for (const lang of ["en", "es", "fr"]) {
      const a = text.indexOf("\n  " + lang + ": {");
      if (a < 0) { out.push(lang + ":NOT-FOUND"); continue; }
      let d = 0, b = -1;
      for (let i = text.indexOf("{", a); i < text.length; i++) {
        if (text[i] === "{") d++;
        else if (text[i] === "}") { d--; if (d === 0) { b = i; break; } }
      }
      // Quoted text out of the way, so a colon inside a sentence is not a key.
      const bare = text.slice(a, b).replace(/'(?:[^'\\]|\\.)*'/g, "''");
      const seen = new Set();
      for (const m of bare.matchAll(/(?:^\s+|,\s*)([A-Za-z][A-Za-z0-9_]*)\s*:/gm)) {
        if (seen.has(m[1])) out.push(lang + ":" + m[1]);
        seen.add(m[1]);
      }
    }
    return out;
  };
  const found = dupesIn(REGION);
  ok("7a", "no language defines the same key twice", found.length === 0, found.join(", "));
  /* CANARY. A scan that found the wrong brace, or stripped the whole
     dictionary away with the strings, would report zero and read as a pass.
     Plant the exact shape that got through, and require it to be seen. */
  const planted = dupesIn(REGION.replace("\n  en: {", "\n  en: {\n    jobCopyLinkBtn:'Copy link',"));
  ok("7b", "CANARY: that scan does catch a duplicate when there is one",
    planted.length === 1 && planted[0] === "en:jobCopyLinkBtn", planted.join(", "));
  ok("7c", "CANARY: and it read real dictionaries, not three empty slices",
    REGION.length > 100000 && /\n  fr: \{/.test(REGION), REGION.length + " chars");
}

console.log("\n8. THE PAGE'S OWN ENGLISH IS THE KEY'S ENGLISH");
{
  /* The duplicate above was only half of it. A heading read "Snag list" in
     the markup and "Punch List" in the dictionary, so the page said one
     thing and then changed its mind on the first language pass -- in front
     of the reader, in their own language's pass, every load.

     WHAT THIS FORGIVES, deliberately: entities (&amp;), line wrapping, and
     typography -- "--" against an em dash, a straight apostrophe against a
     curly one, "..." against an ellipsis. Nine long paragraphs differ that
     way today and they are not what this is for. It catches a label whose
     WORDS differ, which is the one that is visible as a change. */
  const norm = (t) => t
    .replace(/&amp;/g, "&").replace(/&mdash;/g, "—").replace(/&nbsp;/g, " ")
    .replace(/&middot;/g, "·").replace(/&#39;|&apos;/g, "'").replace(/&hellip;/g, "…")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/—|--/g, "-").replace(/…|\.\.\./g, ".")
    .replace(/\s+/g, " ").trim();
  const VOID = /^(input|img|br|hr|meta|link|area|base|col|embed|source|track|wbr|textarea|option)$/i;
  const BODY = src.slice(src.indexOf("<body>"), src.indexOf('<script src="vendor/purify'));
  const scan = (text, dict) => {
    const out = [];
    let seen = 0;
    for (const m of text.matchAll(/<([a-z0-9]+)[^>]*\sdata-t="([A-Za-z0-9_]+)"[^>]*>/gi)) {
      const tag = m[1], key = m[2];
      if (VOID.test(tag)) continue;
      const after = text.slice(m.index + m[0].length);
      const close = after.indexOf("</");
      if (close < 0) continue;
      const inner = after.slice(0, close);
      if (/[<>]/.test(inner)) continue;   // child markup: section 7f of a243 covers those
      seen++;
      if (!(key in dict)) { out.push(key + " (no such key)"); continue; }
      if (norm(inner) !== norm(String(dict[key]))) out.push(`${key}: "${inner.trim()}" vs "${dict[key]}"`);
    }
    return { out, seen };
  };
  const TLen = loadTL().en;
  const r = scan(BODY, TLen);
  ok("8a", "every plain label already says what its key says", r.out.length === 0,
    r.out.slice(0, 4).join(" | "));
  ok("8b", "CANARY: and it had labels to read", r.seen > 150, r.seen + " labels compared");
  /* CANARY on the comparison itself: a scan whose normaliser flattened
     everything (or which never reached the dictionary) would report zero
     for any text at all. Plant a changed word and require it to be seen. */
  const planted = scan(BODY.replace('data-t="jobSecPunch">Punch list<',
                                    'data-t="jobSecPunch">Snag list<'), TLen);
  ok("8c", "CANARY: it does catch a label whose words changed",
    planted.out.length === 1 && planted.out[0].startsWith("jobSecPunch"),
    planted.out.join(" | "));
  /* ...and does NOT fire on the typography it is meant to forgive, or the
     exemption would be silently doing the catching. */
  const typo = scan(BODY.replace('data-t="jobSecPunch">Punch list<',
                                 'data-t="jobSecPunch">Punch list<'), TLen);
  ok("8d", "CANARY: and does not fire on a non-breaking space", typo.out.length === 0,
    typo.out.join(" | "));
}

console.log(`\n${failed === 0 ? "PASS" : "FAIL"}  ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
