# 00 — Permanent Recurring To-Dos Implementation Summary

## Executive Overview
Extended Avencis WFM Module 02 (`src/modules/task-management/`) with a persistent **Daily, Weekly, and Monthly Recurring To-Dos** management system while preserving existing one-time task workflows, Attendance, Leave, and Payroll.

## Key Architectural Upgrades
1. **Schedule vs. Occurrence Separation**: Extended existing `public.task_recurrence_rules` as permanent routine definitions and `public.task_occurrences` (linked 1:1 with `public.tasks.occurrence_id`) as discrete period instances, preserving full historical audit trails instead of mutating a single task row's `scheduled_date`.
2. **Default Indefinite Recurrence**: All newly created recurring responsibilities default to `end_type = 'never'` ("Repeat indefinitely until manually stopped").
3. **Completion & Lifecycle Semantics**:
   - Completing a recurring task completes **only that period's occurrence** (`complete_task_occurrence_atomic`), leaving the schedule active and advancing `next_occurrence_date`.
   - Distinct lifecycle actions: **Complete**, **Reopen**, **Skip (with reason)**, **Pause** (indefinitely, until date, or for N periods without generating pause-period backlog), **Resume**, **Edit Scope** (`This occurrence only` vs. `This & future occurrences`), **Stop Repeating (Discontinue)**, **Archive**, and **Soft Delete**.
4. **Daily, Weekly & Monthly Support**:
   - Daily: Every day, company working days (`client_policies.weekly_off_days` + `statutory_holidays`), custom weekdays, every N days.
   - Weekly: Fixed weekday(s) and **Flexible Weekly** (`schedule_mode = 'flexible_period'`, key `W:YYYY-MM-DD`, one occurrence per week).
   - Monthly: Specific date (`1-31` with month-end clamping for 29/30/31 or `skip_month`), `first_day`, `last_day`, `first_working_day`, `last_working_day`, `nth_weekday`, and **Flexible Monthly** (key `M:YYYY-MM`).
5. **UI, Views & Compliance**:
   - Dedicated **Recurring To-Dos** navigation & tabbed workspace (`/tasks/recurring` via `RecurringTodosPage.tsx`) with **Daily / Weekly / Monthly / All Active / Paused / Archived** tabs and mobile card layout.
   - Integrated across **Quick Add** (+ enhanced NLP parser), **Task Detail Drawer** (Edit Scope + Occurrence History), **Today** (Current Period section for flexible weekly/monthly), **Upcoming** (projected occurrences), **List**, **Kanban**, **Calendar**, **Table**, Filters, **Performance & Compliance Reporting**, and **In-App Notifications**.
