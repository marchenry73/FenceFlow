/* Crew chat: whose phone rings, and what the alert says. Who may READ a
   message is the database's job and is proven by scripts/test-crew-chat-sql.mjs;
   this holds the alert to the same rule. No network, no database. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crewMessageData, crewMessageRecipients, filesLabel, KIND } from '../supabase/functions/_shared/crew-message.ts';

const CO = 'co', JOB = '00000000-0000-4000-8000-000000000501';
const CAL = '00000000-0000-4000-8000-000000000111', DEE = '00000000-0000-4000-8000-000000000112',
      OFF = '00000000-0000-4000-8000-000000000113';
const DATA = {
  profiles: [['olive', 'OWNER'], ['fred', 'FOREMAN'], ['cal', 'CREW'], ['dee', 'CREW'], ['off', 'CREW'], ['new', 'CREW']]
    .map(([id, role]) => ({ id, role, permission_overrides: '', company_id: CO }))
    .concat({ id: 'stranger', role: 'OWNER', permission_overrides: '', company_id: 'other' }),
  employees: [
    { profile_id: 'cal', sync_id: CAL, is_active: true, deleted_at: null, company_id: CO },
    { profile_id: 'dee', sync_id: DEE, is_active: true, deleted_at: null, company_id: CO },
    { profile_id: 'off', sync_id: OFF, is_active: false, deleted_at: null, company_id: CO },
  ],
  job_assignments: [{ employee_sync_id: DEE, job_sync_id: JOB, ended_at: null, company_id: CO }],
};
/** Filters for real, so a query that forgot the company would be caught. */
const fake = (broken = '') => ({
  from(table) {
    let rows = DATA[table];
    const q = {
      select: () => q,
      eq: (c, v) => { rows = rows.filter(r => r[c] === v); return q; },
      is: (c, v) => { rows = rows.filter(r => r[c] === v); return q; },
      not: () => q,
      then: f => f(table === broken ? { data: null, error: { message: 'down' } } : { data: rows, error: null }),
    };
    return q;
  },
});
const msg = (over = {}) => ({ id: 'm', company_id: CO, job_sync_id: JOB, sender_id: 'cal', sender_name: 'Cal', body: 'gate 4417', sent_at: '', ...over });
const job = (over = {}) => ({ sync_id: JOB, customer_name: 'Smith', assigned_employee_sync_id: CAL, cancelled_at: null, deleted_at: null, ...over });
const who = async (...a) => (await crewMessageRecipients(...a)).sort();

test('a job message rings the office and the crew on that job, never the sender', async () => {
  assert.deepEqual(await who(fake(), msg(), job()), ['dee', 'fred', 'olive']);
  assert.deepEqual(await who(fake(), msg({ sender_id: 'olive' }), job()), ['cal', 'dee', 'fred']);
});
test('a cancelled job rings only the office; a deleted or missing one rings nobody', async () => {
  assert.deepEqual(await who(fake(), msg({ sender_id: 'olive' }), job({ cancelled_at: 'x' })), ['fred']);
  assert.deepEqual(await who(fake(), msg(), job({ deleted_at: 'x' })), []);
  assert.deepEqual(await who(fake(), msg(), null), []);
});
test('a team message rings everyone but the sender and anyone switched off', async () => {
  assert.deepEqual(await who(fake(), msg({ job_sync_id: null }), null), ['dee', 'fred', 'new', 'olive']);
});
test('a read that fails tells fewer people, never more', async () => {
  assert.deepEqual(await who(fake('employees'), msg(), job()), ['fred', 'olive']);
  assert.deepEqual(await who(fake('employees'), msg({ job_sync_id: null }), null), ['fred', 'olive']);
  await assert.rejects(who(fake('profiles'), msg(), job()));
  await assert.rejects(who(fake('profiles'), msg({ job_sync_id: null }), null));
});
test('the alert fits, names the chat, and is all strings', () => {
  const d = crewMessageData(msg({ body: '🔨'.repeat(2000) }), { jobName: 'Smith' });
  assert.equal(d.title, 'Cal - Smith');
  assert.equal(d.chat, JOB);
  assert.ok(Buffer.byteLength(JSON.stringify(d)) < 4096);
  assert.ok(d.body.isWellFormed(), 'cut in the middle of an emoji');
  assert.ok(Object.values(d).every(v => typeof v === 'string'));
  assert.equal(crewMessageData(msg({ job_sync_id: null }), {}).chat, 'team');
});
test('a private message rings its members only: not the owner, not somebody switched off', async () => {
  assert.deepEqual(await who(fake(), msg(), null, ['cal', 'dee', 'off']), ['dee']);
  // Even if a job had been given the same id.
  assert.deepEqual(await who(fake(), msg(), job(), ['cal', 'dee']), ['dee']);
  const d = crewMessageData(msg(), { members: ['cal', 'dee'] }, 'dee');
  assert.equal(d.title, 'Cal');
  assert.equal(d.private, '1');
  assert.equal(d.tagged, undefined);
});
test('only the person tagged is told they were tagged', () => {
  const m = msg({ tagged: ['dee'] });
  assert.equal(crewMessageData(m, { jobName: 'Smith' }, 'dee').tagged, '1');
  assert.equal(crewMessageData(m, { jobName: 'Smith' }, 'olive').tagged, undefined);
});
test('the server asks whether it is a private chat before it looks for a job', () => {
  const src = readFileSync('supabase/functions/notify-crew-message/index.ts', 'utf8');
  assert.ok(src.indexOf('from("crew_groups")') > 0 && src.indexOf('from("crew_groups")') < src.indexOf('from("jobs")'));
});
test('phone and server agree on the word that marks a chat alert', () => {
  const kt = readFileSync('app/src/main/java/com/fenceestimator/app/cloud/CrewChat.kt', 'utf8');
  assert.ok(kt.includes(`PUSH_KIND = "${KIND}"`));
});
test('the function has no login check at the gateway, so it must ask its own door first', () => {
  const src = readFileSync('supabase/functions/notify-crew-message/index.ts', 'utf8');
  assert.match(readFileSync('supabase/config.toml', 'utf8'), /\[functions\.notify-crew-message\]\r?\nverify_jwt = false/);
  assert.ok(src.indexOf('crew_message_push_ok') > 0 && src.indexOf('"crew_message_push_ok"') < src.indexOf('req.json()'));
});

test('a message with only files says what they are', () => {
  assert.equal(filesLabel([{ type: 'image/jpeg' }, { type: 'image/png' }]), '📷 2');
  assert.equal(filesLabel([{ type: 'audio/mp4' }]), '🎤');
  assert.equal(filesLabel([{ type: 'application/pdf', name: 'Plan.pdf' }, { type: 'image/png' }]), '📎 Plan.pdf +1');
  assert.equal(filesLabel(null), '');
  const m = { id: '1', company_id: 'c', job_sync_id: null, sender_id: 'a', sender_name: 'Cal', sent_at: '2026-12-14T10:00:00Z' };
  assert.equal(crewMessageData({ ...m, body: '', files: [{ type: 'image/jpeg' }] }, {}).body, '📷');
  assert.equal(crewMessageData({ ...m, body: 'look', files: [{ type: 'image/jpeg' }] }, {}).body, 'look');
});
test('a deleted message rings nobody, and a muted chat rings only for who is named', () => {
  const fn = readFileSync(new URL('../supabase/functions/notify-crew-message/index.ts', import.meta.url), 'utf8');
  assert.match(fn, /if \(m\.deleted_at\) return/);
  assert.match(fn, /!muted\.has\(id\) \|\| \(m\.tagged \?\? \[\]\)\.includes\(id\)/);
});
