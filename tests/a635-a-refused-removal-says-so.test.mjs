// Removing a worker, a price list, a material or a supplier in the office, or
// switching a material off: row security answers a refused one with no rows and
// no error. The window closed, the entry came back, and nothing said why.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync("website/dashboard.html", "utf8").replace(/\r\n/g, "\n");
const grab = (name) => {
  const start = src.indexOf("async function " + name + "(");
  assert.ok(start > 0, name);
  return src.slice(start, src.indexOf("\n}\n", start) + 2);
};
const helper = src.match(/const notSavedWhy = .*;/)[0];

const run = async (name, args, answer) => {
  const said = [], asked = [], closed = [];
  const chain = new Proxy({}, {
    get: (_, k) => k === "then" ? undefined : k === "select"
      ? async (c) => { asked.push(c); return answer; } : () => chain,
  });
  const env = {
    db: { from: () => chain }, canEdit: () => true, ask: async () => true, tr: (k) => k,
    msg: (_, t) => { if (t) said.push(t); }, profile: { company_id: "c" },
    $: () => ({ classList: { contains: () => true, remove: () => closed.push(1) } }),
    openEmp: { id: "e", name: "A" }, openSupplier: { sync_id: "s", name: "B" }, sw: null,
    swCurrentKey: () => "", swRenderStep() {}, catBackgroundMsgId: () => "catMsg",
    refreshCatalog: async () => {}, refreshManufacturers: async () => {}, refreshTiers: async () => {}, loadAll: async () => {},
  };
  const fn = new Function(...Object.keys(env), `${helper}\n${grab(name)}\nreturn ${name};`)(...Object.values(env));
  await fn(...args);
  return { said, asked: asked.length, closed: closed.length };
};

for (const [name, args] of [["retireCatalogItem", ["m", "x"]], ["toggleCatalogActive", ["m", false]],
  ["retireSupplierDialog", []], ["retireTierRow", ["t", "x"]], ["deleteEmp", []]]) {
  test(`${name}: refused says so and stays open, done says nothing`, async () => {
    const no = await run(name, args, { data: [], error: null });
    assert.deepEqual([no.said, no.asked, no.closed], [["jobPunchNoRows"], 1, 0]);
    const err = await run(name, args, { data: null, error: { message: "boom" } });
    assert.deepEqual(err.said, ["boom"]);
    const yes = await run(name, args, { data: [{ id: 1 }], error: null });
    assert.deepEqual(yes.said, []);
  });
}
