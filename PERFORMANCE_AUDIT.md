# Performance audit

25 November 2026, against build **955**.

Everything here is measured, and each measurement says where it came from. No
number in this document is an estimate, and where I have a mechanism but no
before/after I say so instead of quoting a speedup.

Two caveats that apply to the whole database section, stated once:

- The counters are **lifetime**, reset 13 August 2026 — 104 days. They are not
  a steady-state production sample.
- This database has been under heavy development the whole time. Some of what
  follows is historical cost that will not recur. Where I think that is true I
  say it.

---

## 1. The symptom: 45–105 ms per call on tables with a few hundred rows

From `pg_stat_statements` on the live project, ordered by total time. Row
counts measured in the same query.

| what the phone and office call | calls | mean | min | max | rows in the table |
|---|---|---|---|---|---|
| `INSERT INTO job_steps` | 6,732 | **105.8 ms** | 1.7 | 656.8 | 450 |
| `INSERT INTO job_steps` (2nd shape) | 6,686 | 86.9 ms | 1.6 | 543.8 | 450 |
| `SELECT * FROM job_steps` (paged) | 6,159 | **70.7 ms** | **28.5** | 231.3 | 450 |
| `SELECT * FROM estimate_line_items` | 5,628 | 62.0 ms | — | — | 490 |
| `SELECT * FROM material_items` | 4,298 | 46.5 ms | — | — | 870 |
| `SELECT sync_id FROM job_steps` | 6,692 | **0.4 ms** | 0.2 | 109.0 | 450 |

The whole database holds **45 jobs**. These tables are tiny, and a call still
averages a tenth of a second.

Note the last row. Same table, same policies, same session — **0.4 ms**. Any
explanation has to account for that too.

### 1.1 I had a theory, and measuring it killed it

The obvious culprit is the best-documented trap in Postgres row-level
security, and this schema has it everywhere:

```
total policies on the public schema ..... 173
policies calling current_company_id() ... 104  (70 USING, 34 WITH CHECK)
policies that hoist it into a subselect ... 0
```

`current_company_id()` is `STABLE`, `SECURITY DEFINER`, and reads `profiles`.
Written bare it *can* be re-evaluated per row; written
`(select current_company_id())` it is hoisted to an InitPlan and runs once.
And `pg_stat_user_tables` looked like the smoking gun: **`profiles`, 11 rows,
36,673,759 sequential scans, 303 million tuples read**; `companies`, 13 rows,
16.9 million scans.

I wrote that up as the cause. It is **wrong**, and here is what refuted it.

**`EXPLAIN (ANALYZE, BUFFERS)` of the slow paged read, run as `authenticated`
with a real profile's claims:**

```
Seq Scan on job_steps  (actual time=0.166..0.166 rows=0 loops=1)
  Filter: (deleted_at IS NULL) AND (company_id = (InitPlan 1).col1)
          AND (NOT company_is_suspended()) AND ...
  Rows Removed by Filter: 450
One-Time Filter: (current_company_id() = (InitPlan 1).col1)
Planning Time: 1.161 ms
Execution Time: 0.753 ms
```

**`One-Time Filter`.** The planner already hoists it. It is not running per
row, with or without the subselect. And the whole statement executes in
**0.753 ms** — a hundredth of the 70.7 ms mean.

**Timing the helpers directly, five calls each in one session:**

| | 1st call | 2nd | 3rd | 4th | 5th |
|---|---|---|---|---|---|
| `current_company_id()` | 2.799 ms | 0.287 | 0.167 | 0.141 | 0.142 |
| `company_is_suspended()` | 1.027 ms | 0.338 | 0.326 | 0.308 | 0.279 |
| `count(*) from job_steps` | 2.021 ms | 0.077 | 0.072 | 0.062 | 0.060 |

A few milliseconds cold, a fraction of one warm. Not 70.

**And the indexes are right**, which was the other obvious guess:

```
job_steps_company_sync_idx    (company_id, sync_id)   <- exactly the ORDER BY
job_steps_deleted_idx         (company_id, deleted_at)
estimate_line_items_company_sync_idx, _company_updated_idx, _deleted_idx
```

**Triggers:** two on `job_steps`, `touch_updated_at` and
`enforce_delete_permission`. Both trivial.

So the 36 million scans of `profiles` are real, and they are *not* what costs
the time. On an 11-row table a sequential scan is the correct plan and takes
microseconds; 36 million of them is a large number attached to a small cost.
Counting something is not the same as it mattering — I had two measurements
that fit a story, and the story was still false.

### 1.2 What is actually left

Five explanations eliminated **by measurement**: per-row policy evaluation,
missing indexes, trigger work, expensive helper functions, and row volume.
Inside the database, this query costs 0.75 ms.

The cost is therefore **outside the statement**: connection acquisition
through the pooler, backend cold start, instance size, or contention during
sync bursts. The shape of the numbers agrees — inserts run from **1.7 ms to
657 ms** with a standard deviation of 50, which is not a query that is slow
but a query that *waits*. The one exception is the paged read, whose **28.5 ms
floor** means it is never fast; that one still has something consistent in it
and is the better thread to pull.

Both need something I do not have: a request traced from the phone through
Supavisor to the backend, and the instance's own CPU and connection metrics
from the Supabase dashboard. **That is the next step, and it is not a code
change.**

### 1.3 On `supabase_r79_hoist_policy_helper_pilot.sql`

It is written and **not applied**. It hoists the helper on `job_steps` alone.

Be clear about its status: it is **correct practice and the documented
Supabase recommendation**, but the evidence above says it will probably change
nothing here, because the planner is already hoisting. Apply it if you want to
settle that, or leave it. What it is *not* is the fix for §1, and I am not
going to let the earlier draft of this document imply that it was.

```powershell
node scripts/measure-policy-cost.mjs job_steps --save before
```

Then apply, use the app for a day, and:

```powershell
node scripts/measure-policy-cost.mjs job_steps --against before
```

That compares only the calls made *in between* — a cumulative mean built from
six thousand earlier calls barely moves, so comparing the means would show
nothing either way.

---

## 2. The office page weighs 2 MB, and 1.8 MB of it is script

Measured on disk and over the wire.

| page | raw | gzip (what travels) | inline script |
|---|---|---|---|
| `dashboard.html` | **2,086 KB** | **640 KB** | **1,822 KB** |
| `admin.html` | 327 KB | 101 KB | 269 KB |
| `quote.html` | 187 KB | 62 KB | 159 KB |
| `index.html` | 65 KB | 20 KB | 30 KB |
| `welcome.html` | 59 KB | 20 KB | 30 KB |

`dashboard.html` is 34,425 lines in one file. The live server confirms it:
`Content-Length: 662324`, `Content-Encoding: gzip`, `Cache-Control: max-age=600`.

This is **not** the top priority, and I want to be clear why. It is one file,
cached, served from a CDN, on a screen an owner opens once and keeps open all
day. Splitting it is a large, risky refactor of the product's most important
screen, and §1 is a bigger win for far less risk. Revisit it when the page is
being restructured for another reason, not on its own.

The one thing worth knowing: `Cache-Control: max-age=600` means every visit
more than ten minutes apart revalidates. The ETag makes that a cheap 304, so
the cost is a round trip, not 640 KB.

---

## 3. Fixed in this work: 18 third-party requests on the critical path

Measured in a real browser, live site, before the change:

```
total requests ......... 27
to esm.sh .............. 17   (+1 for the entry module = 18 third-party)
domInteractive ......... 461 ms
domContentLoaded ...... 1268 ms
```

That one `import` line fanned out into seventeen further requests to a host
this project does not control, the slowest taking 342 ms, all of them on the
path to the office being usable. Commit `11bca98` vendors the client.

After, the same page loaded from the vendored copy:

```
total requests .......... 9
third-party requests .... 0
domInteractive ......... 207 ms
domContentLoaded ....... 328 ms
```

**Read that comparison carefully.** The "after" was served from localhost, so
the timings are flattered by the absence of network latency and the two are not
directly comparable. What *is* directly comparable, and is the real result, is
**eighteen third-party round trips removed from the critical path**, each of
which cost between 72 ms and 342 ms on the live measurement.

The security half of that change is in `SECURITY_AUDIT.md`; it is the more
important half.

---

## 4. Two costs worth knowing about, neither urgent

**4.1 `SELECT name FROM pg_timezone_names` — 1,477 calls, 740 ms each, 18
minutes of database time.** Nothing in this repository queries it. It is
PostgREST rebuilding its schema cache, and the recursive `base_types` query
beside it has exactly the same call count, which confirms it. 1,477 schema
reloads over 104 days is what a project under constant migration looks like,
so most of this is development cost that will not recur in production. Worth
knowing because it means **every DDL change costs the live API about a second
of stall**, which is an argument for batching migrations rather than applying
them one at a time during business hours.

**4.2 Realtime replication: 1.7 million calls, 4.75 hours of database time.**
The WAL-to-JSON query is Supabase's own, not ours, but its volume is set by
us: **19 of the 69 public tables are in the `supabase_realtime` publication**,
and every write to any of them pays. Whether all nineteen need live push — or
whether some only need to arrive at the next sync — is a product question, not
a code one. Each one removed is a proportional saving.

The nineteen: `change_orders, employees, estimate_line_items, expenses,
fence_runs, field_changes, job_access_requests, job_assignments, job_payments,
job_steps, jobs, material_items, payment_records, pricing_tiers, profiles,
punch_list_items, site_markers, sync_signals, time_entries`.

---

## 5. Not audited — do not read this document as covering them

- **The Android app.** No device and no emulator here. Nothing about cold
  start, frame timing, list scrolling, Room query cost or memory has been
  measured, and nothing in this document should be read as saying it is fine.
- **Edge function cold starts.** Not measured.
- **Behaviour under load.** There are 13 companies and 45 jobs. Every number
  above is from an almost-empty database. The §1 finding is the one that
  predicts what happens when it is not — which is why it is first.
- **Image and photo handling.** `job_photos` is in the realtime publication
  and nothing here looked at upload size, storage egress or thumbnailing.

---

## 6. In order

1. **Open the Supabase dashboard** and look at CPU, memory and connection
   count for this project, and at which compute tier it is on. Every
   explanation inside the database has been eliminated by measurement (§1.1),
   so the answer is in the instance or the pooler, and that is the one place
   I cannot reach from here. This is the whole of the performance work.
2. **Pull the 28.5 ms floor on the paged read** (§1.2). A floor is consistent
   work; a tail is contention. The floor is the easier of the two to chase and
   it is on the sync path the phone uses constantly.
3. Decide which of the nineteen realtime tables actually need live push
   (§4.2). Each one removed is a proportional saving on every write.
4. Batch migrations rather than applying them singly in working hours (§4.1):
   each DDL change stalls the live API for about a second.
5. **Do not** sweep the 104 policies on the strength of this document (§1.3).
   The planner is already hoisting the helper.
6. Leave `dashboard.html`'s size alone until something else opens that file
   anyway (§2).

---

## 7. A note on how this document changed

The first draft of §1 said the cause was per-row RLS evaluation, with two
measurements behind it — 104 unhoisted policies and 36 million scans of an
11-row table. Both numbers are correct. The conclusion drawn from them was
not, and `EXPLAIN` said so in one line: `One-Time Filter`.

It is left visible rather than tidied away because the near-miss is the useful
part. Two true measurements that fit a story are not the story, and the cost
of finding that out was one query.
