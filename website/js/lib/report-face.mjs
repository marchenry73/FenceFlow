/* The front page of the Reports tab: whose report it is and for when, what
   happened in words, and the profit statement. The dashboard hands it figures
   it has already worked out; nothing here reads a job or a payment.

   fx = { tr, esc, money }. Every amount is behind `seeMoney`: without it no
   sentence or row carrying one is built at all, not merely hidden. */

const n2 = v => Number(v) || 0;
const pct = v => Math.round(v) + '%';

/** The job_costing() rows that are sales. The server sends one for every job,
    so a $50,000 quote nobody had signed counted as profit, and so did a job
    cancelled since. A job cancelled after its materials were ordered stays in,
    at the part that was kept. The phone's ReportsViewModel is the same rule. */
export function soldCosts(rows, jobs, { isWonJob, keptOf }) {
  const byId = new Map(jobs.map(j => [j.sync_id, j]));
  return (rows || []).flatMap(r => {
    const j = byId.get(r.job_sync_id);
    if (isWonJob(j)) return [r];
    if (!j || !j.cancelled_at || !j.materials_ordered_at) return [];
    const kept = n2(keptOf(j));
    return [Object.assign({}, r, { quoted: kept,
      projected_profit: kept - n2(r.material_cost) - n2(r.labour_cost) - n2(r.other_cost) })];
  });
}

/** Sums the per-job rows into one statement, or null when there is none to make. */
export function profitStatement(rows) {
  const s = { contract: 0, material: 0, labour: 0, other: 0, profit: 0, jobs: 0 };
  (rows || []).forEach(r => {
    s.contract += n2(r.quoted); s.material += n2(r.material_cost);
    s.labour += n2(r.labour_cost); s.other += n2(r.other_cost);
    s.profit += n2(r.projected_profit); s.jobs++;
  });
  if (!s.jobs || s.contract <= 0) return null;
  // A statement whose lines do not add up is worse than none.
  return Math.abs(s.contract - s.material - s.labour - s.other - s.profit) > 1 ? null : s;
}

/** What happened, in at most three points. v: the figures; null = not known.
    Each is { tone, head, body }; tone is 'good', 'bad' or ''. */
export function keyPoints(v, { tr, money }) {
  const out = [];
  if (v.seeMoney) {
    const now = n2(v.collected), was = v.prevCollected;
    if (was > 0) {
      const ch = (now - was) / was * 100;
      out.push(Math.abs(ch) < 1
        ? { tone: '', head: tr('rfCollectedSame'), body: tr('rfCollectedBody', money(now), money(was)) }
        : { tone: ch > 0 ? 'good' : 'bad', head: tr(ch > 0 ? 'rfCollectedUp' : 'rfCollectedDown', pct(Math.abs(ch))),
            body: tr('rfCollectedBody', money(now), money(was)) });
    } else {
      out.push({ tone: '', head: tr('rfCollectedOnly', money(now)), body: tr(now ? 'rfCollectedNoPrev' : 'rfCollectedNone') });
    }
    const s = v.statement;
    if (s) {
      const big = [['rfMaterials', s.material], ['rfLabour', s.labour], ['rfOther', s.other]].sort((a, b) => b[1] - a[1])[0];
      out.push({ tone: s.profit < 0 ? 'bad' : '',
        head: s.profit < 0 ? tr('rfProfitLoss', money(-s.profit)) : tr('rfProfitKept', pct(s.profit / s.contract * 100)),
        body: big[1] > 0 ? tr('rfProfitBody', tr(big[0]), pct(big[1] / s.contract * 100)) : tr('rfProfitNoCosts') });
    }
  }
  if (v.delivered > 0) {
    out.push({ tone: '', head: tr('rfWon', v.wonOfDelivered, v.delivered), body: tr('rfWonBody', pct(v.wonOfDelivered / v.delivered * 100)) });
  }
  return out;
}

export function keyPointsHtml(points, { tr, esc }) {
  if (!points.length) return `<p class="sub">${esc(tr('rfNothing'))}</p>`;
  return points.map(p => `<div class="rf-point ${p.tone}"><b>${esc(p.head)}</b><span>${esc(p.body)}</span></div>`).join('');
}

/** The statement: contract value, less each cost, leaves the profit; every line
    as a share of the contract value too. */
export function statementHtml(s, { tr, esc, money }) {
  if (!s) return '';
  // A cost is printed in brackets, the way an accountant's statement takes one away.
  const row = (cls, label, v, less) => `<tr class="${cls}"><td>${esc(label)}</td>`
    + `<td class="num">${esc(less && v > 0 ? '(' + money(v) + ')' : money(v))}</td>`
    + `<td class="num pc">${esc(pct(v / s.contract * 100))}</td></tr>`;
  return `<table class="rf-statement"><thead><tr><th>${esc(tr(s.jobs === 1 ? 'rfJobsOne' : 'rfJobsMany', s.jobs))}</th>`
    + `<th class="num">${esc(tr('rfAmount'))}</th><th class="num pc">${esc(tr('rfShare'))}</th></tr></thead><tbody>`
    + row('lead', tr('rfContract'), s.contract)
    + row('', tr('rfMaterials'), s.material, true) + row('', tr('rfLabour'), s.labour, true) + row('', tr('rfOther'), s.other, true)
    + row('total' + (s.profit < 0 ? ' loss' : ''), tr('rfProfit'), s.profit) + '</tbody></table>';
}

/** Whose report, for when, against what. */
export function mastheadHtml(v, { tr, esc }) {
  const line = (k, val) => val ? `<div><dt>${esc(tr(k))}</dt><dd>${esc(val)}</dd></div>` : '';
  return `${v.logo ? `<img src="${esc(v.logo)}" alt="">` : ''}<div><div class="cap">${esc(v.company || '')}</div>`
    + `<h2>${esc(tr('rfTitle'))}</h2><dl>${line('rfPeriod', v.period)}${line('rfCompared', v.compared)}${line('rfPrepared', v.prepared)}</dl></div>`;
}

/** The running foot of a printed report. Added only while one is printing, so
    quotes and invoices printed from this page are left as they are. */
export function pageRule(company, title, pageWord) {
  const q = s => '"' + String(s || '').replace(/[\\"]/g, '\\$&').replace(/[\r\n<]+/g, ' ') + '"';
  return '@page{size:letter;margin:14mm 13mm 16mm;'
    + `@bottom-left{content:${q([company, title].filter(Boolean).join(' · '))};font:8pt sans-serif;color:#4A5260}`
    + `@bottom-right{content:${q(pageWord + ' ')} counter(page) " / " counter(pages);font:8pt sans-serif;color:#4A5260}}`;
}
