// THE OFFICE SEES THE CUSTOMER'S SIGNATURE ON A SIGNED CHANGE ORDER.
//
// The job's change-order panel said only "signed". The drawing (from the
// phone or the quote link) sits in the job's change-order folder; the panel
// now gives the date and a "See the signature" link to it, signed for an hour.
// Only a path inside this job's own folder is ever asked for; a failed read
// shows no link and never hides the order.
//
// The real functions run here against a made-up table and storage. No network.
//
// Run:  node --test tests/a699-office-sees-a-change-order-signature.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addingOrders, orderIsOpen, orderTerms, sameTerms } from "../website/js/lib/change-orders.mjs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const SRC = readFileSync("website/dashboard.html", "utf8");
const grab = (name) => {
  let start = SRC.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  if (SRC.slice(start - 6, start) === "async ") start -= 6;
  const i = SRC.indexOf("{", SRC.indexOf(")", start));
  return SRC.slice(start, SRC.indexOf("\n}", i) + 2);
};
const FNS = ["stampMs", "anchoredTotalOf", "coIsBilled", "coSignatureLink", "coButtons", "renderJobExtras",
  "loadJobExtras", "coSignatureUrls"];

const job = { id: 1, sync_id: "job-1", status: "ACCEPTED", accepted_total: 5000, signed_at: "2026-12-01T12:00:00Z",
  quote_approved_at: null, reapproval_required_at: null, cancelled_at: null, deleted_at: null };
const order = (over = {}) => ({ sync_id: "co-1", job_sync_id: "job-1", description: "Extra gate", additional_feet: 0,
  additional_cost: 900, material_cost: 200, signed_at: null, signature_storage_path: null, in_accepted_total: false,
  deleted_at: null, updated_at: "t1", ...over });
const OWN = "co/job-1/change-order/web-co-1-1.png";

function office(rows, { storage = "ok", during = null } = {}) {
  const asked = [];
  const from = () => {
    const q = { select: () => q, order: () => q, eq: () => q, is: () => q,
      then: (ok, no) => Promise.resolve({ data: rows.map((r) => ({ ...r })), error: null }).then(ok, no) };
    return q;
  };
  const storageApi = { from: (bucket) => ({ createSignedUrls: async (paths, secs) => {
    asked.push({ bucket, paths, secs });
    if (during) during();
    if (storage === "throw") throw new TypeError("Failed to fetch");
    if (storage === "err") return { data: null, error: { message: "nope" } };
    return { data: paths.map((p) => ({ path: p, signedUrl: "https://x/" + p + "?t=1&u=2", error: null })), error: null };
  } }) };
  const els = {};
  const $ = (id) => (els[id] ||= { innerHTML: "", style: {}, textContent: "", className: "", querySelectorAll: () => [] });
  const env = { $, db: { from, storage: storageApi }, profile: { company_id: "co" }, canEdit: () => true,
    canSeeMoney: () => true, hasPerm: () => true, tr: (k) => k, dateLocale: () => "en-US",
    esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
    money: (v) => "$" + v, fmtFeetPart: String, stateChip: () => "", msg: () => {}, plainError: (m) => m,
    addingOrders, orderIsOpen, orderTerms, sameTerms };
  const p = new Function(...Object.keys(env), `
    let openJob = null, jobExtras = { punch: [], orders: [], sid: null };
    const canChangeOrders = () => canEdit() && hasPerm('SEE_MONEY');
    ${FNS.map(grab).join("\n")}
    return { load: (j) => { openJob = j; return loadJobExtras(j.sync_id); }, switchTo: (j) => { openJob = j; } };`)(...Object.values(env));
  return { ...p, html: () => $("coRows").innerHTML, asked };
}

test("a signed order shows its date and a link to the customer's signature", async () => {
  const o = office([order({ signed_at: "2026-12-19T15:00:00Z", signature_storage_path: OWN }),
    order({ sync_id: "co-2", description: "Unsigned" })]);
  await o.load(job);
  assert.deepEqual(o.asked, [{ bucket: "job-files", paths: [OWN], secs: 3600 }], "only the signed one, from job-files");
  const html = o.html();
  assert.match(html, /jobCoSigned 12\/19\/2026/);
  assert.equal((html.match(/jobCoSeeSignature<\/a>/g) || []).length, 1, "one link, for the signed order");
  assert.ok(html.includes(`href="https://x/${OWN}?t=1&amp;u=2"`), "the signed url, escaped");
  assert.match(html, /target="_blank" rel="noopener"/);
  assert.match(html, /min-height:44px/);
});

test("a path outside this job's change-order folder is never asked for", async () => {
  const o = office([
    order({ signed_at: "2026-12-19T15:00:00Z", signature_storage_path: "co/job-2/change-order/x.png" }),
    order({ sync_id: "co-2", signed_at: "2026-12-19T15:00:00Z", signature_storage_path: "other/job-1/change-order/x.png" }),
    order({ sync_id: "co-3", signed_at: "2026-12-19T15:00:00Z", signature_storage_path: "co/job-1/change-order/../../job-2/x.png" }),
    order({ sync_id: "co-4", signed_at: null, signature_storage_path: OWN }),
  ]);
  await o.load(job);
  assert.deepEqual(o.asked, [], "nothing signed for");
  assert.doesNotMatch(o.html(), /jobCoSeeSignature/);
});

for (const storage of ["err", "throw"]) {
  test(`storage failing (${storage}) shows no link and keeps the order signed`, async () => {
    const o = office([order({ signed_at: "2026-12-19T15:00:00Z", signature_storage_path: OWN })], { storage });
    await o.load(job);
    assert.equal(o.asked.length, 1);
    assert.match(o.html(), /Extra gate/);
    assert.match(o.html(), /jobCoSigned/);
    assert.doesNotMatch(o.html(), /jobCoSeeSignature/);
  });
}

test("another job opened while the signature was being asked for: nothing is painted from the old one", async () => {
  let o;
  o = office([order({ signed_at: "2026-12-19T15:00:00Z", signature_storage_path: OWN })],
    { during: () => o.switchTo({ ...job, sync_id: "job-9" }) });
  await o.load(job);
  assert.doesNotMatch(o.html(), /jobCoSeeSignature/);
});

test("the link's words exist in every language", () => {
  for (const [lang, dict] of [["en", en], ["es", es], ["fr", fr]]) {
    const flat = JSON.stringify(dict);
    assert.match(flat, /"jobCoSeeSignature":"[^"]+"/, lang);
  }
});
