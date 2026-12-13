// Found by opening the office on a made-up company at 360px, 2026-12-12: the
// account button pushed every tab sideways, the Jobs list cut its prices off,
// and the search box stayed English because nothing reads data-t-ph. Pure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../website/dashboard.html', import.meta.url), 'utf8');

test('every data-t-* attribute in the page is one the page reads', () => {
  const used = new Set([...html.matchAll(/<[a-z][^>]*?\s(data-t-[a-z-]+)=/g)].map((m) => m[1]));
  for (const a of used) assert.match(html, new RegExp(`\\[${a}[\\]=]|(get|has)Attribute\\('${a}'\\)`), `${a} is read by nothing`);
});

test('the account button gives way on a phone', () => {
  assert.match(html, /#acctBox\{flex:0 1 auto;min-width:0\}/);
  assert.match(html, /header>div:has\(>#acctBox\)\{min-width:0/);
});

test('on a phone the date has its own line, so the prices keep theirs', () => {
  assert.match(html, /#jobRows td\.jc-date\{grid-column:2 \/ span 4;grid-row:4/);
  assert.match(html, /#jobRows td\.jc-stage\{grid-column:3 \/ span 3/);
});

// "Nothing has been cancelled" stayed on screen after the job WAS cancelled.
test('an error goes once the same thing on the same job works, and not before', () => {
  const src = html.replace(/\r\n/g, '\n');
  const body = src.slice(src.indexOf('function msg(el,text,kind){'));
  const fn = body.slice(0, body.indexOf('\n}\n') + 3);
  const timers = [], box = { children: [], get lastElementChild() { return this.children.at(-1); } };
  const els = { toasts: box };
  const $ = (id) => (els[id] ??= { textContent: '', className: '' });
  const showToast = (text, kind) => {
    const t = { text, dataset: {}, classList: { contains: (c) => c === kind }, remove() { box.children = box.children.filter((x) => x !== t); } };
    box.children.push(t);
  };
  const run = new Function('$', 'showToast', 'plainError', 'setTimeout', `let openJob = { id: 'A' };\n${fn}\nreturn { msg, open: (id) => { openJob = { id }; } };`)(
    $, showToast, (x) => x, (f) => timers.push(f));
  const up = () => box.children.map((t) => t.text);

  run.msg('cancelMsg', 'not cancelled', 'err');
  run.msg('jobMsg', 'saved', 'ok');
  assert.ok(up().includes('not cancelled'), 'another message does not clear it');
  run.open('B'); run.msg('cancelMsg', 'cancelled B', 'ok');
  assert.ok(up().includes('not cancelled'), 'another job does not clear it');
  run.open('A'); run.msg('cancelMsg', 'cancelled A', 'ok');
  assert.ok(!up().includes('not cancelled'), 'the same thing working does');

  run.msg('empMsg', 'no name', 'err'); run.msg('supMsg', '');
  assert.ok(up().includes('no name'), 'clearing another message does not clear it');
  const before = up().length;
  run.msg('empMsg', '');
  assert.ok(!up().includes('no name'), 'a window that saved and closed takes its own warning with it');
  assert.equal(up().length, before - 1, 'and puts no empty pop-up in its place');

  run.msg('cancelMsg', 'refused', 'err');
  timers.forEach((f) => f());
  assert.equal(els.cancelMsg.className, 'msg err', 'a success tidying itself away does not hide a newer error');
});

// One long customer name made its weekday three times as wide as the rest.
test('the seven days of the calendar are one width, whatever is in them', () => {
  assert.match(html, /\.cal\{display:grid;grid-template-columns:repeat\(7,minmax\(0,1fr\)\)/);
  assert.match(html, /\.cal \.ev \.nm\{min-width:0;overflow:hidden;text-overflow:ellipsis\}/);
});

// Discard sat wholly off the left edge of a phone, and Send was cut in half.
test('the email window wraps its buttons on a phone', () => {
  assert.match(html, /#mailOverlay \.sheet-foot\{flex-wrap:wrap\}/);
  assert.match(html, /\.sheet-head \.btn-ghost\{[^}]*flex:none/);
});
