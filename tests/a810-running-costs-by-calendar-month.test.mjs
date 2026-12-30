// a810: "6,000 a month" costs 6,000 in a whole January and in a whole February.
// An average month (365.25 / 12 days) charged January 6,110.88 and February
// 5,519.51. Each day is now its own calendar month's share. Dates are made in
// this machine's calendar, as the report's are in the browser's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { runningCostShare } from "../website/js/lib/running-costs.mjs";

const day = (y, m, d) => new Date(y, m - 1, d).getTime();
const share = (from, to, monthly = 6000) => runningCostShare({ monthly, from, to, now: day(2030, 1, 1) });

test("a whole month costs the monthly amount, whatever its length", () => {
  assert.deepEqual(share(day(2027, 1, 1), day(2027, 2, 1)), { days: 31, cost: 6000 });
  assert.deepEqual(share(day(2027, 2, 1), day(2027, 3, 1)), { days: 28, cost: 6000 });
  assert.deepEqual(share(day(2028, 2, 1), day(2028, 3, 1)), { days: 29, cost: 6000 }, "a leap February");
  // March holds the spring clock change in North America and Europe.
  assert.deepEqual(share(day(2027, 3, 1), day(2027, 4, 1)), { days: 31, cost: 6000 });
});

test("a whole year is twelve months exactly, and a quarter three", () => {
  assert.deepEqual(share(day(2027, 1, 1), day(2028, 1, 1)), { days: 365, cost: 72000 });
  assert.deepEqual(share(day(2027, 1, 1), day(2027, 4, 1)), { days: 90, cost: 18000 });
});

test("part of a month is its days at that month's rate; across two months, each its own", () => {
  assert.equal(share(day(2027, 2, 1), day(2027, 2, 15)).cost, 3000);
  // 3 days of January at 6000/31 and 4 of February at 6000/28.
  const across = share(day(2027, 1, 29), day(2027, 2, 5));
  assert.equal(across.days, 7);
  assert.equal(across.cost, Math.round((3 * 6000 / 31 + 4 * 6000 / 28) * 100) / 100);
});

test("nothing to charge stays nothing", () => {
  assert.deepEqual(share(day(2027, 1, 1), day(2027, 2, 1), 0), { days: 31, cost: 0 });
  assert.deepEqual(share(day(2027, 2, 1), day(2027, 1, 1)), { days: 0, cost: 0 });
});
