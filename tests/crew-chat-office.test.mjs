/* The office's Messages page (website/js/lib/crew-chat.mjs) against a fake page
   and a fake server. No network. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCrewChat, tagBeingTyped, tagsIn } from '../website/js/lib/crew-chat.mjs';

const JOB = '00000000-0000-4000-8000-000000000501';
const tick = () => new Promise(r => setTimeout(r, 5));

function page(t) {
  const els = {};
  const $ = id => els[id] ??= {
    style: {}, value: '', textContent: '', innerHTML: '', on: {}, scrollHeight: 0, scrollTop: 0, clientHeight: 0,
    addEventListener(k, f) { this.on[k] = f; }, setAttribute() {}, focus() {}, selectionStart: 0, setSelectionRange() {}, checked: [],
    querySelectorAll() { return this.checked; },
  };
  const docOn = {};
  globalThis.document = { hidden: false, addEventListener: (k, f) => { docOn[k] = f; } };
  const server = { calls: [], fail: null, gone: false, rows: [
    { id: '1', job_sync_id: JOB, sender_id: 'cal', sender_name: '<b>Cal</b>', body: '<script>x</script>', sent_at: '2026-12-12T10:00:00.123456+00:00' }] };
  const db = {
    async rpc(name, p) {
      server.calls.push([name, p]);
      if (name === 'crew_chat_list') return server.gone ? { error: { code: 'PGRST202' } }
        : { data: [{ job_sync_id: null, unread: 0 }, { job_sync_id: JOB, job_name: 'Smith', last_body: 'x', last_sender: 'Cal', unread: 2 }] };
      if (name === 'crew_chat_people') return server.noPeople ? { error: { code: 'PGRST202' } }
        : { data: [{ id: 'cal', name: 'Cal Crew' }, { id: 'dee', name: '<i>Dee' }] };
      if (name === 'start_crew_chat') return server.fail ? { error: server.fail } : { data: 'group-1' };
      if (name === 'send_crew_message' && server.fail) return { error: server.fail };
      return { data: {} };
    },
    from: () => { const q = { select: () => q, eq: () => q, is: () => q, order: () => q, limit: async () => ({ data: [...server.rows] }) }; return q; },
    channel: () => { const c = { on: () => c, subscribe: () => c }; return c; }, removeChannel() {},
  };
  let shown = null;
  const chat = createCrewChat({ db, $, tr: k => k, me: () => 'olive', company: () => 'co', jobs: () => [],
    esc: s => (s || '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), dateLocale: () => 'en-US', onAvailable: v => { shown = v; } });
  t.after(() => chat.stop());
  const open = async key => { $('chatList').on.click({ target: { closest: () => ({ dataset: { chat: key } }) } }); await tick(); };
  const send = async text => { $('chatText').value = text; $('chatForm').on.submit({ preventDefault() {} }); await tick(); };
  return { $, server, chat, open, send, shown: () => shown, sends: () => server.calls.filter(c => c[0] === 'send_crew_message').map(c => c[1]) };
}

test('a server without the chat leaves the tab hidden', async t => {
  const p = page(t); p.server.gone = true;
  assert.equal(await p.chat.start(), false);
  assert.equal(p.shown(), false);
});
test('unread is counted, and opening a chat marks exactly what was shown as read', async t => {
  const p = page(t);
  assert.equal(await p.chat.start(), true);
  assert.equal(p.$('chatUnread').textContent, '2');
  await p.open(JOB);
  assert.deepEqual(p.server.calls.find(c => c[0] === 'mark_crew_chat_read')[1],
    { p_job_sync_id: JOB, p_upto: '2026-12-12T10:00:00.123456+00:00' });
  assert.equal(p.$('chatUnread').style.display, 'none');
});
test('what people write is shown as words, never as page code', async t => {
  const p = page(t); await p.chat.start(); await p.open(JOB);
  assert.doesNotMatch(p.$('chatLines').innerHTML, /<script>|<b><b>/);
});
test('a message that did not go stays in the box, and sending it again is the same message', async t => {
  const p = page(t); await p.chat.start(); await p.open(JOB);
  p.server.fail = { message: 'network' };
  await p.send('on my way');
  assert.equal(p.$('chatText').value, 'on my way');
  assert.equal(p.$('chatMsg').textContent, 'chatSendFailed');
  p.server.fail = null;
  await p.send('on my way');
  assert.equal(p.$('chatText').value, '');
  const [a, b] = p.sends();
  assert.equal(a.p_id, b.p_id);
  await p.send('on my way');
  assert.notEqual(p.sends()[2].p_id, a.p_id, 'the same words said twice on purpose are two messages');
});
test('the team chat is sent with no job', async t => {
  const p = page(t); await p.chat.start(); await p.open('team'); await p.send('shop at 7');
  assert.equal(p.sends()[0].p_job_sync_id, null);
});
test('a number on the page cannot stop the rest of it loading, and the chat starts either way', async () => {
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(new URL('../website/dashboard.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const esc = new Function(page.match(/^const esc = .*$/m)[0] + ' return esc;')();
  assert.equal(esc(3), '3'); // the follow-up delay, 12 Dec 2026
  assert.equal(esc(null), '');
  assert.equal(esc('<a "b">'), '&lt;a &quot;b&quot;&gt;');
  assert.match(page, /try \{ await loadAll\(\); \}\n  finally \{[\s\S]{0,260}crewChat\.start\(\)/);
});

test('an at sign starts a tag only at the start of a word; the longest name wins', () => {
  assert.equal(tagBeingTyped('hey @Ca', 7), 'Ca');
  assert.equal(tagBeingTyped('bob@shop', 8), null);
  const people = [{ id: '1', name: 'Cal' }, { id: '2', name: 'Cal Crew' }, { id: '4', name: '' }];
  assert.deepEqual(tagsIn('@Cal Crew bring it', people), ['2']);
  assert.deepEqual(tagsIn('Cal Crew', people), []);
});
test('the person named is sent as tagged; a message naming nobody is sent the old way', async t => {
  const p = page(t); await p.chat.start(); await p.open(JOB);
  await p.send('@Cal Crew gate is open'); await p.send('thanks');
  assert.deepEqual(p.sends()[0].p_tagged, ['cal']);
  assert.ok(!('p_tagged' in p.sends()[1]));
});
test('a private chat starts with exactly the people picked, and a failure says so', async t => {
  const p = page(t); await p.chat.start(); await tick();
  assert.doesNotMatch(p.$('chatPeople').innerHTML, /<i>/);
  const go = async () => { p.$('chatStartPrivate').on.click(); await tick(); };
  const started = () => p.server.calls.filter(c => c[0] === 'start_crew_chat').map(c => c[1]);
  await go();
  assert.equal(p.$('chatMsg').textContent, 'chatPickSomebody');
  p.$('chatPeople').checked = [{ value: 'dee' }];
  p.server.fail = { message: 'network' }; await go();
  assert.equal(p.$('chatMsg').textContent, 'chatStartFailed');
  p.server.fail = null; await go();
  assert.deepEqual(started().at(-1), { p_people: ['dee'] });
  await p.send('just us');
  assert.equal(p.sends()[0].p_job_sync_id, 'group-1');
});
test('a server that cannot say who is here offers no private chats', async t => {
  const p = page(t); p.server.noPeople = true; await p.chat.start(); await tick();
  assert.equal(p.$('chatNew').style.display, 'none');
});
