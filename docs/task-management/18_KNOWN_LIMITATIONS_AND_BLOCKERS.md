# Known Limitations & External Blockers

**Document:** `docs/task-management/18_KNOWN_LIMITATIONS_AND_BLOCKERS.md`  

1. **Database Migration Status (RESOLVED)**:
   - Local Docker Supabase (`127.0.0.1:54321`) started cleanly after adding an `IF EXISTS` guard around `rls_auto_enable()` in `20261115000020_security_hardening.sql`; all 29 migrations applied and `16/16` live RLS/RPC tests passed.
   - Following explicit authorization, Migrations 26–29 were applied sequentially to target project `mlopgvkvzhwhkbewhefb` (`new_tables_without_rls = 0`, `AVENCIS` `is_internal = true`, `task-attachments` private bucket verified).
   - Remaining SQL linter notices on `mlopgvkvzhwhkbewhefb` are non-blocking `WARN`/`INFO` optimization advisories (`auth_rls_initplan`, `unindexed_foreign_keys`, `multiple_permissive_policies`).
2. **External Notification Delivery (Email / Push / Location Reminders)**:
   - In-app notifications and reminder schedules are implemented. Email (`SMTP`) and Web Push (`VAPID` + Edge Function / `pg_cron`) require external provider credentials and server-side Edge Functions, so they are persisted as `deferred` with diagnostic messages rather than simulated.
   - Native background location reminders are deferred (schema supports `reminder_type = 'location'`).
3. **External Calendar & Webhook Integrations (Google / Outlook / Email-to-Task / AI Assist)**:
   - `.ics` calendar export works natively; bidirectional OAuth sync (`Google Calendar`, `Microsoft Graph`), inbound email MX/SMTP parsing, outbound webhooks, and LLM-based AI task breakdown require external API credentials/Edge Functions and are explicitly flagged as awaiting credentials.
4. **Live Browser / Headless E2E Verification**:
   - No live browser DOM rendering pass was executed against a running Supabase-migrated backend in this session.
