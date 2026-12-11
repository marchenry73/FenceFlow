// a295 -- EVERY ON-SCREEN FOOTAGE READS IN THE OFFICE'S NUMBER STYLE.
//
//   node --test tests/a295-every-on-screen-footage-reads-in-the-office-number-style.test.mjs
//
// WHY THIS EXISTS. Passes 42-45 moved the run canvas, the satellite overlay,
// the Business report and the change list onto fmtFeet / fmtFeetPart. Nine
// more footage figures in website/dashboard.html still printed raw, so a
// French office read "1234 pi" or "120.0 pi nets", and an English one "1234 ft":
//   - Team > crew by-foot cell, the timesheet's feet cell, the pay week's
//     per-foot line (all toFixed(0));
//   - the pricing result's "N ft net" per run (toFixed(1): "120.0");
//   - the run editor's "N ft in all" (toFixed(1));
//   - the new-job wizard's run list ("6 ft tall", "1234 ft typed") and its
//     "Measured: N ft" line (Math.round);
//   - the cancellation panel's "Work not done, N ft at $1" (Math.round).
// Spanish opRunNet also said "%s ft netos" -- an English unit in Spanish.
//
// WHAT IT CHECKS.
//   1. Each call site hands its key a fmtFeet / fmtFeetPart figure, and no
//      toFixed / Math.round is left on those keys.
//   2. renderOfficePricingResult's per-run lines, run for real, read "1 234,5 pi nets" in fr
//      and "120 ft net" (not "120.0") in en.
//   3. No es / fr string spells the English unit "ft".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8").split("\r\n").join("\n");

const lang = {};
for (const code of ["en", "es", "fr"]) {
  lang[code] = (await import(pathToFileURL(resolve(ROOT, `website/js/i18n/${code}.mjs`)).href)).default;
}

// The same substitution as js/i18n.mjs's tr (a270 pins every copy to it).
const trFor = (c) => (key, ...args) => {
  const out = lang[c][key] || lang.en[key] || "";
  let i = 0;
  return out.replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m));
};
const plain = (s) => s.replace(/[  ]/g, " ");

function upTo(startsWith, end) {
  const i = html.indexOf(startsWith);
  assert.ok(i >= 0, `missing: ${startsWith}`);
  return html.slice(i, html.indexOf(end, i) + end.length);
}

function fn(name) {
  const start = html.indexOf("function " + name + "(");
  assert.ok(start >= 0, "not found: " + name);
  let depth = 0;
  for (let j = html.indexOf("{", start); j < html.length; j++) {
    if (html[j] === "{") depth++;
    else if (html[j] === "}" && !--depth) return html.slice(start, j + 1);
  }
  throw new Error("unclosed: " + name);
}

// key -> the figure each call site must pass (the first argument after the key).
const SITES = {
  crewByFootCell: "fmtFeet(feet)",
  timesheetFeetCell: "fmtFeet(c.feet)",
  payPerFootLine: "fmtFeet(r.feet)",
  opRunNet: "fmtFeetPart(r.net_feet)",
  reTotalFt: "fmtFeetPart(Math.round(total * 2) / 2)",
  wizRunFtTall: "fmtFeetPart(r.panel_height_ft)",
  wizRunFtTyped: "fmtFeet(r.manual_linear_feet)",
};

test("every footage call site passes a formatted figure", () => {
  for (const [key, want] of Object.entries(SITES)) {
    const calls = [...html.matchAll(new RegExp(`tr\\('${key}',\\s*`, "g"))];
    assert.equal(calls.length, 1, `${key}: one call site`);
    const at = calls[0].index + calls[0][0].length;
    assert.equal(html.slice(at, at + want.length), want, `${key} argument`);
  }
  // The wizard's measured line picks one of two keys; both read the same figure.
  assert.match(html, /tr\(cr\.closed_loop \? 'wizMeasuredLoop' : 'wizMeasured', fmtFeet\(wizRunFeetFromPoints\(\)\),/);
  // The cancellation panel formats once, then hands it to cancelFee.
  const cancel = fn("loadCancellationTerms");
  assert.match(cancel, /const feet = fmtFeet\(t\.feet\);/);
  assert.match(cancel, /tr\('cancelFee', feet\)/);
  // Nothing raw left on any of those keys.
  for (const key of [...Object.keys(SITES), "wizMeasured", "cancelFee"]) {
    for (const m of html.matchAll(new RegExp(`tr\\([^;]*'${key}'[^;]*`, "g"))) {
      assert.doesNotMatch(m[0], /toFixed\(|\bMath\.round\(\s*(?!total \* 2)/, `${key}: ${m[0]}`);
    }
  }
});

test("the pricing result reads each run's net feet in the office's style", () => {
  const consts = [upTo("const HRS_LOCALE =", ";\n"), upTo("const fmtHrs =", ";\n"),
    upTo("const fmtFeet =", ";\n"), upTo("const fmtFeetPart =", "\n};")].join("\n");
  // The per-run lines of renderOfficePricingResult, run for real. The rest of
  // the renderer (totals, deposit, markup) is other tests' business.
  const src = fn("renderOfficePricingResult");
  const at = src.indexOf("const runLines = runsOut.map(");
  assert.ok(at >= 0, "runLines block");
  const runLinesSrc = src.slice(at, src.indexOf("}).join('');", at) + "}).join('');".length);
  const render = (LANG, net) => {
    const ctx = {
      LANG, tr: trFor(LANG), esc: (s) => String(s), runLabel: () => "Front",
      runsOut: [{ run_sync_id: "r1", net_feet: net, posts: { total: 9 }, gate_count: 0 }],
    };
    vm.createContext(ctx);
    vm.runInContext(consts + "\n" + runLinesSrc + "\nthis.out = runLines;", ctx);
    return plain(ctx.out);
  };
  const fr = render("fr", 1234.5), en = render("en", 120), es = render("es", 120);
  assert.ok(fr.includes(plain(trFor("fr")("opRunNet", "1 234,5"))), fr);
  assert.ok(en.includes(trFor("en")("opRunNet", "120")) && !en.includes("120.0"), en);
  assert.ok(es.includes("120 pies netos"), es);
});

test("no Spanish or French string spells the English unit 'ft'", () => {
  for (const c of ["es", "fr"]) {
    for (const [k, v] of Object.entries(lang[c])) {
      if (typeof v !== "string") continue;
      assert.doesNotMatch(v, /(?:%s|\d) ?ft\b/, `${c}.${k}: ${v}`);
    }
  }
});
