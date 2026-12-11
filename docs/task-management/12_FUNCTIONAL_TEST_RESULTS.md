# Functional Test Results (Module 02)

**Document:** `docs/task-management/12_FUNCTIONAL_TEST_RESULTS.md`  
**Test Runner:** `npx tsx scripts/testTaskPerformanceModule.ts`  
**Environment:** Local Isolated Mock Runtime (`setDevDataSourceMode('mock')`)  

## Summary
- **Executed:** 36 automated tests across 7 suites
- **Passed:** 36 (100.0%)
- **Failed:** 0

## Executed Coverage
- **Avencis Internal Org & RBAC (3/3)**: Verified `super_admin` global visibility, ordinary Avencis employee tenant restriction, and `client_admin` tenant restriction.
- **Task Creation, Assignment Types & Multi-Tenant Isolation (9/9)**: Verified rejection of `ALL` company mode without destination client, rejection of cross-tenant employee assignment, internal Avencis task creation (`AVENCIS-1001`), company-wide task without individual assignee, departmental task, Client B isolation, Avencis employee seeing zero Client A/B tasks, and Super Admin cross-company visibility.
- **View Sync, Subtasks, Checklists & Dependencies (4/4)**: Verified `scheduledDate` reschedule preserves `hardDeadline`, subtask nesting depth enforcement (`nestingDepth === 1`), checklist creation, acyclic dependency link, and circular dependency rejection.
- **Natural Language Parser & Recurrence Engine (6/6)**: Verified `tomorrow at 4 PM P1 for 2h @Production`, `last working day of every month`, leap-year Feb 29 clamping (`2024-02-29`), non-leap Feb 28 clamping (`2026-02-28`), working-day skip across Sunday + statutory holiday, and `maxOccurrences=4` bounded generation.
- **Projects, Objectives, KPIs & Approvals (8/8)**: Verified project creation + default sections, same-tenant project duplication, decreasing KPI (`8% -> 4%`, measured `6%` = `50%` objective progress), employee KPI edit block, approval submission -> `in_review`, employee anti-self-approval block, rejection reason enforcement, and manager approval completing task.
- **Live Local Docker Supabase DB Persistence & RLS/RPC Verification (`scripts/testLocalSupabaseRLS.ts`)**: **EXECUTED & PASSED (16/16)** against local Docker Supabase (`http://127.0.0.1:54321`) across all 29 migrations.
- **Target Project (`mlopgvkvzhwhkbewhefb`) Schema Verification**: Migrations 26–29 applied sequentially and verified (`AVENCIS` registered with `is_internal = true`, all 38 new tables + 21 existing tables with `rls_enabled = true`, `task-attachments` bucket private).
