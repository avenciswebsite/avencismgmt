# 05 — Functional Test Results

All functional scenarios were executed autonomously against both:
1. **TypeScript Engine & Service Test Suite** (`src/modules/task-management/__tests__/verifyRecurringTodos.ts`, bundled with `esbuild` and executed in Node `v22.12.0` using injectable `asOfDateIso` test dates).
2. **Live PostgreSQL Database & RPC Verification** (executed on Supabase project `mlopgvkvzhwhkbewhefb` inside a clean rollback transaction).

| Area | Scenarios Verified | Outcome |
| :--- | :--- | :--- |
| Daily Recurrence | Creation with indefinite default, immediate occurrence 1 generation, early/on-time completion advancing `next_occurrence_date`, next-day generation, preservation of completion history | **PASS** (TS + Live DB) |
| Duplicate Prevention & Concurrency | Double `reconcile_recurring_schedules` calls on same date, duplicate `complete_task_occurrence_atomic`, unique `(recurrence_rule_id, occurrence_key)`, `pg_advisory_xact_lock` | **PASS** (TS + Live DB) |
| Working Days & Holidays | Skipping Sunday `weekly_off_days` (`2026-12-20` -> `2026-12-21`) and statutory holiday (`2026-12-25` -> `2026-12-26`) | **PASS** |
| Weekly Fixed & Flexible | Monday fixed rule completed late Wednesday (`2026-12-23`) keeps next Monday (`2026-12-28`); Flexible weekly creates single `W:2026-12-21` row, no duplicate mid-week after Tuesday completion, recreates `W:2026-12-28` next week | **PASS** |
| Monthly & Calendar Boundaries | 31st clamps to `2027-02-28` (non-leap) and `2028-02-29` (leap year); December `2026-12-15` advances cleanly to `2027-01-15`; flexible month `M:YYYY-MM` | **PASS** (TS + Live DB) |
| Missed Occurrence Policies | `record_as_missed` marks `2026-12-21` & `2026-12-22` missed on catch-up to `2026-12-23` while generating `2026-12-23` normally | **PASS** (TS + Live DB) |
| Pause & Resume | Pausing suspends occurrence generation; auto-resume on `paused_until` (`2026-12-26`) resumes forward without backfilling Dec 24–25 | **PASS** (TS + Live DB — caught & fixed auto-resume catch-up bug) |
| Discontinuation & Edit Scopes | Discontinue blocks `2026-12-28`/`2026-12-30` while preserving completed Dec 20 record; editing single occurrence leaves Dec 21 task title untouched | **PASS** (TS + Live DB) |
| NLP Quick Add & Projections | Parsed `"Check sales report every day at 9 AM"`, `"Call Mr. X every Monday"`, `"Review expenses every month on the 5th"`, `"Conduct client review once a month"`; future calendar projection skips already-materialized keys | **PASS** |
| Compliance Reporting | Excludes pauses & skips, counts completed/missed/overdue accurately (`clientAComplianceRate: 40%` for 2 completed / 5 finished periods) | **PASS** |
