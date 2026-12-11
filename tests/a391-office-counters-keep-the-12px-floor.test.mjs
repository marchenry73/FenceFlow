// a391 -- office counters and small chips keep the 12px text floor.
//
// WHY. The owner's Phase 2 rule is a 12px minimum font in the office. a380-a388
// (cycles 60-68) brought badges, table headers, KPI labels, help text, field
// labels, captions and chart labels up to it. The small "meta" counters were
// next (11 Dec 2026, night shift cycle 71):
//  - `.brief-n`  the "3" bubble on a Dashboard "Needs attention" row, 11px;
//  - `.chip-n`   the count inside a filter chip ("Sent 4"), 11px;
//  - `.mr-n`     the message count on an Inbox thread row, 11px;
//  - `.mail-chip` the job / label chips on an email, 11px;
//  - `.mm-cap`   who-and-when above each message in a thread, 11px;
//  - `.osr-b`    the badge on an office-search result, 10px.
// All are now 12px. Their muted ink, borders and pill shape (what keeps them
// quieter than the text beside them) are unchanged. The Inbox's unread
// `.mail-badge` bubble is deliberately 11px and round (a333) and is not
// matched here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

const COUNTER = /(^|[\s>+~])\.(brief-n|chip-n|mr-n|mail-chip|mm-cap|osr-b)(\.[\w-]+|\[[^\]]+\])*$/;

function counterRules(src) {
  return [...src.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({ sel: m[1].trim(), dec: m[2] }))
    .filter((r) => r.sel.split(",").some((s) => COUNTER.test(s.trim())));
}

function smallCounterRules(src) {
  return counterRules(src).filter((r) => {
    const f = r.dec.match(/font-size:\s*([\d.]+)px/);
    return f && Number(f[1]) < 12;
  });
}

test("each counter's own rule is 12px and keeps its quiet look", () => {
  assert.match(css, /\.brief-n\{font-size:12px;color:var\(--muted\);background:var\(--surface\);border:1px solid var\(--line\);/);
  assert.match(css, /\.chip-n\{opacity:\.7;font-size:12px\}/);
  assert.match(css, /\.mr-n\{font-size:12px;color:var\(--muted\);border:1px solid var\(--line\);border-radius:10px/);
  assert.match(css, /\.mail-chip\{display:inline-flex;align-items:center;gap:2px;font-size:12px;border:1px solid var\(--line\);border-radius:20px/);
  assert.match(css, /\.mm-cap\{display:block;font-size:12px;color:var\(--muted\)/);
  assert.match(css, /\.osr-b\{font-size:12px;padding:1px 6px;border-radius:20px;background:var\(--info-bg\);color:var\(--info-fg\)\}/);
});

test("counters stay tabular where they were (shared .num rule)", () => {
  assert.match(css, /\.num,\.cal \.dnum \.hrs,\.chip-n,\.brief-n\{font-family:var\(--font-mono\);font-variant-numeric:tabular-nums\}/);
});

test("no counter rule sets a font under 12px", () => {
  assert.ok(counterRules(css).length >= 7, `found ${counterRules(css).length} counter rules`);
  assert.deepEqual(smallCounterRules(css).map((r) => r.sel), []);
});

test("the mail chip's phone-sized close glyph is untouched (a358)", () => {
  assert.match(css, /\.mail-chip \.chip-x\{min-height:44px;min-width:44px;padding:0;margin-right:-8px;font-size:18px\}/);
});

test("CANARY: planted small counters would be caught, other layouts would not", () => {
  assert.equal(smallCounterRules(css + "\n.brief-n{font-size:11px}").length, 1);
  assert.equal(smallCounterRules(css + "\n.mail-chip.lbl{font-size:11px}").length, 1);
  assert.equal(smallCounterRules(css + "\n#x .osr-b{font-size:10px}").length, 1);
  assert.equal(smallCounterRules(css + "\n.mail-badge{font-size:11px}").length, 0);
  assert.equal(smallCounterRules(css + "\n.mr-note{font-size:11px}").length, 0);
  assert.equal(smallCounterRules(css + "\n.chip-sep{font-size:11px}").length, 0);
});
