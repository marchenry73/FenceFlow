// Which jobs belong to one customer.
//
// Almost no job is tied to a customer record: the office and the phone write
// the name, phone and email on the job itself. So the jobs are put together by
// what is written there. Adding two people's money together is the mistake to
// avoid, so a shared phone or email is only believed when the names have a word
// in common as well (a company that types its own address for everybody without
// one shares it across strangers). What is merely likely is returned apart, as
// `maybe`, and never counted.

/* Words that say nothing about whose name it is. */
const NOT_A_NAME = new Set(['mr', 'mrs', 'ms', 'dr', 'sr', 'sra', 'mme', 'and', 'the', 'of', 'de', 'la', 'le',
  'los', 'las', 'les', 'del', 'des', 'du', 'et', 'llc', 'inc', 'ltd', 'co', 'corp', 'company', 'fence', 'fences',
  'fencing', 'new', 'lead', 'customer', 'client', 'test', 'job']);

const plain = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** The words of a name that can tell two people apart. */
function nameWords(name){
  return plain(name).split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1 && !NOT_A_NAME.has(w) && !/^\d+$/.test(w));
}

/* Two full names that have only the first name in common: John Smith and John
   Jones are two people, also when the office typed its own email for both. One
   word alone ("Ann") says too little to tell. */
function onlyFirstNameShared(a, b){
  if (a.length < 2 || b.length < 2 || a[0] !== b[0]) return false;
  return !a.some((w, i) => b.some((v, k) => w === v && (i > 0 || k > 0)));
}

/** The first phone number in a box, as a phone dials it, or ''. A box often
    holds two ("555-010-4567 555-010-9999"), or an extension. With only a space
    between them both were read as one number of twenty digits. */
export function firstPhone(text){
  const run = (String(text ?? '').match(/\+?\(?\d[\d\s().-]{5,}\d/) || [''])[0], digits = s => s.replace(/\D/g, '').length;
  let found = run;
  if (digits(run) > 11 && !/^\+(?!1)/.test(run)) {
    const first = run.match(/^\+?(?:1[\s.-]*)?\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}(?!\d)/) || run.match(/^\d{3}[\s.-]*\d{4}(?!\d)/);
    found = first ? first[0] : run;
  }
  return digits(found) >= 7 && digits(found) <= 15 ? found.replace(/[^0-9+]/g, '') : '';   // 15 is the most a number has
}

/** The same number as bare digits, to compare two jobs by. */
export function phoneKey(text){
  const found = firstPhone(text).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return /^(\d)\1+$/.test(found) ? '' : found;   // 000-000-0000 is nobody's number
}

/** Every address in the email box, lower case. */
export function emailKeys(text){
  return plain(text).split(/[\s,;<>]+/).filter(x => /^[^@]+@[^@]+\.[^@]+$/.test(x));
}

const keysOf = j => ({ job: j, words: nameWords(j.customer_name), phone: phoneKey(j.phone), emails: emailKeys(j.email), name: plain(j.customer_name) });
const sharesContact = (a, b) => (!!a.phone && a.phone === b.phone) || a.emails.some(e => b.emails.includes(e));

/** { sure, maybe }: the jobs of the customer `job` is for, newest first, and
    the ones that only look like it. `job` itself is always in `sure`. */
export function jobsOfCustomer(job, all){
  const rest = all.filter(j => j !== job && j.sync_id !== job.sync_id).map(keysOf);
  const sure = [keysOf(job)];
  for (let i = 0; i < sure.length; i++) {   // `sure` grows: a second phone number leads on to the jobs under it
    const at = sure[i];
    for (let k = rest.length - 1; k >= 0; k--) {
      const x = rest[k];
      const named = sure.filter(s => s.words.length);
      // A job without a name may join. It may not be the bridge between two people.
      const sameName = !x.words.length || !named.length || (named.some(s => s.words.some(w => x.words.includes(w)))
        && !named.some(s => onlyFirstNameShared(s.words, x.words)));
      if ((x.job.customer_id && x.job.customer_id === at.job.customer_id) || (sharesContact(x, at) && sameName)) {
        sure.push(x);
        rest.splice(k, 1);
      }
    }
  }
  const maybe = rest.filter(x => sure.some(s => sharesContact(x, s) || (x.words.length > 0 && x.name === s.name)));
  const newest = (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0);
  return { sure: sure.map(x => x.job).sort(newest), maybe: maybe.map(x => x.job).sort(newest) };
}

/** What can be filled in for this customer's next job. The address only when
    there has been just one: a wrong one sends the crew to the wrong house. */
export function nextJobFor(job, sure){
  const first = key => job[key] || (sure.find(j => j[key]) || {})[key] || '';
  const places = new Map(sure.filter(j => plain(j.address)).map(j => [plain(j.address), j.address]));
  return { customer_name: first('customer_name'), phone: first('phone'), email: first('email'),
    address: places.size === 1 ? [...places.values()][0] : '' };
}
