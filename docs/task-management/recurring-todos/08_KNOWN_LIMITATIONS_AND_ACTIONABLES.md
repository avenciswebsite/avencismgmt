# 08 — Known Limitations and Remaining Actionables

## 1. Supabase Free-Plan Background Scheduling Constraint
- **Observed Infrastructure**: Live PostgreSQL extensions on project `mlopgvkvzhwhkbewhefb` include `pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault`, and `uuid-ossp`. **`pg_cron` and `pg_net` are not enabled** (Supabase Free Plan).
- **Mitigation Implemented**: All occurrence generation and missed-period evaluation run deterministically in PostgreSQL inside `reconcile_recurring_schedules` (called on module access / refresh / manual Reconcile), catching up accurately across missed days (up to 90 iterations per schedule per call).
- **Limitation**: If the Supabase project is paused or if zero users open the Task Management module on a given day, morning `recurring_due` / `recurring_missed` rows are generated and logged upon the next authorized DB access or external trigger rather than at a wall-clock 00:05 AM tick.
- **Recommended Production Actionable**: For strict overnight 00:05 IST push/email delivery even before any user logs in, upgrade to Supabase Pro (`pg_cron`) OR configure a free external cron (e.g., GitHub Actions / Cloudflare Cron Trigger via `wrangler.json`) calling a Supabase Edge Function invoking `reconcile_recurring_schedules()` with a service role secret.

## 2. Browser UI Automation & Live Email/Push Channels
- Desktop & mobile responsive layouts (`lg:hidden` cards vs desktop tables) were verified structurally across Tailwind breakpoints (`RecurringTodosPage.tsx`, `RecurringScheduleModal.tsx`, `QuickAddModal.tsx`, `TaskDetailDrawer.tsx`), and interactive Playwright/Chrome browser screenshots were not captured in this automated pass; visual QA on a staging URL is recommended after deploy.
- Email and Web Push delivery channels remain deferred per existing `task_notifications` architecture (`10_RECURRENCE_AND_NOTIFICATION_ARCHITECTURE.md`); in-app notification records (`TopNav` bell drawer) are created idempotently on recurring assignment, due generation, missed occurrences, pause, resume, and discontinuation.
