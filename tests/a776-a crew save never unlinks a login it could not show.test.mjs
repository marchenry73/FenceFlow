// A CREW SAVE NEVER UNLINKS A LOGIN IT COULD NOT SHOW.
//
// The office's crew sheet kept [] for the whole session after one failed
// company_members read; the login picker then held only "Not linked", and the
// next Save of anything (a phone number) wrote profile_id: null. The link is
// what lets a crew member read their own row and accept or dispute a shift.
// The same happened for a login no longer on the member list.
//
// Run:  node --test "tests/a776-a crew save never unlinks a login it could not show.test.mjs"
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const PAGE = readFileSync("website/dashboard.html", "utf8").replace(/\r\n/g, "\n");
const grab = (head) => {
  const start = PAGE.indexOf(head);
  assert.ok(start >= 0, head);
  return PAGE.slice(start, PAGE.indexOf("\n}\n", start) + 3);
};
const SRC = {
  load: grab("async function loadCompanyMemberOptions("),
  taken: grab("function linkedElsewhereMap("),
  render: grab("function renderLinkSelect("),
  save: grab("async function saveEmp("),
};

// A select as the browser keeps one: a value no option carries reads as "".
function select() {
  let html = "", value = "";
  return {
    disabled: false,
    get innerHTML() { return html; },
    set innerHTML(h) { html = h; const m = /<option value="([^"]*)"[^>]*selected/.exec(h); value = m ? m[1] : ""; },
    get value() { return value; },
    set value(v) { value = [...html.matchAll(/<option value="([^"]*)"/g)].some(m => m[1] === v) ? v : ""; },
  };
}

async function openAndSave({ openEmp, members, src = SRC, pick, employees = [openEmp] }) {
  const writes = [];
  const box = value => ({ value, disabled: false, classList: { remove() {} } });
  const els = {
    e_name: box(openEmp.name), e_role: box(openEmp.role), e_phone: box("555"), e_email: box(openEmp.email || ""),
    e_notes: box(""), e_hourly_rate: box("25"), e_pay_type: box("HOURLY"), e_per_foot_rate: box(""),
    e_can_clock_in: box("yes"), e_profile_id: select(), saveEmp: box(), empOverlay: box(),
  };
  const answer = row => { writes.push(row); return Promise.resolve({ data: [{ id: openEmp.id }], error: null }); };
  const env = {
    $: id => els[id], canEdit: () => true, employeesHavePay: true, num: v => Number(v) || 0,
    msg() {}, tr: k => k, esc: s => String(s), openEmp, employees, profile: { company_id: "c" },
    loadAll: async () => {}, sw: null, swCurrentKey() {}, swRenderStep() {}, sendCrewInvite: async () => {},
    offerNewRate: async () => {},
    db: {
      rpc: async () => members instanceof Error ? { data: null, error: { message: "offline" } } : { data: members, error: null },
      from: () => ({ update: row => ({ eq: () => ({ select: () => answer(row) }) }) }),
    },
  };
  const make = new Function(...Object.keys(env),
    [src.load, src.taken, src.render, src.save].join("\n") +
    "\nreturn { load: loadCompanyMemberOptions, render: renderLinkSelect, save: saveEmp };");
  const page = make(...Object.values(env));
  page.render(await page.load());
  const shown = els.e_profile_id.value;
  if (pick !== undefined) els.e_profile_id.value = pick;
  await page.save();
  return { write: writes[0], shown, html: els.e_profile_id.innerHTML };
}

const ANA = { id: 7, sync_id: "s7", name: "Ana", role: "Crew", phone: "", email: "", notes: null,
  hourly_rate: 25, pay_type: "HOURLY", per_foot_rate: null, profile_id: "u1", can_clock_in: true };

test("a failed read of the logins keeps the link through a save", async () => {
  const r = await openAndSave({ openEmp: ANA, members: new Error() });
  assert.equal(r.shown, "u1", "the picker opens on the stored login");
  assert.match(r.html, /empLinkedLoginUnread/);
  assert.deepEqual(r.write, { phone: "555" }, "only the phone number goes");
});

test("a login no longer on the list stays linked until someone picks Not linked", async () => {
  const r = await openAndSave({ openEmp: ANA, members: [{ id: "u2", full_name: "Bo" }] });
  assert.equal(r.shown, "u1");
  assert.match(r.html, /empLinkedLoginGone/);
  assert.deepEqual(r.write, { phone: "555" });
  const off = await openAndSave({ openEmp: ANA, members: [{ id: "u2", full_name: "Bo" }], pick: "" });
  assert.equal(off.write.profile_id, null, "unlinking is still a choice");
});

test("a good list behaves as before: opens on the login, a new pick is written", async () => {
  const members = [{ id: "u1", full_name: "Ana" }, { id: "u2", full_name: "Bo" }];
  const same = await openAndSave({ openEmp: ANA, members });
  assert.equal(same.shown, "u1");
  assert.doesNotMatch(same.html, /empLinkedLoginGone|empLinkedLoginUnread/);
  assert.deepEqual(same.write, { phone: "555" });
  const moved = await openAndSave({ openEmp: ANA, members, pick: "u2" });
  assert.equal(moved.write.profile_id, "u2");
  const none = await openAndSave({ openEmp: { ...ANA, profile_id: null }, members });
  assert.deepEqual(none.write, { phone: "555" });
});

test("the list is read again at every open, never kept from a failed read", () => {
  // Re-aimed 28 Dec (a782): the answer is held one line, so a late one can be
  // dropped; it is still read inside every open and drawn from nothing else.
  assert.match(PAGE, /const members = await loadCompanyMemberOptions\(\);[\s\S]{0,80}renderLinkSelect\(members\);/);
  assert.doesNotMatch(PAGE, /companyMemberOptions\b(?!\()/);
});

test("control: without the kept choice a failed read unlinks the login", async () => {
  const src = { ...SRC, render: SRC.render.replace("const kept = current &&", "const kept = false &&") };
  const r = await openAndSave({ openEmp: ANA, members: new Error(), src });
  assert.equal(r.write.profile_id, null, "the planted copy must reproduce the fault");
});

test("both sentences exist in every language", () => {
  for (const l of ["en", "es", "fr"]) {
    const t = readFileSync(`website/js/i18n/${l}.mjs`, "utf8");
    assert.match(t, /empLinkedLoginUnread:'/, l);
    assert.match(t, /empLinkedLoginGone:'/, l);
  }
});
