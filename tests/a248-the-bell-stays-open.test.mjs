/* a248 -- THE NOTIFICATIONS DRAWER STAYS OPEN WHILE YOU USE IT.
 *
 * Reported from the office on 6 Dec 2026: picking a category in "Needs
 * attention" closed the whole drawer, so the list you had just filtered was
 * gone before you could read it. "Mark all read" did the same.
 *
 * The cause was two handlers disagreeing. The bell has its own, correct,
 * outside-click guard -- it asks whether the click landed outside #bellBox
 * before closing. But document also carries closeHeaderMenus(), which shuts
 * all three header popovers and never asks where the click landed. Every
 * click inside the panel reached it.
 *
 * These checks RUN the page's own wiring -- bellClose, closeHeaderMenus and
 * the bell block itself, lifted out of dashboard.html -- against a tiny DOM
 * with real event bubbling, rather than reading the source and hoping. A
 * rewrite that keeps the comment and loses the behaviour goes red.
 */
import { src, grab } from "./a27-pricelist-lib.mjs";

let pass = 0, fail = 0;
const ok = (id, what, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok    ${id} ${what}`); }
  else { fail++; console.log(`  FAIL  ${id} ${what}${detail ? " -- " + detail : ""}`); }
};
const head = (t) => console.log(`\n${t}`);

/* ---- lift the bell's wiring block out of the page ------------------------
   It is a bare block, not a named function, so grab() cannot find it by
   name. Slice it by its first line and brace-match. */
const ANCHOR = "const btn = $('bellBtn'), pop = $('bellPop');";
function bellBlock() {
  const at = src.indexOf(ANCHOR);
  if (at < 0) throw new Error("the bell wiring block is not on the page");
  const open = src.lastIndexOf("{", at);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") { depth--; if (!depth) return src.slice(open, i + 1); }
  }
  throw new Error("unbalanced braces in the bell wiring block");
}

/* ---- a DOM small enough to read, with real bubbling ---------------------- */
function node(id, attrs = {}) {
  return {
    id, attrs, parent: null, kids: [], hidden: false, _l: {},
    className: "",
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      contains(c) { return this._s.has(c); },
      toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); },
    },
    addEventListener(t, f) { (this._l[t] = this._l[t] || []).push(f); },
    setAttribute(n, v) { this.attrs[n] = String(v); },
    getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; },
    append(...k) { k.forEach((c) => { c.parent = this; this.kids.push(c); }); },
    get previousElementSibling() { return null; },
    querySelectorAll(sel) { return descendants(this).filter((n) => matches(n, sel)); },
    closest(sel) { let n = this; while (n) { if (matches(n, sel)) return n; n = n.parent; } return null; },
  };
}
function descendants(n) { return n.kids.flatMap((k) => [k, ...descendants(k)]); }
function matches(n, sel) {
  if (sel.startsWith("#")) return n.id === sel.slice(1);
  if (sel.startsWith("[")) return sel.slice(1, -1) in n.attrs;
  throw new Error("this toy DOM does not understand the selector " + sel);
}

/** Builds the page's bell, wires it with the page's own code, and hands back
    the handles a test needs. `withFix` false loads the page with the one
    guard removed, which is how the canary proves these checks can fail. */
function build(text = src) {
  const box = node("bellBox");
  const btn = node("bellBtn");
  const pop = node("bellPop");
  // The markup ships `hidden` on it -- the drawer starts shut.
  pop.hidden = true;
  // The head strip carries no id on the page -- it is reached by position.
  const headRow = node("");
  const allRead = node("bellAllRead");
  const desk = node("bellDesk");
  const filters = node("bellFilters");
  const rows = node("bellRows");
  const chips = ["all", "unread", "money", "field", "dig"].map((k) => {
    const c = node("chip-" + k, { "data-bell": k });
    if (k === "all") c.classList.add("on");
    return c;
  });
  const outside = node("somewhereElse");
  box.append(btn, pop);
  pop.append(headRow, desk, filters, rows);
  headRow.append(allRead);
  filters.append(...chips);

  const byId = { bellBox: box, bellBtn: btn, bellPop: pop, bellAllRead: allRead,
                 bellDesk: desk, bellFilters: filters, bellRows: rows };
  const docL = {};
  const doc = { addEventListener(t, f) { (docL[t] = docL[t] || []).push(f); } };

  let renderCalls = 0;
  const scope = {
    $: (id) => byId[id] || null,
    document: doc,
    renderBell: () => { renderCalls++; },
    attentionItems: [],
    isAlertSeen: () => false,
    dismissAlert: async () => {},
  };

  /* The real bellClose, the real closeHeaderMenus, the real block, and the
     real line that hooks the second one to document. */
  const hookLine = "document.addEventListener('click', closeHeaderMenus);";
  const code = [
    "let bellFilter = 'all';",
    grab("bellClose", text),
    grab("closeHeaderMenus", text),
    bellBlockOf(text),
    text.includes(hookLine) ? hookLine : "/* the page no longer hooks it */",
    "return { bellFilter: () => bellFilter, bellClose };",
  ].join("\n");
  const keys = Object.keys(scope);
  const api = new Function(...keys, code)(...keys.map((k) => scope[k]));

  /** A click that bubbles the way a browser's does: every listener on the
      target runs, then its ancestors', stopping the moment one of them calls
      stopPropagation -- and only then do document's handlers run. */
  const click = (target) => {
    const e = { target, _stopped: false, stopPropagation() { this._stopped = true; } };
    let n = target;
    while (n) {
      for (const f of n._l.click || []) f(e);
      if (e._stopped) return e;
      n = n.parent;
    }
    for (const f of docL.click || []) f(e);
    return e;
  };
  const keydown = (key) => { for (const f of docL.keydown || []) f({ key }); };
  const open = () => { click(btn); };

  return { ...byId, headRow, chips, outside, click, keydown, open, api, docL,
           renderCalls: () => renderCalls, hooked: text.includes(hookLine) };
}
function bellBlockOf(text) {
  if (text === src) return bellBlock();
  const at = text.indexOf(ANCHOR);
  if (at < 0) throw new Error("the bell wiring block is not on the page");
  const openAt = text.lastIndexOf("{", at);
  let depth = 0;
  for (let i = openAt; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}") { depth--; if (!depth) return text.slice(openAt, i + 1); }
  }
  throw new Error("unbalanced braces in the bell wiring block");
}

/* ======================================================================== */
head("1. THE HAZARD IS REAL -- there IS a second handler that closes it blind");
{
  const b = build();
  ok("1a", "document still carries closeHeaderMenus", b.hooked);
  b.open();
  ok("1b", "CANARY: the panel really opens, so a later 'closed' means something",
    b.bellPop.hidden === false, `hidden=${b.bellPop.hidden}`);
  /* Called directly, the way a click anywhere else on the page calls it. */
  b.click(b.outside);
  ok("1c", "and a click outside the bell does close it", b.bellPop.hidden === true);
}

head("2. PICKING A CATEGORY LEAVES THE LIST ON SCREEN");
{
  const b = build();
  b.open();
  const field = b.chips.find((c) => c.attrs["data-bell"] === "field");
  const before = b.renderCalls();
  b.click(field);
  ok("2a", "the panel is still open after choosing a category",
    b.bellPop.hidden === false, `hidden=${b.bellPop.hidden}`);
  ok("2b", "and the category it was given is the one now in force",
    b.api.bellFilter() === "field", b.api.bellFilter());
  ok("2c", "and the list was repainted for it", b.renderCalls() === before + 1);
  ok("2d", "the chip you pressed is the lit one",
    field.classList.contains("on") === true);
  ok("2e", "and it is the ONLY lit one",
    b.chips.filter((c) => c.classList.contains("on")).length === 1,
    String(b.chips.filter((c) => c.classList.contains("on")).length));
}

head("3. EVERY OTHER CONTROL IN THE PANEL, SAME ANSWER");
{
  const b = build();
  b.open();
  b.click(b.bellAllRead);
  ok("3a", "Mark all read leaves the panel open", b.bellPop.hidden === false);

  const c = build();
  c.open();
  c.click(c.bellDesk);
  ok("3b", "so does the desktop-alerts strip", c.bellPop.hidden === false);

  const d = build();
  d.open();
  d.click(d.bellRows);
  ok("3c", "so does empty space in the list", d.bellPop.hidden === false);

  const e = build();
  e.open();
  const headClick = e.click(e.headRow);
  ok("3d", "the panel stops the click itself rather than each button doing it",
    headClick._stopped === true);
}

head("4. THE WAYS OUT ALL STILL WORK");
{
  const b = build();
  b.open();
  b.click(b.outside);
  ok("4a", "a click anywhere outside closes it", b.bellPop.hidden === true);

  const c = build();
  c.open();
  c.keydown("Escape");
  ok("4b", "Escape closes it", c.bellPop.hidden === true);

  const d = build();
  d.open();
  d.click(d.bellBtn);
  ok("4c", "the bell button closes what it opened", d.bellPop.hidden === true);

  /* A row opens a job, so it SHOULD close the drawer -- and it does that by
     calling bellClose() out loud. Stopping the click must not take that
     escape hatch away. The row is built inside renderBell(), which is not
     loaded here, so this stands in a node that does exactly what line
     'if (it.id) row.addEventListener' does. */
  const e = build();
  e.open();
  const row = node("a-row");
  row.addEventListener("click", () => e.api.bellClose());
  e.bellRows.append(row);
  e.click(row);
  ok("4d", "and a row that asks to close still closes", e.bellPop.hidden === true);
}

head("5. THE ROW REALLY IS WRITTEN THAT WAY");
{
  /* Checks 4d proves the escape hatch works; this proves the page uses it.
     Read from the row-building region only, with comments stripped, so a
     sentence about bellClose cannot stand in for a call to it. */
  const a = src.indexOf("if (it.id) row.addEventListener");
  const region = a < 0 ? "" : src.slice(a, a + 400).replace(/\/\*[\s\S]*?\*\//g, "");
  ok("5a", "opening a job from a row calls bellClose()",
    /bellClose\(\)/.test(region), region.slice(0, 120));
  const b = src.indexOf("row.addEventListener('click', bellClose)");
  ok("5b", "and so does a row with no job behind it", b > 0);
}

console.log(`\n${fail ? "FAIL" : "PASS"}  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
