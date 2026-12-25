// a728: the office's New client wizard shows four steps (owner's list of
// 21 Dec, item 4; plan item S3 piece 3). Schedule (stored step 6) and Send
// (stored step 7) are one "Schedule & send" screen: the date, crew, deposit and
// paperwork boxes above the quote link.
//
// The money rule (product plan item 10): the Deposit box writes
// jobs.deposit_amount, which the quote page and the card processor ask for.
// On two screens it was saved by Next before the link was shown. On one
// screen the link can be copied, marked sent or previewed with a deposit typed
// and not yet saved, so EVERY door out of the screen saves the schedule half
// first, and a refused save (a clash the office says No to, a failed write)
// stops the door. Pure: the page's own functions against stand-ins.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const take = (name) => {
  const i = src.search(new RegExp(`^(async )?function ${name}\\(`, "m"));
  assert.ok(i >= 0, `${name} is on the page`);
  return src.slice(i, src.indexOf("\n}\n", i) + 3);
};

const SCHED_IDS = ["wz_sched_date", "wz_sched_hours", "wz_sched_crew", "wz_deposit", "wz_hoa_name", "wz_hoa_email",
  "wz_hoa_status", "wz_permit_number", "wz_permit_status"];
const box = (value = "") => ({ value, filledWith: value, textContent: "", disabled: false, listeners: {},
  addEventListener(ev, f) { (this.listeners[ev] ||= []).push(f); } });

/** The screen as wizRenderStep leaves it, with every outside call recorded. */
function screen({ saveOk = true, anyway = true, step = 7, popup = true, during = null } = {}) {
  const calls = [];
  const els = Object.fromEntries([...SCHED_IDS, "wz_q_copy", "wz_q_open", "wz_q_sent", "wizNext"].map((id) => [id, box()]));
  els.wz_deposit.value = els.wz_deposit.filledWith = "500";
  const gotos = [1, 3, 4].map((n) => ({ ...box(), dataset: { wizGoto: String(n) } }));
  const wiz = { step, job: { id: 1, sync_id: "J", deposit_amount: 500, quote_sent_at: null }, shown: {} };
  const tab = { closed: false, location: { href: "" }, close() { this.closed = true; calls.push("tab:close"); } };
  const env = {
    $: (id) => els[id] ?? null, wiz, tr: (k) => k,
    document: { querySelectorAll: () => gotos },
    window: { open: (url) => { calls.push("open:" + url); return popup ? tab : null; } },
    setTimeout: () => {},
    msg: (_el, text) => calls.push("msg:" + text),
    quoteLinkFor: () => "https://example.invalid/q",
    // Preview's own link (a755 checks its &office=1); the same address here.
    officeQuoteLinkFor: () => "https://example.invalid/q",
    wizSaveSchedule: async () => {
      // The real one reads the boxes before its first wait, as here.
      const sending = els.wz_deposit.value;
      calls.push("save:" + sending);
      if (during) await during(env);   // what the office does while the save is on its way
      if (saveOk === "throws") throw new Error("network");
      if (saveOk) wiz.job.deposit_amount = Number(sending);
      return saveOk;
    },
    wizFinish: async () => { calls.push("finish"); return true; },
    wizClose: () => { calls.push("close"); },
    loadAll: async () => {},
    wizSendAnyway: async () => { calls.push("anyway"); return anyway; },
    copyLinkOrSay: async () => { calls.push("copy"); return true; },
    wizMarkSent: async (announce) => { calls.push("sent:" + announce); },
    wizPatchJob: async (p) => { calls.push("patch:" + JSON.stringify(p)); return {}; },
    wizRenderStep: async () => { calls.push("render:" + wiz.step); },
    wizSyncRunFieldsFromDom: () => {},
  };
  const names = ["wizSaveScheduleFirst", "wizWireSend", "wizBack", "wizNext"];
  const fns = new Function(...Object.keys(env), `${names.map(take).join("\n")}\nreturn { ${names.join(", ")} };`)(...Object.values(env));
  fns.wizWireSend();
  const click = async (el) => { for (const f of el.listeners.click || []) await f(); };
  return { ...fns, els, gotos, wiz, calls, tab, click };
}

test("the wizard draws Schedule and Send as one screen, stored 6 and 7 both", () => {
  const render = take("wizRenderStep");
  assert.match(render, /if\(wiz\.step === 6\) wiz\.step = 7;[\s\S]*wizRailHtml\(\)/, "6 is folded into 7 before anything is painted");
  assert.doesNotMatch(render, /case 6:/);
  assert.match(render, /case 7: body\.innerHTML = wizStepScheduleHtml\(\) \+ wizStepSendHtml\(\);/);
  // The stored resume points are unchanged: "Looks right" still parks a job on 6.
  assert.match(take("wizCommitEstimate"), /wizPatchJob\(\{ wizard_step: 6 \}\)/);
});

test("Finish saves the schedule boxes first, and a refused save does not finish", () => {
  const next = take("wizNext");
  assert.match(next, /else if\(wiz\.step===7\) ok = await wizSaveSchedule\(\) && !!wiz && wiz\.step===7 && await wizFinish\(\);/);
  assert.doesNotMatch(next, /wiz\.step===6/);
});

test("Copy link saves the typed deposit before the link is handed over", async () => {
  const s = screen();
  s.els.wz_deposit.value = "750";
  await s.click(s.els.wz_q_copy);
  assert.deepEqual(s.calls.slice(0, 3), ["save:750", "anyway", "copy"]);
  assert.equal(s.wiz.job.deposit_amount, 750);
  assert.ok(s.calls.includes("sent:false"), "a first copy still marks the quote sent");
});

test("a refused schedule save stops Copy link, Mark sent, Preview and Change", async () => {
  for (const which of ["wz_q_copy", "wz_q_sent", "wz_q_open", "goto"]) {
    const s = screen({ saveOk: false });
    s.els.wz_deposit.value = "750";
    await s.click(which === "goto" ? s.gotos[2] : s.els[which]);
    assert.ok(!s.calls.some((c) => c === "copy" || c.startsWith("sent:") || c === "anyway" || c.startsWith("render:")), `${which}: ${s.calls}`);
    assert.equal(s.wiz.step, 7, which);
    if (which === "wz_q_open") assert.ok(s.tab.closed && s.tab.location.href === "", "the blank tab is closed, never pointed at the quote");
  }
});

test("Mark sent saves first, then asks about starting prices, then marks", async () => {
  const s = screen();
  s.els.wz_deposit.value = "600";
  await s.click(s.els.wz_q_sent);
  assert.deepEqual(s.calls, ["save:600", "anyway", "sent:true"]);
  const no = screen({ anyway: false });
  no.els.wz_hoa_name.value = "Oaks";
  await no.click(no.els.wz_q_sent);
  assert.deepEqual(no.calls, ["save:500", "anyway"]);
});

// Review of 23 Dec. Safari refuses a clipboard write that comes after a trip to
// the server, and every Copy link made one (the step number, even with nothing
// typed). With no box edited there is nothing to save: the copy follows the
// click directly, as it did before the two screens were joined.
test("with nothing typed, the doors wait for no save", async () => {
  const s = screen();
  await s.click(s.els.wz_q_copy);
  assert.deepEqual(s.calls.slice(0, 2), ["anyway", "copy"]);
  const sent = screen();
  await sent.click(sent.els.wz_q_sent);
  assert.deepEqual(sent.calls, ["anyway", "sent:true"]);
  // A box never noted as filled counts as typed in (wizSaveEdited's own rule).
  const fresh = screen();
  delete fresh.els.wz_hoa_email.filledWith;
  await fresh.click(fresh.els.wz_q_copy);
  assert.equal(fresh.calls[0], "save:500");
});

test("Preview opens its tab inside the click and points it at the quote after the save", async () => {
  const s = screen();
  s.els.wz_deposit.value = "650";
  await s.click(s.els.wz_q_open);
  assert.deepEqual(s.calls, ["open:", "save:650"]);
  assert.equal(s.tab.location.href, "https://example.invalid/q");
  // A browser that refused the blank tab: opened once the save is done.
  const blocked = screen({ popup: false });
  blocked.els.wz_sched_hours.value = "16";
  await blocked.click(blocked.els.wz_q_open);
  assert.deepEqual(blocked.calls, ["open:", "save:500", "open:https://example.invalid/q"]);
});

test("a Change button saves the schedule, then opens the step it names as a revisit", async () => {
  const s = screen();
  s.els.wz_permit_number.value = "P-1";
  await s.click(s.gotos[2]);
  assert.deepEqual(s.calls, ["save:500", "render:4"]);
  assert.equal(s.wiz.revisit, true);
});

test("after a save the boxes count as filled, so the next save sends only later edits", async () => {
  const s = screen();
  s.els.wz_deposit.value = "800";
  assert.equal(await s.wizSaveScheduleFirst(), true);
  assert.equal(s.els.wz_deposit.filledWith, "800");
  assert.equal(s.wiz.shown.deposit_amount, 800);
  const refused = screen({ saveOk: false });
  refused.els.wz_deposit.value = "800";
  assert.equal(await refused.wizSaveScheduleFirst(), false);
  assert.equal(refused.els.wz_deposit.filledWith, "500", "an unsaved box is still an edit");
});

test("Back from Schedule & send saves, then goes to the Price screen; a refused save stays", async () => {
  const s = screen();
  s.els.wz_sched_date.value = "2027-01-11";
  await s.wizBack();
  assert.deepEqual(s.calls, ["save:500", "render:5"]);
  const r = screen({ saveOk: false });
  r.els.wz_sched_date.value = "2027-01-11";
  await r.wizBack();
  assert.deepEqual(r.calls, ["save:500"]);
  assert.equal(r.wiz.step, 7);
  // Nothing typed: straight back.
  const plain = screen();
  await plain.wizBack();
  assert.deepEqual(plain.calls, ["render:5"]);
  // Other steps: one back, nothing saved (the schedule boxes are not on them).
  const p = screen({ step: 4 });
  await p.wizBack();
  assert.deepEqual(p.calls, ["render:3"]);
});

// Review of 23 Dec. The boxes were noted as filled with what they held AFTER
// the save came back, so a figure corrected while the save was on its way
// counted as saved: the screen showed 1500, the customer's link asked for 500,
// and no later door sent it.
test("a deposit corrected while the save is on its way is still an edit, and the next door saves it", async () => {
  let corrected = false;
  const s = screen({ during: async () => { if (!corrected) { corrected = true; s.els.wz_deposit.value = "1500"; } } });
  s.els.wz_deposit.value = "600";
  await s.click(s.els.wz_q_copy);
  assert.equal(s.wiz.job.deposit_amount, 600, "the first save carried what was typed at the click");
  assert.equal(s.els.wz_deposit.filledWith, "600", "noted is what was sent, not what the box holds now");
  assert.notEqual(s.els.wz_deposit.value, s.els.wz_deposit.filledWith, "so the correction still reads as an edit");
  await s.wizBack();
  assert.ok(s.calls.includes("save:1500"), `the next door sends the correction: ${s.calls}`);
  assert.equal(s.wiz.job.deposit_amount, 1500);
  assert.equal(s.els.wz_deposit.filledWith, "1500");
});

test("Finish does not finish a job whose screen was left while its save was on its way", async () => {
  // A Change (or Back) that landed first has moved the wizard to another step.
  const s = screen({ during: async (env) => { env.wiz.step = 4; } });
  await s.wizNext();
  assert.ok(!s.calls.includes("finish") && !s.calls.includes("close"), `nothing finished: ${s.calls}`);
  assert.equal(s.els.wizNext.disabled, false, "Next is live again");
  // Undisturbed, Finish saves, finishes and closes.
  const plain = screen();
  await plain.wizNext();
  assert.deepEqual(plain.calls, ["save:500", "finish", "close"]);
});

test("Back waits while Next or Finish is saving", async () => {
  const s = screen();
  s.els.wizNext.disabled = true;
  await s.wizBack();
  assert.deepEqual(s.calls, []);
  assert.equal(s.wiz.step, 7);
});

test("a door whose save came back after the screen was left does nothing more", async () => {
  const s = screen({ during: async (env) => { env.wiz.step = 4; } });
  s.els.wz_deposit.value = "900";
  await s.click(s.els.wz_q_copy);
  assert.ok(!s.calls.some((c) => c === "copy" || c.startsWith("sent:")), `${s.calls}`);
});

test("Preview closes its blank tab when the save throws", async () => {
  const s = screen({ saveOk: "throws" });
  s.els.wz_deposit.value = "900";
  await assert.rejects(s.click(s.els.wz_q_open));
  assert.ok(s.tab.closed && s.tab.location.href === "");
});

test("CANARY: the old two-screen Copy link handed the link over without saving the schedule", async () => {
  // The handler as it stood before a728, against the same stand-ins.
  const old = `function wire(){ $('wz_q_copy').addEventListener('click', async ()=>{ if (!(await wizSendAnyway())) return; await copyLinkOrSay(quoteLinkFor(wiz.job), 'wizMsg'); }); }`;
  const s = screen();
  const calls = s.calls; calls.length = 0;
  const el = box();
  new Function("$", "wizSendAnyway", "copyLinkOrSay", "quoteLinkFor", "wiz", `${old}\nwire();`)(
    () => el, async () => { calls.push("anyway"); return true; }, async () => { calls.push("copy"); return true; }, () => "", s.wiz);
  await s.click(el);
  assert.ok(!calls.some((c) => c.startsWith("save:")), "the canary must show the missing save");
});
