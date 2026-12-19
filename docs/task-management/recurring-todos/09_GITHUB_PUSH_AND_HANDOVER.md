# 09 — GitHub Push and Handover Notes

## Repository & Branching Strategy
- **Remote Repository**: `https://github.com/avenciswebsite/avencismgmt.git` (`origin`)
- **Feature Branch**: `feature/permanent-recurring-todos` (created from `main` so automated Cloudflare deployment on `main` via `wrangler.json` is not triggered before team review, while live Supabase migrations are already applied and backward-compatible).
- **Pre-Existing Unrelated Local Changes Preserved**: `supabase/.temp/cli-latest` and `supabase/scripts/` were deliberately excluded from staging and left untouched.

## Included Change Scope
- `supabase/migrations/20261220000030_permanent_recurring_todos.sql`
- `src/App.tsx`
- `src/modules/task-management/**` (types, `recurrenceEngine.ts`, `naturalLanguageParser.ts`, `recurringScheduleService.ts`, `taskFilterLabelService.ts`, `taskService.ts`, `services/index.ts`, `taskPermissions.ts`, `TaskDataContext.tsx`, `QuickAddModal.tsx`, `RecurringScheduleModal.tsx`, `TaskDetailDrawer.tsx`, `TaskSidebarContent.tsx`, `RecurringTodosPage.tsx`, `TaskCollectionPage.tsx`, `PerformanceWorkloadPage.tsx`, `TaskListLayout.tsx`, `TaskKanbanLayout.tsx`, `TaskCalendarLayout.tsx`, `TaskTableLayout.tsx`, `__tests__/verifyRecurringTodos.ts`)
- `docs/task-management/recurring-todos/00..09*.md`

## Production Deployment & Operational Checklist
1. Database migrations (`permanent_recurring_todos_part1_schema_rls` through `part5_auto_resume_fix`) are already applied on Supabase project `mlopgvkvzhwhkbewhefb`.
2. Merge `feature/permanent-recurring-todos` into `main` when ready to roll out the updated frontend bundle (`dist/`) to Cloudflare Workers (`avencismgmt`).
3. Optional Production Upgrade: For unattended midnight reconciliation without user logins, add a scheduled worker / Edge Function cron calling `reconcile_recurring_schedules()`.
