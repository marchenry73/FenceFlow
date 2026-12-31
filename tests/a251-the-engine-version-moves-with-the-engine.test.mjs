// THE PRICING ENGINE CANNOT CHANGE WITHOUT ITS VERSION MOVING.
//
// This gap has now cost twice.
//
//   24 Nov 2026. A joined zero-length run was putting a NEGATIVE post count on
//   a quote. The fix landed in both engines and the parity gate went green.
//   Production never got it. scripts/verify-deployed-engine.mjs says why, in
//   its own header: "the redeploy trigger is a bump of ENGINE_VERSION, the fix
//   did not bump it, and nothing checked." Nine days of negative posts.
//
//   5 Dec 2026. ad30d865 "A panel does not bend round a corner, so count it
//   leg by leg" changed 134 lines of EstimateEngine.kt and did not bump the
//   version either. That one reached main on 7 Dec, and because the
//   version did not move, JobSync's skew guard cannot tell a phone carrying
//   the old rule from one carrying the new: engineVersionIsNewer returns false
//   on equal versions (JobSync.kt:2309), so the office is not seen as newer,
//   and branch (b) at JobSync.kt:1172-1196 lets the phone push its own total
//   over the office's correct one on any job whose quote has not been sent.
//
// Both times, every other gate was green. a94 compares source against what is
// DEPLOYED, so it says nothing while source and deployment agree and are both
// wrong. The parity gate holds the two engines to EACH OTHER, so a rule
// changed identically in both passes it. Nothing anywhere asked the one
// question this file asks: the math moved, so did the version move with it?
//
// THE STATE THIS FILE WAS BORN INTO IS NOW FIXED. The record was first seeded
// at a tree that still carried ad30d865's unbumped change; on the owner's
// instruction the same day, the version was bumped on both engines to 2026.12.7
// and all 94 fixtures regenerated, so a green run here now means what it says.
// This file catches the NEXT one.
//
// THE VERSION IS EXCLUDED FROM THE FINGERPRINT (blankVersion, below), and that
// is not a detail. Hashed with the constant in it, every bump moved the hash as
// well, so "both moved" was the only outcome a bump could ever produce and the
// "version moved, the math did not" branch could not fire -- which is precisely
// the case this bump was: the math had already shipped, only the version was
// missing. Excluding it made that branch reachable, and it fired.
//
// COMMENTS ARE STRIPPED BEFORE HASHING. A fingerprint that moves when somebody
// improves a comment is noise, and this repo's own tests.yml says what happens
// to noisy gates: "the first time that happened at an inconvenient moment the
// gate would be switched off for good." The two canaries at the bottom prove
// the stripping both ways -- a comment-only edit must NOT move the hash, and a
// one-character code edit MUST.
//
// Run: node --test tests/a251-the-engine-version-moves-with-the-engine.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { ROOT, ENTRY, abs, importClosure } from "../scripts/engine-fingerprint.mjs";

const KOTLIN_ENGINE = "app/src/main/java/com/fenceestimator/app/estimate/EstimateEngine.kt";
const TS_ENGINE = "supabase/functions/_shared/pricing/index.ts";

// ---------------------------------------------------------------------------
// THE RECORD. Update this in the SAME commit that changes the engine, and say
// in the commit message which of the two things you did:
//
//   - changed the math  -> bump PRICING_ENGINE_VERSION in BOTH engines (a94
//     check 1c holds them equal), regenerate fixtures/pricing/ with
//     ParityFixtureWriter, READ the diff, and put the new version + hash here;
//   - changed no math (a comment, a rename, a reordering) -> the stripped hash
//     should not have moved at all. If it did, the change is not what you
//     think it is. Look again before updating the hash alone.
// ---------------------------------------------------------------------------
const RECORD = {
  // 2026.12.31: posts are divided piece by piece between corners, ends and
  // gates, for every type of fence. Version and hash moved together.
  // Before that, bumped from 2026.11.17 on 7 Dec 2026 to cover ad30d865's leg-by-leg panel
  // count, which changed the math on 5 Dec and reached main on 7 Dec with the
  // version standing still. The fingerprint below did NOT move with it, and that is
  // correct: the code change was already in the tree when the hash was seeded,
  // so this commit moved the version alone. The next engine change must move
  // both.
  version: "2026.12.31",
  // sha256-16 of the comment-stripped, version-blanked, newline-normalised
  // engine sources, concatenated in sorted path order. Seeded 7 Dec 2026.
  hash: "68db2a0d0aadcbb6",
};

// ---------------------------------------------------------------------------
// Reading and hashing.
// ---------------------------------------------------------------------------

const read = (rel) => readFileSync(abs(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

/**
 * `text` with comments removed, so the hash is over code and not prose.
 *
 * Kotlin and TypeScript share the shapes that matter here: `//` to end of
 * line, `/* *\/` blocks, and double-quoted strings that may contain a `//`
 * which must not start a comment. Template literals and Kotlin raw strings are
 * NOT special-cased; a `//` inside one would be stripped. That is acceptable
 * because it is deterministic -- the hash still moves when such a line
 * changes, which is all this file needs -- and the canaries below prove the
 * stripper behaves on the real sources.
 */
export function stripComments(text) {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (c === "/" && next === "*") {
      i += 2;
      while (i + 1 < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i += 2;
    } else if (c === '"') {
      out += c;
      i++;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === "\\") {
          out += text[i];
          i++;
        }
        if (i < text.length) {
          out += text[i];
          i++;
        }
      }
      if (i < text.length) {
        out += text[i];
        i++;
      }
    } else {
      out += c;
      i++;
    }
  }
  // Collapse the whitespace the stripping leaves behind, so reflowing code
  // without changing it does not move the hash either.
  return out.replace(/\s+/g, " ").trim();
}

/** Every source file the pricing engine is made of, both halves, sorted. */
function engineFiles() {
  const ts = importClosure(ROOT, ENTRY).filter((p) => p !== ENTRY);
  return [...new Set([...ts, KOTLIN_ENGINE])].sort();
}

/**
 * The version declaration is BLANKED before hashing, so that the fingerprint
 * and the version are independent signals.
 *
 * Without this the constant is part of the hashed code, so a bump moves the
 * hash too -- every bump then looks like "both moved", and the case of a
 * version moving with no change in the math could never be reported. Blanked
 * rather than deleted so that a file which stops declaring it at all still
 * changes the hash.
 */
const blankVersion = (text) =>
  text.replace(/PRICING_ENGINE_VERSION\s*=\s*"[^"]*"/g, 'PRICING_ENGINE_VERSION = "<excluded>"');

function fingerprint() {
  const files = engineFiles();
  const h = createHash("sha256");
  for (const rel of files) {
    h.update(rel + "\u0000" + blankVersion(stripComments(read(rel))) + "\u0000");
  }
  return { hash: h.digest("hex").slice(0, 16), files };
}

function declaredVersion(rel, re) {
  const m = read(rel).match(re);
  assert.ok(m, `${rel} no longer declares PRICING_ENGINE_VERSION in a form this test can read`);
  return m[1];
}

// ---------------------------------------------------------------------------
// 1. The two engines still agree on what version they are.
// ---------------------------------------------------------------------------

test("both engines declare the same version", () => {
  const kt = declaredVersion(KOTLIN_ENGINE, /PRICING_ENGINE_VERSION\s*=\s*"([^"]+)"/);
  const ts = declaredVersion(TS_ENGINE, /PRICING_ENGINE_VERSION\s*=\s*"([^"]+)"/);
  assert.equal(
    kt,
    ts,
    `the phone declares engine ${kt} and the server declares ${ts}. ` +
      "A job priced on one and re-priced on the other would be compared by " +
      "JobSync using these strings, so they must move together."
  );
});

// ---------------------------------------------------------------------------
// 2. THE POINT OF THE FILE.
// ---------------------------------------------------------------------------

test("the engine has not changed without the version moving", () => {
  const { hash, files } = fingerprint();
  const version = declaredVersion(KOTLIN_ENGINE, /PRICING_ENGINE_VERSION\s*=\s*"([^"]+)"/);

  if (RECORD.hash === null) {
    assert.fail(
      "The record in this file has not been seeded. Paste these two values into RECORD:\n" +
        `    version: "${version}",\n` +
        `    hash: "${hash}",\n` +
        `  (fingerprint over ${files.length} engine files, comments stripped)`
    );
  }

  const versionMoved = version !== RECORD.version;
  const engineMoved = hash !== RECORD.hash;

  if (engineMoved && !versionMoved) {
    assert.fail(
      "THE PRICING ENGINE CHANGED AND PRICING_ENGINE_VERSION DID NOT.\n" +
        `  engine fingerprint ${RECORD.hash} -> ${hash}\n` +
        `  version still ${version}\n` +
        "This is the exact shape that shipped twice: the 24 Nov negative post counts\n" +
        "and ad30d865's leg-by-leg panel count. An unmoved version means the office\n" +
        "and a phone carrying the old rule compare as equal, so JobSync does not know\n" +
        "to defer, and a stale phone can push its total over a correct one.\n" +
        "  If you changed the math: bump the version in BOTH engines, regenerate\n" +
        "  fixtures/pricing/ (ParityFixtureWriter), read that diff, redeploy price-job,\n" +
        "  and update RECORD here.\n" +
        "  If you believe you changed no math: the stripped hash should not have moved.\n" +
        "  Look at the diff again before updating RECORD on its own."
    );
  }

  if (versionMoved && !engineMoved) {
    assert.fail(
      `PRICING_ENGINE_VERSION moved to ${version} but the engine's code did not change ` +
        `(fingerprint still ${RECORD.hash}).\n` +
        "A version bump is what triggers a redeploy and what phones compare against, so " +
        "bumping it with no change in the math makes every older phone defer to an office " +
        "that is computing exactly what they are. If the bump is deliberate anyway, update " +
        "RECORD.version here and say why in the commit message."
    );
  }

  assert.equal(
    `${version}|${hash}`,
    `${RECORD.version}|${RECORD.hash}`,
    "engine and version both moved; update RECORD in this commit"
  );
});

// ---------------------------------------------------------------------------
// 3. CANARIES. Without these the test above could be hashing nothing.
// ---------------------------------------------------------------------------

test("CANARY: the fingerprint really covers both engines", () => {
  const { files } = fingerprint();
  assert.ok(
    files.includes(KOTLIN_ENGINE),
    "the Kotlin engine is not in the fingerprint, so a change to the phone's pricing " +
      "would not move the hash at all"
  );
  assert.ok(
    files.some((f) => f.startsWith("supabase/functions/_shared/pricing/")),
    "no server pricing file is in the fingerprint, so importClosure resolved nothing"
  );
  assert.ok(
    files.length >= 10,
    `only ${files.length} engine files were found; the closure has collapsed and the ` +
      "fingerprint is covering less than the engine"
  );
});

test("CANARY: a one-character code change moves the hash", () => {
  const code = stripComments('fun f() { val x = 1 + panelWidth; return x }');
  const changed = stripComments('fun f() { val x = 2 + panelWidth; return x }');
  assert.notEqual(
    createHash("sha256").update(code).digest("hex"),
    createHash("sha256").update(changed).digest("hex"),
    "the hash does not distinguish a changed constant, so it cannot detect a math change"
  );
});

test("CANARY: the version is really excluded from the hash, on the real sources", () => {
  // The exclusion is only worth having if it fires on the files actually
  // hashed. A regex that matched nothing would leave the version inside the
  // fingerprint and nothing would say so.
  for (const rel of [KOTLIN_ENGINE, TS_ENGINE]) {
    const stripped = stripComments(read(rel));
    assert.ok(
      /PRICING_ENGINE_VERSION\s*=\s*"[^"]*"/.test(stripped),
      `${rel} does not declare PRICING_ENGINE_VERSION in the form blankVersion looks ` +
        "for, so the exclusion is a no-op there and a bump would move the fingerprint"
    );
    assert.ok(
      !blankVersion(stripped).includes(declaredVersion(rel, /PRICING_ENGINE_VERSION\s*=\s*"([^"]+)"/)),
      `the version string survives blanking in ${rel}, so a pure bump would move the ` +
        "fingerprint and 'version moved, engine did not' could never be reported"
    );
  }

  // And the two signals are independent in the direction that matters: change
  // only the version text, and the hashed text is identical.
  const before = blankVersion(stripComments('const PRICING_ENGINE_VERSION = "2026.01.1"; fun f() { return panels }'));
  const after = blankVersion(stripComments('const PRICING_ENGINE_VERSION = "2099.12.31"; fun f() { return panels }'));
  assert.equal(before, after, "a version-only change still moves the hashed text");

  // But dropping the declaration is a real change and must still be visible.
  const dropped = blankVersion(stripComments('fun f() { return panels }'));
  assert.notEqual(
    before,
    dropped,
    "a file that stops declaring PRICING_ENGINE_VERSION hashes the same as one that " +
      "declares it, so the engine could lose its version entirely without this noticing"
  );
});

test("CANARY: a comment-only change does NOT move the hash", () => {
  const a = stripComments('// one way of saying it\nfun f() { return panels }\n/* and another */');
  const b = stripComments('// a completely different comment\nfun f() { return panels }\n/* reworded */');
  assert.equal(
    a,
    b,
    "comments are reaching the hash, so this gate would redden every time somebody " +
      "improves a comment -- and a noisy gate gets switched off"
  );
  assert.equal(a, "fun f() { return panels }", "the stripper mangled the code it kept");
});
