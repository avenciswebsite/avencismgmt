# Recurrence & Notification Architecture

**Document:** `docs/task-management/10_RECURRENCE_AND_NOTIFICATION_ARCHITECTURE.md`  

## 1. Deterministic Recurring Task Engine (`recurrenceEngine.ts`)
- **Supported Frequencies**: `daily`, `weekly`, `monthly`, `quarterly`, `yearly`, `every_n_days`, `every_n_weeks`, `working_days`, `custom`.
- **Edge-Case Handling**:
  - Month-end clamping (e.g., Jan 31 → Feb 29 in leap years like 2024, Feb 28 in non-leap years like 2026).
  - First/Nth/Last weekday of month (`getNthWeekdayOfMonth`).
  - Working-day schedules skipping `client_policies.weekly_off_days` and `statutory_holidays`.
  - Fixed-schedule vs completion-relative (`schedule_mode = 'fixed' | 'from_completion'`).
- **History & Duplicate Prevention**:
  - `task_occurrences` enforces `UNIQUE (recurrence_rule_id, occurrence_date)`.
  - Completing a recurring task records `completed_at` & `completed_by` on the current occurrence and advances the task's `scheduledDate` without erasing history.
  - Bounded future horizon (12 occurrences per batch) prevents infinite row generation.

## 2. Reminders, Notifications & Escalations
- **In-App Notifications**: Stored in `task_notifications` with `idempotency_key UNIQUE`, `is_read`, `read_at`, and `deep_link`, surfaced in `TopNav.tsx` bell dropdown.
- **Reminders**: `task_reminders` supports `scheduled`, `relative`, `recurring`, `urgent`, and `location` types. External channels (`email`, `push`) are recorded as `deferred` with explicit diagnostic message until SMTP/VAPID provider credentials and server-side Edge Function / `pg_cron` scheduling are provisioned.
- **Escalation Rules**: `task_escalation_rules` + `task_escalation_logs` enforce per-company throttling (`throttle_hours`) and notify authorized roles without imposing payroll penalties.
