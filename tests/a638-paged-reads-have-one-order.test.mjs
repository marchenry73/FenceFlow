// Rows read a page at a time, in an order that can tie, repeat on one page and
// go missing from another. On the live audit log 4,606 of 7,386 lines shared a
// saved time with another (2026-12-13), and the data export named no order at
// all. Runs the pages' own code against a server that breaks ties differently
// on every request, as Postgres may.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ADMIN = readFileSync("website/admin.html", "utf8").replace(/\r\n/g, "\n");
const DASH = readFileSync("website/dashboard.html", "utf8").replace(/\r\n/g, "\n");
const cut = (s, from, to) => {
  const i = s.indexOf(from), j = s.indexOf(to, i);
  assert.ok(i >= 0 && j > i, `landmark gone: ${from}`);
  return s.slice(i, j);
};

function server(tables) {
  let turn = 0;
  const calls = [];
  return { calls, db: { auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }) }, from: (t) => {
    const by = [], where = [];
    const q = {
      select: (c) => { calls.push(["select", t, c]); return q; }, not: () => q, is: () => q,
      order: (c, o) => { by.push([c, o?.ascending === false ? -1 : 1]); return q; },
      eq: (c, v) => { where.push((r) => r[c] === v); return q; },
      gte: (c, v) => { calls.push([c, ">=", v]); where.push((r) => r[c] >= v); return q; },
      lt: (c, v) => { calls.push([c, "<", v]); where.push((r) => r[c] < v); return q; },
      range: async (a, b) => {
        const flip = turn++ % 2 ? -1 : 1;
        const rows = tables[t].filter((r) => where.every((f) => f(r))).sort((x, y) => {
          for (const [c, d] of by) if (x[c] !== y[c]) return x[c] < y[c] ? -d : d;
          return flip * (x.n - y.n);
        });
        return { data: rows.slice(a, b + 1), error: null };
      },
    };
    return q;
  } } };
}
const SAME = "2026-12-13T15:00:00.000Z";
const tied = (n, o = {}) => Array.from({ length: n }, (_, i) => ({ n: i, id: i + 1, at: SAME, company_id: "C", ...o }));
const once = (rows, n) => assert.equal(new Set(rows.map((r) => r.id)).size, n, `${rows.length} shown`);

function audit(rows, boxes = {}) {
  const s = server({ audit_log: rows });
  const el = {};
  const $ = (id) => (el[id] ??= { value: boxes[id] || "" });
  const code = cut(ADMIN, "const AUDIT_PAGE", "function auditCompanyName");
  const page = new Function("db", "$", "renderAudit", "tr", `${code}; return { loadAudit, localDayStart, addUnseen, rows: () => auditRows, more: () => auditMore };`)(s.db, $, () => {}, (k) => k);
  return { ...page, $, calls: s.calls, table: rows };
}

test("every line of the activity log is shown once, though one save wrote them all", async () => {
  const p = audit(tied(450));
  await p.loadAudit(false); await p.loadAudit(true); await p.loadAudit(true);
  assert.equal(p.rows().length, 450);
  once(p.rows(), 450);
  assert.equal(p.more(), false);
});

test("lines written while it is being read are not shown twice, nor is a page asked for twice", async () => {
  const p = audit(tied(450));
  await p.loadAudit(false);
  p.table.push({ n: 999, id: 999, at: "2026-12-13T16:00:00.000Z", company_id: "C" });
  await Promise.all([p.loadAudit(true), p.loadAudit(true)]);
  once(p.rows(), p.rows().length);
  assert.equal(p.rows().length, 399);
});

test("a late answer to the last question does not land in this one, and older lines keep the filters they began with", async () => {
  const p = audit([...tied(300), ...tied(5, { company_id: "D" }).map((r) => ({ ...r, id: r.id + 1000 }))]);
  const first = p.loadAudit(false);
  p.$("auditCompany").value = "D";
  await Promise.all([first, p.loadAudit(false)]);
  assert.deepEqual([...new Set(p.rows().map((r) => r.company_id))], ["D"]);
  p.$("auditCompany").value = "C";
  await p.loadAudit(false);
  p.$("auditCompany").value = "D"; // changed, Show not pressed
  await p.loadAudit(true);
  assert.equal(p.rows().length, 300);
  assert.ok(p.rows().every((r) => r.company_id === "C"));
});

test("From and To are days here, the whole of both", async () => {
  const p = audit([], { auditFrom: "2026-12-01", auditTo: "2026-12-01" });
  await p.loadAudit(false);
  assert.deepEqual(p.calls.filter((c) => c[0] === "at"), [
    ["at", ">=", new Date(2026, 11, 1).toISOString()], ["at", "<", new Date(2026, 11, 2).toISOString()]]);
  assert.equal(p.localDayStart("2026-12-31", 1), new Date(2027, 0, 1).toISOString());
});

test("one company's history is paged the same way", () => {
  const fn = cut(ADMIN, "async function loadCompanyHistory", "function renderCompanyHistory");
  assert.match(fn, /order\('at', \{ ascending: false \}\)\.order\('id', \{ ascending: false \}\)/);
  assert.match(fn, /ask !== histAsk/);
  assert.match(fn, /addUnseen\(histRows, got\)/);
});

test("a company's card-fee answer is dropped once another company is open", () => {
  const i = ADMIN.indexOf("const asked = editing;");
  assert.ok(i > 0 && ADMIN.slice(i, i + 260).includes("if (editing !== asked) return;"));
});

function exporter(tables, answer, some = { data: null, error: { message: "not there yet" } }) {
  const s = server(tables);
  s.db.rpc = async (fn) => ({ export_tables: answer, export_columns: some })[fn];
  const code = cut(DASH, "let exportOrder = new Map()", "function exportRowsToCsv");
  return { ...new Function("db", "tr", `${code}; return { discoverTables, fetchAllRows };`)(s.db, (k) => k), calls: s.calls };
}

test("the data export holds every row once", async () => {
  const x = exporter({ jobs: tied(2500), a_view: tied(2500) },
    { data: [{ name: "jobs", order_by: ["id"] }, { name: "a_view", order_by: ["at", "n"] }], error: null });
  assert.deepEqual(await x.discoverTables(), ["a_view", "jobs"]);
  for (const t of ["jobs", "a_view"]) {
    const { rows } = await x.fetchAllRows(t);
    assert.equal(rows.length, 2500);
    once(rows, 2500);
  }
});

test("a table that keeps some fields private gives up the rest", async () => {
  const x = exporter({ companies: tied(1), jobs: tied(1) },
    { data: [{ name: "companies", order_by: ["id"] }, { name: "jobs", order_by: ["id"] }], error: null },
    { data: [{ name: "companies", cols: ["id", "name"] }], error: null });
  for (const t of await x.discoverTables()) await x.fetchAllRows(t);
  assert.deepEqual(x.calls, [["select", "companies", "id,name"], ["select", "jobs", "*"]]);
});

test("CANARY: with no order named, that server does lose rows", async () => {
  const x = exporter({ jobs: tied(2500) }, { data: [{ name: "jobs", order_by: null }], error: null });
  await x.discoverTables();
  const { rows } = await x.fetchAllRows("jobs");
  assert.ok(new Set(rows.map((r) => r.id)).size < 2500);
});

test("no list, no export", async () => {
  await assert.rejects(exporter({}, { data: null, error: { message: "refused" } }).discoverTables(), /refused/);
  await assert.rejects(exporter({}, { data: [], error: null }).discoverTables(), /expNoSchema/);
});

test("the list is for signed-in people, as themselves", () => {
  const sql = readFileSync("supabase_r95_the_export_can_ask_what_there_is.sql", "utf8");
  assert.match(sql, /security invoker/);
  assert.match(sql, /revoke all on function public\.export_tables\(\) from public, anon/);
  assert.doesNotMatch(DASH, /rest\/v1\/`/, "the REST root answers secret keys only");
});

test("the office's other paged reads never order by a time alone", () => {
  assert.match(DASH, /order\('entered_at', \{ ascending: true \}\)\.order\('id'/);
  assert.match(DASH, /order\('deleted_at',\{ ascending:false \}\)\.order\('sync_id'\)/);
});
