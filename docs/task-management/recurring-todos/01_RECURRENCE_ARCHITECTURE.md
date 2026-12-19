# 01 — Recurrence Architecture

## Extended Existing Components (No Parallel Module Created)
Rather than creating duplicate tables or a separate application module, this enhancement extends existing Module 02 primitives:

| Layer | Reused Primitive | Enhancement Applied |
| :--- | :--- | :--- |
| Database Tables | `task_recurrence_rules`, `task_occurrences`, `tasks`, `task_activity_logs`, `task_notifications` | Extended columns, indexes, uniqueness on `(recurrence_rule_id, occurrence_key)`, 1:1 `tasks.occurrence_id`, hardened RLS & triggers |
| Core Engine | `src/modules/task-management/utils/recurrenceEngine.ts` | Added `calculateOccurrenceWindow`, `resolveMonthTargetDate`, `projectFutureOccurrences`, `formatRecurrenceSummary`, `formatCompletionFeedback`, `todayInTimezone` |
| NLP Quick Add | `src/modules/task-management/utils/naturalLanguageParser.ts` | Added `"once a week"`, `"once a month"`, `"every month on the 5th"`, `"first working day of every month"`, etc. |
| Service Layer | `src/modules/task-management/services/recurringScheduleService.ts` + `taskFilterLabelService.ts` | Bridges PostgreSQL atomic RPCs (`reconcile_recurring_schedules`, `complete_task_occurrence_atomic`, etc.) with local/offline store parity |
| State Context | `src/modules/task-management/context/TaskDataContext.tsx` | Reconciles schedules on load, hydrates `recurrenceRule` and `occurrence` onto tasks, exposes lifecycle mutations & user confirmation feedback |
| UI Surface | `QuickAddModal.tsx`, `TaskDetailDrawer.tsx`, `TaskCollectionPage.tsx`, Layouts, `PerformanceWorkloadPage.tsx` | Added `RecurringTodosPage.tsx`, `RecurringScheduleModal.tsx`, recurrence filters, Kanban/Table/Calendar parity |

## Server-Side Idempotent Reconciliation Engine
Browsers cannot guarantee overnight tab execution and Supabase Free Plan excludes `pg_cron` and `pg_net`. To guarantee reliability:
- PostgreSQL `public.reconcile_recurring_schedules(p_client_id, p_as_of_date)` locks each schedule using `pg_advisory_xact_lock(hashtext('rec_rule:' || v_rule.id::text))` and executes transactionally inside `SECURITY DEFINER`.
- Evaluates expired open occurrences against `missed_policy`, enforces `require_completion` gating if configured, auto-resumes expired `paused_until` schedules without backfilling pause gaps, and catches up missed/current-period occurrences (bounded up to 90 iterations per run).
- invoked automatically when authorized users load Task Management views (`TaskDataContext.refreshAll`) or trigger **Reconcile** manually, recovering safely after database inactivity or offline gaps.
