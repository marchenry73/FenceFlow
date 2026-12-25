/**
 * The order to a supplier, written from the Materials tab: which jobs may be
 * on it, what it asks for, and the letter in en/es/fr.
 *
 * NO PRICE can get in: a line here has a name, a quantity and a unit. What the
 * customer is charged is not the supplier's business. The phone's copy of the
 * same rule is SupplierOrder.kt.
 */
import { ADDRESS_MAX, NAME_MAX, PHONE_MAX, oneLine, typedByStranger } from './quote-email.mjs';
import { firstPhone } from './customer-page.mjs';

/**
 * The number an order can be texted to, or '' when the supplier's phone box
 * holds none a phone would dial ("ask for Dana", an extension alone). The
 * phone's canTextOrderTo (SupplierOrder.kt) is the same rule: no button is
 * better than a draft to nobody.
 */
export const orderTextTo = (phone) => firstPhone(phone);

/** A draft in the texting app; "?&body=" is read by both Android and iPhone. */
export const orderTextHref = (tel, text) => (tel ? `sms:${tel}?&body=${encodeURIComponent(String(text || ''))}` : '');

/** 22, not 22.0; 2.5 kept; 0.1 + 0.2 is 0.3. */
export const qtyWord = (n) => String(Number((Number(n) || 0).toFixed(2)));

/* Lines that are bought: not for a fence coming down, and not zero. */
function boughtLines(job, items, runs) {
  const down = new Set((runs || []).filter(r => r.is_teardown).map(r => r.sync_id));
  return (items || []).filter(i => i.job_sync_id === job.sync_id && !i.deleted_at
    && Number(i.quantity) > 0 && !down.has(i.fence_run_sync_id));
}

/**
 * The jobs an order can be written for: sold, nothing ordered yet, and with
 * something to buy. `changed` is a job whose new drawing the customer has not
 * approved. `partial` is one where this list is known to leave something out:
 * a fence to build with no materials, or a line nobody named.
 */
export function orderJobs(jobs, items, runs, hasWork) {
  return (jobs || []).filter(j => (j.materials_status || 'NOT_ORDERED') === 'NOT_ORDERED').map(job => {
    const lines = boughtLines(job, items, runs);
    const withLines = new Set(lines.map(i => i.fence_run_sync_id).filter(Boolean));
    const bare = (runs || []).some(r => r.job_sync_id === job.sync_id && !r.deleted_at && !r.is_teardown
      && hasWork(r) && !withLines.has(r.sync_id));
    return { job, changed: !!job.reapproval_required_at,
      partial: bare || lines.some(i => !String(i.description || '').trim()),
      any: lines.some(i => String(i.description || '').trim()) };
  }).filter(x => x.any);
}

/**
 * One line per product and unit, over the given jobs. `suppliers` are the ones
 * the catalog names for that product; a stored line is tied to the catalog by
 * its name only.
 */
export function orderLines(jobs, items, runs, catalog) {
  const sells = new Map();
  for (const c of catalog || []) {
    if (c.deleted_at || !c.manufacturer_sync_id) continue;
    const name = String(c.name || '').trim();
    if (!sells.has(name)) sells.set(name, new Set());
    sells.get(name).add(c.manufacturer_sync_id);
  }
  const out = new Map();
  for (const job of jobs) {
    for (const i of boughtLines(job, items, runs)) {
      const name = String(i.description || '').trim(), unit = String(i.unit || '').trim();
      if (!name) continue;
      const key = JSON.stringify([name, unit]);
      if (!out.has(key)) out.set(key, { key, name, unit, qty: 0, suppliers: [...(sells.get(name) || [])] });
      out.get(key).qty += Number(i.quantity);
    }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Ticked to start with, unless the catalog says somebody else sells it. */
export const soldBy = (line, supplierId) =>
  !supplierId || !line.suppliers.length || line.suppliers.includes(supplierId);

const WORDS = {
  en: {
    subject: (c, n) => (n === 1 ? `Material order from ${c}` : `Material order from ${c}, ${n} jobs`),
    open: 'Hi,\n\nPlease supply the materials below:',
    by: (d) => `Needed by: ${d}`,
    where: 'For these jobs:',
    ask: 'Please reply with your price, availability and lead time.',
    total: 'please reply with your price',
    thanks: 'Thanks,',
  },
  es: {
    subject: (c, n) => (n === 1 ? `Pedido de materiales de ${c}` : `Pedido de materiales de ${c}, ${n} trabajos`),
    open: 'Hola,\n\nPor favor suministren los siguientes materiales:',
    by: (d) => `Se necesita para: ${d}`,
    where: 'Para estos trabajos:',
    ask: 'Por favor respondan con su precio, disponibilidad y tiempo de entrega.',
    total: 'por favor respondan con su precio',
    thanks: 'Gracias,',
  },
  fr: {
    subject: (c, n) => (n === 1 ? `Commande de matériaux de ${c}` : `Commande de matériaux de ${c}, ${n} chantiers`),
    open: 'Bonjour,\n\nMerci de nous fournir les matériaux ci-dessous :',
    by: (d) => `Requis pour : ${d}`,
    where: 'Pour ces chantiers :',
    ask: 'Merci de répondre avec votre prix, la disponibilité et le délai.',
    total: 'merci de répondre avec votre prix',
    thanks: 'Merci,',
  },
};

/**
 * facts: companyName, companyPhone, template (the one typed in Settings),
 * lines [{name, qty, unit}], jobs [{customerName, address, date}], where
 * `date` is already words, or '' when there is none or it has passed; neededBy
 * the same, the soonest.
 *
 * One job uses the company's own template, as the phone does. It speaks of one
 * job and one address, so an order for several has its own letter. That one
 * names no customer: the supplier needs the place and the day.
 */
export function buildSupplierOrderEmail(facts, lang) {
  const w = WORDS[lang] ?? WORDS.en;
  const company = oneLine(facts.companyName, NAME_MAX);
  const list = facts.lines.map(l => `- ${oneLine(l.name, 300)}: ${qtyWord(l.qty)} ${oneLine(l.unit, 40)}`.trimEnd()).join('\n');
  const address = (j) => typedByStranger(j.address, ADDRESS_MAX);
  const subject = w.subject(company, facts.jobs.length).slice(0, 200);
  const template = String(facts.template || '');
  // A template somebody took {lineItems} out of would send an order for nothing.
  if (facts.jobs.length === 1 && template.includes('{lineItems}')) {
    const j = facts.jobs[0];
    const fill = { customerName: typedByStranger(j.customerName, NAME_MAX), address: address(j),
      lineItems: list, total: w.total, businessName: company };
    // One pass, with a function: a "$&" or a "{total}" inside a name stays text.
    return { subject, text: template.replace(/\{(customerName|address|lineItems|total|businessName)\}/g, (_, k) => fill[k]) };
  }
  const places = facts.jobs.map(j => [address(j), j.date].filter(Boolean).join(', ')).filter(Boolean);
  return { subject, text: [w.open, '', list, '',
    ...(facts.neededBy ? [w.by(facts.neededBy), ''] : []),
    ...(places.length ? [w.where, ...places.map(p => `- ${p}`), ''] : []),
    w.ask, '', w.thanks, company, oneLine(facts.companyPhone, PHONE_MAX)].join('\n').trimEnd() };
}
