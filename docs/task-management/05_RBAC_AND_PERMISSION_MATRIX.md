# RBAC & Granular Permission Matrix (Module 02)

**Document:** `docs/task-management/05_RBAC_AND_PERMISSION_MATRIX.md`  

## 1. Role Hierarchy & Mapping
- **`super_admin`** (Avencis Platform Super Administrator): Global cross-tenant visibility across `Avencis` and all client organizations; manages module subscriptions, escalations, cross-company reports, objectives, KPIs, and approvals.
- **`client_admin`** (Client Administrator): Full control strictly within assigned `client_id`; cannot access other tenants or escalate any user to `super_admin`.
- **`hr_admin` / `payroll_admin`**: Operational tenant access; `hr_admin` can manage people-related tasks, templates, and approvals within tenant.
- **`client_manager` / `location_manager`** (Department / Location Manager): Create/assign departmental & team tasks, review workload, approve team submissions (anti-self-approval enforced), record KPI measurements.
- **`employee`**: View assigned/company/public-project tasks, create personal or permitted operational tasks, update permitted task fields, submit for approval, add comments/evidence, request deadline extensions.
- **Project & Future Roles (`task_project_members` & `task_role_permissions`)**: `project_manager`, `reviewer`, `external_guest`, `auditor`, `department_coordinator`, `objective_owner`.

## 2. Avencis Internal Organization Security Rule
- Avencis is registered in `public.clients` with `code = 'AVENCIS'` and `is_internal = TRUE`.
- Privileges are **never** evaluated using company display name (`name = 'Avencis'`).
- Ordinary Avencis employees (`role = 'employee'`, `client_id = <avencis_id>`) receive strictly `employee`-tier permissions within the Avencis tenant only.
