/**
 * a701 -- THE GET-A-QUOTE PAGE ASKS WHEN THEY COULD VISIT (owner's ideas list,
 * quote page 7).
 *
 *     node --test --import ./scripts/sandbox/register.mjs tests/a701-get-a-quote-asks-when-to-visit.test.mjs
 *
 * A wish, not a booking: "any day" or one of her next 14 days, and a part of
 * the day. lead-intake checks both again and writes one line into the lead's
 * notes; anything it does not know is dropped, and never costs the lead.
 *
 * lead-intake and lead.html's script run for real, against a fake database and
 * a fake page (the same harness as a510).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const TS = read("supabase/functions/lead-intake/index.ts");
const LEAD = read("website/lead.html");
const TOKEN = "a7010000-0000-4000-8000-00000000000a";

function server() {
  const inserted = [];
  const db = {
    rpc: async () => ({ data: true, error: null }),
    from: (table) => {
      const q = {
        select: () => q, eq: () => q, gte: async () => ({ count: 0, error: null }),
        maybeSingle: async () => table === "companies"
          ? { data: { id: "c1", name: "TESTONLY Fence Co", suspended: false }, error: null }
          : { data: null, error: null },
        insert: async (row) => { inserted.push(row); return { error: null }; },
      };
      return q;
    },
  };
  let handler;
  new Function("Deno", "createClient", "console", stripTypeScriptTypes(TS).replace(/^import .*$/gm, ""))(
    { env: { get: () => "x" }, serve: (h) => { handler = h; } }, () => db, { error() {} });
  return {
    inserted,
    send: async (extra) => (await handler(new Request(`https://fn.test/lead-intake?c=${TOKEN}`, {
      method: "POST", body: JSON.stringify({ name: "Pat TESTONLY", phone: "555-010-1234", ...extra }),
    }))).status,
  };
}

// Days counted on the server's (UTC) calendar.
const utcDay = (ahead) => {
  const n = new Date();
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + ahead));
};
const iso = (d) => d.toISOString().slice(0, 10);
const words = (d) => d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

test("a day and a part of the day become one line in the lead's notes", async () => {
  const s = server();
  const day = utcDay(3);
  await s.send({ notes: "One gate", visitDay: iso(day), visitTime: "MORNING" });
  await s.send({ visitDay: iso(day) });
  await s.send({ visitTime: "EVENING" });
  await s.send({ visitDay: "", visitTime: "" });
  await s.send({ notes: "Back yard", fenceType: "WOOD", feet: "80", visitDay: iso(utcDay(0)), visitTime: "AFTERNOON" });
  assert.deepEqual(s.inserted.map((r) => r.notes), [
    `From the website: One gate\nBest time for a visit: ${words(day)}, in the morning.`,
    `From the website: Best time for a visit: ${words(day)}, any time.`,
    "From the website: Best time for a visit: any day, in the evening.",
    "",
    `From the website: Back yard\nWood, about 80 ft.\nBest time for a visit: ${words(utcDay(0))}, in the afternoon.`,
  ]);
});

test("a day or time it does not know is dropped, and the lead still goes in", async () => {
  const s = server();
  const bad = [
    { visitDay: "2026-02-30" }, { visitDay: "2026-13-01" }, { visitDay: iso(utcDay(-3)) }, { visitDay: iso(utcDay(40)) },
    { visitDay: "tomorrow" }, { visitDay: `${iso(utcDay(2))}T10:00` }, { visitDay: 20261222 }, { visitDay: ["x"] },
    { visitTime: "constructor" }, { visitTime: "__proto__" }, { visitTime: "morning" }, { visitTime: "<b>" },
    { visitTime: { MORNING: 1 } },
  ];
  for (const b of bad) assert.equal(await s.send({ notes: "Hi", ...b }), 200, JSON.stringify(b));
  assert.deepEqual(new Set(s.inserted.map((r) => r.notes)), new Set(["From the website: Hi"]));
  // Her clock may be a day ahead of the server's, or behind it.
  for (const ahead of [-1, 21]) {
    await s.send({ visitDay: iso(utcDay(ahead)) });
    assert.match(s.inserted.at(-1).notes, /Best time for a visit: \w+day, /, `${ahead} days`);
  }
});

// ================================================================ the page ====

function page({ lang = "en" } = {}) {
  const els = {}, posts = [];
  const el = () => ({
    value: "", textContent: "", hidden: true, disabled: false, style: {}, kids: [], on: {},
    classList: { add() {}, remove() {} }, appendChild(k) { this.kids.push(k); },
    addEventListener(t, f) { this.on[t] = f; },
  });
  const $ = (id) => (els[id] ??= el());
  const scripts = [...LEAD.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join("\n");
  const fetchFake = async (url, init) => {
    if (init) { posts.push(JSON.parse(init.body)); return { ok: true, json: async () => ({ ok: true }) }; }
    return { ok: true, status: 200, json: async () => ({ types: [], estimate: null }) };
  };
  new Function("window", "document", "location", "navigator", "fetch", "setTimeout", "clearTimeout", scripts)(
    { FENCEFLOW_CONFIG: { SUPABASE_URL: "https://fn.test" } },
    { getElementById: $, createElement: el, addEventListener() {}, documentElement: {}, querySelectorAll: () => [] },
    { search: `?c=${TOKEN}&lang=${lang}` }, { language: "en" }, fetchFake, () => 0, () => {});
  return { $, posts, submit: async () => { await $("form").on.submit({ preventDefault() {} }); } };
}

const localYmd = (ahead) => {
  const n = new Date();
  const d = new Date(n.getFullYear(), n.getMonth(), n.getDate() + ahead);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

test("the page offers any day or her next 14, and a part of the day, in each language", async () => {
  const labels = new Set();
  for (const lang of ["en", "es", "fr"]) {
    const p = page({ lang });
    const days = p.$("f_vday").kids, times = p.$("f_vtime").kids;
    assert.equal(days.length, 15);
    assert.deepEqual(days.map((o) => o.value), ["", ...Array.from({ length: 14 }, (_, i) => localYmd(i))]);
    assert.deepEqual(times.map((o) => o.value), ["", "MORNING", "AFTERNOON", "EVENING"]);
    for (const o of [...days, ...times]) assert.ok(o.textContent.length > 2, `${lang}: ${o.value} has a name`);
    labels.add(days[0].textContent + "|" + days[1].textContent + "|" + times[1].textContent);
    p.$("f_name").value = "Pat TESTONLY"; p.$("f_phone").value = "555-010-1234";
    p.$("f_vday").value = days[2].value; p.$("f_vtime").value = "AFTERNOON";
    await p.submit();
    assert.deepEqual([p.posts[0].visitDay, p.posts[0].visitTime], [localYmd(1), "AFTERNOON"]);
  }
  assert.equal(labels.size, 3, "each language names the days and times its own way");
  const p = page();
  await p.submit();
  assert.deepEqual([p.posts[0].visitDay, p.posts[0].visitTime], ["", ""], "left alone, nothing is asked for");
});

test("what the page sends, the server writes", async () => {
  const p = page();
  p.$("f_name").value = "Pat TESTONLY"; p.$("f_phone").value = "555-010-1234";
  p.$("f_vday").value = p.$("f_vday").kids[1].value; p.$("f_vtime").value = "MORNING";
  await p.submit();
  const s = server();
  assert.equal(await s.send(p.posts[0]), 200);
  assert.match(s.inserted[0].notes, /Best time for a visit: \w+day, \w+ \d+, in the morning\.$/);
});

test("every new word is there in en, es and fr, and the fields have labels", () => {
  const cut = (a, b) => LEAD.slice(LEAD.indexOf(a), LEAD.indexOf(b, LEAD.indexOf(a)));
  const L = new Function(`${cut("const L = {", "let LANG")}; return L;`)();
  const keys = ["visitDay", "visitAnyDay", "visitTime", "visitAnyTime", "visit_MORNING", "visit_AFTERNOON", "visit_EVENING", "visitHint"];
  for (const lang of ["en", "es", "fr"]) for (const k of keys) assert.ok(L[lang][k], `${lang}.${k}`);
  for (const k of keys) assert.notEqual(L.es[k], L.en[k], `es.${k} is translated`);
  assert.match(LEAD, /<label for="f_vday" data-t="visitDay">/);
  assert.match(LEAD, /<label for="f_vtime" data-t="visitTime">/);
});
