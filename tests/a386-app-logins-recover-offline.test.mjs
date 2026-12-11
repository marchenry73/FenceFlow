// TEAM > APP LOGINS COMES BACK AFTER AN OFFLINE FAILURE.
//
// loadSeats wires three controls: the role picker (set_member_role), Remove
// (release_seat) and "Let back in" (allow_rejoin). A refused call was handled,
// but a THROWN one (offline, a dropped connection) escaped as an unhandled
// rejection:
//   - the role picker stayed dimmed AND kept showing the new role, which was
//     never saved, so an owner read "Manager" beside someone still on Crew;
//   - "Let back in" stayed dimmed for good;
//   - Remove was never held, so a second press during the call could confirm
//     and send a second release.
// Now a throw reads like a refusal (the translated network line), every
// control is given back, and the picker shows the role that is stored even
// when the reload throws too. a386.
//
// This lifts the REAL loadSeats out of the office and runs it against a
// hand-answered db stub and a fake DOM. No network.
//
// Run:  node --test tests/a386-app-logins-recover-offline.test.mjs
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

/** The pre-a386 role picker, so a planted copy can be checked to fail. */
const plantOldPicker = (src) => {
  const out = src.replace(
    /let error;\n\s*try \{\n\s*\(\{ error \} = await db\.rpc\('set_member_role',\n[^\n]*\n\s*\} catch \(e\) \{\n[^\n]*\n\s*\}\n\s*sel\.disabled = false;\n\s*if \(error\) \{\n[^\n]*\n[^\n]*\n[^\n]*\n\s*\}/,
    "const { error } = await db.rpc('set_member_role', { member_id: sel.dataset.role, new_role: wanted });\n" +
    "sel.disabled = false;\n" +
    "if (error) { await loadSeats(); return msg('seatMsg', error.message, 'err'); }");
  if (out === src) throw new Error("plant did not apply");
  return out;
};

const ME = "u-owner", AL = "u-al", BO = "u-bo";

function harness({ plant = false } = {}) {
  const pending = [];
  const msgs = [];
  let membersThrow = false, loads = 0;
  const members = [
    { id: ME, full_name: "Owner", role: "OWNER" },
    { id: AL, full_name: "Al", role: "CREW" },
  ];
  const gone = [{ id: BO, full_name: "Bo", removed_at: "2026-12-01T00:00:00Z" }];
  const els = {};
  const $ = (id) => (els[id] ||= { id, style: {}, innerHTML: "", textContent: "" });
  const mk = (data) => {
    const h = {};
    return { dataset: data.dataset, value: data.value, disabled: false,
      addEventListener: (ev, fn) => { h[ev] = fn; }, fire: (ev) => h[ev]() };
  };
  let dom = { rejoin: [], pickers: [], removes: [] };
  const document = {
    querySelectorAll: (sel) => {
      if (sel === "[data-rejoin]") return dom.rejoin;
      if (sel === "#seatRows select[data-role]") return dom.pickers;
      if (sel === "#seatRows button[data-seat]") return dom.removes;
      throw new Error("unexpected selector " + sel);
    },
  };
  const env = {
    $, document,
    planName: "crew",
    profile: { id: ME, role: "OWNER" },
    db: {
      rpc: (fn, args) => {
        if (fn === "company_members") {
          loads++;
          if (membersThrow) return Promise.reject(new TypeError("Failed to fetch"));
          // A fresh DOM per render, as innerHTML would give.
          dom = {
            rejoin: gone.map((r) => mk({ dataset: { rejoin: r.id } })),
            pickers: members.filter((r) => r.id !== ME).map((r) => mk({ dataset: { role: r.id }, value: r.role })),
            removes: members.filter((r) => r.id !== ME).map((r) => mk({ dataset: { seat: r.id } })),
          };
          return Promise.resolve({ data: members.map((m) => ({ ...m })), error: null });
        }
        if (fn === "removed_people") return Promise.resolve({ data: gone, error: null });
        return new Promise((resolve, reject) => pending.push({ fn, args, resolve, reject }));
      },
    },
    msg: (box, text, kind) => msgs.push({ box, text, kind }),
    tr: (k, ...a) => (a.length ? k + ":" + a.join("|") : k),
    esc: (s) => String(s ?? ""),
    seatRoleLabel: (r) => "L_" + r,
    seatMailCells: async () => () => "",
    wireSeatMailToggles: () => {},
    day: (s) => s,
    ask: async () => true,
    plainError: (t) => (/failed to fetch/i.test(t) ? "errNetwork" : t),
  };
  const names = Object.keys(env);
  const src = plant ? plantOldPicker(grab("loadSeats")) : grab("loadSeats");
  const loadSeats = new Function(...names, src + "\nreturn loadSeats;")(...names.map((n) => env[n]));
  const tick = () => new Promise((r) => setImmediate(r));
  return { loadSeats, pending, msgs, tick, members,
    dom: () => dom, loads: () => loads, setMembersThrow: (v) => { membersThrow = v; } };
}

/** Collects unhandled rejections while fn runs (the pre-a386 failure). */
async function noEscape(fn) {
  const seen = [];
  const on = (e) => seen.push(e);
  process.on("unhandledRejection", on);
  try { await fn(); await new Promise((r) => setTimeout(r, 10)); }
  finally { process.off("unhandledRejection", on); }
  return seen;
}

test("role picker: an offline (thrown) save gives the picker back on the STORED role and says why", async () => {
  const h = harness();
  await h.loadSeats();
  const sel = h.dom().pickers[0];
  sel.value = "MANAGER";              // what the browser shows after the change
  const escaped = await noEscape(async () => {
    const p = sel.fire("change"); await h.tick();
    assert.equal(sel.disabled, true, "held while the call is out");
    assert.equal(h.pending[0].fn, "set_member_role");
    assert.deepEqual(h.pending[0].args, { member_id: AL, new_role: "MANAGER" });
    h.setMembersThrow(true);          // the reload is offline too
    h.pending[0].reject(new TypeError("Failed to fetch"));
    await p;
  });
  assert.deepEqual(escaped, [], "nothing escapes as an unhandled rejection");
  assert.equal(sel.disabled, false, "not stuck dimmed");
  assert.equal(sel.value, "CREW", "shows the role that is really stored, not the unsaved one");
  assert.deepEqual(h.msgs.at(-1), { box: "seatMsg", text: "errNetwork", kind: "err" });
});

test("role picker: an empty or odd throw still falls back to the network line", async () => {
  for (const thrown of [new Error(""), null, undefined, ""]) {
    const h = harness();
    await h.loadSeats();
    const sel = h.dom().pickers[0];
    sel.value = "FOREMAN";
    const p = sel.fire("change"); await h.tick();
    h.pending[0].reject(thrown);
    await p;
    assert.equal(h.msgs.at(-1).text, "errNetwork", "for " + String(thrown));
    assert.equal(sel.value, "CREW");
  }
});

test("role picker: a refusal still reloads and shows the refusal (unchanged)", async () => {
  const h = harness();
  await h.loadSeats();
  const before = h.loads();
  const sel = h.dom().pickers[0];
  sel.value = "MANAGER";
  const p = sel.fire("change"); await h.tick();
  h.pending[0].resolve({ error: { message: "Only the owner can change roles." } });
  await p;
  assert.equal(h.loads(), before + 1, "reloaded from what is stored");
  assert.equal(sel.value, "CREW");
  assert.deepEqual(h.msgs.at(-1), { box: "seatMsg", text: "Only the owner can change roles.", kind: "err" });
});

test("role picker: a saved change says so and reloads; a reload that throws doesn't escape", async () => {
  const h = harness();
  await h.loadSeats();
  const sel = h.dom().pickers[0];
  sel.value = "MANAGER";
  const escaped = await noEscape(async () => {
    const p = sel.fire("change"); await h.tick();
    h.setMembersThrow(true);
    h.pending[0].resolve({ error: null });
    await p;
  });
  assert.deepEqual(escaped, []);
  assert.deepEqual(h.msgs.at(-1), { box: "seatMsg", text: "seatNowRole:Al|L_MANAGER", kind: "ok" });
});

test("Let back in: a thrown call gives the button back with the network line", async () => {
  const h = harness();
  await h.loadSeats();
  const b = h.dom().rejoin[0];
  const escaped = await noEscape(async () => {
    const p = b.fire("click"); await h.tick();
    assert.equal(b.disabled, true);
    assert.equal(h.pending[0].fn, "allow_rejoin");
    h.pending[0].reject(new TypeError("Failed to fetch"));
    await p;
  });
  assert.deepEqual(escaped, []);
  assert.equal(b.disabled, false, "not stuck dimmed");
  assert.deepEqual(h.msgs.at(-1), { box: "seatMsg", text: "errNetwork", kind: "err" });
});

test("Remove: held during the call, so a second press can't send a second release", async () => {
  const h = harness();
  await h.loadSeats();
  const b = h.dom().removes[0];
  const p = b.fire("click"); await h.tick();
  assert.equal(h.pending.length, 1);
  assert.equal(h.pending[0].fn, "release_seat");
  assert.equal(b.disabled, true, "held while the release is out");
  // A browser does not fire click on a disabled button.
  if (!b.disabled) b.fire("click");
  await h.tick();
  assert.equal(h.pending.length, 1, "only one release sent");
  h.pending[0].resolve({ error: null });
  await p;
  assert.deepEqual(h.msgs.at(-1), { box: "seatMsg", text: "seatRemovedOk:Al", kind: "ok" });
});

test("Remove: a thrown call gives the button back with the network line", async () => {
  const h = harness();
  await h.loadSeats();
  const b = h.dom().removes[0];
  const escaped = await noEscape(async () => {
    const p = b.fire("click"); await h.tick();
    h.pending[0].reject(new TypeError("Failed to fetch"));
    await p;
  });
  assert.deepEqual(escaped, []);
  assert.equal(b.disabled, false);
  assert.deepEqual(h.msgs.at(-1), { box: "seatMsg", text: "errNetwork", kind: "err" });
});

test("canary: the pre-a386 picker leaks a rejection and keeps the unsaved role", async () => {
  const h = harness({ plant: true });
  await h.loadSeats();
  const sel = h.dom().pickers[0];
  sel.value = "MANAGER";
  const p = sel.fire("change"); await h.tick();
  h.pending[0].reject(new TypeError("Failed to fetch"));
  await assert.rejects(p, /Failed to fetch/);
  assert.equal(sel.disabled, true, "the old code leaves it dimmed");
  assert.equal(sel.value, "MANAGER", "the old code keeps showing the unsaved role");
});
