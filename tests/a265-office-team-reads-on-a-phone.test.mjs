// a265 -- THE OFFICE'S TEAM TAB READS ON A PHONE.
//
//   node --test tests/a265-office-team-reads-on-a-phone.test.mjs
//
// WHY THIS EXISTS. website/dashboard.html's Team tab (#tab-crew) holds four
// wide tables: the crew list (6 columns), "Hours logged" (6), App logins
// (3-4) and Product keys (5). Inside `.scroll{overflow-x:auto}` at 390px
// each scrolled sideways: the crew list showed a name and hid the rate and
// the Resend invite button, Hours logged hid every figure but the first.
// Below 640px (screen only) each row of a `table.crew-cards` is now a card
// on a CSS grid, the header row is hidden, and the values that need their
// column word get it from data-label.
//
// WHAT IT CHECKS.
//   1. The phone block un-tables exactly the four card tables and lays out
//      every row as a grid whose first column can shrink.
//   2. Every <td> each renderer writes has a class with a grid place, so a
//      new column can't slip in unplaced.
//   3. No Team card rule leaks outside the phone block (print and desktop
//      keep the tables), and the two small tables stay tables.
//   4. The labels a phone needs are written: Hours logged's figures, the
//      Company email checkbox, a product key's expiry. A blank phone/email/
//      role is marked so the phone leaves it out instead of showing a dash.
//   5. Run in a vm sandbox, renderDeviceKeyRows writes the classed cells.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");

function headCss(src) {
  const head = src.slice(0, src.indexOf("</head>"));
  const m = head.match(/<style>([\s\S]*?)<\/style>/);
  return m ? m[1] : "";
}

// Every style rule, with the at-rule preludes it sits inside joined by " & ".
function rules(css) {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, (c) => " ".repeat(c.length));
  const out = [];
  const stack = [];
  let pre = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === ";") pre = i + 1;
    else if (ch === "{") {
      stack.push({ prelude: src.slice(pre, i).trim().replace(/\s+/g, " "), start: i + 1 });
      pre = i + 1;
    } else if (ch === "}") {
      const f = stack.pop();
      if (f && !f.prelude.startsWith("@")) {
        const media = stack.map((s) => s.prelude).filter((p) => p.startsWith("@")).join(" & ");
        for (const sel of f.prelude.split(",").map((s) => s.trim())) {
          out.push({ media, selector: sel, body: src.slice(f.start, i).replace(/\s+/g, "") });
        }
      }
      pre = i + 1;
    }
  }
  return out;
}

const all = rules(headCss(html));
const PHONE = "@media screen and (max-width:640px)";
const phone = all.filter((r) => r.media === PHONE);
const bodyOf = (sel) => {
  const rs = phone.filter((x) => x.selector === sel);
  assert.ok(rs.length, `phone block has no rule for ${sel}`);
  return rs.map((r) => r.body).join(";");
};

// The source of one function, from its header to the first line that is
// just "}" (every function in dashboard.html closes that way).
function fnSrc(header) {
  const i = html.indexOf(header);
  assert.ok(i > 0, `${header} not found`);
  return html.slice(i, html.indexOf("\n}\n", i) + 2);
}

// The row template each renderer writes, from its innerHTML assignment to
// the end of the map.
function template(src, start) {
  const i = src.indexOf(start);
  assert.ok(i >= 0, `${start} not found`);
  const rest = src.slice(i);
  return rest.slice(0, rest.indexOf("}).join('')"));
}

const TEMPLATES = {
  empRows: { tpl: template(fnSrc("function renderEmployees("), "$('empRows').innerHTML"), cells: 6 },
  crewProdRows: { tpl: template(fnSrc("function renderCrewProductivity("), "$('crewProdRows').innerHTML"), cells: 6 },
  seatRows: { tpl: template(fnSrc("async function loadSeats("), "$('seatRows').innerHTML"), cells: 3 },
  dkRows: { tpl: template(fnSrc("function renderDeviceKeyRows("), "$('dkRows').innerHTML"), cells: 5 },
};
const mailCellSrc = fnSrc("async function seatMailCells(");

test("exactly the four wide Team tables are marked as phone cards", () => {
  const tab = html.slice(html.indexOf('<div id="tab-crew"'), html.indexOf('<div id="tab-time"'));
  const tables = [...tab.matchAll(/<table\b([^>]*)>[\s\S]*?<tbody id="(\w+)">/g)]
    .map((m) => ({ id: m[2], cards: /class="crew-cards"/.test(m[1]) }));
  const carded = tables.filter((t) => t.cards).map((t) => t.id).sort();
  assert.deepEqual(carded, Object.keys(TEMPLATES).sort());
  // Two and three short columns fit at 390px; they stay tables.
  for (const id of ["crewFreeRows", "crewStatusRows"]) {
    assert.ok(tables.some((t) => t.id === id && !t.cards), `#${id} should stay a table`);
  }
});

test("the phone block un-tables the cards and grids every row", () => {
  assert.match(bodyOf("#tab-crew table.crew-cards"), /display:block/);
  assert.match(bodyOf("#tab-crew table.crew-cards tbody"), /display:block/);
  assert.match(bodyOf("#tab-crew table.crew-cards thead"), /display:none/);
  for (const id of Object.keys(TEMPLATES)) {
    const tr = bodyOf(`#${id} tr`);
    assert.match(tr, /display:grid/);
    assert.match(tr, /grid-template-columns:(minmax\(0,1fr\)|repeat\(2,minmax\(0,1fr\)\))/,
      `#${id}: the first column must be able to shrink, or a long name pushes the rest off`);
    assert.match(bodyOf(`#${id} td`), /display:block/);
  }
});

test("every cell each renderer writes has a class with a grid place", () => {
  for (const [id, { tpl, cells }] of Object.entries(TEMPLATES)) {
    const tds = [...tpl.matchAll(/<td\b([^>]*)>/g)].map((m) => m[1]);
    assert.equal(tds.length, cells, `#${id}: a new column needs a place in the phone card`);
    for (const attrs of tds) {
      const cls = attrs.match(/class="(?:num )?([\w-]+)/);
      assert.ok(cls, `#${id}: a <td> has no class: <td${attrs}>`);
      assert.match(bodyOf(`#${id} td.${cls[1]}`), /grid-column:/, `#${id} td.${cls[1]} has no grid place`);
    }
  }
  // The optional Company email cell comes from seatMailCells, not the row.
  assert.match(mailCellSrc, /<td class="seat-mail" data-label="\$\{esc\(tr\('setMailAccessCol'\)\)\}">/);
  assert.match(bodyOf("#seatRows td.seat-mail"), /grid-column:/);
});

test("a phone card names what it shows and leaves blanks out", () => {
  const prod = TEMPLATES.crewProdRows.tpl;
  for (const k of ["crewColHoursAllTime", "crewColJobs", "crewColAvgHours", "crewColVsEstimate", "crewColByFoot"]) {
    assert.ok(prod.includes(`lab('${k}')`), `Hours logged: ${k} is not written as a data-label`);
  }
  assert.match(bodyOf("#crewProdRows td[data-label]::before"), /content:attr\(data-label\)/);
  // "By the foot" is a dash for everyone not paid by the foot: hidden then.
  assert.match(prod, /cp-foot\$\{r\.e\.pay_type === 'PER_FOOT' \? '' : ' cp-none'\}/);
  assert.match(bodyOf("#crewProdRows td.cp-none"), /display:none/);

  const emp = TEMPLATES.empRows.tpl;
  for (const f of ["role", "phone", "email"]) {
    assert.ok(emp.includes(`class="ce-${f}\${e.${f}?'':' ce-none'}"`), `crew list: a blank ${f} is not marked`);
  }
  assert.match(bodyOf("#empRows td.ce-none"), /display:none/);

  assert.match(TEMPLATES.dkRows.tpl, /class="dk-exp" data-label="\$\{esc\(tr\('dkColExpires'\)\)\}"/);
  assert.match(bodyOf("#dkRows td.dk-exp::before"), /content:attr\(data-label\)/);
  assert.match(bodyOf("#seatRows td.seat-mail::before"), /content:attr\(data-label\)/);
});

test("no Team card rule leaks outside the phone block", () => {
  const leaks = all.filter((r) => r.media !== PHONE
    && /\.crew-cards|#empRows|#crewProdRows|#seatRows|#dkRows/.test(r.selector));
  assert.deepEqual(leaks.map((r) => `${r.media || "(top level)"} ${r.selector}`), []);
});

test("renderDeviceKeyRows writes the classed cells", () => {
  const els = {};
  const ctx = {
    $: (id) => (els[id] ||= { innerHTML: "", style: {} }),
    tr: (k, a) => ({ dkColExpires: "Expires", dkUnlabeled: "Unlabelled", dkRevokeBtn: "Cancel",
      dkUsedByPrefix: "by {0}" }[k] ?? k).replace("{0}", a),
    esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`),
    day: (s) => (s ? "Jan 9" : "—"),
    document: { querySelectorAll: () => [] },
  };
  vm.createContext(ctx);
  vm.runInContext(`${fnSrc("const DK_STATE_CLASS")}\n${fnSrc("function renderDeviceKeyRows(")}\nthis.run = renderDeviceKeyRows;`, ctx);
  ctx.run([
    { label: "Truck 2", code: "ABCD-1234", state: "ready", expires_at: "2030-01-09" },
    { label: "", code: "WXYZ-9999", state: "used", used_at: "x", used_by_email: "a@b.c", expires_at: "2030-01-09" },
  ]);
  const rows = els.dkRows.innerHTML.split("</tr>").filter((r) => r.includes("<td"));
  assert.equal(rows.length, 2);
  assert.match(rows[0], /<td class="dk-label">Truck 2<\/td>/);
  assert.match(rows[0], /<td class="dk-exp" data-label="Expires">Jan 9<\/td>/);
  assert.match(rows[0], /data-dk-revoke="ABCD-1234"/);
  assert.match(rows[1], /<td class="dk-label">Unlabelled<\/td>/);
  assert.doesNotMatch(rows[1], /data-dk-revoke/, "a spent key offers no Cancel");
});
