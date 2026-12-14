/* Letting somebody go (website/js/lib/letting-go.mjs) against a fake page and a
   fake server. What the server itself allows is scripts/test-letting-go-sql.mjs. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLettingGo, endedNoticeHtml, extraPlacesOf, openJobsOf, whoseLogin, LEAVE_REASONS, LEAVE_STEPS } from '../website/js/lib/letting-go.mjs';

const CAL = { id: 1, sync_id: 'e-cal', name: 'Cal', profile_id: 'p-cal', is_active: true };
const DEE = { id: 2, sync_id: 'e-dee', name: 'Dee', profile_id: null, is_active: true };
const JOBS = [
  { sync_id: 'j1', assigned_employee_sync_id: 'e-cal', status: 'SCHEDULED' },
  { sync_id: 'j2', assigned_employee_sync_id: 'e-cal', status: 'COMPLETED' },
  { sync_id: 'j3', assigned_employee_sync_id: 'e-dee', status: 'SCHEDULED' },
];

function office({ assignments = [], owner = true, saved = null, refuse = {}, logins } = {}) {
  const els = {}, calls = [];
  const $ = id => els[id] ??= { style: {}, value: '', textContent: '', innerHTML: '', checked: false, disabled: false,
    classList: { on: new Set(), add(c) { this.on.add(c); }, remove(c) { this.on.delete(c); }, toggle(c, v) { v ? this.add(c) : this.remove(c); } } };
  const live = logins ?? [{ id: 'p-me', full_name: 'Olive', role: 'OWNER', is_me: true }, { id: 'p-cal', full_name: 'Cal C', role: 'CREW' }, { id: 'p-x', full_name: 'Xan', role: 'CREW' }];
  const answer = (key, data) => refuse[key] ? { data: null, error: { message: refuse[key] } } : { data, error: null };
  const db = {
    rpc: async (n, p) => { calls.push([n, p]); return answer(n, n === 'company_members' ? live : null); },
    from: table => {
      const q = { where: [] };
      const run = () => { if (q.what) calls.push([table, q.what, q.where]); return answer(table + (q.what ? '' : ':read'), q.what ? [{ id: 1 }] : saved); };
      for (const f of ['eq', 'neq', 'is']) q[f] = (...a) => { q.where.push([f, ...a]); return q; };
      q.select = () => q; q.update = w => { q.what = w; return q; }; q.upsert = w => { q.what = w; return q; };
      q.maybeSingle = async () => run(); q.then = (a, b) => Promise.resolve(run()).then(a, b);
      return q;
    },
  };
  let reloads = 0;
  const go = createLettingGo({ db, $, tr: (k, ...a) => [k, ...a].join('|'), esc: s => String(s), ask: async () => true,
    notSavedWhy: r => r.error ? r.error.message : (r.data || []).length ? null : 'nothing changed', words: e => e.message,
    isOwner: () => owner, company: () => 'co', employees: () => [CAL, DEE], jobs: () => JOBS, assignments: () => assignments, clockedIn: () => false,
    today: () => '2026-12-13', reload: async () => { reloads++; } });
  return { $, db, go, calls, writes: () => calls.filter(c => c[0] !== 'company_members'), reloads: () => reloads };
}

test('the login ends first, then the crew record, the jobs and the record', async () => {
  const o = office(); await o.go.open(CAL);
  assert.equal(o.$('leaveLogin').textContent, 'lgLoginEnds|Cal C');
  o.$('leaveJobsTo').value = 'e-dee'; o.$('leaveReason').value = 'quit'; o.$('leaveStep_hours').checked = true;
  await o.go.save();
  const w = o.writes();
  assert.deepEqual(w.map(c => c[0]), ['release_seat', 'employees', 'jobs', 'employee_departures']);
  assert.deepEqual(w[0][1], { member_id: 'p-cal' });
  assert.equal(w[1][1].is_active, false);
  assert.deepEqual([w[2][1], w[2][2]], [{ assigned_employee_sync_id: 'e-dee' },
    [['eq', 'company_id', 'co'], ['eq', 'assigned_employee_sync_id', 'e-cal'], ['neq', 'status', 'COMPLETED'], ['is', 'deleted_at', null]]]);
  const { updated_at, ...record } = w[3][1];
  assert.deepEqual(record, { company_id: 'co', employee_sync_id: 'e-cal', profile_id: 'p-cal', last_day: '2026-12-13', reason: 'quit', note: '', done: ['hours'] });
  assert.equal(o.reloads(), 1);
  assert.ok(!o.$('leaveOverlay').classList.on.has('on'));
});

test('a login that would not end changes nothing else, and says so', async () => {
  const o = office({ refuse: { release_seat: 'Only the owner' } }); await o.go.open(CAL); await o.go.save();
  assert.deepEqual(o.writes().map(c => c[0]), ['release_seat']);
  assert.equal(o.$('leaveMsg').textContent, 'lgFailedLogin|Only the owner');
  assert.equal(o.reloads(), 0);
});

test('trying again after a half-finished one does not end the login twice', async () => {
  const refuse = { employees: 'offline' }, o = office({ refuse }); await o.go.open(CAL); await o.go.save();
  assert.equal(o.$('leaveMsg').textContent, 'lgFailedCrew|offline');
  delete refuse.employees; await o.go.save();
  assert.deepEqual(o.writes().map(c => c[0]), ['release_seat', 'employees', 'employees', 'jobs', 'employee_departures']);
  assert.equal(o.writes().at(-1)[1].profile_id, 'p-cal');
});

test('when their login cannot be read, nobody is let go by guess', async () => {
  for (const refuse of [{ company_members: 'x' }, { 'employee_departures:read': 'x' }]) {
    const o = office({ refuse }); await o.go.open(CAL); await o.go.save();
    assert.deepEqual([o.$('leaveLogin').textContent, o.$('leaveSave').disabled, o.writes()], ['lgLoginUnreadable', true, []]);
  }
});

test('a manager is told the owner must end it, and it is not tried', async () => {
  const o = office({ owner: false }); await o.go.open(CAL);
  assert.equal(o.$('leaveLogin').textContent, 'lgLoginOwnerOnly');
  await o.go.save();
  assert.ok(!o.writes().some(c => c[0] === 'release_seat'));
  assert.equal(o.writes().at(-1)[1].profile_id, null);
});

test('an unlinked login is asked about, never guessed', async () => {
  const o = office(); await o.go.open(DEE);
  assert.equal(o.$('leaveLogin').textContent, 'lgLoginWhich');
  assert.ok(!/p-cal|p-me/.test(o.$('leaveLoginPick').innerHTML) && /p-x/.test(o.$('leaveLoginPick').innerHTML));
  o.$('leaveLoginPick').value = 'p-x'; o.$('leaveLoginPick').onchange();
  await o.go.save();
  assert.deepEqual(o.writes()[0], ['release_seat', { member_id: 'p-x' }]);
});

test('a login already removed on the Billing page is ended, and nobody else’s is offered', async () => {
  const o = office({ logins: [{ id: 'p-me', role: 'OWNER', is_me: true }, { id: 'p-x', full_name: 'Xan', role: 'CREW' }] });
  await o.go.open(CAL);
  assert.deepEqual([o.$('leaveLogin').textContent, o.$('leaveLoginPick').style.display], ['lgLoginEnded', 'none']);
  await o.go.save();
  assert.ok(!o.writes().some(c => c[0] === 'release_seat'));
  assert.equal(o.writes().at(-1)[1].profile_id, 'p-cal');
  const own = office(); await own.go.open({ ...CAL, profile_id: 'p-me' });
  assert.equal(own.$('leaveLogin').textContent, 'lgLoginNotHere');
});

test('nobody is offered their own login or an owner’s', () => {
  const logins = [{ id: 'a', role: 'OWNER' }, { id: 'b', role: 'MANAGER', is_me: true }];
  assert.deepEqual(whoseLogin({ profile_id: 'a' }, [], logins), { theirs: null, unlinked: [] });
  assert.deepEqual(openJobsOf(CAL, JOBS).map(j => j.sync_id), ['j1']);
});

test('the checklist opens again as it was left, and putting them back opens the login', async () => {
  const gone = { ...CAL, is_active: false };
  const o = office({ saved: { profile_id: 'p-cal', last_day: '2026-12-01', reason: 'let_go', note: 'n', done: ['hours'] }, logins: [] });
  await o.go.open(gone);
  assert.deepEqual([o.$('leaveLogin').textContent, o.$('leaveDay').value, o.$('leaveStep_hours').checked, o.$('leaveStep_codes').checked],
    ['lgLoginEnded', '2026-12-01', true, false]);
  await o.go.putBack();
  assert.deepEqual(o.writes().map(c => c[0]), ['allow_rejoin', 'employees']);
  assert.equal(o.writes()[1][1].is_active, true);
});

test('the notice names the company and how to reach it, and cannot carry markup', () => {
  const html = endedNoticeHtml({ company_name: '<b>Acme', phone: '(555) 010-2000', email: 'a@acme.test', removed_at: '2026-12-13T12:00:00Z' },
    { tr: (k, ...a) => [k, ...a].join('|'), esc: s => String(s).replace(/</g, '&lt;'), dateLocale: () => 'en-US' });
  assert.ok(html.includes('&lt;b>Acme') && !html.includes('<b>Acme'));
  assert.ok(html.includes('href="tel:5550102000"') && html.includes('href="mailto:a@acme.test"') && html.includes('December 13, 2026'));
});

test('every reason and step has words in three languages, and the phone and server know the same ones', async () => {
  for (const lang of ['en', 'es', 'fr']) {
    const text = readFileSync(`website/js/i18n/${lang}.mjs`, 'utf8');
    for (const r of LEAVE_REASONS) assert.ok(text.includes(`lgReason_${r}:`), lang + r);
    for (const s of LEAVE_STEPS) assert.ok(text.includes(`lgStep_${s}:`), lang + s);
  }
  const kt = readFileSync('app/src/main/java/com/fenceestimator/app/cloud/Departures.kt', 'utf8');
  const list = name => [...kt.match(new RegExp(`val ${name} = listOf\\(([^)]*)\\)`))[1].matchAll(/"(\w+)"/g)].map(m => m[1]);
  assert.deepEqual([list('LEAVE_REASONS'), list('LEAVE_STEPS')], [LEAVE_REASONS, LEAVE_STEPS]);
});

test('a removed person is told, before they are asked to name a business', () => {
  const page = readFileSync('website/dashboard.html', 'utf8');
  const at = page.indexOf("db.rpc('my_removal_notice')");
  assert.ok(at > 0 && at < page.indexOf("setAuthMode('company');", at) && at < page.indexOf("db.rpc('create_company_with_owner'", at));
});

test('the sheet stays put while it saves, so the next person is never mixed with this one', async () => {
  const PAM = { id: 3, sync_id: 'e-pam', name: 'Pam', profile_id: 'p-x', is_active: true };
  const o = office();
  let release; const held = new Promise(r => { release = r; });
  await o.go.open(CAL);
  const before = o.calls.length;
  const rpc = o.db.rpc;
  o.db.rpc = async (n, p) => { if (n === 'release_seat') await held; return rpc(n, p); };
  const saving = o.go.save();
  assert.equal(o.$('closeLeave').disabled, true, 'Close and Escape wait');
  o.go.close(); await o.go.open(PAM);
  assert.equal(o.$('leaveTitle').textContent, 'lgTitle|Cal', 'still the person being saved');
  release(); await saving;
  assert.equal(o.calls.slice(before).find(c => c[0] === 'employee_departures')[1].profile_id, 'p-cal', "Cal's record carries Cal's login");
  assert.equal(o.$('closeLeave').disabled, false);
  await o.go.open(PAM); await o.go.save();
  const pam = o.calls.filter(c => c[0] === 'employees').at(-1);
  assert.deepEqual([pam[1].is_active, pam[2]], [false, [['eq', 'id', 3]]], 'and Pam does leave the crew');
});

const place = (id, job_sync_id, o = {}) => ({ id, job_sync_id, employee_sync_id: 'e-cal', kind: 'CREW', ended_at: null, ...o });

test('they come off the unfinished jobs where they are extra crew, and nothing else is touched', async () => {
  const all = [place('a1', 'j3'), place('a2', 'j2'), place('a3', 'j3', { kind: 'ACCESS' }), place('a4', 'j3', { ended_at: 'x' }),
    place('a5', 'j3', { employee_sync_id: 'e-dee' }), place('a6', 'gone')];
  assert.deepEqual(extraPlacesOf(CAL, all, JOBS).map(a => a.id), ['a1']);
  const o = office({ assignments: all }); await o.go.open(CAL);
  assert.equal(o.$('leaveExtra').textContent, 'lgExtra|1', 'said before it is done');
  await o.go.save();
  assert.deepEqual(o.writes().map(c => c[0]), ['release_seat', 'employees', 'jobs', 'end_job_assignment', 'employee_departures']);
  assert.deepEqual(o.writes()[3][1], { p_assignment_id: 'a1' });
});

test('no extra places: nothing said, nothing asked', async () => {
  const o = office(); await o.go.open(CAL);
  assert.equal(o.$('leaveExtra').textContent, '');
  await o.go.save();
  assert.ok(!o.writes().some(c => c[0] === 'end_job_assignment'));
});

test('a place that would not end is said, and the next try finishes', async () => {
  const refuse = { end_job_assignment: 'offline' }, o = office({ assignments: [place('a1', 'j3')], refuse });
  await o.go.open(CAL); await o.go.save();
  assert.equal(o.$('leaveMsg').textContent, 'lgFailedExtra|offline');
  assert.equal(o.reloads(), 0);
  delete refuse.end_job_assignment; await o.go.save();
  assert.equal(o.writes().at(-1)[0], 'employee_departures');
  assert.equal(o.reloads(), 1);
});
