/* The office's Messages page (website/js/lib/crew-chat.mjs) against a fake page
   and a fake server. No network. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCrewChat, countReactions, tagBeingTyped, tagsIn, withLinks } from '../website/js/lib/crew-chat.mjs';
import { kindOf, lengthText, pathName, saveLink, whyNot } from '../website/js/lib/chat-files.mjs';

const JOB = '00000000-0000-4000-8000-000000000501';
const tick = () => new Promise(r => setTimeout(r, 5));

function page(t) {
  const els = {};
  const $ = id => els[id] ??= {
    style: {}, value: '', textContent: '', innerHTML: '', on: {}, scrollHeight: 0, scrollTop: 0, clientHeight: 0,
    addEventListener(k, f) { this.on[k] = f; }, setAttribute() {}, focus() {}, selectionStart: 0, setSelectionRange() {}, checked: [],
    querySelectorAll(q) { return q?.startsWith('[data-') ? [] : this.checked; }, close() {}, showModal() { this.open = true; },
  };
  const docOn = {};
  globalThis.document = { hidden: false, addEventListener: (k, f) => { docOn[k] = f; } };
  const server = { calls: [], up: [], copied: [], removed: [], change: {}, fail: null, gone: false, rows: [
    { id: '1', job_sync_id: JOB, sender_id: 'cal', sender_name: '<b>Cal</b>', body: '<script>x</script>', sent_at: '2026-12-12T10:00:00.123456+00:00' }] };
  const db = {
    async rpc(name, p) {
      server.calls.push([name, p]);
      if (name === 'crew_chat_list') return server.gone ? { error: { code: 'PGRST202' } }
        : { data: [{ job_sync_id: null, unread: 0 }, { job_sync_id: JOB, job_name: 'Smith', last_body: 'x', last_sender: 'Cal', unread: 2 }] };
      if (name === 'crew_chat_people') return server.noPeople ? { error: { code: 'PGRST202' } }
        : { data: [{ id: 'cal', name: 'Cal Crew' }, { id: 'dee', name: '<i>Dee' }] };
      if (name === 'start_crew_chat') return server.fail ? { error: server.fail } : { data: 'group-1' };
      if (name === 'send_crew_message') await server.holdSend;
      if (name === 'send_crew_message' && server.fail) return { error: server.fail };
      if (/^(react_to|edit|delete)_crew_message$/.test(name)) {
        if (server.fail) return { error: server.fail };
        const row = { ...server.rows.find(r => r.id === p.p_id), ...server.change };
        server.rows = server.rows.map(r => r.id === row.id ? row : r);
        return { data: row };
      }
      return { data: {} };
    },
    storage: { from: () => ({
      upload: async (path, blob, how) => { await server.hold; server.up.push([path, how.contentType]); return { error: server.noUpload || null }; },
      copy: async (a, b) => { server.copied.push([a, b]); return { error: server.noUpload || null }; },
      remove: async paths => { server.removed.push(...paths); return {}; },
      createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: 'https://s/' + path })) }),
    }) },
    from: () => { const q = { select: () => q, eq: () => q, is: () => q, lt: () => q, gte: () => q, order: () => q, limit: async () => ({ data: [...server.rows] }) }; return q; },
    channel: () => { const c = { on: () => c, subscribe: () => c }; return c; }, removeChannel() {},
  };
  let shown = null;
  const chat = createCrewChat({ db, $, tr: k => k, me: () => 'olive', company: () => 'co', jobs: () => [],
    esc: s => (s || '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), dateLocale: () => 'en-US', onAvailable: v => { shown = v; } });
  t.after(() => chat.stop());
  const open = async key => { $('chatList').on.click({ target: { closest: () => ({ dataset: { chat: key } }) } }); await tick(); };
  const send = async text => { $('chatText').value = text; $('chatForm').on.submit({ preventDefault() {} }); await tick(); };
  const pick = async (...files) => { $('chatFile').on.change({ target: { files } }); await tick(); };
  const press = async (id, data) => {
    const line = { dataset: { id } }, b = { dataset: data, closest: () => line };
    $('chatLines').on.click({ target: { closest: () => b } }); await tick();
  };
  return { $, server, chat, open, send, pick, press, shown: () => shown, sends: () => server.calls.filter(c => c[0] === 'send_crew_message').map(c => c[1]) };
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

/* Files, reactions and the rest (supabase_r110_chat_like_texting.sql). */
const doc = (name, text = 'x') => new File([text], name, { type: 'application/pdf' });

test('a file goes up under this company, chat, person and message, and is named in the message', async t => {
  const p = page(t); await p.chat.start(); await p.open(JOB);
  await p.pick(doc('Plan für Año.pdf'));
  await p.send('');
  const m = p.sends()[0];
  assert.equal(m.p_body, '');
  assert.equal(p.server.up[0][0], `co/${JOB}/olive/${m.p_id}/${pathName(0, 'Plan für Año.pdf')}`);
  assert.match(p.server.up[0][0], /^[\w./-]+$/);
  assert.deepEqual(m.p_files, [{ path: p.server.up[0][0], name: 'Plan für Año.pdf' }]);
  assert.equal(p.$('chatPending').style.display, 'none');
  await p.send('only words');
  assert.ok(!('p_files' in p.sends()[1]) && !('p_reply_to' in p.sends()[1]));
});
test('a message whose files did not go is not sent, and trying again uses the same message and places', async t => {
  const p = page(t); await p.chat.start(); await p.open(JOB);
  await p.pick(doc('a.pdf'));
  p.server.noUpload = { message: 'network' };
  await p.send('see this');
  assert.equal(p.sends().length, 0);
  assert.equal(p.$('chatMsg').textContent, 'chatSendFailed');
  assert.match(p.$('chatPending').innerHTML, /a\.pdf/);
  // This time it is there already: the first try got further than it said.
  p.server.noUpload = { message: 'The resource already exists' };
  await p.send('see this');
  assert.equal(p.sends().length, 1);
  assert.equal(p.server.up[0][0], p.server.up[1][0]);
});
test('what went up for a message that never went is taken away when the chat is left', async t => {
  const p = page(t); await p.chat.start(); await p.open(JOB);
  await p.pick(doc('a.pdf'));
  p.server.fail = { message: 'network' };
  await p.send('see this');
  assert.deepEqual(p.server.removed, []);
  await p.open('team');
  assert.deepEqual(p.server.removed, [p.server.up[0][0]]);
});
test('opening another chat while a file is on its way does not lose the message', async t => {
  const p = page(t); await p.chat.start(); await p.open(JOB);
  let arrive; p.server.holdSend = new Promise(r => { arrive = r; });
  await p.pick(doc('a.pdf'));
  await p.send('see this');
  assert.equal(p.server.up.length, 1, 'the file is up, the message is still on its way');
  await p.open('team');
  arrive(); await tick();
  assert.deepEqual(p.server.removed, [], 'the file was taken away from under the message');
  assert.equal(p.sends()[0].p_job_sync_id, JOB);
  assert.equal(p.sends()[0].p_files.length, 1);
});
test('a message that fails after its chat was left says so, waits there, and is the same message again', async t => {
  const p = page(t); await p.chat.start(); await p.open(JOB);
  let arrive; p.server.hold = new Promise(r => { arrive = r; });
  p.server.fail = { message: 'network' };
  await p.pick(doc('a.pdf'));
  await p.send('ok');
  await p.open('team');
  arrive(); await tick();
  assert.equal(p.$('chatMsg').textContent, 'chatSendFailedIn');
  p.chat.opened(); await tick(); // the next look at the server does not wipe that
  assert.equal(p.$('chatMsg').textContent, 'chatSendFailedIn');
  const { readFileSync } = await import('node:fs');
  for (const lang of ['en', 'es', 'fr']) {
    assert.match(readFileSync(new URL(`../website/js/i18n/${lang}.mjs`, import.meta.url), 'utf8'), /chatSendFailedIn:'[^']*%s/, lang + ' names the chat');
  }
  p.server.fail = null;
  await p.send('ok'); // the same word in another chat is another message
  assert.equal(p.sends()[1].p_job_sync_id, null);
  assert.notEqual(p.sends()[1].p_id, p.sends()[0].p_id);
  await p.open(JOB);
  assert.equal(p.$('chatText').value, 'ok');
  assert.match(p.$('chatPending').innerHTML, /a\.pdf/);
  await p.send('ok');
  assert.equal(p.sends()[2].p_id, p.sends()[0].p_id);
  assert.deepEqual(p.sends()[2].p_files, p.sends()[0].p_files);
  assert.deepEqual(p.server.removed, []);
  await p.open('team'); await p.open(JOB);
  assert.equal(p.$('chatText').value, '', 'it is put back once');
});
test('what is half written in a chat is there again when that chat is opened again', async t => {
  const p = page(t); await p.chat.start(); await p.open(JOB);
  await p.press('1', { act: 'reply' });
  await p.pick(doc('a.pdf'));
  p.$('chatText').value = 'bring the long ';
  await p.open('team');
  assert.equal(p.$('chatText').value, '', 'it does not follow into another chat');
  assert.equal(p.$('chatPending').style.display, 'none');
  await p.open(JOB);
  assert.equal(p.$('chatText').value, 'bring the long ');
  await p.send('bring the long auger');
  assert.equal(p.sends().length, 1);
  assert.equal(p.sends()[0].p_job_sync_id, JOB);
  assert.equal(p.sends()[0].p_reply_to, '1');
  assert.equal(p.sends()[0].p_files.length, 1);
  await p.open('team'); await p.open(JOB);
  assert.equal(p.$('chatText').value, '');
});
test('a message that failed and was left unsent is still there, and is still the same message', async t => {
  const p = page(t); await p.chat.start(); await p.open(JOB);
  p.server.fail = { message: 'network' };
  await p.pick(doc('a.pdf'));
  await p.send('gate code 12');
  await p.open('team'); await p.open(JOB); await p.open('team'); await p.open(JOB);
  assert.equal(p.$('chatText').value, 'gate code 12');
  p.server.fail = null;
  await p.send('gate code 12');
  assert.equal(p.sends()[1].p_id, p.sends()[0].p_id, 'the first may have arrived with only its answer lost');
  assert.deepEqual(p.sends()[1].p_files, p.sends()[0].p_files);
  assert.equal(p.server.up.length, 2, 'the file that was taken away goes up again');
});
test('a failed message and one begun after it in the same chat are both kept', async t => {
  const p = page(t); await p.chat.start(); await p.open(JOB);
  let arrive; p.server.holdSend = new Promise(r => { arrive = r; });
  p.server.fail = { message: 'network' };
  await p.send('first');
  await p.open('team'); await p.open(JOB);
  assert.equal(p.$('chatText').value, '', 'on its way, so not offered twice');
  p.$('chatText').value = 'second';
  arrive(); await tick();
  assert.equal(p.$('chatText').value, 'second');
  await p.open('team'); await p.open(JOB);
  assert.equal(p.$('chatText').value, 'first');
  p.server.fail = null;
  await p.send('first');
  assert.equal(p.sends()[1].p_id, p.sends()[0].p_id);
  assert.equal(p.$('chatText').value, 'second', 'then the next one');
  await p.send('second');
  assert.equal(p.sends()[2].p_body, 'second');
  assert.notEqual(p.sends()[2].p_id, p.sends()[0].p_id);
  assert.equal(p.$('chatText').value, '');
});
test('words of a message being changed are not left behind as a new message', async t => {
  const p = page(t);
  p.server.rows = [{ id: '3', job_sync_id: JOB, sender_id: 'olive', sender_name: 'O', body: 'b', sent_at: new Date().toISOString() }];
  await p.chat.start(); await p.open(JOB);
  await p.press('3', { act: 'edit' });
  await p.open('team'); await p.open(JOB);
  assert.equal(p.$('chatText').value, '');
});
test('a chat opened back past what one answer holds keeps its oldest messages when it looks again', async t => {
  const p = page(t);
  const row = n => ({ id: 'm' + n, job_sync_id: JOB, sender_id: 'cal', sender_name: 'Cal', body: 'said ' + n + '.', sent_at: new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString() });
  const rows = (from, to) => Array.from({ length: to - from }, (_, i) => row(to - 1 - i)); // newest first
  p.server.rows = rows(100, 1100);
  await p.chat.start(); await p.open(JOB);
  p.server.rows = rows(50, 100);
  p.$('chatOlder').on.click(); await tick();
  assert.match(p.$('chatLines').innerHTML, /said 50\./);
  p.server.rows = rows(101, 1101);
  p.chat.opened(); await tick(); await tick();
  const html = p.$('chatLines').innerHTML;
  assert.match(html, /said 50\./);
  assert.match(html, /said 1100\./);
  assert.equal(html.split('said 100.').length, 2, 'and none twice');
});
test('a program, an empty file and one over 25 MB are refused by name', async t => {
  const p = page(t); await p.chat.start(); await p.open(JOB);
  await p.pick(new File(['x'], 'setup.APK'), new File([], 'nothing.txt'), doc('ok.pdf'));
  assert.equal(p.$('chatMsg').textContent, 'chatFileKind chatFileEmpty');
  assert.match(p.$('chatPending').innerHTML, /ok\.pdf/);
  assert.equal(whyNot({ name: 'a.zip', size: 25 * 1024 * 1024 }), '');
  assert.equal(whyNot({ name: 'a.zip', size: 25 * 1024 * 1024 + 1 }), 'chatFileBig');
});
test('the page and the server refuse the same kinds of file', async () => {
  const { readFileSync } = await import('node:fs');
  const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');
  const kinds = text => text.match(/apk\|[a-z0-9|]+/)[0].split('|').sort();
  assert.deepEqual(kinds(read('../website/js/lib/chat-files.mjs')), kinds(read('../supabase_r110_chat_like_texting.sql')));
});
test('names of files and people cannot put code on the page', async t => {
  const p = page(t);
  p.server.rows = [{ id: '1', job_sync_id: JOB, sender_id: 'cal', sender_name: 'Cal', body: '', sent_at: '2026-12-12T10:00:00Z',
    reactions: { dee: '<u>' }, files: [{ path: '"><s>', name: '<s>bad', type: 'text/plain', size: 10 }, { path: 'p', name: '<s>pic', type: 'image/png', size: 1, w: '1" onload="x' }] }];
  await p.chat.start(); await p.open(JOB);
  assert.doesNotMatch(p.$('chatLines').innerHTML, /<s>|<u>|onload/);
});
test('a reaction is given, and the same one again takes it back', async t => {
  const p = page(t); await p.chat.start(); await p.open(JOB);
  p.server.change = { reactions: { olive: '👍' } };
  await p.press('1', { react: '👍' });
  assert.match(p.$('chatLines').innerHTML, /chat-given on[^>]*>👍/);
  p.server.change = { reactions: {} };
  await p.press('1', { react: '👍' });
  assert.deepEqual(p.server.calls.filter(c => c[0] === 'react_to_crew_message').map(c => c[1].p_emoji), ['👍', null]);
  assert.deepEqual(countReactions({ a: '👍', b: '❤️', c: '👍' }, 'c'),
    [{ emoji: '👍', who: ['a', 'c'], mine: true }, { emoji: '❤️', who: ['b'], mine: false }]);
});
test('a reply names the message it answers, once', async t => {
  const p = page(t); await p.chat.start(); await p.open(JOB);
  await p.press('1', { act: 'reply' });
  await p.send('yes'); await p.send('and this');
  assert.equal(p.sends()[0].p_reply_to, '1');
  assert.ok(!('p_reply_to' in p.sends()[1]));
});
test('only my own message can be edited or deleted, and editing only while it is new', async t => {
  const p = page(t);
  const row = (id, who, mins) => ({ id, job_sync_id: JOB, sender_id: who, sender_name: who, body: 'b', sent_at: new Date(Date.now() - mins * 6e4).toISOString() });
  p.server.rows = [row('1', 'cal', 1), row('2', 'olive', 60), row('3', 'olive', 1)];
  await p.chat.start(); await p.open(JOB);
  const offered = async id => { await p.press(id, { menu: 'more' }); return [...p.$('chatLines').innerHTML.matchAll(/data-act="(\w+)"/g)].map(x => x[1]); };
  p.$('chatLines').children = [];
  assert.deepEqual(await offered('1'), ['reply', 'copy', 'forward']);
  assert.deepEqual(await offered('2'), ['reply', 'copy', 'forward', 'delete']);
  assert.deepEqual(await offered('3'), ['reply', 'copy', 'forward', 'edit', 'delete']);
  p.server.change = { body: 'better', edited_at: 'now' };
  await p.press('3', { act: 'edit' });
  await p.send('better');
  assert.equal(p.sends().length, 0);
  assert.match(p.$('chatLines').innerHTML, /better.*chatEdited/s);
});
test('deleting takes the stored files too, and leaves only the note that it was deleted', async t => {
  const p = page(t);
  p.server.rows = [{ id: '1', job_sync_id: JOB, sender_id: 'olive', body: 'secret', sent_at: '2026-12-12T10:00:00Z', files: [{ path: 'co/x/1/a.pdf', name: 'a.pdf', type: 'application/pdf' }] }];
  await p.chat.start(); await p.open(JOB);
  p.server.fail = { message: 'network' };
  await p.press('1', { act: 'delete' });
  assert.deepEqual(p.server.removed, [], 'nothing is taken from a message that is still there');
  p.server.fail = null;
  p.server.change = { body: '', files: [], deleted_at: '2026-12-12T11:00:00Z' };
  await p.press('1', { act: 'delete' });
  assert.deepEqual(p.server.removed, ['co/x/1/a.pdf']);
  assert.match(p.$('chatLines').innerHTML, /chatDeleted/);
  assert.doesNotMatch(p.$('chatLines').innerHTML, /secret|a\.pdf|data-menu/);
});
test('links open in a new tab, end where the address ends, and are never anything but web addresses', () => {
  const esc = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  assert.equal(withLinks('see https://a.b/c?d=1&e=2.', esc),
    'see <a href="https://a.b/c?d=1&#38;e=2" target="_blank" rel="noopener noreferrer">https://a.b/c?d=1&#38;e=2</a>.');
  assert.doesNotMatch(withLinks('javascript:alert(1) https://a"><script>', esc), /<script|href="java/);
});
test('names, lengths and kinds', () => {
  assert.equal(pathName(2, '../../etc/pass wd'), '2-etc_pass_wd');
  assert.equal(pathName(0, '///'), '0-file');
  // Nothing of the name fits in a path, but the ending is what opens the file.
  assert.equal(pathName(0, 'Договор.pdf'), '0-file.pdf');
  assert.equal(pathName(1, '許可証 2.PDF'), '1-2.PDF');
  assert.equal(pathName(1, 'a'.repeat(200) + '.docx'), '1-' + 'a'.repeat(75) + '.docx');
  assert.equal(lengthText(65400), '1:05');
  assert.equal(kindOf('image/heic'), 'file');
  assert.equal(saveLink('https://s/x?token=1', 'a b.pdf'), 'https://s/x?token=1&download=a%20b.pdf');
});
