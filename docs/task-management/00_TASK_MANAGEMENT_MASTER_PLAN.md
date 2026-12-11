# Module 02 — Task, Project, Objective & Performance Management: Master Plan

**System:** Avencis Workforce Management System (WFM)  
**Document:** `docs/task-management/00_TASK_MANAGEMENT_MASTER_PLAN.md`  
**Date:** 2026-12-11  

---

## 1. Program Scope & Strategic Objectives

Module 02 extends the existing Avencis Workforce Management System (currently providing Module 01: Attendance & Payroll) into a modular multi-tenant enterprise operations platform without duplicating authentication, employee records, client tenants, or Supabase projects.

### Core Deliverables
1. **Modular Application Shell**: Scalable Module Registry (`src/modules/moduleRegistry.ts`) with seamless session-preserving switching between **Module 01: Attendance & Payroll** and **Module 02: Task & Performance Management**.
2. **Avencis Internal Organization**: Idempotent registration of Avencis (`code = 'AVENCIS'`, `is_internal = TRUE`) in `public.clients`, preserving strict privilege separation (ordinary Avencis employees do not inherit `super_admin`).
3. **Global Company Context Selector**: Authorized `super_admin` users can switch across `All Companies`, `Avencis`, and any active client organization; non-super-admin users remain strictly tenant-scoped.
4. **Full Work Management Hierarchy**: Company -> Strategic Objectives -> Measurable KPIs -> Projects & Sections -> Tasks -> Nested Subtasks -> Checklists.
5. **Four Synchronized Task Layouts**: List, Kanban Board, Calendar (Month/Week/3-Day/Day/Agenda), and Enterprise Table, all backed by the same unified task records.
6. **Todoist-Benchmarked Capabilities + Enterprise Extensions**: Natural-language Quick Add, Priorities (P1–P4), Labels, Visual & Expression Saved Filters, Recurring Task Engine, Reminders & Notifications, Approval & Review Queues, Escalation Rules, Workload & Performance Analytics, Templates, Bulk Operations, Global Search, Keyboard Shortcuts, Offline Cache & Sync Queue.

---

## 2. Non-Negotiable Guardrails

- **No Production DB Mutation Without Approval**: Live Supabase project `mlopgvkvzhwhkbewhefb` is inspected read-only; new SQL migrations (`20261211000026`–`20261211000029`) are authored locally and documented for controlled execution because local Docker daemon is unavailable.
- **No GitHub Push / PR / Deployment**: All code remains local for review.
- **Zero Regression to Module 01**: Existing Attendance, Regularisation, Leave, Payroll, and ESS routes, services, and tables remain untouched in behavior.
- **Strict Tenant Isolation & RBAC**: Every new table enforces PostgreSQL RLS, composite tenant foreign keys (`(client_id, entity_id)`), and fail-closed `SECURITY DEFINER` RPC checks.

---

## 3. Milestone Execution Plan

| Milestone | Scope | Key Outputs |
| :--- | :--- | :--- |
| **0 — Discovery** | Codebase, DB, QA audit review, Todoist research | `01_EXISTING_CODEBASE_AUDIT.md`, `02_TODOIST_FEATURE_PARITY_MATRIX.md` |
| **1 — Architecture** | Module boundaries, DB schema, RLS, RBAC, service design | Migrations `26`–`29`, `03`–`10` docs |
| **2 — Core Foundation** | Module switcher, Company Context, Task CRUD, Assignments | `ModuleContext`, `TaskContext`, `taskService`, core types |
| **3 — Task Experience** | List, Kanban, Calendar, Table, Quick Add, Drawer, Subtasks, Filters, Labels | Task Views & Components |
| **4 — Projects & Collab** | Projects, Sections, Folders, Comments, Attachments, Templates, Dependencies | Project Views & Services |
| **5 — Enterprise Mgmt** | Objectives, KPIs, Measurements, Approvals, Escalations, Workload, Reports | Enterprise Views & Services |
| **6 — Advanced** | Recurrence engine, Reminders, Notifications, Productivity, Offline queue | Engines & Hooks |
| **7 — Verification** | Build, functional, security, tenant isolation, responsive, regression, button audit | Automated test suites + `12`–`17` docs |
| **8 — Local Handover** | Migration guide, blockers, actionable register, final handover | `11`, `18`, `19`, `20` docs |
