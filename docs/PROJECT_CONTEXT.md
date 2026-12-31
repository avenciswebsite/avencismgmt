# Avencis Workforce Management System (WFM) — Persistent Project Context & Pre-Implementation Audit

**Last Updated:** 2026-12-31  
**Workspace:** `c:\Avencis Management`  
**Git Remote / Branch:** `origin` (`https://github.com/avenciswebsite/avencismgmt.git`) on `main` (`a4291e8`)  
**Supabase Project:** `mlopgvkvzhwhkbewhefb` (`https://mlopgvkvzhwhkbewhefb.supabase.co`)  
**Deployment Status:** `wrangler.json` present (`wrangler@4.172.1`); local `npx wrangler whoami` is unauthenticated (`wrangler login` required unless auto-deployed via external Cloudflare Git integration).

---

## Pre-Implementation Audit (Multi-Client Management, Attendance Master Panel, MOM, Cross-Client Tasks & UX Simplification)

### 1. Current Implementation Status
- **Authentication & RBAC:** `user_profiles` supports `super_admin`, `hr_admin`, `payroll_admin`, `client_admin`, `client_manager`, `location_manager`, `employee` with `guard_user_profile_privilege_escalation()` trigger and `is_platform_super_admin()` RLS helper. Two bootstrap `super_admin` accounts exist (`admin@avencis.com`, `superadmin@avencis.test`), plus 6 active `MITECH` tenant users (`ramkrushna@mitech.com`, `fazal@mitech.com`, `mahesh@mitech.com`, `rohit@mitech.com`, `umraan@mitech.com`, `tauqirshaikh77@gmail.com`). Zero `employees` rows currently exist under the internal `AVENCIS` client (`is_internal = TRUE`).
- **Organizations (`clients`):** Five clients exist in production (`AVENCIS` internal, `MITECH`, `PIXEL`, `ROSS`, `SUMANG`). `ClientOnboardWizard` currently assumes attendance/payroll setup (legal entity, location, policy steps) when going through all steps.
- **Modules:** `module_definitions` currently defines only `attendance_payroll` (`MOD-01`) and `task_performance` (`MOD-02`), both enabled on all 5 clients. `ModuleContext.tsx` persists overrides only in `localStorage` and hardcodes `attendance_payroll` as always enabled.
- **Attendance & Payroll:** `daily_attendance_records` (unique `(employee_id, date)`) uses `date` column and a 9-status taxonomy (`PRESENT`, `ABSENT`, `HALF_DAY`, `LATE`, `ON_DUTY`, `PAID_LEAVE`, `UNPAID_LEAVE`, `WEEKLY_OFF`, `HOLIDAY`); WFH currently stores `status = 'PRESENT'` with `location_name = 'Work From Home'`. Pre-existing schema mismatch detected: `generate_payroll_run` and `payrollService.verifyAttendanceFinalized` query `attendance_date` instead of `date` on `attendance_corrections` and `daily_attendance_records`. `ClientOverview.tsx` lacks a monthly matrix view and hardcodes `"Nov 2026"` on a KPI card.
- **Task Management & Recurring To-Dos:** Comprehensive Module 02 (`tasks`, `task_recurrence_rules`, `task_occurrences`, `can_access_task_row`, `prepare_and_guard_task`, `sync_task_status_to_occurrence`) is live on `main` (Migrations 26–30). However, `tasks` has composite FK `fk_task_assignee (client_id, primary_assignee_id) REFERENCES employees(client_id, id)`, which prevents assigning an Avencis employee (`employees.client_id = AVENCIS`) to a client task (`tasks.client_id = SUMANG`), lacks `assignee_user_id` for admin profiles without an employee row, lacks `context_type` (`personal | avencis | client`), and lacks `avencis_internal` vs `client_visible` confidentiality separation.
- **Minutes of Meeting (MOM):** Not yet implemented.
- **UX Complexity:** `QuickAddModal` exposes numerous optional controls up front; `ClientOnboardWizard`, `ClientOverview`, `MasterDashboard`, `EmployeeDirectory`, `UsersRolesView`, `Sidebar`, and `TopNav` benefit from progressive disclosure and client-wise module gating.

### 2. Existing Functionality to Reuse
- `public.clients` (`is_internal`, `organization_type`), `public.module_definitions`, `public.client_module_subscriptions`
- `public.user_profiles` + `guard_user_profile_privilege_escalation()` + `public.audit_logs`
- `public.superadmin_purge_user_completely` RPC & `PermanentWipeModal`
- `public.daily_attendance_records`, `public.attendance_corrections`, `public.leave_requests`, `public.statutory_holidays`, `public.client_policies`, `public.payroll_runs`
- `public.tasks`, `public.task_recurrence_rules`, `public.task_occurrences`, `TaskDataContext`, `QuickAddModal`, `TaskCollectionPage`, `RecurringTodosPage`, `naturalLanguageParser.ts`, `recurrenceEngine.ts`

### 3. Functionality Requiring Modification
1. **Milestone 1 (Architecture & Roles):** Separate operational `super_admin` (`is_avencis_staff`) for verified Avencis employees from infrastructure/owner privileges (`is_system_owner`). Support consultancy clients without mandatory legal-entity/policy setup. Represent `Personal` as a task context (`context_type = 'personal'`), never as a row in `clients`.
2. **Milestone 2 (Client Module Configuration):** Expand `module_definitions` & `client_module_subscriptions` to DB-synced configuration across 4 modules: `attendance_workforce`, `payroll`, `task_management`, `mom`. Enforce `payroll -> attendance_workforce` dependency, preserve historical data when disabled, keep internal Avencis tasks for Client X working even when Client X's client-facing `task_management` is disabled, and hide/guard disabled modules in navigation, routes, and APIs.
3. **Milestone 3 (Attendance Master Panel):** Embed `AttendanceMasterPanel` into `ClientOverview.tsx` with batch monthly queries, sticky employee column, 28–31 day grid, status legend/abbreviations, search/dept/status/category filters, policy-aware attendance summary & %, read-only access for Client Managers, and Super Admin interactive cell correction RPC (`superadmin_correct_attendance_atomic`) respecting locked payroll runs and preserving original records/punches.
4. **Milestone 4 (MOM):** Add `mom_records` table, RLS, audit logging, `momService.ts`, and `MomPage.tsx` (restricted to Avencis Super Admins and authorized Client Managers where `mom` is enabled; zero access for Client Employees; `avencis_internal` default vs `client_visible`).
5. **Milestone 5 (Cross-Client Tasks & My Tasks):** Add `context_type`, `assignee_user_id`, `avencis_internal`/`client_visible` visibility, replace `fk_task_assignee` with cross-client validation trigger, update `can_access_task_row()` (keep `private_personal` hidden even from other Super Admins and `avencis_internal` hidden from client users), and add unified `My Tasks` view.
6. **Milestone 6 (UX Simplification):** Simplify Quick Add Task (Title, Context, Due Date, Assignee [default Myself] + collapsed Advanced Options), streamline Client Onboarding & Settings for consultancy clients, and apply progressive disclosure ("More Filters" / "Advanced Options") across primary screens.

### 4. Database Changes Required (Forward-Only Migrations 31–34)
- **Migration 31 (`20261231000031_roles_owner_guard_and_client_modules.sql`):**
  - Add `user_profiles.is_system_owner` and `user_profiles.is_avencis_staff`; set `is_system_owner = TRUE` for bootstrap system owner (`admin@avencis.com` / `superadmin@avencis.test`), `is_avencis_staff = TRUE` for verified Avencis staff & `super_admin`s; add `is_system_owner()` helper; guard `superadmin_purge_user_completely` & escalation/demotion of `super_admin` / `is_system_owner` via trigger; auto-reconcile verified `AVENCIS` employees safely without trusting editable fields or email domains.
  - Add `clients.is_consultancy` (`BOOLEAN NOT NULL DEFAULT FALSE`).
  - Seed 4 configurable modules (`attendance_workforce`, `payroll`, `task_management`, `mom`) in `module_definitions` (keeping legacy `attendance_payroll` & `task_performance` compatible during transition), backfill subscriptions for existing clients as enabled so existing production access is preserved, add `is_client_module_enabled(client_id, module_id)` helper and `set_client_module_subscriptions_atomic(client_id, config)` RPC enforcing `payroll -> attendance_workforce` dependency and writing `audit_logs`.
- **Migration 32 (`20261231000032_attendance_master_panel_and_payroll_fix.sql`):**
  - Extend `daily_attendance_records.status` check to include `'WORK_FROM_HOME'` (while remaining backward-compatible with `'PRESENT'` + `location_name = 'Work From Home'`), add audit columns (`correction_source`, `last_corrected_by`, `last_corrected_at`, `correction_reason`) on `daily_attendance_records` and (`correction_source`, `previous_status`, `new_status`) on `attendance_corrections`.
  - Fix `generate_payroll_run` (`date` column instead of non-existent `attendance_date`, include `'WORK_FROM_HOME'` in paid days `1.0`).
  - Add `superadmin_correct_attendance_atomic` RPC (Super Admin only, blocks if month payroll run is `'locked'`, preserves original check-in/out & previous status, never fabricates punch timestamps, logs to `attendance_corrections` & `audit_logs`, handles optimistic locking on `updated_at`).
- **Migration 33 (`20261231000033_mom_module.sql`):**
  - Create `public.mom_records` (`id, client_id, context_type, title, meeting_date, content, visibility, attendees, meeting_mode, extra_notes, is_archived, archived_at, archived_by, created_by, created_by_name, updated_by, updated_by_name, created_at, updated_at`) with indexes, `is_client_module_enabled(client_id, 'mom')` RLS enforcement, audit trigger into `audit_logs`, and strict isolation (Employees: 0 access; Client Managers: own tenant `client_visible` only when `mom` enabled; Avencis Super Admins: full `avencis_internal` + `client_visible`).
- **Migration 34 (`20261231000034_cross_client_tasks_and_personal_context.sql`):**
  - Extend `tasks` and `task_recurrence_rules` with `context_type ('personal'|'avencis'|'client')`, `assignee_user_id UUID REFERENCES auth.users(id)`, extended `visibility ('private_personal'|'avencis_internal'|'client_visible'|'company'|'department'|'project')`. Keep `client_id` populated (`user's client_id` or `AVENCIS` internal host for personal tasks) so all 11 child composite FKs & `task_client_sequences` remain intact without creating any fake `Personal` row in `clients`.
  - Drop strict same-client `fk_task_assignee (client_id, primary_assignee_id)` and replace with single-column `primary_assignee_id -> employees(id)` + `validate_task_context_and_assignee` trigger verifying: (1) Avencis staff/Super Admins can be assigned to any client or internal task, (2) Client employees can only be assigned when `context_type = 'client'`, their `employees.client_id = tasks.client_id`, `status = 'ACTIVE'`, and client `task_management` is enabled, (3) `private_personal` enforces owner scope.
  - Update `can_access_task_row(...)` so `private_personal` is strictly private to creator/owner (even across Super Admins!), `avencis_internal` is accessible only to Avencis Super Admins, and client employees/managers only see permitted `client_visible` / legacy tenant tasks when `task_management` is enabled.

### 5. Permission Changes Required
- Distinguish `is_system_owner()` (system wipes, promoting/demoting `super_admin`/`is_system_owner`, `SecurityAuditView` destructive controls, `PermissionMatrixView` admin edits) from operational `is_platform_super_admin()` (all verified Avencis staff + admins).
- Client Managers keep read-only access to the Monthly Attendance Master Panel (corrections blocked at UI + RPC for non-Super Admins).
- Client Employees strictly blocked from `mom_records` at both UI/route and RLS layers.
- Avencis internal tasks associated with Client X remain accessible to Avencis staff even if Client X disables `task_management`; assigning to Client X employees is blocked when `task_management` is disabled.

### 6. Potential Regressions & Mitigations
- **Regressing existing clients (`MITECH`, `PIXEL`, `ROSS`, `SUMANG`, `AVENCIS`):** Backfill all 4 new module subscriptions as `is_enabled = TRUE` during Migration 31 so live behavior does not unexpectedly lock out existing modules.
- **Breaking existing tasks / recurring rules:** Backfill `context_type` (`'personal'` where `visibility = 'private_personal'`, `'avencis'` where `client_id = AVENCIS.id`, else `'client'`) and map legacy `visibility = 'company'`/`'department'`/`'project'` cleanly while preserving `tasks.id`, `task_occurrences`, and `task_recurrence_rules`.
- **Payroll calculation drift:** Adding `'WORK_FROM_HOME'` as `1.0` paid day alongside `'PRESENT'` (`location_name = 'Work From Home'`) ensures historical WFH records and newly corrected WFH records compute identical proration.

### 7. Implementation Sequence
1. Complete Pre-Implementation Audit (`docs/PROJECT_CONTEXT.md`).
2. Apply & verify forward-only Migrations 31–34 on `mlopgvkvzhwhkbewhefb`.
3. Update frontend types, `ModuleContext`, `AuthContext`, `WorkspaceContext`, and backend service layer (`policyService`, `authService`, `attendanceService`, `payrollService`, `momService`, `taskService`, `recurringScheduleService`, `taskPermissions`).
4. Build Client Module Configuration UI (`ClientOnboardWizard`, `ClientPolicySettings`, `ClientDirectoryView`) + consultancy support.
5. Build `AttendanceMasterPanel` & integrate into `ClientOverview` + mobile responsiveness.
6. Build `MomPage` & routes/navigation + audit trail.
7. Upgrade Cross-Client Task Management (`QuickAddModal`, `TaskCollectionPage`, `TaskSidebarContent`, `TaskListLayout`, `TaskKanbanLayout`, `TaskDetailDrawer`, `RecurringTodosPage`, `RecurringScheduleModal`).
8. Execute app-wide UX simplification across navigation, dashboards, forms, and filters.
9. Run full automated TypeScript, Vite build, unit/functional, and live transactional PostgreSQL/RLS test suites; update `docs/PROJECT_CONTEXT.md` & `docs/AVENCIS-WFM-MULTI-CLIENT-UPGRADE-FINAL-REPORT.md`.
10. Commit clean changes and push to `origin/main`; report deployment/auth status accurately.

### 8. Production Migration & Rollback Strategy
- All schema changes are **additive and forward-only** (`ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`), preserving existing rows and backward-compatible signatures.
- Rollback strategy if an issue arises: (a) revert frontend commit via `git revert` and redeploy; (b) disable newly added UI routes/module switches via `client_module_subscriptions`; (c) functions (`generate_payroll_run`, `can_access_task_row`, `guard_user_profile_privilege_escalation`) can be rolled back immediately with a forward `CREATE OR REPLACE FUNCTION` migration restoring previous logic without touching table data. Never run destructive `DROP TABLE` / `TRUNCATE` in production.

---

## Milestone Progress Tracker
- **Pre-Implementation Audit:** Complete
- **Milestone 1 (Architecture & Roles):** Complete — `is_system_owner` vs `is_avencis_staff` / operational `super_admin` separation, verified active Avencis employment reconciliation trigger, permanent purge restricted to System Owners (`is_system_owner()`), consultancy clients enabled (`clients.is_consultancy`), Personal context cleanly separated without creating a fake client.
- **Milestone 2 (Client Module Configuration):** Complete — DB-synced 4-module availability (`attendance_workforce`, `payroll`, `task_management`, `mom`) via `set_client_module_subscriptions_atomic` RPC with `payroll -> attendance_workforce` dependency enforcement, audit logging, preserved historical access, and route/sidebar/guard gating.
- **Milestone 3 (Attendance Master Panel):** Complete — `AttendanceMasterPanel` embedded in `ClientOverview.tsx` with batch queries, sticky employee column, 28–31 day matrix, legend + abbreviations, policy-aware attendance %, `superadmin_correct_attendance_atomic` override RPC respecting locked payroll runs & preserving punch timestamps, and live `generate_payroll_run` (`date` + `WORK_FROM_HOME`) fix.
- **Milestone 4 (Minutes of Meeting):** Complete — `mom_records` table, strict RLS & audit trigger (`guard_and_audit_mom_record`), `momService.ts`, `/mom` UI (`MomPage.tsx`) for Avencis Super Admins and Client Managers (zero access for Client Employees, `avencis_internal` default vs `client_visible`).
- **Milestone 5 (Cross-Client Tasks):** Complete — Decoupled task organizational context (`personal` | `avencis` | `client`) and `assignee_user_id` from tenant composite FK (`fk_task_assignee_emp`), cross-client validation trigger, updated `can_access_task_row()` isolating `private_personal` and `avencis_internal`, unified My Tasks context filtering, and cross-client recurring parity.
- **Milestone 6 (UX Simplification):** Complete — 4-field Quick Add Task with collapsed Advanced Options, progressive disclosure filters across Task Collection, Attendance Master Panel & MOM, and streamlined Consultancy Client onboarding.
- **Testing & Deployment (Milestone 6.5 Closure — 2026-12-31):** Reconciled migrations `31`–`34` locally and applied forward-only Migration 35 (`20261231000035_lifecycle_owner_guards_and_module_rls.sql`: `fk_task_creator_emp`/collaborator/project cross-client FK fixes, `is_system_owner()` gate on `superadmin_purge_user_completely`, auto-`super_admin` provisioning & termination revocation trigger on `employees`, `last_working_day` attendance guard, WFM disabled-module RLS, and personal recurrence isolation). Verified via `npx tsc --noEmit`, `npm run build` (`dist/assets/index-SRYbSDsp.js`), mock regression suites, 9 live rolled-back PostgreSQL integration tests, and headless Chrome E2E across `1440×900` desktop & `390×844` mobile (`0` console/HTTP errors, `scrollWidth === 390`). Live Cloudflare Worker `https://avencismgmt.avenciswebsite.workers.dev` currently serves older bundle `index-D2xX0Plc.js`; `npx wrangler login` + `npm run build; npx wrangler deploy` remains required by operator. See `docs/AVENCIS-WFM-MILESTONE-6.5-PRODUCTION-CLOSURE.md`.
