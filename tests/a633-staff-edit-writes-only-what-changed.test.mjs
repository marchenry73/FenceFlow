// Staff admin, "Edit company": Save writes only the boxes that were changed, and
// a grace date is the day that was picked, here, through to its end.
process.env.TZ = "America/New_York";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const page = readFileSync(join(ROOT, "website", "admin.html"), "utf8").replace(/\r\n/g, "\n");
const lift = (head) => { const i = page.indexOf(head); assert.ok(i > 0, head); return page.slice(i, page.indexOf("\n}", i) + 2); };
const between = (a, b) => { const i = page.indexOf(a); assert.ok(i > 0, a); return page.slice(i, page.indexOf(b, i) + b.length); };
// The lines of openEdit that fill these boxes.
const FILL = between("  $('e_contact').value = editing.email", "$(id).value]));\n");

async function edit(type, company = {}, source = lift("async function saveEdit()")) {
  const c = { id: "c1", name: "ZZ", email: "a@b.co", billing_email: "", admin_notes: "", subscription_plan: "crew",
    monthly_price: 99, pass_card_fee: false, grace_ends_at: "2026-12-20T15:30:00Z", ...company };
  const els = { e_plan: { value: c.subscription_plan }, e_passfee: { checked: false, disabled: false }, editDialog: { open: true, close() { this.open = false; } } };
  const $ = (id) => (els[id] ??= { value: "", style: {} });
  const out = { patch: null, asked: 0, $ };
  const api = new Function("$", "editing", "tr", "money", "ask", "secondFactorFresh", "db", "loadAll",
    `const LANG = "en";\n${lift("function isValidCompanyEmail(")}\n${source}\nreturn { fill(){ ${FILL} }, saveEdit };`)(
    $, c, (k) => k, String, async () => { out.asked++; return true; }, async () => true,
    { from: () => ({ update: (p) => ({ eq: () => ({ select: async () => { out.patch = p; return { data: [{}] }; } }) }) }) }, async () => {});
  api.fill();
  out.shown = $("e_grace").value;
  for (const [id, v] of Object.entries(type)) $(id).value = v;
  await api.saveEdit();
  out.again = async (more) => { for (const [id, v] of Object.entries(more)) $(id).value = v; out.patch = null; await api.saveEdit(); return out.patch; };
  return out;
}

test("a note is saved alone: the extra time and the addresses stay", async () => {
  const r = await edit({ e_notes: "called" });
  assert.deepEqual(r.patch, { admin_notes: "called" });
  assert.equal(r.asked, 0, "it asked about a change of money or access nobody made");
  assert.equal(r.$("editDialog").open, false);
});

test("control: writing every box did cut the extra time", async () => {
  const src = lift("async function saveEdit()").replace("!mine.atOpen ||", "true ||");
  const r = await edit({ e_notes: "called" }, {}, src);
  assert.notEqual(r.patch.grace_ends_at, "2026-12-20T15:30:00.000Z");
  assert.equal(r.patch.billing_email, "a@b.co", "and copied the contact into an empty billing address");
});

test("a grace date lasts through the day that was picked", async () => {
  const r = await edit({ e_grace: "2026-12-24" });
  assert.equal(new Date(r.patch.grace_ends_at).toLocaleDateString("en-US"), "12/24/2026");
  assert.ok(new Date(r.patch.grace_ends_at) > new Date("2026-12-24T23:00:00"));
  assert.equal(r.asked, 1);
});

test("the box shows the day it ends here", async () => {
  // Nine in the evening on the 19th in Florida.
  assert.equal((await edit({}, { grace_ends_at: "2026-12-20T02:00:00Z" })).shown, "2026-12-19");
});

test("taking the grace date away still works, and still asks", async () => {
  const r = await edit({ e_grace: "" });
  assert.deepEqual(r.patch, { grace_ends_at: null });
  assert.equal(r.asked, 1);
});

test("a price is asked about and saved alone", async () => {
  const r = await edit({ e_price: "49" });
  assert.deepEqual(r.patch, { monthly_price: 49 });
  assert.equal(r.asked, 1);
});

test("nothing changed: nothing is written and the window closes", async () => {
  const r = await edit({});
  assert.equal(r.patch, null);
  assert.equal(r.$("editDialog").open, false);
});

test("a company with no contact address can still have its note saved and the window closed", async () => {
  const r = await edit({ e_notes: "x" }, { email: "" });
  assert.deepEqual(r.patch, { admin_notes: "x" });
  assert.equal(r.$("editDialog").open, false);
});

test("a contact address that is wrong is refused and said", async () => {
  const r = await edit({ e_contact: "nope" });
  assert.equal(r.patch, null);
  assert.equal(r.$("editMsg").textContent, "editEmailInvalidMsg");
  assert.equal(r.$("editDialog").open, true);
});

test("a price put back after a half-finished save is saved again", async () => {
  const r = await edit({ e_price: "49", e_notes: "n", e_contact: "nope" });
  assert.deepEqual(r.patch, { monthly_price: 49, admin_notes: "n" });
  assert.equal(r.$("editDialog").open, true);
  assert.deepEqual(await r.again({ e_price: "99", e_contact: "c@d.co" }), { monthly_price: 99, email: "c@d.co" });
  assert.equal(r.$("editDialog").open, false);
});
