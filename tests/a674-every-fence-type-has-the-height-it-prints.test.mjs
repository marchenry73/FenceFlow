// A674 -- THE PHONE PRINTED A SPLIT RAIL'S HEIGHT AND HAD NO BOX TO SET IT.
//
// FenceRun.shownHeightFt goes on the quote, the contract and the crew's sheet.
// For a split rail it is panelHeightFt, which starts at 6, and the side's
// screen offered only the number of rails. Every type's fields must be able to
// write the column its documents read.
//
// Run: node --test tests/a674-every-fence-type-has-the-height-it-prints.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCREEN = readFileSync(
  path.join(ROOT, "app/src/main/java/com/fenceestimator/app/ui/runs/RunEditScreen.kt"), "utf8").replace(/\r\n/g, "\n");

const bodyOf = (name) => {
  const from = SCREEN.indexOf(`private fun ${name}(`);
  assert.ok(from > 0, `${name} is gone from RunEditScreen -- re-read this file`);
  return SCREEN.slice(from, SCREEN.indexOf("\n}\n", from));
};

for (const [fields, column] of [
  ["VinylFields", "panelHeightFt"], ["AluminumFields", "panelHeightFt"], ["WoodFields", "panelHeightFt"],
  ["SplitRailFields", "panelHeightFt"], ["ChainLinkFields", "fabricHeightFt"],
]) {
  test(`${fields} can set ${column}, by typing and by chip`, () => {
    const body = bodyOf(fields);
    assert.match(body, new RegExp(`PositiveNumberField\\([^\\n]*initialValue = run\\.${column}`));
    assert.match(body, new RegExp(`HeightChips\\(current = run\\.${column}`));
    assert.ok((body.match(new RegExp(`r\\.copy\\(${column} = `, "g")) || []).length >= 2,
      "both the box and the chips must write it");
  });
}

test("every fence type on the screen is one of those", () => {
  const used = new Set([...SCREEN.matchAll(/\{ (\w+Fields)\(currentRun, editable, viewModel\) \}/g)].map((m) => m[1]));
  assert.deepEqual([...used].sort(),
    ["AluminumFields", "ChainLinkFields", "SplitRailFields", "VinylFields", "WoodFields"]);
});
