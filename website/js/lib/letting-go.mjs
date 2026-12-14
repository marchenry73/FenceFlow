/**
 * Letting somebody go, in the office. The phone's twin is
 * ui/employees/LeavingScreen.kt; the server's half is
 * supabase_r99_letting_somebody_go.sql.
 *
 * The login ends first, because it is the part with a hurry in it. If that does
 * not go through nothing else is touched. Then the crew record and their jobs,
 * then the record of it: last day, why, and what is still to do.
 *
 * Everything the page owns is handed in, so the tests run this against a fake page.
 */
export const LEAVE_REASONS = ['quit', 'let_go', 'laid_off', 'season_over', 'other'];
export const LEAVE_STEPS = ['uploaded', 'hours', 'final_pay', 'property', 'codes', 'paperwork'];

/** Logins that may be ended: never your own, never an owner's. */
export const endable = logins => logins.filter(l => !l.is_me && l.role !== 'OWNER');

/** Theirs, when the crew record says which; otherwise the ones nobody is linked to. */
export function whoseLogin(emp, employees, logins) {
  const can = endable(logins);
  const theirs = can.find(l => emp.profile_id && l.id === emp.profile_id) || null;
  const taken = new Set(employees.map(e => e.profile_id).filter(Boolean));
  return { theirs, unlinked: emp.profile_id ? [] : can.filter(l => !taken.has(l.id)) };
}

/** The unfinished jobs that need somebody else. The same rule as the phone's openJobsFor. */
export const openJobsOf = (emp, jobs) =>
  jobs.filter(j => emp.sync_id && j.assigned_employee_sync_id === emp.sync_id && j.status !== 'COMPLETED' && !j.deleted_at);

/** Their places as extra crew on unfinished jobs. Nobody takes these over: the job has its lead. */
export const extraPlacesOf = (emp, assignments, jobs) => {
  const open = new Set(jobs.filter(j => j.status !== 'COMPLETED' && !j.deleted_at).map(j => String(j.sync_id)));
  return (assignments || []).filter(a => emp.sync_id && a.kind === 'CREW' && !a.ended_at
    && String(a.employee_sync_id) === String(emp.sync_id) && open.has(String(a.job_sync_id)));
};

/** What somebody whose login was ended reads in place of the office. */
export function endedNoticeHtml(n, { tr, esc, dateLocale }) {
  const who = n.company_name || tr('lgTheCompany');
  const on = n.removed_at ? new Date(n.removed_at).toLocaleDateString(dateLocale(), { dateStyle: 'long' }) : '';
  const contact = [
    n.phone && `<a class="btn btn-grey" href="tel:${esc(String(n.phone).replace(/[^\d+]/g, ''))}">${esc(tr('lgCall', n.phone))}</a>`,
    n.email && `<a class="btn btn-grey" href="mailto:${esc(encodeURIComponent(n.email).replace('%40', '@'))}">${esc(tr('lgEmail', n.email))}</a>`,
  ].filter(Boolean).join(' ');
  return `<h2>${esc(tr('lgEndedTitle'))}</h2>
    <p style="margin:10px 0">${esc(on ? tr('lgEndedBodyOn', who, on) : tr('lgEndedBody', who))}</p>
    <p style="margin:10px 0">${esc(tr('lgEndedContact', who))}</p>
    <p style="display:flex;flex-wrap:wrap;gap:8px;margin:16px 0 8px">${contact}</p>`;
}

export function createLettingGo({ db, $, tr, esc, ask, notSavedWhy, words, isOwner, company, employees, jobs, assignments = () => [], clockedIn, today, reload }) {
  let emp = null, ended = null, picked = null, offCrew = false, loginKnown = false, turn = 0;
  // One person at a time: closed and opened on somebody else during a slow save,
  // the first one's record took the second one's login.
  let saving = false;
  const busy = on => { saving = on; $('closeLeave').disabled = on; };

  const say = text => { $('leaveMsg').textContent = text || ''; $('leaveMsg').className = text ? 'msg err' : 'msg'; };
  const option = (value, label) => `<option value="${esc(value)}">${esc(label)}</option>`;
  const nameOf = e => e.name || tr('crewUnnamed');

  function paintLogin({ theirs, unlinked }) {
    const box = $('leaveLogin');
    picked = theirs;
    $('leaveLoginPick').style.display = 'none';
    if (ended) box.textContent = tr('lgLoginEnded');
    else if (emp.profile_id && !theirs) box.textContent = tr('lgLoginNotHere');
    else if (!isOwner() && (theirs || unlinked.length)) box.textContent = tr('lgLoginOwnerOnly');
    else if (theirs) box.textContent = tr('lgLoginEnds', theirs.full_name || nameOf(emp));
    else if (!unlinked.length) box.textContent = tr('lgLoginNone');
    else {
      box.textContent = tr('lgLoginWhich');
      const sel = $('leaveLoginPick');
      sel.style.display = '';
      sel.innerHTML = option('', tr('lgLoginNoLogin')) + unlinked.map(l => option(l.id, l.full_name || tr('seatUnnamed'))).join('');
      sel.value = '';
      sel.onchange = () => { picked = unlinked.find(l => l.id === sel.value) || null; };
    }
  }

  async function open(e) {
    if (saving) return;
    const mine = ++turn;
    emp = e; ended = null; picked = null; loginKnown = false; offCrew = e.is_active === false;
    say('');
    $('leaveTitle').textContent = tr(offCrew ? 'lgTitleDone' : 'lgTitle', nameOf(e));
    $('leaveSave').textContent = tr(offCrew ? 'ciSaveBtn' : 'lgBtn');
    $('leaveSave').classList.toggle('danger', !offCrew);
    $('leaveSave').disabled = true;
    $('leaveBack').style.display = offCrew ? '' : 'none';
    $('leaveClocked').textContent = clockedIn(e) ? tr('lgClockedIn', nameOf(e)) : '';
    const theirs = openJobsOf(e, jobs());
    // Shown for somebody already off the crew too, while any job is still theirs.
    $('leaveJobsBox').style.display = theirs.length ? '' : 'none';
    $('leaveJobsCount').textContent = tr('lgJobsWho', theirs.length);
    const extra = extraPlacesOf(e, assignments(), jobs()).length;
    $('leaveExtra').textContent = extra ? tr('lgExtra', extra) : '';
    $('leaveJobsTo').innerHTML = option('', tr('lgJobsNobody'))
      + employees().filter(x => x.is_active !== false && x.sync_id && x.id !== e.id).map(x => option(x.sync_id, nameOf(x))).join('');
    $('leaveJobsTo').value = '';
    $('leaveReason').innerHTML = LEAVE_REASONS.map(r => option(r, tr('lgReason_' + r))).join('');
    $('leaveReason').value = 'other';
    $('leaveDay').value = today();
    $('leaveNote').value = '';
    $('leaveSteps').innerHTML = LEAVE_STEPS.map(s =>
      `<label style="display:flex;gap:8px;align-items:flex-start;margin:8px 0;font-weight:400;font-size:14px;text-transform:none;letter-spacing:0;color:inherit"><input type="checkbox" style="width:auto;margin-top:3px" id="leaveStep_${s}"> <span>${esc(tr('lgStep_' + s))}</span></label>`).join('');
    $('leaveLogin').textContent = tr('lgLoginChecking');
    $('leaveLoginPick').style.display = 'none';
    $('leaveOverlay').classList.add('on');

    let logins, saved;
    try {
      [logins, saved] = await Promise.all([
        db.rpc('company_members'),
        db.from('employee_departures').select('*').eq('employee_sync_id', e.sync_id).maybeSingle(),
      ]);
    } catch (x) { logins = { error: x }; }
    if (mine !== turn) return;
    if (logins.error || saved.error) {
      // Not "they have no login": letting them go now could leave one open.
      $('leaveLogin').textContent = tr('lgLoginUnreadable');
      return;
    }
    const d = saved.data, live = logins.data || [];
    // Gone from the company already, here or on the Billing page.
    const was = e.profile_id || (d && d.profile_id);
    if (was && !live.some(l => l.id === was)) ended = was;
    if (d) {
      $('leaveDay').value = d.last_day || $('leaveDay').value;
      $('leaveReason').value = d.reason;
      $('leaveNote').value = d.note || '';
      for (const s of LEAVE_STEPS) $('leaveStep_' + s).checked = (d.done || []).includes(s);
    }
    paintLogin(ended ? { theirs: null, unlinked: [] } : whoseLogin(e, employees(), live));
    loginKnown = true;
    $('leaveSave').disabled = false;
  }

  const close = () => { if (saving) return; turn++; emp = null; $('leaveOverlay').classList.remove('on'); };

  const call = async run => { try { return await run(); } catch (x) { return { error: { message: words(x) } }; } };

  /** The first thing that went wrong, or null. What is done stays done, so trying again goes on from there. */
  async function write(form) {
    if (picked && isOwner()) {
      const { error } = await call(() => db.rpc('release_seat', { member_id: picked.id }));
      if (error) return tr('lgFailedLogin', error.message);
      ended = picked.id;
      picked = null;
      $('leaveLogin').textContent = tr('lgLoginEnded');
      $('leaveLoginPick').style.display = 'none';
    }
    if (!offCrew) {
      const why = notSavedWhy(await call(() => db.from('employees')
        .update({ is_active: false, deactivated_at: new Date().toISOString() }).eq('id', form.id).select('id')));
      if (why) return tr('lgFailedCrew', why);
      offCrew = true;
    }
    if (form.jobs) {
      const { error } = await call(() => db.from('jobs').update({ assigned_employee_sync_id: form.to })
        .eq('company_id', company()).eq('assigned_employee_sync_id', form.sync_id)
        .neq('status', 'COMPLETED').is('deleted_at', null).select('id'));
      if (error) return tr('lgFailedJobs', error.message);
    }
    // Ending one already ended answers "no" and is not an error, so a second try is safe.
    for (const id of form.extra) {
      const { error } = await call(() => db.rpc('end_job_assignment', { p_assignment_id: id }));
      if (error) return tr('lgFailedExtra', error.message);
    }
    const { error } = await call(() => db.from('employee_departures').upsert({
      company_id: company(), employee_sync_id: form.sync_id, profile_id: ended,
      last_day: form.day, reason: form.reason, note: form.note, done: form.done,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'company_id,employee_sync_id' }));
    return error ? tr('lgFailedRecord', error.message) : null;
  }

  async function save() {
    if (saving || !emp || !loginKnown || $('leaveSave').disabled) return;
    const form = {
      id: emp.id, sync_id: emp.sync_id, day: $('leaveDay').value || null, reason: $('leaveReason').value,
      note: $('leaveNote').value.trim().slice(0, 4000), done: LEAVE_STEPS.filter(s => $('leaveStep_' + s).checked),
      jobs: $('leaveJobsBox').style.display !== 'none', to: $('leaveJobsTo').value || null,
      extra: extraPlacesOf(emp, assignments(), jobs()).map(a => a.id),
    };
    $('leaveSave').disabled = true;
    busy(true);
    say('');
    let wrong;
    try { wrong = await write(form); } finally { $('leaveSave').disabled = false; busy(false); }
    if (wrong) { say(wrong); return; }
    close();
    await reload();
  }

  /** Back on the crew, and their login opened again if it was ended with them. */
  async function putBack() {
    if (saving || !emp || !loginKnown || $('leaveBack').disabled) return;
    const who = emp, login = ended;
    if (!await ask({ title: tr('lgBackQ', nameOf(who)), body: tr(login ? 'lgBackCode' : 'lgBackPlain'), confirmLabel: tr('lgBackBtn') })) return;
    if (login && !isOwner()) { say(tr('lgLoginOwnerOnly')); return; }
    $('leaveBack').disabled = true;
    busy(true);
    try {
      if (login) {
        const { error } = await call(() => db.rpc('allow_rejoin', { member_id: login }));
        if (error) { say(error.message); return; }
      }
      const why = notSavedWhy(await call(() => db.from('employees').update({ is_active: true, deactivated_at: null }).eq('id', who.id).select('id')));
      if (why) { say(why); return; }
    } finally { $('leaveBack').disabled = false; busy(false); }
    close();
    await reload();
  }

  return { open, close, save, putBack };
}
