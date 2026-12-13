// A LOST REPLY NEVER DOUBLES AN OFFICE LIST.
//
// The fault of a612 and a613 in the windows they did not cover: a save lands,
// its reply is lost, somebody presses again. The punch list item, supplier,
// pricing tier, catalog item, crew member, build template, starter tiers or
// starter catalog was then there twice, on every phone too.
//
// The real functions run here against made-up tables that keep the real rule:
// one row per sync_id. No network.
//
// Run:  node --test tests/a614-a-lost-reply-never-doubles-the-office-lists.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync("website/dashboard.html", "utf8");

const grab = (name) => {
  let start = SRC.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  if (SRC.slice(start - 6, start) === "async ") start -= 6;
  let i = SRC.indexOf("{", SRC.indexOf(")", start)), depth = 0;
  for (let j = i; j < SRC.length; j++) {
    if (SRC[j] === "{") depth++;
    else if (SRC[j] === "}") { depth--; if (!depth) return SRC.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};

const INDEX = {
  punch_list_items: "punch_list_items_company_sync_idx", manufacturers: "manufacturers_company_sync_idx",
  pricing_tiers: "pricing_tiers_company_sync_idx", material_items: "material_items_company_sync_idx",
  employees: "employees_company_sync_idx", build_templates: "build_templates_company_sync_idx",
};
const FNS = ["addPunchItem", "saveSupplierDialog", "openSupplierDialog", "saveTierDialog", "openTierDialog",
  "tierFormPayload", "saveCatItemDialog", "openCatItemDialog", "saveEmp", "showEmp", "startFromSeedCatalog",
  "addStarterTiers", "tplNoAnswer", "tplFindLost", "openTplDialog", "saveTplDialog", "wizSaveBuild", "swSaveBuild",
  "saveTemplate", "tplFormFill"];

/** `thrown` loses the reply by throwing, as a dropped connection can.
    `forget` plants the old behaviour: nothing is remembered between presses. */
function office({ thrown = false, forget = false } = {}) {
  const tables = { mail_templates: [] }, msgs = [], invites = [];
  for (const t of Object.keys(INDEX)) tables[t] = [];
  let lose = 0, dropBefore = 0, uuid = 0, listDown = false;
  let skip = 0;   // answers that arrive before one is lost
  const answer = (result) => {
    if (lose > 0 && skip > 0) skip--;
    else if (lose > 0) {
      lose--;
      if (thrown) throw new TypeError("Failed to fetch");
      return { data: null, error: { message: "TypeError: Failed to fetch", code: "" } };
    }
    return result;
  };
  const gone = () => { if (dropBefore > 0) { dropBefore--; lose++; return true; } return false; };
  const insert = (table, rows) => {
    if (gone()) return answer();
    const list = [].concat(rows);
    if (table === "mail_templates" && tables[table].some((r) => r.name.toLowerCase() === list[0].name.toLowerCase()))
      return answer({ data: null, error: { code: "23505",
        message: 'duplicate key value violates unique constraint "mail_templates_company_name_idx"' } });
    if (list.some((n) => n.sync_id && tables[table].some((r) => r.sync_id === n.sync_id)))
      return answer({ data: null, error: { code: "23505",
        message: `duplicate key value violates unique constraint "${INDEX[table]}"` } });
    const made = list.map((r) => ({ sync_id: "srv-" + ++uuid, ...r }));
    tables[table].push(...made);
    return answer({ data: made, error: null });
  };
  const upsert = (table, row) => {
    if (gone()) return answer();
    const at = tables[table].find((r) => r.sync_id === row.sync_id);
    if (at) Object.assign(at, row); else tables[table].push({ ...row });
    return answer({ data: null, error: null });
  };
  const later = (run) => {   // sent when awaited, as the library does it
    const q = { select: () => q, maybeSingle: () => q,
      then: (ok, no) => (async () => run())().then(ok, no) };
    return q;
  };
  const db = {
    from: (table) => ({
      insert: (rows) => later(() => insert(table, rows)),
      upsert: (row) => later(() => upsert(table, row)),
      update: (patch) => {
        const want = {};
        const q = { eq: (k, v) => { want[k] = v; return q; },
          select: () => later(() => {
            const hit = tables[table].filter((r) => Object.entries(want).every(([k, v]) => r[k] === v));
            hit.forEach((r) => Object.assign(r, patch));
            return answer({ data: hit, error: null });
          }) };
        return q;
      },
    }),
    rpc: (fn, args) => later(() => {
      if (fn === "my_build_templates") return listDown
        ? { data: null, error: { message: "down" } } : { data: tables.build_templates.map((t) => ({ ...t })), error: null };
      if (fn !== "save_build_template") return { data: null, error: null };
      if (gone()) return answer();
      // Exactly what the SQL does: an id sent is kept, otherwise the server makes one.
      const p = { ...args.p, sync_id: args.p.sync_id || "srv-" + ++uuid, is_shipped: false };
      const at = tables.build_templates.find((t) => t.sync_id === p.sync_id);
      if (at) Object.assign(at, p); else tables.build_templates.push(p);
      return answer({ data: p.sync_id, error: null });
    }),
  };
  const els = {};
  const $ = (id) => (els[id] ||= { value: "", checked: false, disabled: false, textContent: "", className: "",
    style: {}, validity: {}, classList: { add() {}, remove() {}, contains: () => true } });
  const env = {
    $, db, profile: { company_id: "co-1", id: "u-1" }, canEdit: () => true, tr: (k) => k, setT() {}, esc: (s) => s,
    msg: (box, text, kind) => { if (text) msgs.push({ box, text, kind }); }, plainError: (m) => m,
    num: (v) => Number(v) || 0, crypto: { randomUUID: () => "page-" + ++uuid }, ask: async () => true,
    catalogHasHeight: () => false, catalogHeightApplies: () => false, catalogHasSupplierPrice: () => false,
    catalogHasSupplierSku: () => false, syncCatHeightField() {}, isSeededUnverifiedPrice: () => false,
    catalogItemPayload: (old, form, id) => ({ sync_id: old ? old.sync_id : id, name: form.name, unit_price: form.unit_price }),
    loadJobExtras: async () => {}, refreshCatalog: async () => {}, refreshManufacturers: async () => {},
    refreshTiers: async () => {}, loadAll: async () => {}, loadTemplateSettings() {}, sendCrewInvite: async (p) => invites.push(p),
    employeesHavePay: true, linkedElsewhereMap: () => new Map(), setUntranslated() {}, syncEmpPayNote() {},
    renderLinkSelect() {}, loadCompanyMemberOptions: async () => [], swCurrentKey: () => null, swRenderStep() {},
    CATALOG_SEED: [{ name: "Panel", role: "PANEL", fence_type: "VINYL" }, { name: "Post", role: "POST", fence_type: "VINYL" }],
    catalogSeedRowsToAdd: (c, seed) => seed, catBackgroundMsgId: () => "catMsg", setSeedCatalogBusy() {},
    setStarterTiersBusy() {}, starterTierRows: () => [{ name: "Good" }, { name: "Better" }],
    tplRefreshTypeBlock() {}, tplSyncSpecFromDom() {}, reloadTemplates: async () => {},
    wizSyncSpecFromDom() {}, wizFenceTypeLabel: (t) => t, wizPatchJob: async () => ({ error: null }), wizRenderStep() {},
    swSyncSpecFromDom() {},
    wiz: { spec: { fence_type: "VINYL" }, templates: [], templateSyncId: null },
  };
  const names = Object.keys(env);
  const fns = new Function(...names, `
    let openJob = { sync_id: "job-1", id: 1 }, openSupplier = null, openTier = null, openCatItem = null, openEmp = null,
      openTpl = null, tplDerivedFrom = null, tplDraftSpec = null, tplEditing = null, catHeightLoaded = "";
    let manufacturers = [], tiers = [], catalog = [], employees = [], buildTemplates = [], companyMemberOptions = [];
    let seedCatalogBusy = false, starterTiersBusy = false, sw = { spec: { fence_type: "WOOD" }, templateSyncId: null };
    ${FNS.map(grab).join("\n")}
    return { ${FNS.join(", ")}, setJob: (j) => { openJob = j; }, newWiz: () => { wiz.tplLost = null; wiz.templateSyncId = null; } };`)(
    ...names.map((n) => env[n]));
  const press = (name) => {
    if (forget) for (const f of Object.values(fns)) { delete f.newId; delete f.unanswered; delete f.tplLost; }
    if (forget) delete env.wiz.tplLost;
    return fns[name]();
  };
  return { ...fns, press, $, tables, msgs, invites, wiz: env.wiz,
    loseReply: (after = 0) => { lose = 1; skip = after; }, dropRequest: () => { dropBefore = 1; }, listDown: (v) => { listDown = v; } };
}

/** [what, table, open the form, fill it, press, change one thing, read it back] */
const FORMS = [
  ["supplier", "manufacturers", (o) => o.openSupplierDialog(), (o) => { o.$("sup_name").value = "Acme"; }, "saveSupplierDialog",
    (o) => { o.$("sup_phone").value = "555"; }, (r) => r.phone === "555"],
  ["tier", "pricing_tiers", (o) => o.openTierDialog(), (o) => { o.$("t_name").value = "Best"; }, "saveTierDialog",
    (o) => { o.$("t_markup").value = "20"; }, (r) => r.markup_percent === 20],
  ["catalog item", "material_items", (o) => o.openCatItemDialog(), (o) => { o.$("ci_name").value = "Cap"; }, "saveCatItemDialog",
    (o) => { o.$("ci_price").value = "4"; }, (r) => r.unit_price === 4],
  ["crew member", "employees", (o) => o.showEmp(), (o) => { o.$("e_name").value = "Ana"; o.$("e_email").value = "ana@example.com"; }, "saveEmp",
    (o) => { o.$("e_phone").value = "555"; }, (r) => r.phone === "555"],
  ["build template", "build_templates", (o) => o.openTplDialog(), (o) => { o.$("tpl_name").value = "Cedar"; }, "saveTplDialog",
    (o) => { o.$("tpl_description").value = "x"; }, (r) => r.description === "x"],
];

for (const thrown of [false, true]) {
  const how = thrown ? " (thrown)" : "";
  for (const [what, table, open, fill, save, change, changed] of FORMS) {
    test(`${what}: reply lost, changed, saved again: one row, with the change${how}`, async () => {
      const o = office({ thrown });
      await open(o); fill(o); o.loseReply();
      await o.press(save);
      assert.equal(o.tables[table].length, 1, "control: the first press did save it");
      assert.equal(o.msgs.at(-1)?.kind, "err");
      change(o);
      await o.press(save);
      assert.equal(o.tables[table].length, 1);
      assert.ok(changed(o.tables[table][0]), "what was put right in between is saved");
    });
  }
}

for (const [what, table, open, fill, save] of FORMS) {
  test(`${what}: the request itself was lost: the second press adds it`, async () => {
    const o = office();
    await open(o); fill(o); o.dropRequest();
    await o.press(save);
    assert.equal(o.tables[table].length, 0, "control: nothing arrived");
    await o.press(save);
    assert.equal(o.tables[table].length, 1);
  });

  test(`${what}: a new form after a lost reply is a new row, and the lost one is left alone`, async () => {
    const o = office();
    await open(o); fill(o); o.loseReply();
    await o.press(save);
    const before = { ...o.tables[table][0] };
    await open(o); fill(o);
    await o.press(save);
    assert.equal(o.tables[table].length, 2);
    assert.deepEqual(o.tables[table][0], before);
  });

  test(`PLANTED ${what}: with nothing remembered it is there twice`, async () => {
    const o = office({ forget: true });
    await open(o); fill(o); o.loseReply();
    await o.press(save); await o.press(save);
    assert.equal(o.tables[table].length, 2, "the defect");
  });
}

test("crew member: the invitation goes once, when the save is confirmed, to the person who was saved", async () => {
  const o = office();
  await o.showEmp(); o.$("e_name").value = "Ana"; o.$("e_email").value = "ana@example.com"; o.loseReply();
  await o.press("saveEmp");
  assert.equal(o.invites.length, 0);
  await o.press("saveEmp");
  assert.deepEqual(o.invites.map((i) => i.sync_id), [o.tables.employees[0].sync_id]);
});

test("crew member: three tries, the confirming write lost too, is still one person", async () => {
  const o = office();
  await o.showEmp(); o.$("e_name").value = "Ana"; o.loseReply();
  await o.press("saveEmp");
  // The insert is refused by the index, then the write over it loses its reply.
  o.loseReply(1);
  await o.press("saveEmp");
  assert.match(o.msgs.at(-1).text, /Failed to fetch/, "control: the second reply was lost too");
  assert.equal(o.invites.length, 0);
  o.$("e_phone").value = "555";
  await o.press("saveEmp");
  assert.deepEqual(o.tables.employees.map((r) => r.phone), ["555"]);
  assert.equal(o.invites.length, 0, "no email typed, nobody invited");
  assert.ok(!o.msgs.some((m) => m.text === "empLinkedLoginConflictErr"), "never blamed on a linked login");
});

test("punch list: reply lost, Add again: one item; another text or job is its own", async () => {
  for (const thrown of [false, true]) {
    const o = office({ thrown });
    o.$("punchNew").value = "Fix gate"; o.loseReply();
    await o.press("addPunchItem");
    await o.press("addPunchItem");
    assert.equal(o.tables.punch_list_items.length, 1);
    assert.equal(o.$("punchNew").value, "", "and the box is emptied");
    o.$("punchNew").value = "Fix gate";
    await o.press("addPunchItem");
    assert.equal(o.tables.punch_list_items.length, 2, "twice on purpose is two");
    o.$("punchNew").value = "Paint"; o.loseReply();
    await o.press("addPunchItem");
    o.setJob({ sync_id: "job-2", id: 2 });
    await o.press("addPunchItem");
    assert.deepEqual(o.tables.punch_list_items.map((r) => r.job_sync_id), ["job-1", "job-1", "job-1", "job-2"]);
  }
});

test("starter catalog and starter tiers: reply lost, pressed again: one set", async () => {
  for (const thrown of [false, true]) for (const [save, table] of
    [["startFromSeedCatalog", "material_items"], ["addStarterTiers", "pricing_tiers"]]) {
    const o = office({ thrown }); o.loseReply();
    await o.press(save);
    assert.equal(o.msgs.at(-1).kind, "err");
    const errors = o.msgs.filter((m) => m.kind === "err").length;
    await o.press(save);
    assert.equal(o.tables[table].length, 2, save);
    assert.equal(o.msgs.filter((m) => m.kind === "err").length, errors, "the second press is not an error");

    const old = office({ forget: true }); old.loseReply();
    await old.press(save); await old.press(save);
    assert.equal(old.tables[table].length, 4, "PLANTED: the set is doubled");
  }
});

test("new client wizard and setup wizard: the template is made once", async () => {
  for (const save of ["wizSaveBuild", "swSaveBuild"]) {
    const o = office(); o.$("wz_save_tpl").checked = true;
    o.wiz.templates = [{ sync_id: "shipped-1", is_shipped: true }];
    o.loseReply();
    assert.equal(await o.press(save), false);
    assert.equal(await o.press(save), true);
    assert.equal(o.tables.build_templates.length, 1, save);

    const old = office({ forget: true }); old.$("wz_save_tpl").checked = true; old.loseReply();
    if (save === "wizSaveBuild") { await old.press(save); await old.press(save);
      assert.equal(old.tables.build_templates.length, 2, "PLANTED: the template is there twice"); }
  }
});

test("new client wizard, a company's very first template: the one that landed is offered, not made again", async () => {
  const o = office(); o.loseReply();
  assert.equal(await o.press("wizSaveBuild"), false);
  assert.equal(await o.press("wizSaveBuild"), false);
  assert.equal(o.msgs.at(-1).text, "wizMsgPickTemplate");
  assert.equal(o.wiz.templates.length, 1, "it is on the list to pick");
  assert.equal(o.tables.build_templates.length, 1);
});

test("a template of the same name made earlier is never written over", async () => {
  const o = office(); o.$("wz_save_tpl").checked = true;
  assert.equal(await o.press("wizSaveBuild"), true);
  const first = { ...o.tables.build_templates[0] };
  // The next client, the same default name, and this time the request is lost.
  o.newWiz(); o.wiz.spec = { fence_type: "VINYL", color_or_finish: "Tan" }; o.dropRequest();
  assert.equal(await o.press("wizSaveBuild"), false);
  assert.equal(await o.press("wizSaveBuild"), true);
  assert.equal(o.tables.build_templates.length, 2);
  assert.deepEqual(o.tables.build_templates[0], first);
});

test("the name was changed between tries: the first one is renamed, not joined by a second", async () => {
  const o = office();
  o.openTplDialog(); o.$("tpl_name").value = "Cedar"; o.loseReply();
  await o.press("saveTplDialog");
  o.$("tpl_name").value = "Cedar 6 ft";
  await o.press("saveTplDialog");
  assert.deepEqual(o.tables.build_templates.map((t) => t.name), ["Cedar 6 ft"]);
});

test("the template list cannot be read after a lost reply: nothing is saved blind", async () => {
  const o = office();
  o.openTplDialog(); o.$("tpl_name").value = "Cedar"; o.loseReply();
  await o.press("saveTplDialog");
  o.listDown(true);
  await o.press("saveTplDialog");
  assert.equal(o.tables.build_templates.length, 1);
  assert.deepEqual(o.msgs.at(-1), { box: "tplDialogMsg", text: "down", kind: "err" });
  o.listDown(false);
  await o.press("saveTplDialog");
  assert.equal(o.tables.build_templates.length, 1);
});

test("mail template: a name already saved is said in plain words, in all three languages", async () => {
  const o = office();
  o.$("mtp_name").value = "Follow-up"; o.loseReply();
  await o.press("saveTemplate");
  await o.press("saveTemplate");
  assert.equal(o.tables.mail_templates.length, 1);
  assert.deepEqual(o.msgs.at(-1), { box: "mtp_msg", text: "setTplNameTaken", kind: "err" });
  for (const lang of ["en", "es", "fr"])
    assert.match(readFileSync(`website/js/i18n/${lang}.mjs`, "utf8"), /setTplNameTaken:'[^']{20,}'/);
});

test("Business settings remembers a lost vinyl template too", () => {
  const save = grab("saveSettings");
  assert.match(save, /saveSettings\.tplLost && await tplFindLost\(saveSettings, vinylPatch\)/);
  assert.match(save, /tplNoAnswer\(saveSettings, vinylPatch\)/);
});

test("the live tables keep one row per id, under the names the page looks for", () => {
  const live = readFileSync("supabase/dev/fingerprint-prod.txt", "utf8");
  for (const [table, index] of Object.entries(INDEX))
    assert.ok(live.includes(`CREATE UNIQUE INDEX ${index} ON public.${table} USING btree (company_id, sync_id)`), index);
});
