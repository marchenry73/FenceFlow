// The office's own switch for "location at clock in and out" (owner, 20 Dec:
// the owner and the manager turn it on or off, on the phone AND in the
// office's Settings; nobody else). The phone had its switch (a713,
// ClockLocationTest); the office could read the place lines but not switch.
//
// Holds: the panel is hidden until r122's columns answer; only OWNER and
// MANAGER may change it; the two keys and their values are the ones r122's
// trigger accepts; "Saved" is said only about what was read back; a login
// that may not read company_settings still judges by the company's radius.
//
// The module runs against a fake database, the page's two functions on stub
// elements. Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CLOCK_KEYS, mayChangeClockLocation, clockLocationLive, readClockLocation, radiusTyped,
  writeClockLocation as saveClockLocation,
} from "../website/js/lib/clock-setting.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const DASH = read("website/dashboard.html");
const SQL = read("supabase_r122_clock_in_location.sql");

const grab = (name) => {
  const start = DASH.indexOf("async function " + name + "(");
  assert.ok(start > 0, "not found: " + name);
  let depth = 0;
  for (let j = DASH.indexOf("{", start); j < DASH.length; j++) {
    if (DASH[j] === "{") depth++;
    else if (DASH[j] === "}" && --depth === 0) return DASH.slice(start, j + 1);
  }
  throw new Error("unbalanced: " + name);
};

/** company_settings with one row, time_entries with or without r122's columns. */
function fakeDb({ settings = {}, live = true, refuse = "" } = {}) {
  const saved = [];
  const db = {
    saved, settings,
    from(tableName) {
      const q = {
        select(cols) { q.cols = cols; return q; },
        eq() { return q; },
        limit() {
          return Promise.resolve(tableName === "time_entries" && !live
            ? { data: null, error: { message: "column time_entries.clock_in_fix does not exist" } }
            : { data: [], error: null });
        },
        maybeSingle() {
          return Promise.resolve({ data: { on: db.settings[CLOCK_KEYS.on], radius: db.settings[CLOCK_KEYS.radius] }, error: null });
        },
      };
      return q;
    },
    rpc(name, args) {
      saved.push([name, args]);
      if (refuse) return Promise.resolve({ error: { message: refuse } });
      Object.assign(db.settings, args.new_settings);
      return Promise.resolve({ error: null });
    },
  };
  return db;
}

test("only the owner and a manager may change it", () => {
  assert.equal(mayChangeClockLocation("OWNER"), true);
  assert.equal(mayChangeClockLocation("MANAGER"), true);
  for (const role of ["SALES", "ACCOUNTANT", "CREW", "FOREMAN", "", null, undefined, "owner"]) {
    assert.equal(mayChangeClockLocation(role), false, String(role));
  }
  // The same two roles r122's trigger lets through.
  assert.match(SQL, /not in \('OWNER', 'MANAGER'\)/);
});

test("hidden until r122 answers: a database without the columns is 'not live', never an error", async () => {
  assert.equal(await clockLocationLive(fakeDb({ live: true })), true);
  assert.equal(await clockLocationLive(fakeDb({ live: false })), false);
  assert.equal(await clockLocationLive({ from() { throw new Error("offline"); } }), false);
});

test("never chosen reads as off at 500 ft; only a stored true is on", async () => {
  assert.deepEqual(await readClockLocation(fakeDb(), "c"), { on: false, radiusFt: 500 });
  assert.deepEqual(await readClockLocation(fakeDb({ settings: { clock_location_enabled: true, clock_location_radius_ft: 800 } }), "c"),
    { on: true, radiusFt: 800 });
  assert.equal((await readClockLocation(fakeDb({ settings: { clock_location_enabled: "true" } }), "c")).on, false);
});

test("a radius is a whole number of feet from 100 to one mile, as r122 checks", () => {
  assert.equal(radiusTyped("500"), 500);
  assert.equal(radiusTyped(" 100 "), 100);
  assert.equal(radiusTyped("5280"), 5280);
  for (const bad of ["", "99", "5281", "250.5", "-300", "1e3", "five hundred", "100000", null]) {
    assert.equal(radiusTyped(bad), null, String(bad));
  }
  assert.match(SQL, /< 100 or \(now_r\)::text::numeric > 5280/);
});

test("a save writes only the key that changed, with the value's own type", async () => {
  const db = fakeDb();
  assert.equal(await saveClockLocation(db, { on: true }), "");
  assert.equal(await saveClockLocation(db, { radiusFt: 800 }), "");
  assert.deepEqual(db.saved, [
    ["save_company_settings", { new_settings: { clock_location_enabled: true } }],
    ["save_company_settings", { new_settings: { clock_location_radius_ft: 800 } }],
  ]);
  // Nothing to write is no request; a refusal comes back as its reason.
  assert.equal(await saveClockLocation(db, { radiusFt: 250.5 }), "");
  assert.equal(db.saved.length, 2);
  assert.match(await saveClockLocation(fakeDb({ refuse: "Only the owner or a manager can change location at clock in." }), { on: true }), /owner or a manager/);
  // The keys are the ones the phone and r122 use.
  assert.match(SQL, /'clock_location_enabled', 'clock_location_radius_ft'/);
});

// ---------------------------------------------------------------- the page --

function page({ role = "OWNER", db = fakeDb() } = {}) {
  const els = {};
  const $ = (id) => (els[id] ??= { style: {}, dataset: {}, className: "", textContent: "", value: "", checked: false, disabled: false });
  const said = [];
  const fns = new Function("$", "db", "profile", "msg", "tr", "plainError", "document",
    "clockLocationLive", "readClockLocation", "mayChangeClockLocation", "radiusTyped", "writeClockLocation",
    `let clockLocLive = null;\n${grab("loadClockLocation")}\n${grab("saveClockLocation")}\nreturn { loadClockLocation, saveClockLocation };`)(
    $, db, { role, company_id: "c" }, (id, text, kind) => { said.push([id, text, kind]); els[id].className = "msg " + kind; },
    (k, a) => (a === undefined ? k : `${k}:${a}`), (s) => s, { activeElement: null },
    clockLocationLive, readClockLocation, mayChangeClockLocation, radiusTyped, saveClockLocation);
  return { els, $, said, db, ...fns };
}

test("without r122 the panel stays hidden and nothing is read", async () => {
  const p = page({ db: fakeDb({ live: false }) });
  p.$("clockLocPanel");
  await p.loadClockLocation();
  assert.equal(p.els.clockLocPanel.style.display, "none");
  assert.deepEqual(p.said, []);
  const html = DASH.slice(DASH.indexOf('id="clockLocPanel"') - 60, DASH.indexOf('id="clockLocMsg"'));
  assert.match(html, /id="clockLocPanel" style="display:none"/, "hidden in the markup too");
  assert.match(html, /id="clockLocOn" disabled/);
  assert.match(html, /id="clockLocRadius"[^>]* disabled/);
});

test("the owner switches it on and moves the radius; 'Saved' only when the read back agrees", async () => {
  const p = page();
  p.$("clockLocPanel");
  await p.loadClockLocation();
  assert.equal(p.els.clockLocPanel.style.display, "");
  assert.equal(p.els.clockLocOn.checked, false);
  assert.equal(p.els.clockLocOn.disabled, false);
  assert.equal(p.els.clockLocRadius.value, "500");

  p.els.clockLocOn.checked = true;
  await p.saveClockLocation("on");
  assert.deepEqual(p.said.at(-1), ["clockLocMsg", "cls_saved", "ok"]);
  assert.equal(p.db.settings.clock_location_enabled, true);

  p.els.clockLocRadius.value = "50";
  await p.saveClockLocation("radius");
  assert.deepEqual(p.said.at(-1), ["clockLocMsg", "cls_radius_bad", "err"]);
  assert.equal(p.db.saved.length, 1, "a radius r122 would refuse is never sent");

  p.els.clockLocRadius.value = "800";
  await p.saveClockLocation("radius");
  assert.deepEqual(p.said.at(-1), ["clockLocMsg", "cls_saved", "ok"]);
  assert.equal(p.db.settings.clock_location_radius_ft, 800);
  // The same radius again is no request.
  await p.saveClockLocation("radius");
  assert.equal(p.db.saved.length, 2);
});

test("a refused save says so and the box goes back to what is stored", async () => {
  const p = page({ db: fakeDb({ refuse: "Only the owner or a manager can change location at clock in." }) });
  p.$("clockLocPanel");
  await p.loadClockLocation();
  p.els.clockLocOn.checked = true;
  await p.saveClockLocation("on");
  assert.equal(p.els.clockLocOn.checked, false, "read back: still off");
  assert.equal(p.said.at(-1)[2], "err");
  assert.match(p.said.at(-1)[1], /^cls_save_failed:/);
});

test("anyone else sees it greyed and cannot write", async () => {
  for (const role of ["SALES", "ACCOUNTANT", "CREW"]) {
    const p = page({ role, db: fakeDb({ settings: { clock_location_enabled: true } }) });
    p.$("clockLocPanel");
    await p.loadClockLocation();
    assert.equal(p.els.clockLocOn.checked, true, role + " sees what is stored");
    assert.equal(p.els.clockLocOn.disabled, true, role);
    assert.equal(p.els.clockLocRadius.disabled, true, role);
    p.els.clockLocOn.checked = false;
    await p.saveClockLocation("on");
    assert.deepEqual(p.db.saved, [], role + " writes nothing");
  }
});

test("it is wired: loaded with Settings, saved on change, worded in three languages", () => {
  assert.match(DASH, /if\(name==='settings'\) loadClockLocation\(\)\.catch\(/);
  assert.match(DASH, /\$\('clockLocOn'\)\?\.addEventListener\('change', \(\) => saveClockLocation\('on'\)\);/);
  assert.match(DASH, /\$\('clockLocRadius'\)\?\.addEventListener\('change', \(\) => saveClockLocation\('radius'\)\);/);
  for (const k of ["cls_title", "cls_note", "cls_on", "cls_only", "cls_radius", "cls_radius_bad", "cls_saved", "cls_save_failed", "cls_load_failed"]) {
    assert.ok(DASH.includes(`"${k}"`) || DASH.includes(`'${k}'`), k + " is used by the page");
    for (const lang of ["en", "es", "fr"]) {
      assert.ok(read(`website/js/i18n/${lang}.mjs`).includes(k + ":'"), `${k} missing in ${lang}`);
    }
  }
  for (const lang of ["en", "es", "fr"]) {
    assert.match(read(`website/js/i18n/${lang}.mjs`), /cls_save_failed:'[^']*%s'/, lang);
  }
});

test("the Time tab judges by the company's radius even for a login that cannot read company_settings", () => {
  const fn = grab("loadClockPlaceRadius");
  assert.match(fn, /settingOr\(row, 'clock_location_radius_ft', null\)/);
  assert.match(fn, /await db\.rpc\('crew_settings'\)/);
  assert.match(fn, /crew\.data\.clock_location_radius_ft \?\? null/);
  assert.ok(fn.indexOf("crew_settings") > fn.indexOf("settingOr("), "the phones' door only when the first read had nothing");
});
