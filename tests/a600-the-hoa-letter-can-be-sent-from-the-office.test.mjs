/**
 * "EMAIL HOA DETAILS TO THE CUSTOMER" NEVER WORKED FROM THE OFFICE.
 *
 * Reported 12 Dec 2026: "Could not send that. Nothing was emailed." The browser
 * asks permission with an OPTIONS request before it sends a signed-in POST, and
 * hoa-letter answered 405 with no CORS headers, so the POST never left the page.
 * The same fault as a166's admin functions, on a function a166 does not list.
 *
 * So this runs the real handler, and then checks EVERY function a page calls.
 *
 *     node --test tests/a600-the-hoa-letter-can-be-sent-from-the-office.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bareAddressOf } from '../supabase/functions/_shared/mail/mime-build.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const HOA = read('supabase/functions/hoa-letter/index.ts');
const CALLER = read('supabase/functions/_shared/mail/caller.ts');

/** caller.ts's own corsHeaders and json(), not a copy of them. */
function sharedReplies() {
  const from = CALLER.indexOf('export const corsHeaders');
  const start = CALLER.indexOf('export function json(', from);
  const end = CALLER.indexOf('\n}\n', start) + 3;
  assert.ok(from > 0 && start > from && end > start, 'caller.ts lost corsHeaders or json()');
  const js = stripTypeScriptTypes(CALLER.slice(from, end)).replace(/export /g, '');
  return new Function(`${js}; return { corsHeaders, json };`)();
}

const JOB = { sync_id: 'j1', email: 'homeowner@example.com', hoa_email: '' };
const RUNS = [{ sync_id: 'r1' }];
const COMPANY = { name: 'Test Fence', email: 'office@example.com', is_sandbox: false };

/** A supabase-js query that answers with whatever the table holds. */
function table(data) {
  const q = { then: (ok, no) => Promise.resolve({ data, error: null }).then(ok, no) };
  for (const k of ['select', 'eq', 'is', 'order', 'update']) q[k] = () => q;
  q.maybeSingle = async () => ({ data, error: null });
  return q;
}

/** The real file, with its imports and the outside world replaced. */
function handlerFor(source, { signedIn = true } = {}) {
  const mailed = [];
  const tables = { jobs: JOB, fence_runs: RUNS, companies: COMPANY };
  // rpc: the sending allowance (a772 tests it); here always the first send.
  const client = { from: (t) => table(tables[t]), rpc: async () => ({ data: 1, error: null }) };
  let handler;
  const deps = {
    ...sharedReplies(),
    mailCaller: async () => {
      if (!signedIn) throw { code: 'no_session', status: 401 };
      return { companyId: 'c1', userClient: client, admin: client };
    },
    MESSAGES: { no_session: 'Please sign in again.' },
    toMailError: (e) => ({ code: e.code ?? 'server_error', status: e.status ?? 500 }),
    describeJob: () => ({ address: '1 Test St', totalFeet: 10, sides: [1], gates: { count: 0 } }),
    hoaLetter: () => ({ subject: 's', text: 't', html: 'h' }),
    scopeOfWorkLines: () => [], pdfFromText: () => new Uint8Array(1), toBase64: () => 'AA==',
    isSandbox: () => false, sandboxMessage: () => '', bareAddressOf,
    RESEND_SENDS_PER_HOUR: 60, RESEND_SENDS_PER_DAY: 300,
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
  return { handler, mailed };
}

const preflight = () => new Request('https://x.invalid/hoa-letter', {
  method: 'OPTIONS',
  headers: {
    Origin: 'https://fenceflowapp.com',
    'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'authorization,apikey,content-type',
  },
});
const post = (body = { job_sync_id: 'j1' }) => new Request('https://x.invalid/hoa-letter', {
  method: 'POST', headers: { Authorization: 'Bearer t' }, body: JSON.stringify(body),
});
/** What a browser requires before it lets the page send the POST. */
function browserAllows(res) {
  const allowed = (res.headers.get('access-control-allow-headers') || '').toLowerCase();
  return res.ok && !!res.headers.get('access-control-allow-origin') &&
    ['authorization', 'apikey', 'content-type'].every((h) => allowed.includes(h));
}

test('the browser is allowed to call hoa-letter', async () => {
  const { handler, mailed } = handlerFor(HOA);
  assert.ok(browserAllows(await handler(preflight())));
  assert.equal(mailed.length, 0, 'asking permission must never send the letter');
});

test('a send goes to the customer once, and the page may read the answer', async () => {
  const { handler, mailed } = handlerFor(HOA);
  const res = await handler(post());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal((await res.json()).sent, true);
  assert.deepEqual(mailed.map((m) => m.to), [['homeowner@example.com']]);
});

test('a refusal is readable too, so the office sees the real reason', async () => {
  const signedOut = handlerFor(HOA, { signedIn: false });
  const res = await signedOut.handler(post());
  assert.equal(res.status, 401);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal((await res.json()).error, 'Please sign in again.');
  assert.equal(signedOut.mailed.length, 0);

  const noJob = await handlerFor(HOA).handler(post({}));
  assert.equal(noJob.status, 400);
  assert.equal(noJob.headers.get('access-control-allow-origin'), '*');
});

test('CONTROL: the version that shipped is refused by the same browser check', async () => {
  const old = HOA
    .replace('import { corsHeaders, json, mailCaller }', 'import { mailCaller }')
    .replace(/^.*req\.method === "OPTIONS".*\n/m, '')
    .replace('Deno.serve(', 'const json = (b, status = 200) => new Response(JSON.stringify(b), ' +
      '{ status, headers: { "Content-Type": "application/json" } });\nDeno.serve(');
  const res = await handlerFor(old).handler(preflight());
  assert.equal(res.status, 405);
  assert.equal(browserAllows(res), false);
});

test('every function a web page calls answers the preflight before refusing other methods', () => {
  const pages = readdirSync(path.join(ROOT, 'website'), { recursive: true })
    .map(String).filter((f) => /\.(html|m?js)$/.test(f));
  const called = new Set();
  for (const f of pages) {
    const src = read(path.join('website', f));
    for (const m of src.matchAll(/functions\/v1\/([a-z-]+)|functions\.invoke\(\s*['"]([a-z-]+)/g)) called.add(m[1] || m[2]);
  }
  assert.ok(called.has('hoa-letter') && called.size >= 8, `found only: ${[...called].join(', ')}`);
  for (const fn of called) {
    const file = `supabase/functions/${fn}/index.ts`;
    if (!existsSync(path.join(ROOT, file))) continue;
    const code = read(file).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    const options = code.search(/req\.method === ["']OPTIONS["']/);
    const refuse = code.search(/req\.method !== ["']POST["']/);
    assert.ok(options >= 0, `${fn} never answers OPTIONS, so no page can call it`);
    assert.ok(refuse < 0 || options < refuse, `${fn} refuses OPTIONS before it can answer it`);
  }
});
