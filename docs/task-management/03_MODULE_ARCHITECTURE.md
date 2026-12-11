# Module Architecture (Module 01 + Module 02 + Future ERP Modules)

**Document:** `docs/task-management/03_MODULE_ARCHITECTURE.md`  

## 1. Platform Modularity Pattern

The Avencis Workforce Management System is structured around a central **Module Registry** (`src/modules/moduleRegistry.ts`) and **Module Context** (`src/context/ModuleContext.tsx`):

- **Module 01 (`attendance_payroll`)**: Existing routes (`/admin/*`, `/workspace/*`, `/portal/*`) and services (`authService`, `policyService`, `employeeService`, `attendanceService`, `leaveService`, `payrollService`, `reportingService`). Preserved without structural disruption.
- **Module 02 (`task_performance`)**: Isolated under `src/modules/task-management/` with lazy-loaded pages (`/tasks/*`), unified `TaskDataContext`, dedicated services, offline cache/outbox, and `TaskSidebarContent`.
- **Future Modules (Recruitment, Inventory, Finance, CRM, etc.)**: Registered by adding an `ErpModuleDefinition` entry to `ERP_MODULES`, adding a `module_definitions` row, and granting per-client availability via `client_module_subscriptions`.

## 2. Shared Cross-Cutting Infrastructure

| Concern | Shared Component / Provider | Notes |
| :--- | :--- | :--- |
| **Authentication** | `AuthContext` + `authService` + Supabase GoTrue | Zero separate login; switching modules preserves session |
| **Tenants & Org Data** | `WorkspaceContext` + `clients`, `departments`, `employees`, `work_locations`, `statutory_holidays`, `leave_requests` | Reused directly via composite foreign keys and service queries |
| **Module & Company Scope** | `ModuleContext` | Persists `taskCompanyScope` (`'ALL'` for `super_admin`, tenant `clientId` otherwise) |
| **Design System** | `tailwind.config.js` + `src/index.css` | Navy `#000a3f`, Terracotta `#e4692d`, Surface `#fbf9f4`, `DM Serif Display` & `Manrope` |
| **Shell & Notifications** | `AppShell.tsx`, `TopNav.tsx`, `Sidebar.tsx` | Unified shell dynamically adapts sidebar & TopNav controls per active module |
