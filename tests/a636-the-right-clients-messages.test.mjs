// Staff admin > Email clients: press one client, then another before the first
// answers, and the late answer drew the first one's messages under the second.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync("website/admin.html", "utf8").replace(/\r\n/g, "\n");
const at = src.indexOf("async function openEmailThread(");
const fn = src.slice(at, src.indexOf("\n}\n", at) + 2);

const run = async (code) => {
  const el = () => ({ append() {}, appendChild(c) { this.kids.push(c); }, kids: [], textContent: "", innerHTML: "", classList: { add() {}, remove() {} }, dataset: {} });
  const els = { emThreadHead: el(), emThreadBody: el() }, wait = {};
  const open = new Function("$", "db", "tr", "msg", "document", "LANG", "emOutcomeWords", `let emOpenThread=null;\n${code}\nreturn openEmailThread;`)(
    (id) => els[id], { rpc: (_, a) => new Promise((r) => { wait[a.p_company_id] = r; }) },
    (k, n) => n || k, () => {}, { querySelectorAll: () => [], createElement: el }, "en", () => "");
  const one = open("a", "Ann"), two = open("b", "Bob");
  wait.b({ data: [{ body: "for Bob", send_state: "sent" }] }); await two;
  wait.a({ data: [{ body: "for Ann", send_state: "sent" }, { body: "x", send_state: "sent" }] }); await one;
  return [els.emThreadHead.textContent, els.emThreadBody.kids.length];
};

test("a late answer for another client is not drawn", async () => {
  assert.deepEqual(await run(fn), ["Bob", 1]);
  // Planted failure: without the check Ann's messages land under Bob.
  assert.equal((await run(fn.replace("if (emOpenThread !== companyId) return;", "")))[0], "Ann");
});

test("dates follow the page's language, not the browser's", () => {
  assert.doesNotMatch(src, /toLocale(Date|Time)?String\(\)/);
});
