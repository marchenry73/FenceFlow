// Sums the Android unit test results Gradle wrote (tests, failures, errors, skipped).
//   node scripts/sum-junit.mjs [folder]   (default app/build/test-results/testDebugUnitTest)
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] ?? 'app/build/test-results/testDebugUnitTest';
const t = { files: 0, tests: 0, failures: 0, errors: 0, skipped: 0 };
for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.xml'))) {
  const head = fs.readFileSync(path.join(dir, f), 'utf8').match(/<testsuite\b[^>]*>/)?.[0] ?? '';
  t.files++;
  for (const k of ['tests', 'failures', 'errors', 'skipped']) t[k] += Number(head.match(new RegExp(`\\b${k}="(\\d+)"`))?.[1] ?? 0);
}
console.log(JSON.stringify(t));
process.exitCode = t.failures + t.errors > 0 ? 1 : 0;
