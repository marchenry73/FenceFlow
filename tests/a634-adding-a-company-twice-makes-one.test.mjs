// Staff admin, "Add a company": a lost answer or an invitation that did not go
// used to leave Create ready to make the same company a second time.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const page = readFileSync(join(ROOT, "website", "admin.html"), "utf8").replace(/\r\n/g, "\n");
const i = page.indexOf("async function submitNewCompany()");
const source = page.slice(i, page.indexOf("\n}", i) + 2);

/** `make` decides what each press's RPC does to the server and answers. */
function desk({ make, invite = () => ({ sent: true }), here = [{ id: "a", name: "Old Co" }] }) {
  const server = [...here], clients = [...here], els = {};
  const $ = (id) => (els[id] ??= { value: "", textContent: "", innerHTML: "", disabled: false, open: true, close() { this.open = false; }, showModal() { this.open = true; } });
  $("setupDialog").open = false;
  const out = { $, server, invited: [] };
  const db = {
    rpc: async (fn, a) => fn === "admin_companies" ? (out.offline ? { data: null, error: { message: "Failed to fetch" } } : { data: [...server], error: null }) : make(() => { const id = "n" + server.length; server.push({ id, name: a.company_name }); return { data: [{ company_id: id, setup_code: "ABCD" }], error: null }; }),
    auth: { getSession: async () => ({ data: { session: { access_token: "x" } } }) },
  };
  const api = new Function("$", "tr", "secondFactorFresh", "db", "clients", "loadAll", "fetch", "SUPA_URL", "inviteSentNote", "esc", "setTimeout",
    `let newMade = null, newUnsure = null;\n${source}\nreturn submitNewCompany;`)(
    $, (k, v) => (v ? k + ":" + v : k), async () => true, db, clients,
    async () => { if (!out.offline) clients.splice(0, clients.length, ...server); },
    async (_, o) => { const b = JSON.parse(o.body); out.invited.push(b.companyId); return { json: async () => invite(out.invited.length) }; },
    "", () => "sent", String, () => {});
  out.press = async (name, email = "") => { $("newName").value = name; $("newEmail").value = email; await api(); return out; };
  return out;
}
const lost = { data: null, error: { message: "Failed to fetch" } };

test("the answer was lost but the company was made: one company, and its invitation goes", async () => {
  const d = await desk({ make: (go) => { go(); return lost; } }).press("Ridge", "o@x.co");
  assert.equal(d.server.length, 2);
  assert.deepEqual(d.invited, ["n1"]);
  assert.equal(d.$("newDialog").open, false);
});

test("the invitation did not go: pressing again sends it, and makes nothing", async () => {
  const d = desk({ make: (go) => go(), invite: (n) => (n === 1 ? { error: "down" } : { sent: true }) });
  await d.press("Ridge", "o@x.co");
  assert.equal(d.$("newMsg").textContent, "newMsgCreatedNotSent:down");
  await d.press("Ridge", "o@x.co");
  assert.equal(d.server.length, 2);
  assert.deepEqual(d.invited, ["n1", "n1"]);
});

test("no address and a lost answer: it says the code is gone, and an address then works", async () => {
  const d = desk({ make: (go) => { go(); return lost; } });
  await d.press("Ridge");
  assert.equal(d.$("newMsg").textContent, "newMsgMadeNoCode:Ridge");
  assert.equal(d.$("newCreate").disabled, false);
  await d.press("Ridge", "o@x.co");
  assert.equal(d.server.length, 2);
  assert.deepEqual(d.invited, ["n1"]);
});

test("nothing was made: the reason is shown and another press makes it", async () => {
  let n = 0;
  const d = desk({ make: (go) => (n++ ? go() : lost) });
  await d.press("Ridge");
  assert.equal(d.$("newMsg").textContent, "Failed to fetch");
  await d.press("Ridge");
  assert.equal(d.server.length, 2);
  assert.equal(d.$("setupCode").textContent, "ABCD");
});

test("an older company of the same name is never taken for the new one", async () => {
  const d = await desk({ make: () => lost, here: [{ id: "a", name: "Ridge" }] }).press("Ridge", "o@x.co");
  assert.deepEqual(d.invited, []);
  assert.equal(d.$("newMsg").textContent, "Failed to fetch");
});

test("a different company after that is made as usual", async () => {
  const d = desk({ make: (go) => go(), invite: () => ({ error: "down" }) });
  await d.press("Ridge", "o@x.co");
  await d.press("Coast", "c@x.co");
  assert.equal(d.server.length, 3);
});

test("no signal at all after it was made: pressing again later finds it", async () => {
  const d = desk({ make: (go) => { go(); d.offline = true; return lost; } });
  await d.press("Ridge", "o@x.co");
  assert.equal(d.$("newMsg").textContent, "Failed to fetch");
  await d.press("Ridge", "o@x.co");
  assert.equal(d.server.length, 2, "still no signal, nothing new");
  d.offline = false;
  await d.press("Ridge", "o@x.co");
  assert.equal(d.server.length, 2);
  assert.deepEqual(d.invited, ["n1"]);
});
