/**
 * Crew chat in the office: the team chat, one chat per job, and private chats
 * with the people somebody picks (supabase_r91_chat_people.sql).
 *
 * The same chats the phones have (supabase_r90_crew_chat.sql decides who is in
 * which). The tab stays hidden until the server answers crew_chat_list(), so a
 * database without the chat shows nothing rather than a broken page.
 *
 * Everything the page owns is handed in, so tests/crew-chat-office.test.mjs
 * runs this against a fake page.
 */
const TEAM = 'team';
const MAX = 2000;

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

export function createCrewChat({ db, $, tr, esc, me, company, jobs, dateLocale, onAvailable }) {
  let chats = [], open = null, messages = [], channel = null, timer = null;
  let failedId = null;       // the id of a send whose answer never came, used again on the retry
  let failedText = '', sending = false, loadSeq = 0;
  let team = [], people = [];  // everybody else here; everybody else in the open chat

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

  function note(text) {
    $('chatMsg').className = text ? 'msg err' : 'msg';
    $('chatMsg').textContent = text || '';
  }

  function paintBadge() {
    const n = chats.reduce((sum, c) => sum + Number(c.unread || 0), 0);
    $('chatUnread').style.display = n ? '' : 'none';
    $('chatUnread').textContent = n > 99 ? '99+' : String(n);
    $('chatUnread').title = tr('mailUnreadTitle', String(n));
  }

  function paintList() {
    $('chatStart').setAttribute('aria-label', tr('chatStartJob'));
    $('chatText').setAttribute('aria-label', tr('chatWrite'));
    $('chatList').innerHTML = chats.map(c => {
      const key = keyOf(c), n = Number(c.unread || 0);
      const who = c.last_sender_id && c.last_sender_id === me() ? tr('chatYou') : (c.last_sender || tr('chatSomeone'));
      return `<button type="button" class="chat-row${key === open ? ' on' : ''}" data-chat="${esc(key)}"${key === open ? ' aria-current="true"' : ''}>
        <span class="chat-name">${esc(nameOf(key))}</span>${n ? `<span class="pill mail-badge">${n > 99 ? '99+' : n}</span>` : ''}${c.tagged ? `<b class="chat-tagged">${esc(tr('chatTaggedYou'))}</b>` : ''}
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

  /** The words, with the names it tags in bold. Escaped first, names included. */
  function bodyOf(m) {
    let html = esc(m.body);
    for (const p of people) {
      if (p.name && (m.tagged || []).includes(p.id)) html = html.split(esc('@' + p.name)).join(`<b>${esc('@' + p.name)}</b>`);
    }
    return html;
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
    const box = $('chatLines');
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    box.innerHTML = messages.map(m => {
      const mine = m.sender_id && m.sender_id === me();
      return `<div class="chat-line${mine ? ' mine' : ''}">${mine ? '' : `<b>${esc(m.sender_name || tr('chatSomeone'))}</b>`}
        <div class="chat-body">${bodyOf(m)}</div>${(m.tagged || []).includes(me()) ? `<b class="chat-tagged">${esc(tr('chatTaggedYou'))}</b> ` : ''}<span class="sub">${esc(when(m.sent_at))}</span></div>`;
    }).join('') || `<div class="empty">${esc(tr('chatNothingYet'))}</div>`;
    if (atEnd) box.scrollTop = box.scrollHeight;
  }

  async function refresh() {
    const { data, error } = await db.rpc('crew_chat_list');
    if (error || !Array.isArray(data)) return false;
    chats = data;
    paintBadge();
    paintList();
    return true;
  }

  async function load(key, toEnd) {
    const mine = ++loadSeq;
    let q = db.from('crew_messages').select('*')
      .eq('company_id', company());
    q = key === TEAM ? q.is('job_sync_id', null) : q.eq('job_sync_id', key);
    const { data, error } = await q.order('sent_at', { ascending: false }).limit(200);
    if (mine !== loadSeq || key !== open) return; // another chat was opened meanwhile
    if (error) { note(tr('chatReadFailed')); return; }
    note('');
    messages = data.reverse();
    paintThread();
    if (toEnd) $('chatLines').scrollTop = $('chatLines').scrollHeight;
    const newest = messages[messages.length - 1];
    if (!newest || !onScreen()) return;
    const { error: readError } = await db.rpc('mark_crew_chat_read',
      { p_job_sync_id: key === TEAM ? null : key, p_upto: newest.sent_at });
    if (readError) return;
    chats = chats.map(c => keyOf(c) === key ? { ...c, unread: 0, tagged: false } : c);
    paintBadge();
    paintList();
  }

  async function openChat(key) {
    if (key !== open) {
      open = key; messages = []; people = []; failedId = null;
      peopleIn(key).then(list => { if (key === open) { people = list; paintThread(); } });
      $('chatText').value = '';
    }
    paintList();
    paintThread();
    await load(key, true);
    $('chatText').focus();
  }

  async function send() {
    const text = $('chatText').value.trim();
    if (!text || !open || sending) return;
    const key = open;
    sending = true;
    $('chatSend').disabled = true;
    // The same words again after a lost answer are the same message.
    const id = failedId && failedText === text ? failedId : crypto.randomUUID();
    const tags = tagsIn(text, people);
    let error;
    try {
      ({ error } = await db.rpc('send_crew_message',
        { p_id: id, p_job_sync_id: key === TEAM ? null : key, p_body: text.slice(0, MAX),
          // Left out when empty, so a server without tags still takes the message.
          ...(tags.length ? { p_tagged: tags } : {}) }));
    } catch (e) { error = e; }
    sending = false;
    $('chatSend').disabled = false;
    if (error) {
      failedId = id; failedText = text;
      if (key === open) note(tr(error.code === '42501' ? 'chatNotIn' : 'chatSendFailed'));
      return; // the words stay in the box
    }
    failedId = null;
    if (key === open) {
      $('chatTags').style.display = 'none';
      note('');
      if ($('chatText').value.trim() === text) $('chatText').value = '';
      await load(key, true);
    }
    await refresh();
  }

  async function lookAgain() {
    await refresh();
    if (open && onScreen()) await load(open, false);
  }

  /** After sign-in. Asks once; a server without the chat leaves the tab hidden. */
  async function start() {
    stop();
    if (!company() || !(await refresh())) return false;
    onAvailable(true);
    peopleIn(TEAM).then(list => { team = list; paintPeople(); });
    channel = db.channel('crew-chat')
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'crew_messages', filter: 'company_id=eq.' + company() }, lookAgain)
      .subscribe();
    // The live feed can drop on a laptop that slept; this catches up.
    timer = setInterval(() => { if (!document.hidden) lookAgain(); }, 5 * 60000);
    return true;
  }

  function stop() {
    onAvailable(false);
    if (channel) db.removeChannel(channel);
    clearInterval(timer);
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
  $('chatText').addEventListener('input', paintTags);
  $('chatText').addEventListener('click', paintTags);
  $('chatTags').addEventListener('click', e => {
    const b = e.target.closest('[data-tag]');
    if (b) putTag(b.dataset.tag);
  });
  $('chatForm').addEventListener('submit', e => { e.preventDefault(); send(); });
  // Enter sends, Shift+Enter makes a new line. Not while an accent is being composed.
  $('chatText').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });
  document.addEventListener('visibilitychange', () => { if (channel && onScreen()) lookAgain(); });

  return { start, stop, opened: lookAgain, repaint: () => { paintBadge(); paintList(); paintPeople(); paintThread(); } };
}
