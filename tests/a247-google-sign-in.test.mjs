// a247: SIGNING IN WITH GOOGLE, AND THE SWITCH THAT KEEPS IT HONEST.
//
// Three things can go wrong with an OAuth button, and all three have gone
// wrong in this repo before in other clothes:
//
// 1. A BUTTON THAT CANNOT WORK. Until the provider is enabled in Supabase
//    with a real Google OAuth client behind it, pressing it does not fail
//    gently -- it strands the person on a bare JSON page reading
//    {"code":400,...,"msg":"Unsupported provider: provider is not enabled"}.
//    Measured, on 6 Dec 2026, against the live project. So the button is on
//    the page only when config.js says so, and that flag ships false.
//
// 2. A SWITCH WITH NO READER, or a reader the page never reaches. The first
//    cut of this feature read the flag only inside setAuthMode() -- and a
//    cold load with no session never goes through setAuthMode, because
//    boot() puts the panel up itself. Flag on, button invisible, on the
//    commonest screen in the product. Found by loading the page. So the rule
//    is one function and this file runs it, rather than reading it.
//
// 3. ONE HASH, TWO MEANINGS. A refused Google sign-in returns
//    #error=access_denied&error_code=... -- the same shape an expired
//    password-reset link has. Told apart by a mark this page leaves before
//    it sends the tab away. Get that wrong and somebody who never asked for
//    a reset is told their reset link expired: a true-sounding sentence
//    about something that never happened.
//
// Sections:
//   1. the switch, and which way it ships
//   2. the rule, RUN: a truth table over flag x mode
//   3. both routes that show the panel ask it
//   4. the call itself, RUN
//   5. the two meanings of one hash, RUN
//   6. the panel says which thing failed
//   7. the words, in three languages
//   8. the markup

import { readFileSync } from "node:fs";
import { src, grab, grabConstLine, load, loadTL } from "./a27-pricelist-lib.mjs";

let passed = 0, failed = 0;
const ok = (id, what, cond, detail) => {
  if (cond) { passed++; console.log(`  ok    ${id} ${what}`); }
  else { failed++; console.log(`  FAIL  ${id} ${what}${detail ? " -- " + detail : ""}`); }
};

/* Comments on this page talk about the very identifiers these checks count.
   Stripping them first is not tidiness: a241's showToast count was failed by
   a correct comment explaining why the code did NOT call showToast. */
const stripComments = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, " ")
   .replace(/(^|[^:])\/\/[^\n]*/g, "$1 ")
   .replace(/<!--[\s\S]*?-->/g, " ");

const CODE = stripComments(src);
const CONFIG = readFileSync(new URL("../website/config.js", import.meta.url), "utf8");

// ============================================================================
console.log("\n1. THE SWITCH, AND WHICH WAY IT SHIPS");
{
  ok("1a", "config.js carries a GOOGLE_SIGNIN switch",
    /GOOGLE_SIGNIN\s*:/.test(CONFIG), "no GOOGLE_SIGNIN key in website/config.js");

  /* THE COMMITTED FILE SHIPS IT OFF. This is the one check here that is about
     a value rather than a behaviour, and it is deliberate: the live office
     serves this exact file, and a true here would put a button in front of
     paying customers that lands them on a Supabase error page. Flipping it is
     the LAST step of the provider setup, and this check is what makes that a
     decision somebody takes on purpose. */
  ok("1b", "and it ships OFF, so the live office cannot show a button the provider refuses",
    /GOOGLE_SIGNIN\s*:\s*false\s*,/.test(CONFIG),
    (/GOOGLE_SIGNIN\s*:\s*([^,\n]*)/.exec(CONFIG) || [])[1]);

  const line = grabConstLine("GOOGLE_ON");
  ok("1c", "the dashboard reads that switch and nothing else",
    /window\.FENCEFLOW_CONFIG/.test(line) && /GOOGLE_SIGNIN/.test(line), line);

  /* A dev copy running an older config.js has no such key. Undefined must
     read as off, not as on, or the one place without the provider configured
     is the one place that offers it. Evaluated, not assumed. */
  const evalOn = (cfg) => new Function("window", line + "\nreturn GOOGLE_ON;")({ FENCEFLOW_CONFIG: cfg });
  ok("1d", "a config with no such key reads as off", evalOn({}) === false, String(evalOn({})));
  ok("1e", "...and one that says true reads as on",
    evalOn({ GOOGLE_SIGNIN: true }) === true, String(evalOn({ GOOGLE_SIGNIN: true })));
}

// ============================================================================
console.log("\n2. THE RULE, RUN: A TRUTH TABLE OVER FLAG x MODE");
{
  const shown = (on, mode) => {
    const row = { style: { display: "none" } };
    const api = load(["paintGoogleRow"],
      { $: (id) => (id === "googleRow" ? row : null) },
      "let authMode = " + JSON.stringify(mode) + "; let GOOGLE_ON = " + (on ? "true" : "false") + ";");
    api.paintGoogleRow();
    return row.style.display;
  };

  ok("2a", "flag on, signing in: the button is there", shown(true, "signin") === "block", shown(true, "signin"));
  ok("2b", "flag on, creating an account: still there", shown(true, "signup") === "block", shown(true, "signup"));
  /* "One last step" is reached only by somebody already signed in; the only
     question left is which business they belong to. A way IN does not belong
     on it. */
  ok("2c", "flag on, one-last-step: gone", shown(true, "company") === "none", shown(true, "company"));
  ok("2d", "flag off: gone in every mode",
    ["signin", "signup", "company"].every((m) => shown(false, m) === "none"),
    ["signin", "signup", "company"].map((m) => m + "=" + shown(false, m)).join(" "));
}

// ============================================================================
console.log("\n3. BOTH ROUTES THAT SHOW THE PANEL ASK IT");
{
  const setMode = stripComments(grab("setAuthMode"));
  ok("3a", "setAuthMode asks the rule", /paintGoogleRow\(\)/.test(setMode));

  /* The route that was missed the first time. boot() shows #auth itself when
     there is no session at all -- the cold load, signed out -- and never
     calls setAuthMode. */
  const boot = stripComments(grab("boot"));
  const i = boot.indexOf("if(!user){");
  const noSession = i < 0 ? "" : boot.slice(i, boot.indexOf("return;", i));
  ok("3b", "and so does the no-session branch of boot, which does not go through setAuthMode",
    i >= 0 && /paintGoogleRow\(\)/.test(noSession),
    i < 0 ? "the no-session branch was not found at all" : noSession.slice(0, 120));

  /* ONE PREDICATE. Two routes writing the same rule themselves is how they
     come to disagree -- the whole lesson of enclosesLoop. The row's display
     may be assigned in exactly one place, and that place is the rule. */
  const writes = (CODE.match(/googleRow'\)\.style\.display\s*=/g) || []).length;
  ok("3c", "the row's visibility is decided in exactly one place",
    writes === 1, writes + " assignments to googleRow's display");
  ok("3d", "...and that place is paintGoogleRow",
    /googleRow'\)\.style\.display\s*=/.test(stripComments(grab("paintGoogleRow"))));
}

// ============================================================================
console.log("\n4. THE CALL ITSELF, RUN");
{
  const KEY = JSON.parse(/'([^']+)'/.exec(grabConstLine("OAUTH_TRY_KEY"))[1].replace(/^/, '"').replace(/$/, '"'));

  // A page whose URL already carries junk the redirect must not inherit.
  const LOC = { origin: "https://fenceflowapp.com", pathname: "/dashboard.html",
                search: "?utm=x", hash: "#signup" };

  const run = async ({ error = null, throws = null, startDisabled = false } = {}) => {
    const log = [];
    const btn = { disabled: startDisabled };
    const store = {};
    let seen = null;
    const msgs = [];
    const api = load(["signInWithGoogle"], {
      $: (id) => (id === "googleSignIn" ? btn : { style: {} }),
      msg: (el, text, kind) => msgs.push({ el, text, kind }),
      tr: (k) => "TR:" + k,
      sessionStorage: {
        setItem: (k, v) => { log.push("mark:" + k); store[k] = v; },
        removeItem: (k) => { log.push("unmark:" + k); delete store[k]; },
        getItem: (k) => (k in store ? store[k] : null),
      },
      location: LOC,
      db: { auth: { signInWithOAuth: async (arg) => {
        log.push("call");
        seen = arg;
        if (throws) throw throws;
        return { error };
      } } },
    }, grabConstLine("OAUTH_TRY_KEY"));
    await api.signInWithGoogle();
    return { log, btn, store, seen, msgs };
  };

  const good = await run();
  ok("4a", "it asks for Google", good.seen && good.seen.provider === "google",
    JSON.stringify(good.seen && good.seen.provider));

  /* The address the provider sends them back to has to match an allow-list
     entry exactly. A leftover #signup, or a reset link's own fragment, must
     not become part of it. */
  const redirect = good.seen && good.seen.options && good.seen.options.redirectTo;
  ok("4b", "it comes back to this page's own address, with nothing else on it",
    redirect === "https://fenceflowapp.com/dashboard.html", String(redirect));
  ok("4c", "...so neither the query nor the hash can leak into it",
    typeof redirect === "string" && !redirect.includes("utm") && !redirect.includes("#"), String(redirect));

  /* Office machines are shared. Without this, Google silently reuses whichever
     account that browser is already signed into, so the second crew member to
     sit down is signed in as the first. */
  const qp = (good.seen && good.seen.options && good.seen.options.queryParams) || {};
  ok("4d", "it offers an account chooser rather than reusing the browser's one",
    qp.prompt === "select_account", JSON.stringify(qp));

  /* ORDER MATTERS. The mark has to be written before the tab leaves, because
     after it there is no page left to write anything. */
  ok("4e", "the return-trip mark is set BEFORE the provider call",
    good.log.indexOf("mark:" + KEY) >= 0 && good.log.indexOf("mark:" + KEY) < good.log.indexOf("call"),
    good.log.join(" -> "));
  ok("4f", "and it survives a call that redirects", good.store[KEY] !== undefined, JSON.stringify(good.store));

  // Nothing was sent anywhere: clear the mark so it cannot explain a later error.
  const bad = await run({ error: { message: "Unsupported provider: provider is not enabled" } });
  ok("4g", "a refused call clears the mark again", bad.store[KEY] === undefined, JSON.stringify(bad.store));
  ok("4h", "...and gives the button back", bad.btn.disabled === false, String(bad.btn.disabled));
  const last = bad.msgs[bad.msgs.length - 1] || {};
  ok("4i", "...and says so as an error", last.kind === "err", JSON.stringify(last));
  /* Our sentence says what to do; the provider's own words are kept because
     they are the only thing that knows why. Rewriting them away has erased 42
     real messages in this project before. */
  ok("4j", "...keeping the provider's own words, which name the real cause",
    typeof last.text === "string" && last.text.includes("provider is not enabled"), String(last.text));
  ok("4k", "...on top of a sentence of ours, not instead of one",
    typeof last.text === "string" && last.text.includes("TR:authErrGoogleFailed"), String(last.text));

  const thrown = await run({ throws: new Error("network down") });
  ok("4l", "a thrown failure is handled too, not left unhandled",
    thrown.btn.disabled === false && (thrown.msgs[thrown.msgs.length - 1] || {}).kind === "err",
    JSON.stringify(thrown.msgs[thrown.msgs.length - 1]));

  /* One attempt at a time, exactly as signIn() does it: a second click while
     the first is still being set up races it, and the loser's error paints
     over the winner's. */
  const second = await run({ startDisabled: true });
  ok("4m", "a second click while the first is in flight does nothing",
    second.log.length === 0, second.log.join(" -> "));
}

// ============================================================================
console.log("\n5. THE TWO MEANINGS OF ONE HASH, RUN");
{
  const from = src.indexOf("const OAUTH_TRY_KEY");
  const to = src.indexOf(";", src.indexOf("const recoveryLinkFailed", from)) + 1;
  const block = src.slice(from, to);
  ok("5a", "the two readings are decided in one block", from >= 0 && to > from, `${from}..${to}`);

  const decide = (hash, mark, { inRecovery = false, now = 1000000 } = {}) => {
    const store = mark === null ? {} : { ff_oauth_try: String(mark) };
    let removed = false;
    const f = new Function("AUTH_HASH", "sessionStorage", "Date", "inRecovery",
      block + "\nreturn {oauthReturnFailed, recoveryLinkFailed};");
    const out = f(hash, {
      getItem: (k) => (k in store ? store[k] : null),
      removeItem: () => { removed = true; },
      setItem: () => {},
    }, { now: () => now }, inRecovery);
    return { ...out, removed };
  };

  const ERR = "#error=access_denied&error_code=otp_expired&error_description=x";

  const refused = decide(ERR, 999000);            // we sent them, 1s ago
  ok("5b", "an error hash right after WE sent them to a provider reads as the provider",
    refused.oauthReturnFailed === true && refused.recoveryLinkFailed === false, JSON.stringify(refused));

  const reset = decide(ERR, null);                 // nobody pressed the button
  ok("5c", "the same hash with no such mark reads as the dead reset link it has always been",
    reset.oauthReturnFailed === false && reset.recoveryLinkFailed === true, JSON.stringify(reset));

  /* A mark left behind by a sign-in attempt half an hour ago must not explain
     an unrelated reset failure now. */
  const stale = decide(ERR, 1000000 - 11 * 60 * 1000);
  ok("5d", "a stale mark explains nothing",
    stale.oauthReturnFailed === false && stale.recoveryLinkFailed === true, JSON.stringify(stale));

  const clean = decide("#access_token=abc&token_type=bearer", 999000);
  ok("5e", "a hash with no error at all is neither",
    clean.oauthReturnFailed === false && clean.recoveryLinkFailed === false, JSON.stringify(clean));

  /* A real recovery session wins outright: it is a signed-in session, and the
     office must stay shut until the password has actually been changed. */
  const rec = decide("#access_token=abc&type=recovery", 999000, { inRecovery: true });
  ok("5f", "a live recovery hash is not reported as a failure of anything",
    rec.recoveryLinkFailed === false, JSON.stringify(rec));

  ok("5g", "the mark is consumed on every load, so it can never explain a second error",
    [refused, reset, stale, clean].every((r) => r.removed === true),
    [refused, reset, stale, clean].map((r) => r.removed).join(","));
}

// ============================================================================
console.log("\n6. THE PANEL SAYS WHICH THING FAILED");
{
  const boot = stripComments(grab("boot"));
  const i = boot.indexOf("if(!user){");
  const branch = i < 0 ? "" : boot.slice(i, boot.indexOf("return;", i));
  ok("6a", "the dead-reset-link sentence is still shown", /recoveryErrLinkExpired/.test(branch));
  ok("6b", "and the refused-Google sentence has its own", /authErrGoogleFailed/.test(branch));
  /* One load cannot print both. They answer the same hash, so written as two
     independent ifs the refused-Google case would also be told its reset link
     expired -- the very confusion this split exists to end. */
  ok("6c", "and only one of them can be said on any one load",
    /else\s+if\s*\(\s*oauthReturnFailed\s*\)/.test(branch),
    branch.replace(/\s+/g, " ").slice(0, 200));
  ok("6d", "each is reached by its own reading of the hash",
    /recoveryLinkFailed\)[\s\S]{0,80}recoveryErrLinkExpired/.test(branch) &&
    /oauthReturnFailed\)[\s\S]{0,80}authErrGoogleFailed/.test(branch),
    branch.replace(/\s+/g, " ").slice(0, 200));
}

// ============================================================================
console.log("\n7. THE WORDS, IN THREE LANGUAGES");
{
  const TL = loadTL();
  const KEYS = ["authGoogleOr", "authGoogleBtn", "authGoogleStarting", "authErrGoogleFailed"];
  for (const lang of ["en", "es", "fr"]) {
    const missing = KEYS.filter((k) => !TL[lang] || !TL[lang][k]);
    ok("7a:" + lang, "every new word is written in this language", missing.length === 0, missing.join(", "));
  }

  // The button has to name the thing it hands you to, in every language.
  ok("7b", "the button says Google wherever it is read",
    ["en", "es", "fr"].every((l) => /google/i.test(TL[l].authGoogleBtn || "")),
    ["en", "es", "fr"].map((l) => l + "=" + TL[l].authGoogleBtn).join(" | "));

  /* A REASON WITH NO REMEDY IS HALF A MESSAGE. Somebody stopped at the door
     needs the other door named, or the page has told them only that they are
     stuck. */
  const remedy = { en: /password/i, es: /contrase/i, fr: /mot de passe/i };
  for (const lang of ["en", "es", "fr"]) {
    ok("7c:" + lang, "the failure sentence offers the way in that still works",
      remedy[lang].test(TL[lang].authErrGoogleFailed || ""), TL[lang].authErrGoogleFailed);
  }

  /* ...and never claims the thing it is reporting the failure of. */
  const claims = { en: /\bsigned in\b|\bwelcome\b/i, es: /\bsesión iniciada\b/i, fr: /\bconnecté\b/i };
  for (const lang of ["en", "es", "fr"]) {
    ok("7d:" + lang, "...and does not claim the sign-in worked",
      !claims[lang].test(TL[lang].authErrGoogleFailed || ""), TL[lang].authErrGoogleFailed);
  }
}

// ============================================================================
console.log("\n8. THE MARKUP");
{
  const row = /<div id="googleRow"([^>]*)>([\s\S]*?)<\/div>\s*<\/div>/.exec(src);
  ok("8a", "there is a googleRow on the page", !!row);
  ok("8b", "it starts hidden, so nothing flashes before the rule has spoken",
    !!row && /display:\s*none/.test(row[1]), row && row[1]);
  ok("8c", "the button inside it carries a translation key, not a hardcoded word",
    /id="googleSignIn"[^>]*data-t="authGoogleBtn"/.test(src));
  ok("8d", "and it is wired to the handler",
    /\$\('googleSignIn'\)\.addEventListener\('click',\s*signInWithGoogle\)/.test(CODE));

  /* The row sits OUTSIDE the two field blocks, which setAuthMode shows and
     hides for its own reasons. Nested inside either, its visibility would be
     decided twice by rules that know nothing about each other. */
  /* Counted, not pattern-matched: if more <div>s have opened than closed
     between a field block and the row, the row is inside it. */
  const depthFrom = (openerRe) => {
    const a = src.search(openerRe), b = src.indexOf('<div id="googleRow"');
    if (a < 0 || b < 0 || b < a) return 0;
    const between = src.slice(a, b);
    return (between.match(/<div\b/g) || []).length - (between.match(/<\/div>/g) || []).length;
  };
  const inLogin  = depthFrom(/<div id="loginFields"/);
  const inSignup = depthFrom(/<div id="signupFields"/);
  ok("8e", "it is not nested inside the field blocks that the mode switch hides",
    inLogin === 0 && inSignup === 0, `loginFields depth ${inLogin}, signupFields depth ${inSignup}`);
  /* ...and that count can tell, which a row genuinely inside one would prove. */
  const nested = (() => {
    const b = src.indexOf('<div id="googleRow"');
    const moved = src.slice(0, b) + '<div id="zzNest">' + src.slice(b);
    const a = moved.search(/<div id="zzNest"/);
    const between = moved.slice(a, moved.indexOf('<div id="googleRow"', a));
    return (between.match(/<div\b/g) || []).length - (between.match(/<\/div>/g) || []).length;
  })();
  ok("8f", "CANARY: the depth count does report a row that IS nested", nested === 1, String(nested));
}

console.log(`\n${failed === 0 ? "PASS" : "FAIL"}  ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
