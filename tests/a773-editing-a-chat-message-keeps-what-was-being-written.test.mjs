/* EDITING A MESSAGE IN THE OFFICE CHAT KEEPS WHAT WAS BEING WRITTEN.
 *
 * Pressing Edit on one of your own messages put its words into the box over
 * whatever was there, and saving or cancelling the edit emptied the box: a
 * half-written message (and the "replying to" above it) was gone with no word.
 * The phone keeps it. On the 27 Dec list as "still open" (LIVE since the chat
 * went out on 12 Dec). Now the box as it was is held while the edit is open
 * and put back after it, whichever way the edit ends; leaving the chat while
 * editing keeps it as that chat's draft.
 *
 *     node --test tests/a773-editing-a-chat-message-keeps-what-was-being-written.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCrewChat } from '../website/js/lib/crew-chat.mjs';

const JOB = '00000000-0000-4000-8000-000000000501';
const tick = () => new Promise(r => setTimeout(r, 5));

/* crew-chat-office's fake page and server, cut to what an edit touches. */
function page(t) {
  const els = {};
  const $ = id => els[id] ??= {
    style: {}, value: '', textContent: '', innerHTML: '', on: {}, scrollHeight: 0, scrollTop: 0, clientHeight: 0,
    addEventListener(k, f) { this.on[k] = f; }, setAttribute() {}, focus() {}, selectionStart: 0, setSelectionRange() {}, checked: [],
    querySelectorAll(q) { return q?.startsWith('[data-') ? [] : this.checked; }, close() {}, showModal() { this.open = true; },
  };
  globalThis.document = { hidden: false, addEventListener() {} };
  const mine = { id: '3', job_sync_id: JOB, sender_id: 'olive', sender_name: 'O', body: 'gate at 9', sent_at: new Date().toISOString() };
  const theirs = { id: '1', job_sync_id: JOB, sender_id: 'cal', sender_name: 'Cal', body: 'when?', sent_at: new Date(Date.now() - 6e4).toISOString() };
  const server = { calls: [], fail: null, rows: [mine, theirs] };
  const db = {
    async rpc(name, p) {
      server.calls.push([name, p]);
      if (name === 'crew_chat_list') return { data: [{ job_sync_id: null, unread: 0 }, { job_sync_id: JOB, job_name: 'Smith', unread: 0 }] };
      if (name === 'crew_chat_people') return { data: [{ id: 'cal', name: 'Cal' }] };
      if (name === 'send_crew_message' && server.fail) return { error: server.fail };
      if (name === 'edit_crew_message') {
        if (server.fail) return { error: server.fail };
        const row = { ...server.rows.find(r => r.id === p.p_id), body: p.p_body, edited_at: 'now' };
        server.rows = server.rows.map(r => r.id === row.id ? row : r);
        return { data: row };
      }
      return { data: {} };
    },
    storage: { from: () => ({ remove: async () => ({}), createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: 's' })) }) }) },
    from: () => { const q = { select: () => q, eq: () => q, is: () => q, lt: () => q, gte: () => q, order: () => q, limit: async () => ({ data: [...server.rows] }) }; return q; },
    channel: () => { const c = { on: () => c, subscribe: () => c }; return c; }, removeChannel() {},
  };
  const chat = createCrewChat({ db, $, tr: k => k, me: () => 'olive', company: () => 'co', jobs: () => [],
    esc: s => (s || '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), dateLocale: () => 'en-US', onAvailable() {} });
  t.after(() => chat.stop());
  let started = false;
  const open = async key => {
    if (!started) { started = true; await chat.start(); }
    $('chatList').on.click({ target: { closest: () => ({ dataset: { chat: key } }) } }); await tick(); };
  const submit = async () => { $('chatForm').on.submit({ preventDefault() {} }); await tick(); };
  const press = async (id, data) => {
    const line = { dataset: { id } }, b = { dataset: data, closest: () => line };
    $('chatLines').on.click({ target: { closest: () => b } }); await tick();
  };
  const cancel = async () => { $('chatAbout').on.click({ target: { closest: q => q === '[data-drop-about]' ? {} : null } }); await tick(); };
  const escape = async () => { $('chatText').on.keydown({ key: 'Escape', preventDefault() {} }); await tick(); };
  const sends = () => server.calls.filter(c => c[0] === 'send_crew_message').map(c => c[1]);
  return { $, server, open, submit, press, cancel, escape, sends, typed: () => $('chatText').value };
}

test('saving an edit puts back what was being written', async t => {
  const p = page(t); await p.open(JOB);
  p.$('chatText').value = 'bring the long level';
  await p.press('3', { act: 'edit' });
  assert.equal(p.typed(), 'gate at 9', 'the box holds the words being changed');
  p.$('chatText').value = 'gate at 10';
  await p.submit();
  assert.equal(p.server.rows.find(r => r.id === '3').body, 'gate at 10');
  assert.equal(p.typed(), 'bring the long level');
  assert.equal(p.sends().length, 0, 'nothing was sent by the edit');
  await p.submit();
  assert.equal(p.sends()[0].p_body, 'bring the long level', 'and it sends as a new message, as written');
});

test('cancelling an edit (the x, or Escape) puts it back too, with the reply it was', async t => {
  for (const how of ['cancel', 'escape']) {
    const p = page(t); await p.open(JOB);
    await p.press('1', { act: 'reply' });
    p.$('chatText').value = 'at 8';
    await p.press('3', { act: 'edit' });
    await p[how]();
    assert.equal(p.typed(), 'at 8', how);
    await p.submit();
    assert.equal(p.sends()[0].p_body, 'at 8', how);
    assert.equal(p.sends()[0].p_reply_to, '1', `${how}: still the reply it was`);
  }
});

test('an edit that fails keeps the edit open; the draft comes back once it ends', async t => {
  const p = page(t); await p.open(JOB);
  p.$('chatText').value = 'draft';
  await p.press('3', { act: 'edit' });
  p.server.fail = { message: 'network' };
  p.$('chatText').value = 'gate at 10';
  await p.submit();
  assert.equal(p.typed(), 'gate at 10', 'the changed words stay to try again');
  p.server.fail = null;
  await p.submit();
  assert.equal(p.typed(), 'draft');
});

test('two edits in a row, or a reply in the middle, still keep the first draft', async t => {
  const p = page(t); await p.open(JOB);
  p.$('chatText').value = 'draft';
  await p.press('3', { act: 'edit' });
  await p.press('3', { act: 'edit' });
  await p.cancel();
  assert.equal(p.typed(), 'draft', 'a second Edit does not hold the first edit\'s words as the draft');
  await p.press('3', { act: 'edit' });
  await p.press('1', { act: 'reply' });
  assert.equal(p.typed(), 'draft', 'leaving an edit for a reply brings the draft back to answer with');
  await p.submit();
  assert.equal(p.sends()[0].p_reply_to, '1');
});

test('leaving the chat in the middle of an edit keeps the draft for that chat, not the edit', async t => {
  const p = page(t); await p.open(JOB);
  p.$('chatText').value = 'draft';
  await p.press('3', { act: 'edit' });
  await p.open('team');
  assert.equal(p.typed(), '');
  await p.open(JOB);
  assert.equal(p.typed(), 'draft');
  await p.submit();
  assert.equal(p.sends()[0].p_body, 'draft');
  assert.equal(p.sends().length, 1);
});

test('with nothing written, an edit still leaves an empty box behind (crew-chat-office holds the rest)', async t => {
  const p = page(t); await p.open(JOB);
  await p.press('3', { act: 'edit' });
  p.$('chatText').value = 'gate at 10';
  await p.submit();
  assert.equal(p.typed(), '');
  await p.press('3', { act: 'edit' });
  await p.open('team'); await p.open(JOB);
  assert.equal(p.typed(), '');
});
