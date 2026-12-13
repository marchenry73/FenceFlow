// The staff admin page wears the office's look, asks one question at a time,
// and says what needs doing without ever calling a failed read "nothing".
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(join(ROOT, "website", f), "utf8").replace(/\r\n/g, "\n");
const admin = read("admin.html");
const office = read("dashboard.html");

function grab(text, name) {
  let start = text.indexOf("function " + name + "(");
  assert.ok(start > 0, "not found: " + name);
  if (text.slice(start - 6, start) === "async ") start -= 6;
  let p = text.indexOf("(", start), depth = 0;
  for (; p < text.length; p++) { if (text[p] === "(") depth++; else if (text[p] === ")" && !--depth) break; }
  for (let j = text.indexOf("{", p), d = 0; j < text.length; j++) {
    if (text[j] === "{") d++;
    else if (text[j] === "}" && !--d) return text.slice(start, j + 1);
  }
  throw new Error("unbalanced: " + name);
}

// ---------------------------------------------------------------- the look

/** The colours a page's own sheet gives a theme. First one written wins for
 *  light (later :root blocks on the office add other things). */
function tokens(src, selector) {
  const out = {};
  for (let at = src.indexOf(selector + "{"); at >= 0; at = src.indexOf(selector + "{", at + 1)) {
    const body = src.slice(at, src.indexOf("}", at)).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of body.matchAll(/(--[\w-]+)\s*:\s*(#[0-9A-Fa-f]{3,8})/g)) out[m[1]] ??= m[2].toUpperCase();
  }
  return out;
}
const SHARED = ["--bg", "--paper", "--surface", "--line", "--divider", "--text", "--muted", "--orange", "--cta",
  "--on-cta", "--cta-hover", "--teal", "--teal-ink", "--bad"];

function differences(a, o, selector) {
  const x = tokens(a, selector), y = tokens(o, selector), light = tokens(o, ":root");
  return SHARED.filter((k) => x[k] !== (y[k] ?? light[k])).map((k) => `${k}: ${x[k]} vs ${y[k] ?? light[k]}`);
}

test("the two pages use the same colours, light and dark", () => {
  assert.deepEqual(differences(admin, office, ":root"), []);
  assert.deepEqual(differences(admin, office, ':root[data-theme="dark"]'), []);
});

test("PLANTED FAILURE: one colour changed on one page is caught", () => {
  const planted = admin.replace("--bg:#F1F4F8", "--bg:#FFFFFF");
  assert.notEqual(planted, admin);
  assert.equal(differences(planted, office, ":root").length, 1);
});

test("the office's light/dark choice is read before anything is painted", () => {
  const at = admin.indexOf('localStorage.getItem("ff_theme")');
  assert.ok(at > 0 && at < admin.indexOf("<body"), "read in the head, or the page flashes the other theme");
});

// ---------------------------------------------------------------- the doors

test("every view has a door, and Settings is the last one in the column", () => {
  const views = admin.match(/const VIEWS = \[([^\]]*)\]/)[1].match(/\w+/g);
  const doors = [...admin.matchAll(/<button type="button" data-view="(\w+)" data-t|<button data-view="(\w+)"/g)].map((m) => m[1] || m[2]);
  for (const v of views) assert.ok(doors.includes(v), v + " cannot be reached");
  const rail = admin.slice(admin.indexOf('<nav class="rail">'), admin.indexOf("</nav>"));
  assert.equal([...rail.matchAll(/data-view="(\w+)"/g)].pop()[1], "account");
});

// ------------------------------------------------- one question, one answer

function dialogPage() {
  const els = {};
  const make = () => {
    const on = {};
    return {
      style: {}, open: false, value: "", checked: false, appendChild() {}, setAttribute() {},
      addEventListener(t, f) { (on[t] ??= new Set()).add(f); },
      removeEventListener(t, f) { on[t]?.delete(f); },
      fire(t) { for (const f of [...(on[t] || [])]) f({ type: t }); },
      showModal() { this.open = true; }, close() { this.open = false; },
    };
  };
  const $ = (id) => (els[id] ??= make());
  const ask = new Function("$", "tr", "document",
    "let dropAsk = null;\n" + grab(admin, "ask") + "\nreturn ask;")($, (k) => k, { createElement: make });
  return { $, ask };
}

test("a question abandoned earlier is never answered by the next one's yes", async () => {
  const { $, ask } = dialogPage();
  const special = ask({ title: "special", body: "" });
  $("askDialog").close();                    // Esc, and its event still on the way
  const suspend = ask({ title: "suspend", body: "" });
  $("askDialog").fire("close");              // arrives late, while the second is up
  $("askYes").fire("click");
  assert.equal(await special, false, "nobody said yes to the special");
  assert.ok(await suspend, "and the late event must not answer the second one no");
});

test("closing the question is still a no", async () => {
  const { $, ask } = dialogPage();
  const q = ask({ title: "x", body: "" });
  $("askDialog").close(); $("askDialog").fire("close");
  assert.equal(await q, false);
});

// -------------------------------------------------------- what needs you

const NOW = Date.UTC(2026, 11, 13);
const ahead = (n) => new Date(NOW + n * 864e5).toISOString();
const joined = { joined_at: ahead(-100) };

function attention(clients, extra = {}) {
  const env = { crashesError: "", drift: [], groups: [], cur: { version: 1 }, ...extra };
  const fn = new Function("clients", "crashesError", "drift", "isMine", "healthOf", "crashGroups", "currentBuild", "tr", "day",
    grab(admin, "openCrashes") + grab(admin, "attentionItems") + "\nreturn attentionItems;")(
    clients, env.crashesError, env.drift, (c) => c.mine, (c) => ({ state: c.health }), () => env.groups, () => env.cur,
    (k, ...a) => [k, ...a].join("|"), (d) => d.slice(0, 10));
  return fn(NOW).map((i) => `${i.name}: ${i.text.split("|")[0]}`);
}

test("each thing that needs doing is listed, worst first", () => {
  assert.deepEqual(attention([
    { name: "quiet", ...joined, subscription_status: "active", health: "dormant" },
    { name: "waiting", invited_at: ahead(-5), subscription_status: "pending" },
    { name: "ending", ...joined, subscription_status: "trialing", trial_ends_at: ahead(3) },
    { name: "over", ...joined, subscription_status: "trialing", trial_ends_at: ahead(-1) },
    { name: "late", ...joined, subscription_status: "past_due" },
  ]), ["late: attPastDue", "over: attTrialOver", "ending: attTrialEnds", "waiting: attNotJoined", "quiet: attDormant"]);
});

test("nothing is listed for a healthy, new, suspended, test or own company", () => {
  assert.deepEqual(attention([
    { name: "fine", ...joined, subscription_status: "active", health: "active" },
    { name: "long trial", ...joined, subscription_status: "trialing", trial_ends_at: ahead(20) },
    { name: "invited today", invited_at: ahead(0), subscription_status: "pending" },
    { name: "suspended", ...joined, suspended: true, subscription_status: "past_due" },
    { name: "test", ...joined, is_sandbox: true, subscription_status: "past_due" },
    { name: "own", ...joined, mine: true, subscription_status: "past_due" },
  ]), []);
});

test("a read that failed is listed, so the page cannot say nothing needs you", () => {
  const drift = []; drift.loadError = "refused";
  assert.deepEqual(attention([], { crashesError: "refused", drift }), ["navCrashes: attUnread", "navDrift: attUnread"]);
});

test("only unhandled crashes the current build still has count", () => {
  const groups = [{ any_unseen: true, onCurrent: true }, { any_unseen: true }, { onCurrent: true }, { any_unseen: true, office: true }];
  assert.equal(attention([], { groups })[0], "navCrashes: attCrashes");
  assert.deepEqual(attention([], { groups: [groups[1], groups[2]] }), []);
  assert.equal(attention([], { groups: [groups[1]], cur: null }).length, 1, "no release to compare with: count it");
});

// ------------------------------------------------------------- the buttons

test("a company row offers the one thing that company is waiting for", () => {
  const btn = new Function("esc", "tr", "isMine", grab(admin, "accessButton") + "\nreturn accessButton;")(
    String, (k) => k, (c) => c.mine);
  const does = (c) => (btn({ id: 1, ...c }).match(/data-(unsuspend|invite|start|extend|chase)=/g) || []).map((s) => s.slice(5, -1));
  assert.deepEqual(does({ suspended: true, mine: true }), ["unsuspend"]);
  assert.deepEqual(does({ mine: true, subscription_status: "past_due" }), []);
  assert.deepEqual(does({ subscription_status: "pending" }), ["invite"]);
  assert.deepEqual(does({ ...joined, subscription_status: "pending" }), ["start"]);
  assert.deepEqual(does({ ...joined, subscription_status: "trialing", trial_ends_at: "x" }), ["extend"]);
  assert.deepEqual(does({ ...joined, subscription_status: "past_due", allowed: true }), ["chase"]);
  assert.deepEqual(does({ ...joined, subscription_status: "active", allowed: true }), []);
});

test("a trial is extended in one place, which always asks how many days", () => {
  assert.equal(admin.split("'admin_extend_trial'").length - 1, 1);
  assert.match(grab(admin, "askExtendTrial"), /ex_days/);
});

test("your own company can be neither suspended nor removed from Manage", () => {
  const open = grab(admin, "openEdit");
  assert.match(open, /\$\('e_remove'\)\.style\.display = isMine\(editing\) \? 'none'/);
  assert.match(open, /\$\('e_suspend'\)\.style\.display = isMine\(editing\) && !editing\.suspended \? 'none'/);
});

// ------------------------------------- what the second look found (13 Dec)

/** The Manage dialog's runner, with the dialog and the open company in hand. */
function manageRunner() {
  const els = { msg: { textContent: "" }, editMsg: { textContent: "" }, editDialog: { open: true, close() { this.open = false; } } };
  const box = { editing: { id: "A" } };
  const run = new Function("$", "box", "with(box){" + grab(admin, "fromManage") + "\nreturn fromManage;}")((id) => els[id], box);
  return { els, box, run };
}

test("an action's answer closes the dialog it was pressed in", async () => {
  const { els, run } = manageRunner();
  await run(async (done) => { done(); return true; });
  assert.equal(els.editDialog.open, false);
});

test("and never the next company's, nor puts its refusal there", async () => {
  for (const ok of [true, false]) {
    const { els, box, run } = manageRunner();
    await run(async (done) => {
      box.editing = { id: "B" };
      if (ok) done(); else els.msg.textContent = "refused";
      return ok;
    });
    assert.equal(els.editDialog.open, true, "company B was closed by company A's answer");
    assert.equal(els.editMsg.textContent, "");
  }
});

test("a refusal is shown in the dialog it belongs to", async () => {
  const { els, run } = manageRunner();
  await run(async () => { els.msg.textContent = "refused"; return false; });
  assert.deepEqual([els.editDialog.open, els.editMsg.textContent], [true, "refused"]);
});

test("a suspended company can still be given a price", () => {
  const actions = (c) => {
    const out = [], row = { appendChild: (b) => out.push(b) };
    new Function("$", "tr", "drawerButton", "c", grab(admin, "buildQuickActions") + "\nbuildQuickActions(c);")(
      () => row, (k) => k, (label) => label, c);
    return out;
  };
  assert.deepEqual(actions({ suspended: true, joined_at: "x", subscription_status: "past_due" }), ["reinstateBtn", "specialBtn"]);
  assert.deepEqual(actions({ suspended: true, subscription_status: "pending", invited_at: "x" }),
    ["reinstateBtn", "reinviteBtn", "copySetupCodeBtn", "specialBtn"]);
});

test("a language change before the data is in draws nothing from it", () => {
  const fn = grab(admin, "setLang");
  assert.ok(fn.indexOf("if (!dataReady) return;") > 0 && fn.indexOf("if (!dataReady) return;") < fn.indexOf("renderKpis()"));
  assert.match(grab(admin, "loadAll"), /\$\('attList'\)\.textContent = error\.message/, "a refused read must not stay on Loading");
});

test("a reload reads the open view once the companies are in", () => {
  const fn = grab(admin, "afterSignedIn");
  assert.ok(fn.indexOf("await loadAll()") < fn.indexOf("await loadViewData()"));
  assert.match(grab(admin, "switchView"), /dataReady && \(name !== 'audit' \|\| !auditRows\.length\)/);
});

test("what went wrong is said above every view, not inside one of them", () => {
  assert.ok(admin.indexOf('id="msg"') < admin.indexOf('<section id="view-overview">'));
});
