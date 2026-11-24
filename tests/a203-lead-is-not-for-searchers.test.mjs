/**
 * A203 -- THE LEAD PAGE MUST NOT BE FINDABLE IN SEARCH.
 *
 * Run with:  node tests/a203-lead-is-not-for-searchers.test.mjs
 *
 * website/lead.html only works with a ?c=<company> token: without one it
 * refuses to show the form at all, because lead-intake has no company to
 * file the enquiry against. sitemap.xml's own comment records why that
 * matters -- a stranger who found the bare URL in Google typed their name,
 * phone and address, pressed the button and was told the link was invalid.
 * The sitemap entry was removed. The page itself still invited indexing: no
 * robots meta anywhere, so https://fenceflowapp.com/lead.html and the dev
 * copy at /dev/lead.html were both crawlable and both rankable.
 *
 * A meta in this file is the fix that travels with the file, which is why it
 * is the right one here: it covers the dev copy and any future copy of the
 * page without anybody remembering to add a rule for it. robots.txt belongs
 * to another owner and is deliberately not touched by this file.
 */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok    ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? " -- " + detail : ""}`); }
};

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const lead = read("website/lead.html");
const index = read("website/index.html");

/** The <head>, with HTML comments blanked.
 *
 *  A meta tag inside <!-- --> is not a meta tag, and "must contain" checks
 *  have been satisfied by commented-out code in this repo before. Only HTML
 *  comments are stripped, and only within the head, so no apostrophe in the
 *  page's prose can be mistaken for a string delimiter and swallow the rest.
 */
function headOf(src, label) {
  const a = src.search(/<head\b/i);
  const b = src.search(/<\/head>/i);
  ok(`control: ${label} has a <head> (${a}..${b})`, a >= 0 && b > a);
  if (a < 0 || b < a) return "";
  return src.slice(a, b).replace(/<!--[\s\S]*?-->/g, "");
}

const leadHead = headOf(lead, "lead.html");
const indexHead = headOf(index, "index.html");

const ROBOTS = /<meta\s+name=["']robots["'][^>]*content=["']([^"']*)["'][^>]*>/i;

{
  const m = leadHead.match(ROBOTS);
  ok("lead.html has a robots meta in its head", !!m,
     "no <meta name=\"robots\" ...> outside comments in the head");
  ok("and it says noindex", !!m && /\bnoindex\b/i.test(m[1]), m ? m[1] : "");
  // nofollow belongs with it: the page's only outbound link is the product
  // site, and a crawler that will not index this page has no reason to walk
  // out of it either. Not fatal on its own, but stated so it is a decision
  // rather than an oversight.
  ok("and it is not merely nofollow without noindex",
     !m || !(/\bnofollow\b/i.test(m[1]) && !/\bnoindex\b/i.test(m[1])), m ? m[1] : "");
}

/* POSITIVE CONTROL. The pricing page must stay indexable -- it is the whole
   front door. If this went red the matcher would be finding noindex
   everywhere, and the check above would mean nothing. */
{
  const m = indexHead.match(ROBOTS);
  ok("control: index.html is NOT noindexed", !m || !/\bnoindex\b/i.test(m[1]),
     m ? m[1] : "(no robots meta, which is correct)");
}

/* CANARY: both ways the check could be fooled. */
{
  const removed = leadHead.replace(ROBOTS, "");
  ok("CANARY: a head with the meta removed is detected", !ROBOTS.test(removed));

  const commented = (lead.slice(lead.search(/<head\b/i), lead.search(/<\/head>/i))
    .replace(ROBOTS, (s) => "<!-- " + s + " -->"))
    .replace(/<!--[\s\S]*?-->/g, "");
  ok("CANARY: a meta that is only inside a comment is detected",
     !ROBOTS.test(commented));
}

/* THE SITEMAP MUST AGREE. Read-only: sitemap.xml belongs to another owner,
   and this is here so the two cannot drift -- a page that is noindexed in its
   own head and advertised in the sitemap is a contradiction somebody will
   later resolve in the wrong direction. */
{
  const sitemap = read("website/sitemap.xml");
  const locs = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
  ok(`control: the sitemap lists some pages (${locs.length})`, locs.length > 1);
  ok("the sitemap does not list lead.html",
     !locs.some((u) => /lead\.html/i.test(u)), JSON.stringify(locs.filter((u) => /lead/i.test(u))));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
