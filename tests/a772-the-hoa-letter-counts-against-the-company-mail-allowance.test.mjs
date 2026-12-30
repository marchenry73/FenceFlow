/**
 * THE HOA LETTER COUNTS AGAINST THE COMPANY'S EMAIL ALLOWANCE.
 *
 * Every letter sent through FenceFlowApp's own mail key is counted in one
 * per-company ledger (note_mail_event, kind send_resend: 60 an hour, 300 a day):
 * mail-send's "fenceflow" sender and quote-approval-email both spend from it.
 * hoa-letter sent through the same key and counted nothing, so the button (or
 * a script holding a manager's token) could send without end, to an address
 * the caller may set on the job itself. Found by reading, 27 Dec 2026.
 *
 * This runs the real handler (a600's way: imports stripped, the outside world
 * stood in for) against a ledger that counts.
 *
 *     node --test tests/a772-the-hoa-letter-counts-against-the-company-mail-allowance.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bareAddressOf } from '../supabase/functions/_shared/mail/mime-build.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const HOA = read('supabase/functions/hoa-letter/index.ts');
const CALLER = read('supabase/functions/_shared/mail/caller.ts');
const LIMITS = read('supabase/functions/_shared/mail/limits.ts');

/** The shared figures, read from limits.ts rather than copied. */
const limit = (name) => Number(new RegExp(`export const ${name} = (\\d+);`).exec(LIMITS)[1]);
const PER_HOUR = limit('RESEND_SENDS_PER_HOUR');
const PER_DAY = limit('RESEND_SENDS_PER_DAY');

function sharedReplies() {
  const from = CALLER.indexOf('export const corsHeaders');
  const start = CALLER.indexOf('export function json(', from);
  const end = CALLER.indexOf('\n}\n', start) + 3;
  const js = stripTypeScriptTypes(CALLER.slice(from, end)).replace(/export /g, '');
  return new Function(`${js}; return { corsHeaders, json };`)();
}

function table(data) {
  const q = { then: (ok, no) => Promise.resolve({ data, error: null }).then(ok, no) };
  for (const k of ['select', 'eq', 'is', 'order', 'update']) q[k] = () => q;
  q.maybeSingle = async () => ({ data, error: null });
  return q;
}

/**
 * A ledger like supabase_mail.sql's: note_mail_event records one event and
 * answers the window's count; mail_event_count answers without recording.
 * `before` = sends this company already made today (all inside the hour unless
 * `hourBefore` says otherwise). `broken` makes one of the two calls fail.
 */
function handlerFor(source, { before = 0, hourBefore = before, broken = null, companyEmail = 'office@example.com' } = {}) {
  const mailed = [];
  const calls = [];
  const ledger = { hour: hourBefore, day: before };
  const tables = {
    jobs: { sync_id: 'j1', email: 'homeowner@example.com', hoa_email: '' },
    fence_runs: [{ sync_id: 'r1' }],
    companies: { name: 'Test Fence', email: companyEmail, is_sandbox: false },
  };
  const client = {
    from: (t) => table(tables[t]),
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      if (broken === fn) return { data: null, error: { message: 'down' } };
      if (fn === 'note_mail_event') { ledger.hour += 1; ledger.day += 1; return { data: ledger.hour, error: null }; }
      if (fn === 'mail_event_count') return { data: ledger.day, error: null };
      return { data: null, error: { message: `no ${fn}` } };
    },
  };
  let handler;
  const deps = {
    ...sharedReplies(),
    mailCaller: async () => ({ uid: 'u1', companyId: 'c1', userClient: client, admin: client }),
    MESSAGES: {},
    toMailError: (e) => ({ code: e.code ?? 'server_error', status: e.status ?? 500 }),
    describeJob: () => ({ address: '1 Test St', totalFeet: 10, sides: [1], gates: { count: 0 } }),
    hoaLetter: () => ({ subject: 's', text: 't', html: 'h' }),
    scopeOfWorkLines: () => [], pdfFromText: () => new Uint8Array(1), toBase64: () => 'AA==',
    isSandbox: () => false, sandboxMessage: () => '', bareAddressOf,
    RESEND_SENDS_PER_HOUR: PER_HOUR, RESEND_SENDS_PER_DAY: PER_DAY,
    Deno: {
      serve: (fn) => { handler = fn; },
      env: { get: (k) => (k === 'MAIL_API_URL' ? undefined : k === 'SUPABASE_URL' ? 'https://project.invalid' : 'x') },
    },
    fetch: async (url, init) => {
      if (String(url).endsWith('/price-job')) {
        return new Response(JSON.stringify({ output: { runs: [{ run_sync_id: 'r1', gross_feet: 10 }] } }));
      }
      mailed.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ id: 'm1' }));
    },
    console: { error() {} },
  };
  const js = stripTypeScriptTypes(source).replace(/^import .*$/gm, '');
  const names = Object.keys(deps).filter((n) => !new RegExp(`const ${n} =`).test(js));
  new Function(...names, js)(...names.map((n) => deps[n]));
  return { handler, mailed, calls };
}

const post = (body = { job_sync_id: 'j1' }) => new Request('https://x.invalid/hoa-letter', {
  method: 'POST', headers: { Authorization: 'Bearer t' }, body: JSON.stringify(body),
});

test('a send is recorded in the company ledger, as the platform sender, by the person who pressed it', async () => {
  const { handler, mailed, calls } = handlerFor(HOA);
  const res = await handler(post());
  assert.equal(res.status, 200);
  assert.equal(mailed.length, 1);
  const noted = calls.filter((c) => c.fn === 'note_mail_event');
  assert.equal(noted.length, 1, 'one send, one event');
  assert.deepEqual(noted[0].args, { p_company: 'c1', p_actor: 'u1', p_kind: 'send_resend', p_window: '1 hour' });
  const counted = calls.find((c) => c.fn === 'mail_event_count');
  assert.deepEqual(counted.args, { p_company: 'c1', p_kind: 'send_resend', p_window: '1 day' });
});

test('over the hour: refused with 429 and the sentence, nothing mailed', async () => {
  const { handler, mailed } = handlerFor(HOA, { before: PER_HOUR });
  const res = await handler(post());
  assert.equal(res.status, 429);
  const body = await res.json();
  assert.equal(body.code, 'rate_limited');
  assert.match(body.error, new RegExp(`at most ${PER_HOUR} emails an hour and ${PER_DAY} a day`));
  assert.match(body.error, /Nothing was sent/);
  assert.equal(res.headers.get('access-control-allow-origin'), '*', 'the office must be able to read the refusal');
  assert.equal(mailed.length, 0);
});

test('over the day (with the hour still free): refused, nothing mailed', async () => {
  const { handler, mailed } = handlerFor(HOA, { before: PER_DAY, hourBefore: 0 });
  const res = await handler(post());
  assert.equal(res.status, 429);
  assert.equal(mailed.length, 0);
});

test('the last send the allowance holds still goes', async () => {
  const { handler, mailed } = handlerFor(HOA, { before: PER_HOUR - 1 });
  assert.equal((await handler(post())).status, 200);
  assert.equal(mailed.length, 1);
});

test('a ledger that does not answer a number refuses the send (it is never read as room)', async () => {
  for (const broken of ['note_mail_event', 'mail_event_count']) {
    const { handler, mailed } = handlerFor(HOA, { broken });
    const res = await handler(post());
    assert.equal(res.status, 500, broken);
    assert.match((await res.json()).error, /Nothing was sent/);
    assert.equal(mailed.length, 0, broken);
  }
});

test('a letter refused before the provider (no job given) costs nothing', async () => {
  const { handler, calls } = handlerFor(HOA);
  assert.equal((await handler(post({}))).status, 400);
  assert.equal(calls.length, 0);
});

test('a company email that is not an address is left off, not handed over for the provider to refuse the letter (29 Dec)', async () => {
  for (const [companyEmail, expected] of [['office@example.com', 'office@example.com'], ['call the office', undefined], [null, undefined]]) {
    const { handler, mailed } = handlerFor(HOA, { companyEmail });
    assert.equal((await handler(post())).status, 200);
    assert.equal(mailed[0].reply_to, expected);
  }
});

test('CANARY: without the allowance the version before the fix sends past the limit', async () => {
  const old = HOA.replace(/\n    const allowance = await sendingAllowed\(caller\);[\s\S]*?\n    }\n    if \(allowance === "error"\) {[\s\S]*?\n    }\n/, '\n');
  assert.notEqual(old, HOA, 'the canary must remove the check');
  const { handler, mailed } = handlerFor(old, { before: PER_DAY + 50 });
  assert.equal((await handler(post())).status, 200);
  assert.equal(mailed.length, 1);
});
