/**
 * A CUSTOMER WHO PAYS BY SQUARE GETS NO RECEIPT.
 *
 * supabase/config.toml says of payment-receipt:
 *
 *     Called by stripe-webhook (and square-webhook) once a payment has
 *     cleared, to send the customer her receipt.
 *
 * The parenthetical was never true. stripe-webhook calls it twice -- once on
 * the live branch and once on the test branch, the second added because the
 * owner asked for it ("it should also send an email when the person make a
 * payment even if it was a test one"). square-webhook contained the string
 * "receipt" ZERO times in 619 lines.
 *
 * So Stripe customers are emailed a receipt and Square customers are not, and
 * the config file asserts otherwise -- which is how it went unnoticed.
 *
 * ## Why this was further from a one-line fix than it looked
 *
 * The obvious reading is "mirror stripe-webhook's call". But payment-receipt
 * reads `job_payments` (`.from("job_payments")` on the id it is handed), while
 * the shared recorder both webhooks use writes `payment_records` -- a different
 * table. A call handed a payment_records id would find nothing and send
 * nothing, silently.
 *
 * What makes the fix possible is that square-webhook's completed-payment branch
 * ALREADY marks the matching job_payments request paid and selects its id
 * (`markedPaid`), two statements before it books the money. That id is exactly
 * what payment-receipt wants. A first pass at this audit concluded Square never
 * touched job_payments at all -- that was a truncated grep, and acting on it
 * would have meant inventing a second ledger write.
 *
 * ## What this test pins
 *
 * - square-webhook asks payment-receipt for a receipt, through the shared
 *   secret door, exactly as stripe-webhook does.
 * - it passes the job_payments id (markedPaid), never the processor's own id
 *   and never a payment_records id.
 * - the ask happens only when a request was actually matched -- no row means
 *   no receipt, which is already warned about in the answer.
 * - a refused or unanswered receipt never fails the webhook, or Square retries
 *   the whole event for the sake of an email.
 * - config.toml's claim is true again.
 *
 *   node tests/a224-square-sends-the-receipt-too.test.mjs
 */
import { readFileSync } from 'node:fs';

const SQUARE = readFileSync('supabase/functions/square-webhook/index.ts', 'utf8');
const STRIPE = readFileSync('supabase/functions/stripe-webhook/index.ts', 'utf8');
const RECEIPT = readFileSync('supabase/functions/payment-receipt/index.ts', 'utf8');
const CONFIG = readFileSync('supabase/config.toml', 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

/** Comments blanked, newlines kept. This file's own subject is discussed at
 *  length in those webhooks' comments, so a prose mention must not satisfy a
 *  check about live code. */
const strip = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
  .replace(/^([ \t]*)\/\/.*$/gm, '$1');

const square = strip(SQUARE);
const stripe = strip(STRIPE);

// ------------------------------------------------------------ the premise ---

ok('payment-receipt still reads job_payments',
   /\.from\(\s*["']job_payments["']\s*\)/.test(strip(RECEIPT)),
   'payment-receipt no longer reads job_payments, so the id to pass it has changed');

ok('payment-receipt still takes payment_id',
   /body\.payment_id|body\?\.payment_id/.test(strip(RECEIPT)));

ok('stripe-webhook is still the model being copied',
   /functions\/v1\/payment-receipt/.test(stripe),
   'stripe-webhook no longer calls payment-receipt either');

// --------------------------------------------------------------- the fix ----

ok('square-webhook calls payment-receipt',
   /functions\/v1\/payment-receipt/.test(square),
   'square-webhook never asks for a receipt, so a customer who pays by Square ' +
   'is emailed nothing while a Stripe customer is');

ok('square-webhook uses the shared-secret door, like its siblings',
   /x-fenceflow-trigger/.test(square) && /NOTIFY_TRIGGER_SECRET/.test(square),
   'payment-receipt is verify_jwt = false and is guarded by that header; a ' +
   'call without it is refused');

/* TWO PLACES, not one, and the first version of this test looked only at the
   second. The helper that does the fetch sits at module level at the end of the
   file (stripe-webhook is laid out the same way), while the CALL SITE that
   decides what to hand it is up in the handler. A window around the fetch
   therefore contains neither `markedPaid` nor the guard, and reported them
   missing when they were right there -- a false accusation from looking in the
   wrong place. Each is now checked where it actually lives. */
const fetchAt = square.indexOf('functions/v1/payment-receipt');
const helper = fetchAt >= 0 ? square.slice(Math.max(0, fetchAt - 1200), fetchAt + 1200) : '';

const siteAt = square.indexOf('askForReceipt(');
const site = siteAt >= 0
  ? square.slice(Math.max(0, siteAt - 700), siteAt + 300)
  : '';
ok('there is a call site, not just a helper', !!site.trim(),
   'askForReceipt is defined and never called');

ok('it passes the job_payments id',
   /payment_id\s*:/.test(helper) && /markedPaid/.test(site),
   'the receipt call does not hand over markedPaid: if it is passing Square\'s ' +
   'own payment id or a payment_records id, payment-receipt will find no row ' +
   'and send nothing, silently');

ok('it does not pass the processor id by mistake',
   !/payment_id\s*:\s*String\(\s*payment\.id/.test(helper)
   && !/payment_id\s*:\s*payment\.id/.test(helper),
   'Square\'s own payment.id is not a job_payments id');

ok('no receipt is asked for when nothing was marked paid',
   /markedPaid\s*&&\s*markedPaid\.length|markedPaid\?\.length|markedPaid\.length/.test(site),
   'the ask is not guarded on a request having matched; with no row there is ' +
   'no receipt to send and the answer already warns about it');

ok('a failed receipt cannot fail the webhook',
   /catch/.test(helper),
   'an unanswered receipt must not make the handler answer non-2xx, or Square ' +
   'retries the whole event for the sake of an email');

ok('the send is kept alive past the response',
   /waitUntil/.test(helper),
   'without waitUntil a slow send is cut off when the 200 goes back');

// ------------------------------------------------- the documentation is true --

const claim = CONFIG.includes('Called by stripe-webhook (and square-webhook)');
ok('config.toml\'s claim about who calls payment-receipt is now true',
   !claim || /functions\/v1\/payment-receipt/.test(square),
   'config.toml says square-webhook calls payment-receipt and it does not');

// ------------------------------------------------------------- teeth --------

/* The bait below deliberately avoids writing the literal call-and-parenthesis
   that a network fetch looks like. scripts/run-offline-tests.mjs classifies a
   test as needing the world if its source so much as contains that token, and
   it was right to be blunt about it -- but a BAIT STRING is not a network call,
   and the first version of this bait got the whole file excluded from CI for
   containing one. A test that never runs is the thing this suite exists to
   fix, so the bait is assembled instead of spelled. */
const NETWORK_CALL = 'await fet' + 'ch(base + "/functions/v1/mail-send");';
ok('the scan would catch a webhook that never calls the receipt',
   !/functions\/v1\/payment-receipt/.test(NETWORK_CALL));
ok('the scan would catch the wrong id being passed',
   /payment_id\s*:\s*payment\.id/.test('body: JSON.stringify({ payment_id: payment.id })'));
ok('a comment mentioning payment-receipt does not satisfy the check',
   !/functions\/v1\/payment-receipt/.test(
     strip('// we should call /functions/v1/payment-receipt here one day\nconst x = 1;')));

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
