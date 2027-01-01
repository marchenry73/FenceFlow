/* THE WEEK ON PAPER: one sheet for the board in the shop, or to send to a crew
   without the app. Day by day: which job, where, what to build and who goes.

   No money, no phone number and no gate code: this one hangs where anybody can
   read it. Those are on the job's own work order.

   Pure: the page hands over its rows and its own answers (who is on a job, who
   is off, what a side is). The days a job takes are the calendar's (siteDays). */

import { siteDays } from './crew-days-off.mjs';
import { paperPage, paperHead } from './job-paper.mjs';

const lower = (s) => String(s || '').toLowerCase();

/** What somebody must know before driving there: [word key, its date or '']. */
function warnings(j, day, { dayOf, asked }) {
  if (j.status === 'COMPLETED') return [['weekDone', '']];
  const out = [];
  if (asked && asked(j)) out.push(['weekCancelAsked', '']);
  const agreed = !!(j.signed_at || j.quote_approved_at) || j.status === 'ACCEPTED';
  if (!agreed || j.reapproval_required_at) out.push(['weekNotAgreed', '']);
  if (j.blocked_at) out.push(['weekOnHold', '']);
  if (!j.locate_not_required) {
    const from = dayOf(j.locate_dig_after), to = dayOf(j.locate_expires_at);
    if (!String(j.locate_ticket_no || '').trim()) out.push(['weekNoLocate', '']);
    else if (from && from > day) out.push(['weekDigAfter', from]);
    // The office and the phone call it expired from the start of that day.
    else if (to && to <= day) out.push(['weekLocateOver', to]);
  }
  return out;
}

/**
 * @param dates seven 'YYYY-MM-DD', Sunday first
 * @param jobs  the office's job rows
 * @param ask   { dayOf(stamp) -> the office's own day 'YYYY-MM-DD' or '',
 *                crewOf(job) -> [{name}] lead first, null when the crew was not read,
 *                offOn(day) -> [name] of who is off, asked(job) -> asked to cancel? }
 * @returns [{ day, off, jobs: [{ j, nth, of, crew, warn }] }]. A Saturday or a
 *          Sunday with nothing on it is left out; a free weekday is not.
 */
export function weekSheetDays(dates, jobs, ask) {
  const days = dates.map((day) => ({ day, off: ask.offOn ? ask.offOn(day) : [], jobs: [] }));
  (jobs || []).forEach((j) => {
    // Cancelled gives the day back; a job she turned down is nobody's work.
    if (!j.scheduled_date || j.cancelled_at || j.status === 'DECLINED') return;
    const takes = siteDays(ask.dayOf(j.scheduled_date), j.estimated_duration_hours);
    takes.forEach((day, i) => {
      const at = days.find((x) => x.day === day);
      if (at) at.jobs.push({ j, nth: i + 1, of: takes.length, crew: ask.crewOf ? ask.crewOf(j) : null, warn: warnings(j, day, ask) });
    });
  });
  const first = (x) => lower(x.crew && x.crew[0] && x.crew[0].name);
  days.forEach((x) => x.jobs.sort((a, b) => first(a).localeCompare(first(b))
    || lower(a.j.customer_name).localeCompare(lower(b.j.customer_name)) || (a.j.id - b.j.id)));
  return days.filter((x, i) => x.jobs.length || (i !== 0 && i !== 6));
}

/**
 * m: {lang, company, title, printedOn, days: weekSheetDays(...), short: some
 * rows could not be read}
 * fx: {t, esc, dayName('YYYY-MM-DD') -> in words, sides(job) -> [{what, feet, gates}]}
 */
export function weekSheetHtml(m, fx) {
  const { esc, t } = fx;
  const build = (j) => fx.sides(j).map((s) => [s.what, s.feet, s.gates].filter(Boolean).join(' · '));
  const row = (x) => `<tr><td><b>${esc(x.j.customer_name || t('jobUntitled'))}</b>${
    x.of > 1 ? ` <span class="muted">${esc(t('weekDayOf', x.nth, x.of))}</span>` : ''}${
    x.j.address ? `<br>${esc(x.j.address)}` : ''}${
    x.warn.map(([key, day]) => `<br><b>${key === 'weekDone' ? '' : '! '}${esc(t(key, day ? fx.dayName(day) : ''))}</b>`).join('')}</td>
<td>${build(x.j).map(esc).join('<br>') || '—'}</td>${
    x.crew ? `<td>${x.crew.length ? x.crew.map((p) => esc(p.name || t('jobCrewUnnamed'))).join('<br>') : `<b>${esc(t('calCrewNobody'))}</b>`}</td>` : ''}</tr>`;
  const table = (x) => `<table><thead><tr><th style="width:42%">${esc(t('weekColJob'))}</th><th>${esc(t('paperBuild'))}</th>${
    x.jobs[0].crew ? `<th style="width:20%">${esc(t('calCrewPerson'))}</th>` : ''}</tr></thead><tbody>${x.jobs.map(row).join('')}</tbody></table>`;
  return paperPage(m.lang, esc(`${t('weekSheet')} ${m.title}`), `${paperHead({ ...m, ref: '' }, fx, t('weekSheet'))}
<p><b>${esc(m.title)}</b></p>
${m.short ? `<p class="note">${esc(t('weekShort'))}</p>` : ''}
${m.days.map((x) => `<section class="weekday"><h2>${esc(fx.dayName(x.day))}</h2>${
    x.off.length ? `<p class="muted">${esc(t('weekOff', x.off.join(', ')))}</p>` : ''}${
    x.jobs.length ? table(x) : `<p class="muted">${esc(t('weekNothing'))}</p>`}</section>`).join('\n')}`);
}
