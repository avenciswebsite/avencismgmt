# 02 — Database Schema and Migrations

## Migration File & Live Database Application
- Canonical repository migration: `supabase/migrations/20261220000030_permanent_recurring_todos.sql`
- Applied cleanly to live Supabase project `mlopgvkvzhwhkbewhefb` in non-destructive additive parts:
  1. `permanent_recurring_todos_part1_schema_rls` (`20261219185559`)
  2. `permanent_recurring_todos_part2_reconcile_engine` (`20261219185658`)
  3. `permanent_recurring_todos_part3_lifecycle_rpcs` (`20261219185751`)
  4. `permanent_recurring_todos_part4_activity_log_fix` (`20261219191034`)
  5. `permanent_recurring_todos_part5_auto_resume_fix` (`20261219191151`)

## Schema Extensions
### `public.task_recurrence_rules`
- Added schedule metadata & assignment fields: `source_task_id`, `title`, `description`, `assignment_scope`, `primary_assignee_id`, `department_id`, `project_id`, `priority`, `visibility`, `label_ids`, `requires_approval`.
- Added cadence & calendar rules: `schedule_mode` (`fixed | flexible_period | from_completion`), `start_date`, `scheduled_time`, `deadline_time`, `deadline_offset_hours`, `week_start_day`, `monthly_rule`, `month_end_policy` (`clamp_to_last_day | skip_month`), `missed_policy` (`record_as_missed | carry_forward | require_completion`).
- Added lifecycle & reconciliation tracking: `schedule_status` (`active | paused | discontinued | archived | deleted`), `paused_at`, `paused_until`, `paused_periods_remaining`, `discontinued_at`, `discontinued_by`, `archived_at`, `deleted_at`, `next_occurrence_date`, `last_reconciled_at`, `last_generation_error`, `reminder_minutes_before`, `reminder_time`, `version`.

### `public.task_occurrences` & `public.tasks`
- Extended `status` check to include `pending`, `in_progress`, `in_review`, `missed`, `overdue` alongside `scheduled`, `completed`, `skipped`, `rescheduled`, `cancelled`.
- Added `occurrence_key` with `UNIQUE INDEX uq_task_occurrences_rule_key (recurrence_rule_id, occurrence_key)` for duplicate prevention across fixed, multi-weekday, flexible weekly (`W:YYYY-MM-DD`), and flexible monthly (`M:YYYY-MM`) periods.
- Added `period_start`, `period_end`, `scheduled_time`, `due_at`, `assignee_id`, `assignee_name_snapshot`, `completed_by_name`, `is_late`, `reopened_at`, `reopened_by`, `skipped_by`, `skipped_at`, `skipped_reason`, `missed_at`, `approval_status`, `is_edited_single`, `updated_at`.
- Linked `public.tasks.occurrence_id` (`REFERENCES public.task_occurrences(id)`) with unique partial index `uq_task_occurrences_task_id`.

## Integrity Triggers & RPCs
- `prepare_and_guard_task()`: Respects `avencis.system_recurrence_op` when reconciling system-generated occurrences so `creator_user_id` preserves the schedule creator rather than the viewer triggering catch-up.
- `guard_task_occurrence_history()`: Prevents non-super-admin direct updates from altering `completed_at`, `completed_by`, `occurrence_date`, `occurrence_key`, or `assignee_id` on completed/missed records.
- `sync_task_status_to_occurrence()`: Keeps `task_occurrences` synced when `review_task_approval_atomic` approves or rejects an approval-gated recurring task.
- Atomic RPCs: `is_company_working_day`, `resolve_month_target_date`, `calculate_occurrence_window`, `reconcile_recurring_schedules`, `complete_task_occurrence_atomic`, `reopen_task_occurrence_atomic`, `skip_task_occurrence_atomic`, `manage_recurrence_schedule_atomic`.
