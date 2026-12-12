/**
 * Crew chat in the office: the team chat and one chat per job.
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

export function createCrewChat({ db, $, tr, esc, me, company, jobs, dateLocale, onAvailable }) {
  let chats = [], open = null, messages = [], channel = null, timer = null;
  let failedId = null;       // the id of a send whose answer never came, used again on the retry
  let failedText = '', sending = false, loadSeq = 0;

  const keyOf = c => c.job_sync_id || TEAM;
  const jobOf = key => jobs().find(j => j.sync_id === key);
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
        <span class="chat-name">${esc(nameOf(key))}</span>${n ? `<span class="pill mail-badge">${n > 99 ? '99+' : n}</span>` : ''}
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

  function paintThread() {
    $('chatThread').style.display = open ? '' : 'none';
    $('chatPick').style.display = open ? 'none' : '';
    if (!open) return;
    $('chatTitle').textContent = nameOf(open);
    $('chatWho').textContent = tr(open === TEAM ? 'chatWhoTeam' : 'chatWhoJob');
    const box = $('chatLines');
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    box.innerHTML = messages.map(m => {
      const mine = m.sender_id && m.sender_id === me();
      return `<div class="chat-line${mine ? ' mine' : ''}">${mine ? '' : `<b>${esc(m.sender_name || tr('chatSomeone'))}</b>`}
        <div class="chat-body">${esc(m.body)}</div><span class="sub">${esc(when(m.sent_at))}</span></div>`;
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
    let q = db.from('crew_messages').select('id,job_sync_id,sender_id,sender_name,body,sent_at')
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
    chats = chats.map(c => keyOf(c) === key ? { ...c, unread: 0 } : c);
    paintBadge();
    paintList();
  }

  async function openChat(key) {
    if (key !== open) {
      open = key; messages = []; failedId = null;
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
    let error;
    try {
      ({ error } = await db.rpc('send_crew_message',
        { p_id: id, p_job_sync_id: key === TEAM ? null : key, p_body: text.slice(0, MAX) }));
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
    channel = null; chats = []; open = null; messages = [];
  }

  $('chatList').addEventListener('click', e => {
    const b = e.target.closest('[data-chat]');
    if (b) openChat(b.dataset.chat);
  });
  $('chatStart').addEventListener('change', e => { if (e.target.value) openChat(e.target.value); });
  $('chatForm').addEventListener('submit', e => { e.preventDefault(); send(); });
  // Enter sends, Shift+Enter makes a new line. Not while an accent is being composed.
  $('chatText').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });
  document.addEventListener('visibilitychange', () => { if (channel && onScreen()) lookAgain(); });

  return { start, stop, opened: lookAgain, repaint: () => { paintBadge(); paintList(); paintThread(); } };
}
