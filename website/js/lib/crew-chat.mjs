/**
 * Crew chat in the office: the team chat, one chat per job, and private chats
 * with the people somebody picks (supabase_r91_chat_people.sql).
 *
 * The same chats the phones have (supabase_r90_crew_chat.sql decides who is in
 * which). The tab stays hidden until the server answers crew_chat_list(), so a
 * database without the chat shows nothing rather than a broken page.
 *
 * Files, reactions, replies, edits, deletes, "seen" and "typing" are
 * supabase_r110_chat_like_texting.sql.
 *
 * Everything the page owns is handed in, so tests/crew-chat-office.test.mjs
 * runs this against a fake page.
 */
import { BUCKET, MAX_FILES, whyNot, pathName, sizeText, lengthText, kindOf, prepare, createLinks, saveLink,
  startRecording } from './chat-files.mjs';

const TEAM = 'team';
const MAX = 2000;
const PAGE = 200;
const MOST = 1000;               // the server gives no more rows than this in one answer
const EDIT_MS = 15 * 60000;      // the server's own limit (edit_crew_message)
const LONGEST_RECORDING = 5 * 60000;

/** One tap away, then the rest. The phone has the same ones (ui/chat/ChatScreens.kt). */
export const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
export const MORE = ['👎', '👌', '👏', '🙌', '💪', '🤝', '✅', '❌', '❗', '❓', '🔥', '🎉', '💯', '⭐', '👀', '🤔',
  '😀', '😁', '😅', '😊', '😍', '😎', '😉', '😴', '😡', '😭', '😱', '🤣', '🤷', '🤦', '👋',
  '🔨', '🛠️', '🪚', '🪵', '🧱', '🚧', '🚚', '⛽', '📷', '📍', '📅', '⏰', '💰', '☀️', '🌧️', '☕'];

/** Words with their web addresses made into links. Every piece is escaped. */
export function withLinks(text, esc, plain = esc) {
  return String(text || '').split(/(https?:\/\/[^\s<>"]+)/).map((part, i) => {
    if (i % 2 === 0) return plain(part);
    const url = part.replace(/[.,;:!?)\]'*]+$/, '');
    return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>${plain(part.slice(url.length))}`;
  }).join('');
}

/** Each emoji given, who gave it, and whether I did, in the order they were first given. */
export function countReactions(reactions, myId) {
  const out = new Map();
  for (const [who, emoji] of Object.entries(reactions || {})) {
    const c = out.get(emoji) || { emoji, who: [], mine: false };
    c.who.push(who); c.mine ||= who === myId;
    out.set(emoji, c);
  }
  return [...out.values()];
}

/** What is typed after an @ still being written, or null. The @ has to start a word. */
export function tagBeingTyped(text, cursor) {
  const before = text.slice(0, cursor), at = before.lastIndexOf('@');
  if (at < 0 || (at > 0 && !/\s/.test(before[at - 1]))) return null;
  const typed = before.slice(at + 1);
  return typed.length <= 40 && !typed.includes('\n') ? typed : null;
}

/** Whom the text names. Longest name first, so "@Cal Crew" is not also a tag for Cal.
    The same rule as tagsIn() on the phone (cloud/CrewChat.kt). */
export function tagsIn(text, people) {
  const found = [];
  let left = text;
  for (const name of [...new Set(people.map(p => p.name).filter(Boolean))].sort((a, b) => b.length - a.length)) {
    if (!left.includes('@' + name)) continue;
    found.push(...people.filter(p => p.name === name).map(p => p.id));
    left = left.split('@' + name).join('\0');
  }
  return found;
}

/** How long to wait before asking for the chat list again: 20 s, doubling, five minutes at most. */
export const chatRetryMs = tries => Math.min(5 * 60000, 20000 * 2 ** Math.min(Math.max(0, tries), 10));
// Answers that will not change by asking again: no such function (a database
// without the chat), and a refusal (42501: this login may not have it).
const NO_SUCH_FUNCTION = ['PGRST202', '42883', '42501'];

export function createCrewChat({ db, $, tr, esc, me, company, jobs, dateLocale, onAvailable, confirm = async () => true, retryIn = chatRetryMs }) {
  let chats = [], open = null, messages = [], channel = null, timer = null;
  let starts = 0, again = null, noChat = false;  // which start() is current; its next try; the server has no chat
  let failedId = null;       // the id of a send whose answer never came, used again on the retry
  let failedText = '', sending = false, loadSeq = 0;
  let team = [], people = [];  // everybody else here; everybody else in the open chat
  let pending = [], failedFiles = '', uploaded = [];  // picked and not sent; what went up for a message that did not
  const unsent = new Map();    // chat -> what was written there and never went, for when it is opened again
  let visit = 0;               // moves every time another chat is opened
  let sendingIn = -1;          // the visit whose box holds the message that is on its way
  let about = null;            // { kind: 'reply' | 'edit', m }
  let held = null;             // { text, about }: the box as it was when Edit was pressed, back when the edit ends
  let menu = null;             // { id, kind: 'react' | 'more' }: the one message whose buttons are open
  let since = null;            // how far back this chat was opened up; null is the newest PAGE
  let all = false;             // nothing older is left
  let live = null, liveOk = false, typing = new Map(), saidTyping = 0, typingTimer = null;
  let seen = [], markedRead = '', recording = null, recordTimer = null, searchSeq = 0;
  const links = createLinks(db);

  const keyOf = c => c.job_sync_id || TEAM;
  const jobOf = key => jobs().find(j => j.sync_id === key);
  const isPrivate = key => !!chats.find(c => keyOf(c) === key)?.is_group;
  const nameOf = key => key === TEAM ? tr('chatTeam')
    : (chats.find(c => keyOf(c) === key)?.job_name || jobOf(key)?.customer_name || tr('chatUntitled'));
  const onScreen = () => !document.hidden && $('tab-chat').style.display !== 'none';

  function when(iso) {
    const d = new Date(iso), hm = { hour: 'numeric', minute: '2-digit' };
    return d.toDateString() === new Date().toDateString()
      ? d.toLocaleTimeString(dateLocale(), hm)
      : d.toLocaleString(dateLocale(), { month: 'short', day: 'numeric', ...hm });
  }

  function note(text, fine) {
    $('chatMsg').className = text && !fine ? 'msg err' : 'msg';
    $('chatMsg').textContent = text || '';
  }

  function paintBadge() {
    // A muted chat keeps its own count and stays out of the total, unless it names me.
    const n = chats.reduce((sum, c) => sum + (c.muted && !c.tagged ? 0 : Number(c.unread || 0)), 0);
    $('chatUnread').style.display = n ? '' : 'none';
    $('chatUnread').textContent = n > 99 ? '99+' : String(n);
    $('chatUnread').title = tr('mailUnreadTitle', String(n));
  }

  function paintList() {
    $('chatStart').setAttribute('aria-label', tr('chatStartJob'));
    $('chatText').setAttribute('aria-label', tr('chatWrite'));
    for (const [id, key] of [['chatAttach', 'chatAttachBtn'], ['chatMic', recording ? 'chatRecordStop' : 'chatRecord']]) {
      $(id).setAttribute('aria-label', tr(key));
      $(id).setAttribute('title', tr(key));
    }
    $('chatList').innerHTML = chats.map(c => {
      const key = keyOf(c), n = Number(c.unread || 0);
      const who = c.last_sender_id && c.last_sender_id === me() ? tr('chatYou') : (c.last_sender || tr('chatSomeone'));
      return `<button type="button" class="chat-row${key === open ? ' on' : ''}" data-chat="${esc(key)}"${key === open ? ' aria-current="true"' : ''}>
        <span class="chat-name">${esc(nameOf(key))}${c.muted ? ` <span role="img" aria-label="${esc(tr('chatMuted'))}" title="${esc(tr('chatMuted'))}">🔕</span>` : ''}</span>${n ? `<span class="pill mail-badge">${n > 99 ? '99+' : n}</span>` : ''}${c.tagged ? `<b class="chat-tagged">${esc(tr('chatTaggedYou'))}</b>` : ''}
        <span class="sub chat-last">${c.last_body ? esc(who + ': ' + c.last_body) : esc(tr('chatNothingYet'))}</span></button>`;
    }).join('');
    // Jobs nobody has written on yet. Finished and cancelled ones are left out.
    const listed = new Set(chats.map(keyOf));
    const rest = jobs().filter(j => j.sync_id && !j.deleted_at && !j.cancelled_at && !j.is_test_fixture
      && j.status !== 'DECLINED' && !listed.has(j.sync_id))
      .sort((a, b) => (a.customer_name || '').localeCompare(b.customer_name || ''));
    $('chatStart').innerHTML = `<option value="">${esc(tr('chatStartJob'))}</option>`
      + rest.map(j => `<option value="${esc(j.sync_id)}">${esc(j.customer_name || tr('chatUntitled'))}</option>`).join('');
  }

  const mine = m => !!m.sender_id && m.sender_id === me();
  const who = id => id === me() ? tr('chatYou') : (people.find(p => p.id === id)?.name || tr('chatSomeone'));
  const canEdit = m => mine(m) && !m.deleted_at && Date.now() - Date.parse(m.sent_at) < EDIT_MS;
  const isAtEnd = box => box.scrollHeight - box.scrollTop - box.clientHeight < 60;

  /** The words, with the names it tags in bold and its links alive. Escaped first, names included. */
  function bodyOf(m) {
    return withLinks(m.body, esc, text => {
      let html = esc(text);
      for (const p of people) {
        if (p.name && (m.tagged || []).includes(p.id)) html = html.split(esc('@' + p.name)).join(`<b>${esc('@' + p.name)}</b>`);
      }
      return html;
    });
  }

  /** The first words of a message, or what its files are. */
  function gist(m) {
    if (m.deleted_at) return tr('chatDeleted');
    if (m.body) return m.body.length > 120 ? [...m.body].slice(0, 119).join('') + '…' : m.body;
    const f = (m.files || [])[0];
    return !f ? '' : kindOf(f.type) === 'image' ? tr('chatPhoto') : kindOf(f.type) === 'audio' ? tr('chatVoice') : f.name;
  }

  /** data-file and data-save get their links once the server has given them (hydrate). */
  function filesOf(m) {
    const files = m.deleted_at ? [] : m.files || [];
    const pics = files.filter(f => kindOf(f.type) === 'image');
    const picOf = f => `<button type="button" class="chat-pic" data-view="${esc(f.path)}" aria-label="${esc(tr('chatOpenPhoto'))}"><img data-file="${esc(f.path)}" alt="${esc(f.name)}"${
      f.w && f.h ? ` width="${Number(f.w)}" height="${Number(f.h)}"` : ''}></button>`;
    const restOf = f => {
      const kind = kindOf(f.type);
      if (kind === 'audio') return `<div class="chat-voice"><audio controls preload="none" data-file="${esc(f.path)}" aria-label="${esc(tr('chatVoice'))}"></audio>${f.ms ? `<span class="sub">${esc(lengthText(f.ms))}</span>` : ''}</div>`;
      return (kind === 'video' ? `<video class="chat-video" controls preload="metadata" data-file="${esc(f.path)}"></video>` : '')
        + `<div class="chat-doc"><span aria-hidden="true">📄</span> <a data-save="${esc(f.path)}" data-name="${esc(f.name)}" target="_blank" rel="noopener">${esc(f.name)}</a> <span class="sub">${esc(sizeText(f.size || 0))}</span></div>`;
    };
    return (pics.length ? `<div class="chat-pics${pics.length > 1 ? ' many' : ''}">${pics.map(picOf).join('')}</div>` : '')
      + files.filter(f => !pics.includes(f)).map(restOf).join('');
  }

  function menuOf(m) {
    if (menu?.id !== m.id) return '';
    if (menu.kind === 'react') {
      const given = (m.reactions || {})[me()];
      return `<div class="chat-menu" role="group" aria-label="${esc(tr('chatReact'))}">${[...QUICK, ...MORE].map(e =>
        `<button type="button" class="chat-face${e === given ? ' on' : ''}" data-react="${e}" aria-pressed="${e === given}">${e}</button>`).join('')}</div>`;
    }
    const acts = [['reply', 'chatReply'], m.body && ['copy', 'chatCopy'], ['forward', 'chatForward'],
      canEdit(m) && ['edit', 'chatEdit'], mine(m) && ['delete', 'chatDelete']].filter(Boolean);
    return `<div class="chat-menu" role="group" aria-label="${esc(tr('chatMore'))}">${acts.map(([act, key]) =>
      `<button type="button" class="btn btn-ghost" data-act="${act}">${esc(tr(key))}</button>`).join('')}</div>`;
  }

  function quoteOf(m) {
    if (!m.reply_to || m.deleted_at) return '';
    const q = messages.find(x => x.id === m.reply_to);
    return `<button type="button" class="chat-quote" data-goto="${esc(m.reply_to)}">${
      q ? `<b>${esc(mine(q) ? tr('chatYou') : q.sender_name || tr('chatSomeone'))}</b> ${esc(gist(q))}` : esc(tr('chatEarlier'))}</button>`;
  }

  function facesOf(m) {
    const given = countReactions(m.reactions, me());
    return !given.length ? '' : `<div class="chat-faces">${given.map(r => {
      const names = r.who.map(who).join(', ');
      return `<button type="button" class="chat-given${r.mine ? ' on' : ''}" data-react="${esc(r.emoji)}" aria-pressed="${r.mine}" title="${esc(names)}" aria-label="${esc(r.emoji + ' ' + names)}">${esc(r.emoji)}${r.who.length > 1 ? ' ' + r.who.length : ''}</button>`;
    }).join('')}</div>`;
  }

  function lineOf(m) {
    const tool = (kind, key, sign) => `<button type="button" data-menu="${kind}" aria-label="${esc(tr(key))}" title="${esc(tr(key))}">${sign}</button>`;
    const words = m.deleted_at ? `<div class="chat-body chat-gone">${esc(tr('chatDeleted'))}</div>`
      : m.body ? `<div class="chat-body">${bodyOf(m)}</div>` : '';
    return (mine(m) ? '' : `<b>${esc(m.sender_name || tr('chatSomeone'))}</b>`) + quoteOf(m) + filesOf(m) + words
      + ((m.tagged || []).includes(me()) ? `<b class="chat-tagged">${esc(tr('chatTaggedYou'))}</b> ` : '')
      + `<span class="sub">${esc(when(m.sent_at))}${m.edited_at && !m.deleted_at ? ' · ' + esc(tr('chatEdited')) : ''}</span>`
      + (m.deleted_at ? '' : `<span class="chat-tools">${tool('react', 'chatReact', '🙂')}${tool('more', 'chatMore', '⋯')}</span>`)
      + facesOf(m) + menuOf(m);
  }

  /** Changes only the lines that changed, so a recording that is playing plays on. */
  function putLines(box) {
    const rows = messages.map(m => ({ id: m.id, cls: 'chat-line' + (mine(m) ? ' mine' : ''), html: lineOf(m) }));
    if (!rows.length || !box.querySelector?.('.chat-line')) {
      box.innerHTML = rows.map(r => `<div class="${r.cls}" data-id="${esc(r.id)}">${r.html}</div>`).join('')
        || `<div class="empty">${esc(tr('chatNothingYet'))}</div>`;
      [...box.children || []].forEach((el, i) => { el._html = rows[i]?.html; });
      return;
    }
    const old = new Map([...box.children].map(el => [el.dataset.id, el]));
    let at = box.firstElementChild;
    for (const r of rows) {
      let el = old.get(r.id);
      old.delete(r.id);
      if (!el) { el = document.createElement('div'); el.className = r.cls; el.dataset.id = r.id; }
      if (el._html !== r.html) { el.innerHTML = r.html; el._html = r.html; }
      if (el === at) at = at.nextElementSibling; else box.insertBefore(el, at);
    }
    old.forEach(el => el.remove());
  }

  /** Puts a link behind every picture, recording and document on show. */
  async function hydrate() {
    const box = $('chatLines');
    const paths = messages.flatMap(m => m.deleted_at ? [] : (m.files || []).map(f => f.path));
    if (!paths.length) return;
    const atEnd = isAtEnd(box);
    const put = () => {
      box.querySelectorAll('[data-file]').forEach(el => {
        const url = links.get(el.dataset.file);
        if (url && !el.getAttribute('src')) el.src = url;
      });
      box.querySelectorAll('[data-save]').forEach(el => {
        const url = links.get(el.dataset.save);
        // A PDF opens in a tab of its own; anything else is saved under its name.
        if (url) el.href = /\.pdf$/i.test(el.dataset.name) ? url : saveLink(url, el.dataset.name);
      });
    };
    put();
    try { await links.fetch(paths); } catch { return; } // the names are there; the next look tries again
    put();
    if (atEnd) box.scrollTop = box.scrollHeight;
  }

  function paintAbout() {
    $('chatAbout').style.display = about ? '' : 'none';
    $('chatAbout').innerHTML = about ? `<span><b>${esc(tr(about.kind === 'edit' ? 'chatEditing' : 'chatReplying'))}</b> ${esc(gist(about.m))}</span>
      <button type="button" class="btn btn-ghost" data-drop-about aria-label="${esc(tr('chatCancel'))}">✕</button>` : '';
    $('chatAttach').disabled = $('chatMic').disabled = about?.kind === 'edit';
  }

  function paintPending() {
    $('chatPending').style.display = pending.length ? '' : 'none';
    $('chatPending').innerHTML = pending.map(p => {
      const kind = p.url ? kindOf(p.type) : 'file';
      const shown = kind === 'image' ? `<img src="${esc(p.url)}" alt="">`
        : kind === 'audio' ? `<audio controls src="${esc(p.url)}"></audio>` : '<span aria-hidden="true">📄</span>';
      return `<span class="chat-wait">${shown}<span class="chat-wait-name">${esc(p.name)}</span><button type="button" data-unpick="${p.n}" aria-label="${esc(tr('chatRemoveFile') + ' ' + p.name)}">✕</button></span>`;
    }).join('');
  }

  /** "Cal is typing", or who has read my last message. */
  function paintLive() {
    const names = [...typing].filter(([, until]) => until > Date.now()).map(([id]) => who(id));
    clearTimeout(typingTimer);
    if (names.length) {
      $('chatLive').textContent = tr(names.length > 1 ? 'chatTypingMany' : 'chatTyping', names.join(', '));
      typingTimer = setTimeout(paintLive, 1500);
      return;
    }
    const last = messages[messages.length - 1];
    const by = last && mine(last) && !last.deleted_at
      ? seen.filter(s => Date.parse(s.read_at) >= Date.parse(last.sent_at)).map(s => who(s.id)) : [];
    $('chatLive').textContent = !by.length ? ''
      : people.length > 1 && by.length >= people.length ? tr('chatSeenAll') : tr('chatSeen', by.join(', '));
  }

  /** The names that fit what is typed after an @, as buttons above the box. */
  function paintTags() {
    const box = $('chatText'), typed = open ? tagBeingTyped(box.value, box.selectionStart) : null;
    const fits = typed === null ? []
      : people.filter(p => p.name && p.name.toLowerCase().startsWith(typed.toLowerCase())).slice(0, 5);
    $('chatTags').style.display = fits.length ? '' : 'none';
    $('chatTags').innerHTML = fits.map(p =>
      `<button type="button" class="btn btn-ghost" data-tag="${esc(p.name)}">@${esc(p.name)}</button>`).join('');
  }

  function putTag(name) {
    const box = $('chatText'), cursor = box.selectionStart, typed = tagBeingTyped(box.value, cursor);
    if (typed === null) return;
    const start = cursor - typed.length;
    box.value = box.value.slice(0, start) + name + ' ' + box.value.slice(cursor);
    box.focus();
    box.setSelectionRange(start + name.length + 1, start + name.length + 1);
    paintTags();
  }

  function paintPeople() {
    // Nobody to write to, or a server that cannot say who: no button.
    $('chatNew').style.display = team.length ? '' : 'none';
    $('chatPeople').innerHTML = team.map(p =>
      `<label><input type="checkbox" value="${esc(p.id)}"> ${esc(p.name || tr('chatSomeone'))}</label>`).join('');
  }

  async function peopleIn(key) {
    const { data, error } = await db.rpc('crew_chat_people', { p_chat: key === TEAM ? null : key });
    return error || !Array.isArray(data) ? [] : data;
  }

  async function startPrivate() {
    const picked = [...$('chatPeople').querySelectorAll('input:checked')].map(i => i.value);
    if (!picked.length) { note(tr('chatPickSomebody')); return; }
    $('chatStartPrivate').disabled = true;
    let data, error;
    try { ({ data, error } = await db.rpc('start_crew_chat', { p_people: picked })); }
    catch (e) { error = e; }
    $('chatStartPrivate').disabled = false;
    if (error || !data) { note(tr('chatStartFailed')); return; }
    note('');
    $('chatPicker').style.display = 'none';
    await refresh(); // its name
    await openChat(data);
  }

  function paintThread() {
    $('chatThread').style.display = open ? '' : 'none';
    $('chatPick').style.display = open ? 'none' : '';
    if (!open) return;
    $('chatTitle').textContent = nameOf(open);
    $('chatWho').textContent = tr(open === TEAM ? 'chatWhoTeam' : isPrivate(open) ? 'chatWhoPrivate' : 'chatWhoJob');
    const c = chats.find(x => keyOf(x) === open);
    $('chatMute').textContent = tr(c?.muted ? 'chatUnmute' : 'chatMute');
    $('chatMute').style.display = c ? '' : 'none';
    $('chatOlder').style.display = messages.length >= PAGE && !all ? '' : 'none';
    const box = $('chatLines');
    const atEnd = isAtEnd(box);
    putLines(box);
    paintAbout();
    paintPending();
    paintLive();
    hydrate();
    if (atEnd) box.scrollTop = box.scrollHeight;
  }

  async function refresh() {
    const { data, error } = await db.rpc('crew_chat_list');
    // "No such function" is a database without the chat; anything else is the line.
    noChat = !!error && NO_SUCH_FUNCTION.includes(String(error.code));
    if (error || !Array.isArray(data)) return false;
    chats = data;
    paintBadge();
    paintList();
    return true;
  }

  async function load(key, toEnd) {
    const turn = ++loadSeq;
    let q = db.from('crew_messages').select('*')
      .eq('company_id', company());
    q = key === TEAM ? q.is('job_sync_id', null) : q.eq('job_sync_id', key);
    if (since) q = q.gte('sent_at', since);
    const { data, error } = await q.order('sent_at', { ascending: false }).limit(since ? MOST : PAGE);
    if (turn !== loadSeq || key !== open) return; // another chat was opened meanwhile
    if (error) { note(tr('chatReadFailed')); return; }
    // Only its own complaint: "not sent" has to outlive the next look.
    if ($('chatMsg').textContent === tr('chatReadFailed')) note('');
    const oldest = data[data.length - 1]?.sent_at;
    // Opened up further back than one answer holds: what is older stays as it was read.
    const before = data.length >= MOST ? messages.filter(m => m.sent_at < oldest) : [];
    messages = [...before, ...data.reverse()];
    paintThread();
    if (toEnd) $('chatLines').scrollTop = $('chatLines').scrollHeight;
    const newest = messages[messages.length - 1];
    readSeen(key);
    if (!newest || !onScreen()) return;
    const { error: readError } = await db.rpc('mark_crew_chat_read',
      { p_job_sync_id: key === TEAM ? null : key, p_upto: newest.sent_at });
    if (readError) return;
    if (markedRead !== newest.sent_at && !mine(newest)) tell('seen');
    markedRead = newest.sent_at;
    chats = chats.map(c => keyOf(c) === key ? { ...c, unread: 0, tagged: false } : c);
    paintBadge();
    paintList();
  }

  async function openChat(key) {
    if (key !== open) {
      keepDraft();
      visit++;
      note('');
      open = key; messages = []; people = []; failedId = null; since = null; all = false; seen = []; markedRead = '';
      about = null; menu = null; typing = new Map();
      forget();
      closeFind();
      if (recording) stopRecording(false);
      listen(key);
      peopleIn(key).then(list => { if (key === open) { people = list; paintThread(); } });
      $('chatText').value = '';
      putBack(key);
    }
    paintList();
    paintThread();
    await load(key, true);
    $('chatText').focus();
  }

  // ---------- what only passes by: typing, seen ----------
  function listen(key) {
    if (live) db.removeChannel(live);
    liveOk = false;
    const ch = live = db.channel(`crewchat:${company()}:${key}`, { config: { private: true, broadcast: { self: false } } });
    ch.on('broadcast', { event: 'typing' }, ({ payload }) => {
      // Only somebody who is in this chat.
      if (key !== open || !people.some(p => p.id === payload?.id)) return;
      typing.set(payload.id, Date.now() + 6000);
      paintLive();
    });
    ch.on('broadcast', { event: 'seen' }, () => { if (key === open) readSeen(key); });
    ch.subscribe(state => { if (ch === live) liveOk = state === 'SUBSCRIBED'; });
  }
  function tell(event) {
    if (live && liveOk) Promise.resolve(live.send({ type: 'broadcast', event, payload: { id: me() } })).catch(() => {});
  }
  function sayTyping() {
    if (!$('chatText').value.trim() || Date.now() - saidTyping < 3000) return;
    saidTyping = Date.now();
    tell('typing');
  }
  async function readSeen(key) {
    const { data, error } = await db.rpc('crew_chat_seen', { p_chat: key === TEAM ? null : key });
    if (error || !Array.isArray(data) || key !== open) return;
    seen = data;
    paintLive();
  }

  // ---------- files waiting to be sent ----------
  let counter = 0;
  function pick(p) {
    pending.push({ ...p, n: ++counter, url: /^(image|audio)\//.test(p.type) ? URL.createObjectURL(p.blob) : '' });
    paintPending();
  }
  async function pickAll(files) {
    const key = open, refused = [];
    note('');
    for (const file of files) {
      if (pending.length >= MAX_FILES) { refused.push(tr('chatFileMany', String(MAX_FILES))); break; }
      // A photo is made smaller first, so only what is still too big is refused.
      const ready = await prepare(file);
      const why = whyNot({ name: ready.name, size: ready.blob.size });
      if (key !== open) return;
      if (why) refused.push(tr(why, ready.name)); else pick(ready);
    }
    if (refused.length) note(refused.join(' '));
  }
  function dropUploaded() {
    // One that did reach the chat after all is refused by the server, and stays.
    if (uploaded.length) Promise.resolve(db.storage.from(BUCKET).remove(uploaded)).catch(() => {});
    uploaded = [];
  }
  /** Lets go of what was picked, and of anything that went up for a message that never went. */
  function forget(sent) {
    pending.forEach(p => { if (p.url) URL.revokeObjectURL(p.url); });
    pending = [];
    if (sent) uploaded = []; else dropUploaded();
    paintPending();
  }
  function unpick(n) {
    pending.filter(p => p.n === n && p.url).forEach(p => URL.revokeObjectURL(p.url));
    pending = pending.filter(p => p.n !== n);
    paintPending();
  }

  function paintMic(label) {
    $('chatMic').textContent = label;
    $('chatMic').setAttribute('aria-label', tr(recording ? 'chatRecordStop' : 'chatRecord'));
    $('chatMic').setAttribute('title', tr(recording ? 'chatRecordStop' : 'chatRecord'));
  }
  async function toggleRecording() {
    if (recording) { await stopRecording(true); return; }
    if (pending.length >= MAX_FILES) { note(tr('chatFileMany', String(MAX_FILES))); return; }
    const key = open;
    let rec;
    try { rec = await startRecording(); } catch { note(tr('chatNoMic')); return; }
    if (key !== open || recording) { rec.stop(); return; }
    note('');
    recording = rec;
    const tick = () => {
      const ms = Date.now() - rec.began;
      paintMic('⏹ ' + lengthText(ms));
      if (ms >= LONGEST_RECORDING) stopRecording(true);
    };
    tick();
    recordTimer = setInterval(tick, 500);
  }
  async function stopRecording(keep) {
    const rec = recording;
    recording = null;
    clearInterval(recordTimer);
    paintMic('🎤');
    const got = await rec.stop();
    if (keep && got) pick(got);
  }

  /** The files of one message, put where the server will look for them. Throws when one did not go. */
  async function upload(id, key, list, went) {
    const out = [];
    for (const [i, p] of list.entries()) {
      const path = [company(), key, me(), id, pathName(i, p.name)].join('/');
      const { error } = await db.storage.from(BUCKET).upload(path, p.blob, { contentType: p.type, upsert: false });
      // Already there: an earlier try put it there and lost the answer.
      if (error && !/exists|duplicate/i.test(error.message || '')) throw error;
      if (!went.includes(path)) went.push(path);
      out.push({ path, name: p.name, ...(p.w ? { w: p.w, h: p.h } : {}), ...(p.ms ? { ms: Math.round(p.ms) } : {}) });
    }
    return out;
  }

  /** What is in the box of the chat being left, half written or refused, stays with that chat. */
  function keepDraft() {
    // Words being changed are still in their message: what is kept is the box as it was before Edit.
    const editing = about?.kind === 'edit';
    const text = editing ? held?.text ?? '' : $('chatText').value;
    const answering = editing ? held?.about ?? null : about;
    held = null;
    // A message on its way speaks for itself (send).
    if (!open || (sending && sendingIn === visit) || (!text.trim() && !pending.length)) return;
    // Still the message that failed: the same id, in case it arrived and only the answer was lost.
    const same = failedId && failedText === text.trim() && failedFiles === pending.map(p => p.n).join();
    unsent.set(open, [...(unsent.get(open) || []), { id: same ? failedId : null, text, list: [...pending], went: [], about: answering }]);
  }

  /** The edit is over (saved, cancelled, or left for a reply): the box as it was before it. */
  function unhold() {
    $('chatText').value = held?.text ?? '';
    about = held?.about ?? null;
    held = null;
  }

  /** The first thing written in a chat that never went goes back in its box, ready to send. */
  function putBack(key) {
    const [u, ...rest] = unsent.get(key) || [];
    if (!u) return;
    if (rest.length) unsent.set(key, rest); else unsent.delete(key);
    $('chatText').value = u.text;
    about = u.about;
    u.list.forEach(pick);
    failedId = u.id; failedText = u.text.trim(); failedFiles = pending.map(p => p.n).join();
    uploaded = u.went;
  }

  async function send() {
    if (recording) await stopRecording(true);
    const text = $('chatText').value.trim();
    if (!open || sending) return;
    if (about?.kind === 'edit') { await saveEdit(text); return; }
    if (!text && !pending.length) return;
    const key = open, as = me(), here = visit, list = [...pending], picked = list.map(p => p.n).join(), answering = about, answers = about?.m.id;
    sending = true;
    sendingIn = here;
    $('chatSend').disabled = true;
    if (list.length) note(tr('chatUploading'), true);
    // The same words and files again after a lost answer are the same message.
    const again = failedId && failedText === text && failedFiles === picked;
    if (!again) dropUploaded();
    // This message's own files from here on: leaving the chat while it is on its
    // way must not take them away from under it.
    const went = uploaded;
    uploaded = [];
    const id = again ? failedId : crypto.randomUUID();
    const tags = tagsIn(text, people);
    let error;
    try {
      const files = await upload(id, key, list, went);
      ({ error } = await db.rpc('send_crew_message',
        { p_id: id, p_job_sync_id: key === TEAM ? null : key, p_body: text.slice(0, MAX),
          // Left out when empty, so a server without them still takes the message.
          ...(tags.length ? { p_tagged: tags } : {}),
          ...(files.length ? { p_files: files } : {}),
          ...(answers ? { p_reply_to: answers } : {}) }));
    } catch (e) { error = e; }
    sending = false;
    $('chatSend').disabled = false;
    if (error && here !== visit) {
      if (!open || me() !== as) return; // signed out meanwhile
      unsent.set(key, [{ id, text, list, went, about: answering }, ...(unsent.get(key) || [])]);
      // Back in that chat already, with nothing else begun: straight into the box.
      if (key === open && !$('chatText').value.trim() && !pending.length) { putBack(key); paintThread(); }
      note(tr('chatSendFailedIn', nameOf(key)));
      return;
    }
    if (error) {
      failedId = id; failedText = text; failedFiles = picked; uploaded = went;
      note(tr(error.code === '42501' ? 'chatNotIn' : 'chatSendFailed'));
      return; // the words and the files stay where they are
    }
    if (here === visit) failedId = null;
    if (key === open) {
      $('chatTags').style.display = 'none';
      note('');
      if ($('chatText').value.trim() === text) $('chatText').value = '';
      if (about?.m.id === answers) about = null;
      // Something picked while this was on its way is for the next one.
      list.forEach(p => unpick(p.n));
      // Something else written here earlier that never went: its turn.
      if (!$('chatText').value.trim() && !pending.length && !about) putBack(key);
      await load(key, true);
    }
    await refresh();
  }

  // ---------- one message: react, reply, copy, pass on, edit, delete ----------
  /** The server's new version of a message, in its place. */
  function replace(m) {
    if (m?.id) messages = messages.map(x => x.id === m.id ? m : x);
    paintThread();
  }
  /** Asks the server to change one, and says so when it did not. Null when it did not. */
  async function change(name, args, why = () => 'chatChangeFailed') {
    let data, error;
    try { ({ data, error } = await db.rpc(name, args)); } catch (e) { error = e; }
    note(error ? tr(why(error)) : '');
    return error ? null : data;
  }

  async function react(m, emoji) {
    menu = null;
    const now = (m.reactions || {})[me()] === emoji ? null : emoji; // the same one again takes it back
    replace(await change('react_to_crew_message', { p_id: m.id, p_emoji: now }));
  }

  async function saveEdit(text) {
    const m = about.m;
    if (!text && !(m.files || []).length) return;
    sending = true;
    $('chatSend').disabled = true;
    const next = await change('edit_crew_message', { p_id: m.id, p_body: text.slice(0, MAX), p_tagged: tagsIn(text, people) },
      e => e.code === '22023' ? 'chatEditLate' : 'chatChangeFailed');
    sending = false;
    $('chatSend').disabled = false;
    if (!next) return;
    if (about?.kind === 'edit' && about.m.id === m.id) unhold();
    replace(next);
    await refresh();
  }

  async function remove(m) {
    if (!(await confirm({ title: tr('chatDeleteAsk'), body: tr('chatDeleteBody'), confirmLabel: tr('chatDelete'), danger: true }))) return;
    const gone = await change('delete_crew_message', { p_id: m.id });
    if (!gone) return;
    // Nobody can open them from here on; this frees the room they took.
    const paths = (m.files || []).map(f => f.path);
    if (paths.length) Promise.resolve(db.storage.from(BUCKET).remove(paths)).catch(() => {});
    if (about?.m.id === m.id) dropAbout();
    replace(gone);
    await refresh();
  }

  let passing = null;
  function askWhere(m) {
    passing = m;
    $('chatForwardList').innerHTML = chats.map(c =>
      `<button type="button" class="chat-row" data-to="${esc(keyOf(c))}"><span class="chat-name">${esc(nameOf(keyOf(c)))}</span></button>`).join('');
    $('chatForwardDlg').showModal();
  }
  async function passOn(key) {
    const m = passing;
    passing = null;
    $('chatForwardDlg').close();
    if (!m) return;
    const id = crypto.randomUUID(), files = [], store = db.storage.from(BUCKET);
    let error;
    try {
      // Its own copy: deleting one message must not empty the other.
      for (const [i, f] of (m.files || []).entries()) {
        const path = [company(), key, me(), id, pathName(i, f.name)].join('/');
        const { error: e } = await store.copy(f.path, path);
        if (e) throw e;
        files.push({ path, name: f.name, ...(f.w ? { w: f.w, h: f.h } : {}), ...(f.ms ? { ms: f.ms } : {}) });
      }
      ({ error } = await db.rpc('send_crew_message', { p_id: id, p_job_sync_id: key === TEAM ? null : key,
        p_body: m.body || '', ...(files.length ? { p_files: files } : {}) }));
    } catch (e) { error = e; }
    if (error) {
      if (files.length) Promise.resolve(store.remove(files.map(f => f.path))).catch(() => {});
      note(tr('chatForwardFailed'));
      return;
    }
    await refresh();
    await openChat(key);
  }

  async function act(m, what) {
    menu = null;
    if (what === 'reply' || what === 'edit') {
      if (what === 'edit') {
        // A second Edit keeps the draft from before the first.
        if (about?.kind !== 'edit') held = { text: $('chatText').value, about };
        $('chatText').value = m.body;
      } else if (about?.kind === 'edit') unhold();
      about = { kind: what, m };
      paintThread();
      $('chatText').focus();
      return;
    }
    paintThread();
    if (what === 'copy') await navigator.clipboard.writeText(m.body).catch(() => note(tr('chatChangeFailed')));
    if (what === 'forward') askWhere(m);
    if (what === 'delete') await remove(m);
  }

  function dropAbout() {
    if (about?.kind === 'edit') unhold(); else about = null;
    paintAbout();
  }

  // ---------- further back, and looking for something ----------
  const rowsIn = (key, what = '*') => {
    const q = db.from('crew_messages').select(what).eq('company_id', company());
    return key === TEAM ? q.is('job_sync_id', null) : q.eq('job_sync_id', key);
  };

  async function older() {
    const key = open, first = messages[0];
    if (!first) return;
    const { data, error } = await rowsIn(key).lt('sent_at', first.sent_at).order('sent_at', { ascending: false }).limit(PAGE);
    if (key !== open) return;
    if (error) { note(tr('chatReadFailed')); return; }
    all = data.length < PAGE;
    if (data.length) since = data[data.length - 1].sent_at;
    const box = $('chatLines'), fromEnd = box.scrollHeight - box.scrollTop;
    const have = new Set(messages.map(m => m.id));
    messages = [...data.reverse().filter(m => !have.has(m.id)), ...messages];
    paintThread();
    box.scrollTop = box.scrollHeight - fromEnd; // what was being read stays put
  }

  async function goTo(id) {
    const key = open;
    if (!messages.some(m => m.id === id)) {
      const { data } = await rowsIn(key, 'sent_at').eq('id', id).limit(1);
      if (key !== open) return;
      if (!data?.[0]) { note(tr('chatGoneFar')); return; }
      since = data[0].sent_at;
      all = false;
      await load(key, false);
    }
    const el = [...$('chatLines').children].find(x => x.dataset.id === id);
    if (!el) { if (key === open) note(tr('chatGoneFar')); return; }
    el.scrollIntoView({ block: 'center' });
    el.classList.add('found');
    setTimeout(() => el.classList.remove('found'), 2000);
  }

  function closeFind() {
    searchSeq++;
    $('chatFindBar').style.display = 'none';
    $('chatFound').style.display = 'none';
    $('chatFindText').value = '';
  }
  async function find() {
    const words = $('chatFindText').value.trim(), key = open, turn = ++searchSeq;
    if (words.length < 2) { $('chatFound').style.display = 'none'; return; }
    const { data, error } = await rowsIn(key).ilike('body', '%' + words.replace(/[\\%_]/g, '\\$&') + '%')
      .order('sent_at', { ascending: false }).limit(50);
    if (turn !== searchSeq || key !== open) return;
    $('chatFound').style.display = '';
    $('chatFound').innerHTML = error ? esc(tr('chatReadFailed')) : data.map(m =>
      `<button type="button" class="chat-row" data-found="${esc(m.id)}"><span class="chat-name">${esc(mine(m) ? tr('chatYou') : m.sender_name || tr('chatSomeone'))}</span><span class="sub">${esc(when(m.sent_at))}</span><span class="sub chat-last">${esc(gist(m))}</span></button>`).join('')
      || `<div class="empty">${esc(tr('chatFoundNone'))}</div>`;
  }

  async function toggleMute() {
    const key = open, c = chats.find(x => keyOf(x) === key);
    if (!c) return;
    if (await change('mute_crew_chat', { p_chat: key === TEAM ? null : key, p_muted: !c.muted }) === null && $('chatMsg').textContent) return;
    await refresh();
    paintThread();
  }

  /** A picture as large as the window. */
  function view(path) {
    const url = links.get(path), f = messages.flatMap(m => m.files || []).find(x => x.path === path);
    if (!url) return;
    $('chatViewImg').src = url;
    $('chatViewImg').alt = f?.name || '';
    $('chatViewSave').href = saveLink(url, f?.name || 'photo.jpg');
    $('chatViewDlg').showModal();
  }

  async function lookAgain() {
    await refresh();
    if (open && onScreen()) await load(open, false);
  }

  /** After sign-in. A server without the chat leaves the tab hidden. A read
      that failed for any other reason (the line, a timeout, a laptop waking)
      is asked again, later each time: it used to be taken for "no chat" and
      the tab stayed hidden until the page was reloaded. */
  async function start() {
    stop();
    return begin(starts, 0);
  }

  async function begin(mine, tries) {
    if (!company()) return false;
    let there = false;
    try { there = await refresh(); } catch (e) { noChat = false; }
    if (mine !== starts) return false;       // signed out, or started again, meanwhile
    if (!there) {
      if (!noChat) {
        again = setTimeout(() => begin(mine, tries + 1).catch(e => console.error('crew chat did not start:', e)), retryIn(tries));
        again.unref?.();
      }
      return false;
    }
    onAvailable(true);
    peopleIn(TEAM).then(list => { team = list; paintPeople(); });
    channel = db.channel('crew-chat')
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'crew_messages', filter: 'company_id=eq.' + company() }, lookAgain)
      .subscribe();
    // The live feed can drop on a laptop that slept; this catches up.
    timer = setInterval(() => { if (!document.hidden) lookAgain(); }, 5 * 60000);
    return true;
  }

  function stop() {
    onAvailable(false);
    starts++; clearTimeout(again); again = null;
    if (channel) db.removeChannel(channel);
    if (live) db.removeChannel(live);
    if (recording) stopRecording(false);
    clearInterval(timer);
    clearTimeout(typingTimer);
    forget();
    unsent.clear(); visit++; // the next person to sign in here sees none of it
    links.clear();
    live = null; liveOk = false; about = null; held = null; menu = null; since = null; seen = []; typing = new Map();
    channel = null; chats = []; open = null; messages = []; team = []; people = [];
  }

  $('chatList').addEventListener('click', e => {
    const b = e.target.closest('[data-chat]');
    if (b) openChat(b.dataset.chat);
  });
  $('chatStart').addEventListener('change', e => { if (e.target.value) openChat(e.target.value); });
  $('chatNew').addEventListener('click', () => {
    const show = $('chatPicker').style.display === 'none';
    $('chatPicker').style.display = show ? '' : 'none';
    if (show) paintPeople();
  });
  $('chatStartPrivate').addEventListener('click', startPrivate);
  $('chatText').addEventListener('input', () => { paintTags(); sayTyping(); });
  $('chatText').addEventListener('click', paintTags);
  $('chatTags').addEventListener('click', e => {
    const b = e.target.closest('[data-tag]');
    if (b) putTag(b.dataset.tag);
  });
  $('chatForm').addEventListener('submit', e => { e.preventDefault(); send(); });
  $('chatAttach').addEventListener('click', () => $('chatFile').click());
  $('chatFile').addEventListener('change', e => { const files = [...e.target.files]; e.target.value = ''; pickAll(files); });
  $('chatText').addEventListener('paste', e => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.length && about?.kind !== 'edit') { e.preventDefault(); pickAll(files); }
  });
  $('chatThread').addEventListener('dragover', e => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  $('chatThread').addEventListener('drop', e => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    if (about?.kind !== 'edit') pickAll([...e.dataTransfer.files]);
  });
  $('chatMic').addEventListener('click', toggleRecording);
  $('chatPending').addEventListener('click', e => {
    const b = e.target.closest('[data-unpick]');
    if (b) unpick(Number(b.dataset.unpick));
  });
  $('chatAbout').addEventListener('click', e => { if (e.target.closest('[data-drop-about]')) dropAbout(); });
  $('chatLines').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.view) { view(b.dataset.view); return; }
    if (b.dataset.goto) { goTo(b.dataset.goto); return; }
    const id = b.closest('.chat-line')?.dataset.id, m = messages.find(x => x.id === id);
    if (!m) return;
    if (b.dataset.react) { react(m, b.dataset.react); return; }
    if (b.dataset.act) { act(m, b.dataset.act); return; }
    if (!b.dataset.menu) return;
    const kind = b.dataset.menu, again = menu?.id === id && menu.kind === kind;
    menu = again ? null : { id, kind };
    paintThread();
    const line = [...$('chatLines').children].find(x => x.dataset.id === id);
    line?.querySelector(again ? `[data-menu="${kind}"]` : '.chat-menu button')?.focus();
    line?.querySelector('.chat-menu')?.scrollIntoView({ block: 'nearest' });
  });
  $('chatOlder').addEventListener('click', older);
  $('chatMute').addEventListener('click', toggleMute);
  $('chatFind').addEventListener('click', () => {
    if ($('chatFindBar').style.display !== 'none') { closeFind(); return; }
    $('chatFindBar').style.display = '';
    $('chatFindText').focus();
  });
  let findTimer = null;
  $('chatFindText').addEventListener('input', () => { clearTimeout(findTimer); findTimer = setTimeout(find, 300); });
  $('chatFound').addEventListener('click', e => {
    const b = e.target.closest('[data-found]');
    if (b) { closeFind(); goTo(b.dataset.found); }
  });
  $('chatForwardList').addEventListener('click', e => { const b = e.target.closest('[data-to]'); if (b) passOn(b.dataset.to); });
  // Enter sends, Shift+Enter makes a new line. Not while an accent is being composed.
  $('chatText').addEventListener('keydown', e => {
    if (e.key === 'Escape' && about) { e.preventDefault(); dropAbout(); }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });
  document.addEventListener('visibilitychange', () => { if (channel && onScreen()) lookAgain(); });

  return { start, stop, opened: lookAgain, repaint: () => { paintBadge(); paintList(); paintPeople(); paintThread(); } };
}
