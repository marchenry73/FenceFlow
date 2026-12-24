// a741: a drawing put back must leave the bill where it was.
//
// Review, 24 Dec. supabase_r127 (NOT APPLIED) makes a restore really land for
// signed-in callers, and the approval coming back fires
// "90_mark_change_orders_accepted". r127 first carried r10's rule for that
// moment: mark every unmarked order that was signed before the withdrawal, or
// not signed at all. But a restore puts back the FIRST yes and leaves
// accepted_total as that yes fixed it, and every order that price covers was
// marked then. So anything still unmarked is not inside accepted_total:
//   - an order added and signed after the first yes, before the drawing was
//     touched, was on the bill; the restore marked it and its money was gone;
//   - an order still unsigned was marked, and never billed when signed later.
// Now a restore marks nothing: the bill is what it would be had the drawing
// never been touched.
//
// No Postgres on the shift PC: the mark's own text, from each .sql file, is
// turned into JavaScript and run (as a736 does for the hold), and the bill is
// worked out by the real billableTotal (quote-deposit.ts). No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { billableTotal } from "../supabase/functions/_shared/quote-deposit.ts";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const R6 = read("supabase_r6_price_stability.sql");
const R10 = read("supabase_r10_restore_change_order_latch.sql");
const R127 = read("supabase_r127_a_drawing_put_back_restores_the_approval.sql");

const noComments = (s) => s.replace(/--.*$/gm, "");
const squash = (s) => s.replace(/\s+/g, " ").trim();
const lastBody = (sql, name) => {
  const at = sql.lastIndexOf(`\ncreate or replace function public.${name}(`);
  assert.ok(at >= 0, `${name} not found`);
  const tag = sql.slice(at).match(/\bas (\$\w*\$)/)[1];
  const from = sql.indexOf(tag, at) + tag.length;
  return sql.slice(from, sql.indexOf(tag, from));
};

/**
 * mark_change_orders_accepted() from its SQL text. The one UPDATE of
 * change_orders becomes a call with its WHERE as a test of each order, so the
 * text decides which orders are marked. Anything this cannot read throws.
 */
function markFrom(sql) {
  let s = squash(noComments(lastBody(sql, "mark_change_orders_accepted")));
  s = s.replace(/^declare restore_cutoff timestamptz; /, "");
  assert.match(s, /^begin .* end;$/);
  s = s.replace(/^begin /, "").replace(/ end;$/, "");
  const update = s.match(/update public\.change_orders co set in_accepted_total = true where co\.company_id = new\.company_id and co\.job_sync_id = new\.sync_id and co\.deleted_at is null and not co\.in_accepted_total( and \((.*?)\))?;/);
  assert.ok(update, "the one UPDATE, as r6 wrote it");
  const extra = update[2]
    ? "(" + update[2].replace(/restore_cutoff is null/g, "CUTOFF == null").replace(/co\.signed_at is null/g, "co.signed_at == null")
      .replace(/co\.signed_at <= restore_cutoff/g, "Date.parse(co.signed_at) <= CUTOFF").replace(/\bor\b/g, "||") + ")"
    : "true";
  s = s.replace(update[0], `MARK((co, CUTOFF) => ${extra});`);
  s = s.replace(/restore_cutoff := nullif\(current_setting\('app\.reapproval_restore_signed_cutoff', true\), ''\)::timestamptz;/, "");
  s = s.replace(/\bnew\./g, "NEW.").replace(/\bold\./g, "OLD.");
  s = s.replace(/([\w.]+) is distinct from ([\w.]+)/g, "($1 != $2)");
  s = s.replace(/([\w.]+) is not null/g, "($1 != null)");
  s = s.replace(/coalesce\(current_setting\('([\w.]+)', true\), ''\) = '1'/g, "(SETTING('$1') === '1')");
  s = s.replace(/tg_op = '(\w+)'/g, "(tg_op === '$1')");
  s = s.replace(/\band\b/g, "&&").replace(/\bor\b/g, "||");
  s = s.replace(/\bend if;/g, "}").replace(/\bif\b(.*?)\bthen\b/g, "if ($1) {");
  assert.doesNotMatch(s.replace(/'[^']*'/g, ""), /:=|\bis\b|\bset_config\b|\bselect\b/, "nothing left unread: " + s);
  const fn = new Function("OLD", "NEW", "tg_op", "SETTING", "MARK", s);
  return (oldJob, newJob, settings, orders) => {
    const cutoff = Date.parse(settings["app.reapproval_restore_signed_cutoff"] ?? "") || null;
    fn(oldJob, newJob, "UPDATE", (k) => settings[k] ?? null, (where) => {
      for (const co of orders) if (!co.deleted_at && !co.in_accepted_total && where(co, cutoff)) co.in_accepted_total = true;
    });
  };
}

const T0 = "2026-12-01T15:00:00Z";      // the customer's yes, at $9,000
const T1 = "2026-12-05T15:00:00Z";      // an extra gate, signed: $600
const T2 = "2026-12-10T15:00:00Z";      // the drawing is changed: approval withdrawn
const T2B = "2026-12-11T15:00:00Z";     // another order signed while it is withdrawn: $250
const T4 = "2026-12-20T15:00:00Z";      // the unsigned order is signed at last: $400

function story(mark, restoreSettings) {
  const orders = [
    { id: "in the first yes", additional_cost: 300, signed_at: null, in_accepted_total: false, deleted_at: null },
  ];
  const job = { quote_approved_at: null, signed_at: null, accepted_total: null, contract_total: 9000 };
  const bill = () => billableTotal({
    contractTotal: job.contract_total, acceptedTotal: job.accepted_total, quoteApprovedAt: job.quote_approved_at,
    signedAt: job.signed_at, reapprovalRequiredAt: job.reapproval_required_at ?? null,
    changeOrders: orders.map((o) => ({ additionalCost: o.additional_cost, signedAt: o.signed_at, inAcceptedTotal: o.in_accepted_total, deletedAt: o.deleted_at })),
  });
  // T0: quote-view approves and writes the figure the page showed.
  let was = { ...job };
  Object.assign(job, { quote_approved_at: T0, accepted_total: 9000 });
  mark(was, job, {}, orders);
  assert.equal(orders[0].in_accepted_total, true, "a fresh approval marks what it covered, as always");
  // After the yes: one order added and signed, one added and left unsigned.
  orders.push({ id: "signed before the drawing changed", additional_cost: 600, signed_at: T1, in_accepted_total: false, deleted_at: null });
  orders.push({ id: "unsigned at the restore", additional_cost: 400, signed_at: null, in_accepted_total: false, deleted_at: null });
  const before = bill();
  // T2: withdrawn. T2B: an order signed while it is withdrawn. Then the drawing is put back.
  was = { ...job };
  Object.assign(job, { quote_approved_at: null, reapproval_required_at: T2 });
  mark(was, job, {}, orders);
  orders.push({ id: "signed while withdrawn", additional_cost: 250, signed_at: T2B, in_accepted_total: false, deleted_at: null });
  was = { ...job };
  Object.assign(job, { quote_approved_at: T0, reapproval_required_at: null });
  mark(was, job, restoreSettings, orders);
  const afterRestore = bill();
  orders.find((o) => o.id === "unsigned at the restore").signed_at = T4;
  return { before, afterRestore, afterLateSignature: bill(), marked: orders.filter((o) => o.in_accepted_total).map((o) => o.id) };
}

test("the reader reads what it claims: r6's live mark, with no restore flag, marks every order at any approval", () => {
  const s = story(markFrom(R6), {});
  assert.equal(s.before, 9600, "$9,000 agreed plus the $600 order signed since");
  assert.equal(s.marked.length, 4, "the live mark sweeps up everything at the restore");
  assert.equal(s.afterRestore, 9000);
});

test("THE FAULT, on r10's rule (r127 as first written): the restore takes a signed order off the bill", () => {
  const s = story(markFrom(R10), { "app.reapproval_restore_signed_cutoff": T2 });
  assert.equal(s.before, 9600);
  assert.equal(s.afterRestore, 9250, "$600 the customer signed for is gone; only the order signed while withdrawn is kept");
  assert.equal(s.afterLateSignature, 9250, "and the order signed later is never billed");
});

test("r127: a restore marks nothing, so the bill is what it was and later signatures still count", () => {
  const s = story(markFrom(R127), { "app.reapproval_restore": "1" });
  assert.equal(s.before, 9600);
  assert.deepEqual(s.marked, ["in the first yes"]);
  assert.equal(s.afterRestore, 9600 + 250, "what it was, plus the order she signed while it was withdrawn");
  assert.equal(s.afterLateSignature, 9600 + 250 + 400);
});

test("r127: without the flag (every other approval) the mark is r6's, and the flag is only ever '1' around the restore's one UPDATE", () => {
  for (const settings of [{}, { "app.reapproval_restore": "0" }, { "app.reapproval_restore": "" }]) {
    assert.equal(story(markFrom(R127), settings).marked.length, 4, JSON.stringify(settings));
  }
  const restore = squash(noComments(lastBody(R127, "reapp_restore_approval")));
  assert.match(restore, /perform set_config\('app\.reapproval_restore', '1', true\); perform set_config\('app\.reapproval_clear', '1', true\); update public\.jobs set [^;]+ where id = jid; perform set_config\('app\.reapproval_clear', '0', true\); perform set_config\('app\.reapproval_restore', '0', true\);/);
  // Nothing else in the repo's SQL sets it.
  assert.equal(noComments(R127).split("set_config('app.reapproval_restore', '1'").length, 2);
});

test("r127: a restore that did not land says so and undoes itself; nobody calls it by hand", () => {
  const restore = squash(noComments(lastBody(R127, "reapp_restore_approval")));
  // Read back after the write, before the history and audit rows.
  const look = restore.indexOf("select quote_approved_at into landed_at from public.jobs where id = jid; if landed_at is distinct from q.prior_approved_at then raise exception");
  assert.ok(look > restore.indexOf("update public.jobs set") && look < restore.indexOf("insert into public.audit_log"));
  assert.ok(restore.indexOf("update public.quote_reapprovals") > restore.indexOf("begin "), "the resolve is inside the block the handler undoes");
  // Its own refusal and r125's (another option chosen) answer false; anything else is raised as before.
  assert.match(restore, /exception when sqlstate 'FF127' or sqlstate 'FF409' then [^;]+; [^;]+; return false; when others then [^;]+; [^;]+; raise; end;$/);
  assert.match(read("supabase_r125_one_option_approved.sql"), /using errcode = 'FF409'/);
  assert.match(noComments(R127), /revoke all on function public\.reapp_restore_approval\(uuid, uuid, public\.quote_reapprovals\)\s+from public, anon, authenticated;/);
  // r10 is not to be run any more, and says so itself.
  assert.match(R10, /^-- DO NOT RUN \(24 Dec 2026\): replaced by\n-- supabase_r127_/m);
  assert.match(R127, /Do NOT run supabase_r10_restore_change_order_latch\.sql at all/);
});
