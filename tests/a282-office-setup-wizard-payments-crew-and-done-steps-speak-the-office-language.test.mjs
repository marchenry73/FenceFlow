// a282 -- THE BUSINESS SETUP WIZARD'S "CARD PAYMENTS", "CREW" AND "DONE" STEPS
// SPEAK THE OFFICE'S LANGUAGE.
//
//   node --test tests/a282-office-setup-wizard-payments-crew-and-done-steps-speak-the-office-language.test.mjs
//
// WHY THIS EXISTS. a279/a280/a281 translated the setup wizard's frame and its
// first five steps. The last three were still all English on a Spanish or
// French page: the Card payments heading and paragraph, the whole Crew step
// (paragraph, "Add a crew member", column heads, "Nobody added yet.", "Not
// visible"), and the Done screen ("You're set up", "— optional", "Nothing left
// to check.", "Create your first client", "Close").
//
// The crew table is the Team tab's roster, so it reuses crew* keys; the Crew
// paragraph names the checklist line through setupStepCrewLabel, as the
// Business step does with setupStepBusinessLabel. Done's Close reuses
// jobCloseBtn, the same key as the wizard frame's own Close.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8").split("\r\n").join("\n");

function region(from, to) {
  const i = html.indexOf(from);
  assert.ok(i >= 0, `missing: ${from}`);
  const j = html.indexOf(to, i + from.length);
  assert.ok(j > i, `missing end: ${to}`);
  return html.slice(i, j);
}

const lang = {};
for (const c of ["en", "es", "fr"]) {
  lang[c] = (await import(pathToFileURL(resolve(ROOT, `website/js/i18n/${c}.mjs`)).href)).default;
}

const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const fn = (head) => region(head, "\n}\n") + "\n}";

const paySrc = fn("function swPaymentsHtml(){");
const crewSrc = fn("function swCrewHtml(){");
const doneSrc = fn("async function swDoneHtml(){");

const trFor = (c) => (key, ...args) => {
  const out = lang[c][key] || lang.en[key] || "";
  let i = 0;
  return out.replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m));
};
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const shown = (h) => h.replace(/<[^>]*>/g, " ").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/\s+/g, " ");
const money = (n) => "$" + Number(n).toFixed(2);

const renderPay = (c) => new Function("tr", "esc", paySrc + "\nreturn swPaymentsHtml();")(trFor(c), esc);
// The page's real fmtRate (a296), so the rate cells read each language's unit.
const fmtRateSrc = region("const fmtRate =", ";\n") + ";";
const renderCrew = (c, employees = [], employeesHavePay = true) =>
  new Function("tr", "esc", "money", "employees", "employeesHavePay",
    fmtRateSrc + "\n" + crewSrc + "\nreturn swCrewHtml();")(
    trFor(c), esc, money, employees, employeesHavePay);
async function renderDone(c, steps) {
  const db = { rpc: async () => ({ data: steps, error: null }) };
  const setupText = (st) => ({ label: `L:${st.step}`, detail: `D:${st.step}` });
  return new Function("tr", "esc", "db", "renderSetup", "setupText", "uiIcon",
    `let setupSteps;\n${doneSrc}\nreturn swDoneHtml();`)(
    trFor(c), esc, db, () => {}, setupText, () => "<svg></svg>");
}

const STEPS = [{ step: "labour_rate", done: true, essential: true }, { step: "crew", done: false, essential: false }];
const CREW = [
  { name: "Ana", role: "Installer", pay_type: "HOURLY", hourly_rate: 25 },
  { name: "", role: "", pay_type: "PER_FOOT", per_foot_rate: 3 },
];

test("the Card payments, Crew and Done steps have none of the old English", () => {
  const src = code(paySrc + "\n" + crewSrc + "\n" + doneSrc);
  const OLD = ["<h2>Card payments</h2>", "Connect Stripe or Square", "<h2>Crew</h2>", "The people who work",
    ">Add a crew member<", "<th>Name</th>", "<th>Role</th>", "<th>Rate</th>", "Nobody added yet", "'Not visible'",
    "You're set up", "— optional", "Nothing left to check", ">Create your first client<", ">Close<"];
  // POSITIVE CONTROL: the old lines are caught.
  const old = `<h2>Crew</h2><th>Name</th> : 'Not visible'}<button>Close</button>`;
  assert.deepEqual(OLD.filter((s) => old.includes(s)), ["<h2>Crew</h2>", "<th>Name</th>", "'Not visible'", ">Close<"]);
  for (const english of OLD) assert.ok(!src.includes(english), `"${english}" is still hard-coded`);
});

test("rendered for real in Spanish and French, the three steps have no English left", async () => {
  const ENGLISH = ["Card", "Connect Stripe","Optional", "skip", "Settings", "Crew", "people", "Next moves", "Add a",
    "Name", "Role", "Rate", "Nobody", "Not visible", "Unnamed", "set up", "optional", "Nothing", "Create", "Close", "%s"];
  for (const c of ["es", "fr"]) {
    const pages = {
      pay: shown(renderPay(c)),
      crewEmpty: shown(renderCrew(c)),
      crew: shown(renderCrew(c, CREW)),
      crewHidden: shown(renderCrew(c, CREW, false)),
      done: shown(await renderDone(c, STEPS)),
      doneEmpty: shown(await renderDone(c, [])),
    };
    for (const [name, page] of Object.entries(pages)) {
      // "Stripe" / "Square" are names and stay; the role "Installer" is typed data.
      for (const s of ENGLISH) assert.ok(!page.replace("Installer", "").includes(s), `English in ${c} ${name}: "${s}"`);
    }
    const t = trFor(c);
    assert.ok(pages.pay.includes(lang[c].swStepPayments) && pages.pay.includes(lang[c].swPaymentsSub), `${c}: payments`);
    assert.ok(pages.crewEmpty.includes(t("swCrewSub", lang[c].setupStepCrewLabel)), `${c}: crew sentence names the checklist line`);
    for (const k of ["swStepCrew", "swCrewAddBtn", "crewColName", "crewColRole", "crewColRate", "swCrewEmpty"]) {
      assert.ok(pages.crewEmpty.includes(lang[c][k]), `${c}: missing ${k}`);
    }
    assert.ok(pages.crew.includes(lang[c].crewUnnamed), `${c}: a nameless crew member reads Unnamed`);
    assert.ok(pages.crew.includes(t("ratePerHr", "$25.00")) && pages.crew.includes(t("ratePerFt", "$3.00")),
      `${c}: rates carry the language's unit: ${pages.crew}`);
    assert.ok(pages.crewHidden.includes(lang[c].crewPayNotVisible), `${c}: hidden pay`);
    for (const k of ["swDoneHead", "swDoneOptional", "swDoneFirstClientBtn", "jobCloseBtn"]) {
      assert.ok(pages.done.includes(lang[c][k]), `${c}: missing ${k}`);
    }
    assert.ok(pages.doneEmpty.includes(lang[c].swDoneNothingLeft), `${c}: empty checklist line`);
  }
});

test("English reads word for word as before", async () => {
  const pay = shown(renderPay("en"));
  assert.ok(pay.includes("Card payments Connect Stripe or Square so the app can ask a customer for a deposit by card. Optional -- skip it and take payments another way, or come back to this from Settings later."), pay);
  const crew = shown(renderCrew("en"));
  for (const x of ["Crew",
    'The people who work for you, so hours and job assignments have a name on them. Optional -- Next moves on with nobody added, and "Your crew" stays on your setup checklist as a reminder until somebody is.',
    "Add a crew member", "Name Role Rate", "Nobody added yet."]) {
    assert.ok(crew.includes(x), `en Crew lost: ${x}`);
  }
  const rows = shown(renderCrew("en", CREW));
  assert.ok(rows.includes("Ana Installer $25.00/hr"), rows);
  assert.ok(rows.includes("$3.00/ft"), rows);
  assert.ok(shown(renderCrew("en", CREW, false)).includes("Ana Installer Not visible"));
  const done = shown(await renderDone("en", STEPS));
  for (const x of ["You're set up", "L:labour_rate D:labour_rate", "L:crew — optional D:crew", "Create your first client", "Close"]) {
    assert.ok(done.includes(x), `en Done lost: ${x}`);
  }
  assert.ok(!done.includes("L:labour_rate — optional"), "an essential step is not marked optional");
  assert.ok(shown(await renderDone("en", [])).includes("Nothing left to check."));
});

test("ids and the hidden-pay explanation are untouched; typed names are escaped", async () => {
  const pay = renderPay("fr");
  for (const id of ["sw_processorBox", "sw_processorChoices", "sw_processorMsg"]) assert.ok(pay.includes(`id="${id}"`), `lost #${id}`);
  assert.match(renderCrew("es"), /id="sw_add_crew"/);
  assert.match(renderCrew("es"), /<td colspan="3" class="empty">/);
  const hidden = renderCrew("fr", CREW, false);
  assert.ok(hidden.includes(`title="${esc(lang.fr.crewPayNotVisibleTitle)}"`), "hidden pay says why");
  const evil = renderCrew("en", [{ name: '<b>"x"</b>', role: "<i>", pay_type: "HOURLY", hourly_rate: 0 }]);
  assert.ok(!evil.includes("<b>") && !evil.includes("<i>"), "typed name/role escaped");
  const done = await renderDone("es", STEPS);
  for (const id of ["sw_first_client", "sw_done_close"]) assert.ok(done.includes(`id="${id}"`), `lost #${id}`);
});

test("every key the three steps use exists in en/es/fr with the same %s count", () => {
  const used = new Set();
  for (const m of code(paySrc + "\n" + crewSrc + "\n" + doneSrc).matchAll(/\btr\(\s*'([A-Za-z0-9_]+)'/g)) used.add(m[1]);
  assert.ok(used.size >= 18, `expected 18+ keys, found ${used.size}`);
  const count = (s) => (s.match(/%s/g) || []).length;
  for (const key of used) {
    for (const c of ["en", "es", "fr"]) {
      assert.ok(typeof lang[c][key] === "string" && lang[c][key].trim(), `${c}.${key} missing`);
      assert.equal(count(lang[c][key]), count(lang.en[key]), `${c}.${key} has the wrong number of %s`);
    }
  }
  const NEW = ["swPaymentsSub", "swCrewSub", "swCrewAddBtn", "swCrewEmpty", "swDoneHead", "swDoneOptional",
    "swDoneNothingLeft", "swDoneFirstClientBtn"];
  for (const key of NEW) {
    assert.ok(used.has(key), `${key} is defined but no longer used`);
    assert.notEqual(lang.es[key], lang.en[key], `es.${key} is English`);
    assert.notEqual(lang.fr[key], lang.en[key], `fr.${key} is English`);
  }
  assert.equal(count(lang.en.swCrewSub), 1);
});
