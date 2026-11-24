/**
 * A201 -- A FAILED my_onboarding READ MUST NOT RENDER AS "HE HAS DONE
 * NOTHING", AND MUST NOT OFFER A SECOND SUBSCRIPTION.
 *
 * Run with:  node tests/a201-onboarding-read-must-not-guess.test.mjs
 *
 * welcome.html read the three onboarding flags like this:
 *
 *     const { data } = await db.rpc('my_onboarding');
 *     const r = Array.isArray(data) ? data[0] : data;
 *     return { details: !!r?.details_done, ... }
 *
 * The error was discarded, so one failed request -- a dropped connection, an
 * expired token, a 500 -- produced `!!undefined` three times, which is three
 * falses, which render() reads as a company that has set nothing up. A paying
 * owner was then asked to retype his business, RE-SIGN the service agreement,
 * and finally shown three plan cards whose buttons are three live Stripe
 * checkouts. The comment above that line already described this harm as
 * fixed; what had actually been fixed was only the billing=success poll, and
 * the poll gives up after ten tries (~20s) and falls through to the same
 * three buttons.
 *
 * The rule this file enforces is the project's own: an empty or failed answer
 * must never render as a confident fact. Here the "fact" is an empty account,
 * and it costs money in both directions -- a second subscription bought, or
 * an owner who abandons a page that has forgotten him.
 *
 * Static checks, each scoped to a named region of the file and each paired
 * with a CANARY that sabotages a copy of that same region and asserts the
 * check would have gone red. A guard that reads a comment, or reads a region
 * that has moved, reports clean for code it never looked at.
 */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok    ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? " -- " + detail : ""}`); }
};

const src = readFileSync(new URL("../website/welcome.html", import.meta.url), "utf8");

/** The text between two markers, or '' -- so a moved region reads as empty
 *  and every assertion over it fails loudly rather than passing. */
function region(from, to, label) {
  const a = src.indexOf(from);
  if (a < 0) { ok(`control: region ${label} starts at ${JSON.stringify(from)}`, false); return ""; }
  const b = src.indexOf(to, a + from.length);
  if (b < 0) { ok(`control: region ${label} ends at ${JSON.stringify(to)}`, false); return ""; }
  ok(`control: region ${label} was located (${b - a} chars)`, b - a > 40);
  return src.slice(a, b);
}

/* ------------------------------------------------------------------
 * 1. THE READ ITSELF -- RUN, not grepped.
 *
 * read() is sliced out of the page and executed against a stubbed db, so what
 * is tested is what it RETURNS for each kind of answer. A regex asserting
 * that the word `error` appears would pass over a read() that destructures it
 * and then ignores it, which is a hair's breadth from the original defect.
 * ---------------------------------------------------------------- */
const readFn = region("const read = async ()", "/* An invitation link arrives", "read()");
{
  ok("the my_onboarding call destructures error",
     /const\s*\{\s*data\s*,\s*error\s*\}\s*=\s*await\s+db\.rpc\(\s*'my_onboarding'/.test(readFn),
     readFn.split("\n").find((l) => l.includes("my_onboarding")) || "(no my_onboarding line in the region)");

  // CANARY: the discarded-error form is what shipped. The check must reject it.
  const sabotaged = readFn.replace(/const\s*\{\s*data\s*,\s*error\s*\}/, "const { data }");
  ok("CANARY: putting `const { data }` back is detected",
     !/const\s*\{\s*data\s*,\s*error\s*\}\s*=\s*await\s+db\.rpc\(\s*'my_onboarding'/.test(sabotaged));

  const body = readFn.slice(readFn.indexOf("const read = async ()"));
  const decl = body.match(/const read = async \(\)[\s\S]*?\n\};/);
  ok("control: read() was sliced whole and ends at its own brace", !!decl);

  if (decl) {
    const build = (answer) => {
      const db = { rpc: async () => answer };
      const tr = (k) => "TR:" + k;
      return eval(decl[0] + " read");
    };
    const row = { details_done: true, agreement_done: true, plan_done: true };

    const onError = await build({ data: null, error: { message: "JWT expired" } })();
    ok("an error answer does not claim to know", onError.known === false, JSON.stringify(onError));
    ok("and it does not report the three flags as false facts",
       onError.known === false && onError.details === false && onError.agreement === false,
       "flags are false, which is only safe because known is false: " + JSON.stringify(onError));
    ok("and it keeps what the server said, for the screen to show",
       onError.detail === "JWT expired", JSON.stringify(onError.detail));

    const onNull = await build({ data: null, error: null })();
    ok("a null answer does not claim to know", onNull.known === false, JSON.stringify(onNull));

    const onEmptyArray = await build({ data: [], error: null })();
    ok("an empty array does not claim to know", onEmptyArray.known === false, JSON.stringify(onEmptyArray));

    const onGood = await build({ data: [row], error: null })();
    ok("a real answer is known and carries the flags",
       onGood.known === true && onGood.details === true && onGood.agreement === true && onGood.plan === true,
       JSON.stringify(onGood));

    const onGoodObject = await build({ data: { ...row, plan_done: false }, error: null })();
    ok("a single-object answer is read the same way",
       onGoodObject.known === true && onGoodObject.plan === false, JSON.stringify(onGoodObject));

    // CANARY: the shipped read(), run against the same stub. It reports three
    // falses for a failed request and has no way to say it does not know --
    // which is the whole defect, demonstrated rather than described.
    const shipped = async (answer) => {
      const { data } = answer;
      const r = Array.isArray(data) ? data[0] : data;
      return { details: !!r?.details_done, agreement: !!r?.agreement_done, plan: !!r?.plan_done };
    };
    const shippedOnError = await shipped({ data: null, error: { message: "JWT expired" } });
    ok("CANARY: the shipped read() returns all-false with no way to say it failed",
       shippedOnError.known === undefined && shippedOnError.details === false &&
       shippedOnError.plan === false, JSON.stringify(shippedOnError));
  }
}

/* ------------------------------------------------------------------
 * 2. render() REFUSES TO DRAW A STAGE IT CANNOT JUSTIFY.
 * ---------------------------------------------------------------- */
const renderFn = region("function render() {", "function renderPlans()", "render()");
{
  const flat = renderFn.replace(/\s+/g, " ");
  ok("render() tests whether the answer is known before it picks a stage",
     /state\.known/.test(flat) && flat.indexOf("state.known") < flat.indexOf("const stage"),
     "render() computes a stage before (or without) consulting state.known");

  ok("not knowing returns early, so no step card is shown",
     /if\s*\(\s*!\s*known\s*\)\s*\{[\s\S]*?return;/.test(renderFn) ||
     /if\s*\(\s*!\s*state\.known\s*\)\s*\{[\s\S]*?return;/.test(renderFn),
     "there is no early return for the unknown case");

  ok("the plan cards are explicitly hidden on that path",
     /cardPlan/.test(renderFn.slice(0, renderFn.indexOf("const stage") < 0 ? renderFn.length : renderFn.indexOf("const stage"))),
     "cardPlan is not hidden before the stage is computed");

  ok("the could-not-confirm card is what is shown instead",
     /cardUnconfirmed/.test(renderFn));

  // CANARY: remove the guard from a copy and the first check must go red.
  const sabotaged = renderFn.replace(/state\.known/g, "true");
  const flatS = sabotaged.replace(/\s+/g, " ");
  ok("CANARY: a render() that never consults state.known is detected",
     !(/state\.known/.test(flatS) && flatS.indexOf("state.known") < flatS.indexOf("const stage")));
}

/* ------------------------------------------------------------------
 * 3. THE STATE STARTS OUT NOT KNOWING.
 *
 * `let state = { details:false, ... }` without `known` means every `!!`
 * downstream reads a fresh page as an empty account again.
 * ---------------------------------------------------------------- */
{
  const decl = src.match(/let state = \{[^}]*\}/);
  ok("control: the state initialiser was found", !!decl);
  ok("state starts with known:false", !!decl && /known:\s*false/.test(decl[0]),
     decl ? decl[0] : "");
}

/* ------------------------------------------------------------------
 * 4. GIVING UP AFTER THE POLL MUST NOT MEAN ASKING FOR THE MONEY AGAIN.
 *
 * The ten-try loop exists because Stripe returns the browser before the
 * webhook lands. When it runs out, the old code simply rendered the plan
 * stage: three live checkouts, shown to a man who has just paid.
 * ---------------------------------------------------------------- */
const pollRegion = region("if (returned === 'success'", "if (returned) history.replaceState", "the billing poll");
{
  ok("the poll only runs when the first read actually succeeded",
     /state\.known/.test(pollRegion),
     "the poll does not check that it knows anything");

  ok("a failed poll read does not overwrite what was known",
     /if\s*\(\s*again\.known\s*\)\s*state\s*=\s*again/.test(pollRegion.replace(/\s+/g, " ")),
     "the loop assigns each read's answer unconditionally");

  ok("running out of tries ends in the could-not-confirm screen, not the plan cards",
     /known:\s*false/.test(pollRegion) && /paidNotConfirmed/.test(pollRegion),
     "no known:false + paidNotConfirmed after the loop");

  // CANARY: the shipped loop reassigned state every pass and then fell
  // through. Prove that shape is rejected.
  const sabotaged = pollRegion.replace(/if\s*\(\s*again\.known\s*\)\s*state\s*=\s*again;?/, "state = again;");
  ok("CANARY: an unconditional `state = again` is detected",
     !/if\s*\(\s*again\.known\s*\)\s*state\s*=\s*again/.test(sabotaged.replace(/\s+/g, " ")));
}

/* ------------------------------------------------------------------
 * 5. THE RETRY IS REAL: markup, listener, and wording in all three
 *    languages. A screen that says "could not confirm" and offers no way
 *    forward is a dead end, which is the failure this project calls a reason
 *    with no remedy.
 * ---------------------------------------------------------------- */
{
  ok("the could-not-confirm card exists in the markup", /id="cardUnconfirmed"/.test(src));
  ok("it has a retry control", /id="retryConfirm"/.test(src));
  ok("something listens to the retry control",
     /\$\('retryConfirm'\)\.addEventListener/.test(src));
  ok("the retry actually re-reads my_onboarding rather than reloading blindly",
     /retryConfirm'\)\.addEventListener[\s\S]{0,400}await read\(\)/.test(src));

  const at = src.indexOf("const L = {");
  const open = src.indexOf("{", at);
  let depth = 0, end = -1;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") { depth--; if (depth === 0) { end = i + 1; break; } }
  }
  const L = eval("(" + src.slice(open, end) + ")");
  for (const lang of ["en", "es", "fr"]) {
    ok(`control: ${lang} table has real keys`, Object.keys(L[lang] || {}).length > 20);
    for (const key of ["couldNotConfirmHead", "couldNotConfirmSub", "retryConfirm", "checkingAgain",
                       "stillCannotConfirm", "paidNotConfirmed"]) {
      ok(`${lang}.${key} exists and says something`,
         typeof L[lang]?.[key] === "string" && L[lang][key].length > 3,
         JSON.stringify(L[lang]?.[key]));
    }
    // The point of the paid message is that he must NOT pay twice.
    const paid = String(L[lang]?.paidNotConfirmed || "").toLowerCase();
    ok(`${lang}.paidNotConfirmed warns against paying twice`,
       /twice|second time|dos veces|segunda vez|deux fois|deuxième fois/.test(paid),
       JSON.stringify(L[lang]?.paidNotConfirmed));
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
