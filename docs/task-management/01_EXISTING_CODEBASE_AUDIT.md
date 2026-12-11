# Existing Codebase & Database Audit (Milestone 0)

**System:** Avencis Workforce Management System (WFM)  
**Document:** `docs/task-management/01_EXISTING_CODEBASE_AUDIT.md`  
**Audit Date:** 2026-12-11  

---

## 1. Application Architecture & Stack

| Dimension | Observed Implementation |
| :--- | :--- |
| **Frontend Framework** | React 18.3.1 + TypeScript 5.6.3 + Vite 6.4.6 (`tsc && vite build`) |
| **Routing** | `react-router-dom` v6.28.0 (`BrowserRouter` in `src/App.tsx`) |
| **Styling & Design Tokens** | Tailwind CSS 3.4.15 (`tailwind.config.js`, `src/index.css`) — Primary Navy `#000a3f`, Secondary Slate `#515c88`, Accent Terracotta `#e4692d`, Surface `#fbf9f4`, Fonts `DM Serif Display` + `Manrope`, `lucide-react` v0.460.0 icons |
| **State Management** | React Context (`AuthContext`, `WorkspaceContext`) + Service Layer (`src/services/*`) + LocalStorage/In-memory `AppStore` (`src/data/store.ts`) for mock mode |
| **Backend & Auth** | Supabase (`@supabase/supabase-js` v2.118.0) configured in `src/lib/supabase.ts` pointing to project `mlopgvkvzhwhkbewhefb` (`eu-west-1`, PostgreSQL 17.11) |
| **Deployment Target** | Cloudflare Pages/Workers SPA (`wrangler.json`, `vite.config.ts` `cloudflareSpaPlugin`) |

---

## 2. Authentication, Authorization & Shell Findings

### 2.1 Auth & Roles (`src/context/AuthContext.tsx`, `src/services/authService.ts`, `user_profiles`)
- Uses Supabase GoTrue email/password authentication with mandatory `public.user_profiles` lookup.
- Fail-closed behavior: if `user_profiles` row is missing or `is_active = false`, `get_user_role()` returns `NULL` (verified in `20261124000023_manager_punch_and_employee_revocation.sql`).
- Active roles in `user_profiles.role`:
  `super_admin`, `hr_admin`, `payroll_admin`, `client_admin`, `client_manager`, `location_manager`, `employee`.
- `isDevPersonaAllowed()` in `src/services/serviceConfig.ts` is hardcoded to `false` for production security.
- `must_change_password` flow added in uncommitted migration `20261205000025` and `ChangePasswordModal.tsx`.

### 2.2 Shell & Navigation (`AppShell.tsx`, `Sidebar.tsx`, `TopNav.tsx`)
- `AppShell.tsx` renders mobile backdrop, responsive `Sidebar`, `TopNav`, and `<main><Outlet /></main>`.
- `Sidebar.tsx` renders three distinct modes based on role and route:
  1. Employee Portal (`role === 'employee'`): `/portal/*`
  2. Client Workspace (`location.pathname.startsWith('/workspace')`)
  3. Master Admin (`/admin/*`)
- `TopNav.tsx` provides:
  - Mobile menu toggle
  - Client switcher dropdown for `super_admin` (or static client badge for non-super-admins)
  - Global search input (**NOTE:** currently non-functional static `<input>` with no `value`/`onChange`/handler!)
  - Manager ESS quick switch button
  - Change Password trigger
  - Notifications bell (**NOTE:** currently static empty state "No new notifications")
  - User profile dropdown

### 2.3 Service Layer Conventions (`src/services/*`)
- Every service returns `Promise<ServiceResponse<T>>` (`{ data, error, success }`) using `handleSupabaseError`, `createValidationError`, `createPermissionError`, `createNotFoundError`.
- Dual-mode branching via `isMockMode()` (`VITE_DATA_SOURCE_MODE=supabase` in `.env.example`, forced `'supabase'` in `isProd()`).
- Existing services: `authService`, `policyService`, `employeeService`, `attendanceService`, `leaveService`, `payrollService`, `reportingService`.

---

## 3. Existing Database Schema Audit (`mlopgvkvzhwhkbewhefb`)

Read-only inspection via Supabase MCP confirmed **21 tables in `public`**, all with RLS enabled (`rls_enabled = true`):
- Core org: `clients` (2 rows: `MITECH` - Mahaind Infotech LLP, `SUMANG` - Sumang Energy Solutions Pvt Ltd), `client_legal_entities` (2), `work_locations` (2), `departments` (6), `client_policies` (2), `statutory_holidays` (0), `statutory_pt_slabs` (0)
- Workforce & auth: `user_profiles` (4), `employees` (3), `user_work_locations` (0), `employee_salary_structures` (3), `employee_bank_details` (0)
- Attendance & leave: `attendance_events` (6), `daily_attendance_records` (1), `attendance_corrections` (0), `leave_balances` (3), `leave_requests` (1)
- Payroll & audit: `payroll_runs` (0), `payroll_items` (0), `payslips` (0), `audit_logs` (0)
- **Important finding:** `Avencis` is **NOT** yet registered as a `clients` row in the live database (`MITECH` and `SUMANG` only).
- **Important finding:** `supabase_migrations` tracking table returned `[]` (`list_migrations`), indicating migrations were previously applied manually in SQL Editor rather than via `supabase db push`.
- **Important finding:** Local Docker Desktop Linux Engine is not running (`//./pipe/dockerDesktopLinuxEngine` unavailable), blocking local `supabase start`.

---

## 4. Prior Audit Reports & Unresolved / Residual Issues Observed

Review of `docs/MASTER_QA_EXECUTION/AVENCIS_WFM_MASTER_QA_AND_REMEDIATION_REPORT.md`, `CHANGES_LOG.md`, and `docs/security/MILESTONE_2_5_FINAL_HANDOVER.md` plus direct codebase inspection:
1. **Previously Resolved in Module 01 (Verified Present in Code):**
   - Regularisation infinite loop (`AttendanceRegularisations.tsx`, `EmployeePortal.tsx`) fixed via `useMemo` on `callerScope` and primitive `useCallback` dependencies.
   - `OrganizationProfileView.tsx` implemented and routed.
   - `WorkLocationsView.tsx` implemented and routed.
   - `user_work_locations` table and `employees.manager_id`, `employees.last_working_day`, `employees.termination_reason` columns exist in live DB.
   - Sidebar dual-highlighting fixed with `end` prop on leaf `<NavLink>` items.
2. **Existing Unresolved / Residual Issues Affecting Platform or Mock Tests:**
   - **EX-01 (`TopNav.tsx` Search Input):** The search box in `TopNav.tsx` (lines 141-148) is an uncontrolled input with no search handler.
   - **EX-02 (`TopNav.tsx` Notifications):** The bell dropdown (lines 187-211) displays static placeholder text ("No new notifications") with no database backing.
   - **EX-03 (`mockData.ts` Empty + `isDevPersonaAllowed() === false`):** Baseline `npx tsx scripts/testServices.ts` fails at step 4 (`Get Dev Personas: Loaded 0 development personas`) and step 5 (`Loaded 0 clients` -> TypeError) because `INITIAL_CLIENTS` in `src/data/mockData.ts` is `[]` and `isDevPersonaAllowed()` returns `false`.
   - **EX-04 (`supabase_migrations` Untracked):** Live DB migrations are not recorded in Supabase migration history, requiring careful idempotent SQL migrations (`IF NOT EXISTS`, `ON CONFLICT`).
   - **EX-05 (Uncommitted Working Tree Changes):** Existing uncommitted edits in `UsersRolesView.tsx`, `AddEmployeeWizard.tsx`, `EmployeeDirectory.tsx`, `EmployeeProfileView.tsx`, `ChangePasswordModal.tsx`, `AppShell.tsx`, `AuthContext.tsx`, `store.ts`, `authService.ts`, `database.types.ts`, `types/index.ts`, and migrations `24`/`25` must be preserved intact.
   - **EX-06 (Permission Matrix Hardcoded):** `PermissionMatrixView.tsx` is a static descriptive matrix covering Module 01 only.
   - **EX-07 (Bundle Size Warning):** `npm run build` succeeds (1,670 modules, 0 TS errors), but produces a 1,070.70 kB JS chunk warning; Module 02 should use `React.lazy()` route splitting.
