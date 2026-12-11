# Database Schema & Relationships (Module 02)

**Document:** `docs/task-management/04_DATABASE_SCHEMA_AND_RELATIONSHIPS.md`  
**Migrations:** `20261211000026` through `20261211000029` in `supabase/migrations/`

## 1. Reused Existing Tables
- `public.clients` (extended with `is_internal BOOLEAN`, `organization_type VARCHAR(30)`)
- `public.client_legal_entities`, `public.work_locations`, `public.departments` (added composite unique `(client_id, id)`)
- `public.employees` (added composite unique `(client_id, id)`), `public.user_profiles`, `public.client_policies`, `public.statutory_holidays`, `public.leave_requests`, `public.audit_logs`

## 2. New Tables Inventory

| Table | Purpose | PK | Tenant Key | Key Foreign Keys / Constraints | Indexes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `module_definitions` | ERP module catalog | `id` | Global | `code` UNIQUE | PK |
| `client_module_subscriptions` | Per-client enabled modules | `id` | `client_id` | FK `clients(id)`, FK `module_definitions(id)`, `UNIQUE(client_id, module_id)` | `idx_client_module_subs_client` |
| `task_module_settings` | Company task & KPI policies | `id` | `client_id` | `UNIQUE(client_id)`, checks on depth/size/frequency | PK + unique |
| `task_role_permissions` | Granular role capability overrides | `id` | `client_id` | `UNIQUE(client_id, role_name)` | `idx_task_role_perms_client_role` |
| `task_workflows` | Configurable workflows | `id` | `client_id` | `UNIQUE(client_id, id)` | `idx_task_workflows_client` |
| `task_workflow_statuses` | Workflow stages | `id` | `client_id` | Composite FK `(client_id, workflow_id)` | `idx_task_workflow_statuses_wf` |
| `company_objectives` | Strategic company goals | `id` | `client_id` | Composite FKs to `departments`, `employees` | `idx_objectives_client_status`, `idx_objectives_dept` |
| `company_kpis` | Measurable business KPIs | `id` | `client_id` | Composite FKs to `company_objectives`, `departments`, `employees` | `idx_kpis_client_obj` |
| `company_kpi_measurements` | Historical KPI measurements | `id` | `client_id` | Composite FK to `company_kpis`; `ON DELETE RESTRICT` | `idx_kpi_meas_kpi_date` |
| `company_objective_reviews` | Periodic objective review log | `id` | `client_id` | Composite FK to `company_objectives` | FK |
| `task_project_folders` | Folder hierarchy | `id` | `client_id` | `UNIQUE(client_id, id)` | FK |
| `task_projects` | Projects & initiatives | `id` | `client_id` | Composite FKs to folder, parent project, dept, objective, KPI, workflow, owner | `idx_projects_client_status` |
| `task_project_members` | Project members & roles | `id` | `client_id` | `UNIQUE(project_id, user_id)`, composite FK to `task_projects` & `employees` | `idx_project_members_user` |
| `task_sections` | Project sections & WIP limits | `id` | `client_id` | Composite FK to `task_projects` | `idx_sections_project` |
| `task_project_milestones` | Project target milestones | `id` | `client_id` | Composite FK to `task_projects` | FK |
| `task_labels` | Company, shared & personal labels | `id` | `client_id` | `UNIQUE(client_id, id)` | `idx_labels_client_scope` |
| `task_recurrence_rules` | Recurrence rule definitions | `id` | `client_id` | `UNIQUE(client_id, id)` | FK |
| `task_client_sequences` | Sequential task reference counter | `client_id` | `client_id` | PK/FK `clients(id)` | PK |
| `tasks` | Core task & subtask entity | `id` | `client_id` | Composite FKs to `employees`, `departments`, `task_projects`, `task_sections`, `tasks(parent)`, `company_objectives`, `company_kpis`, `task_workflow_statuses`, `task_recurrence_rules`; `UNIQUE(client_id, task_ref)` | `idx_tasks_client_status_sched`, `idx_tasks_assignee_status`, `idx_tasks_project_section`, `idx_tasks_parent`, `idx_tasks_deadline`, `idx_tasks_objective_kpi`, `idx_tasks_creator` |
| `task_collaborators` | Collaborators / followers | `id` | `client_id` | `UNIQUE(task_id, user_id)` | FK |
| `task_checklist_items` | Lightweight task checklists | `id` | `client_id` | Composite FK to `tasks` | FK |
| `task_label_assignments` | Task-to-label M:N | `id` | `client_id` | `UNIQUE(task_id, label_id)` | FK |
| `task_dependencies` | Blocks / Blocked by / Related / Duplicate | `id` | `client_id` | `chk_dep_not_self`, `guard_task_dependency_cycle()` trigger | FK |
| `task_occurrences` | Bounded recurring history | `id` | `client_id` | `UNIQUE(recurrence_rule_id, occurrence_date)` | FK |
| `task_comments` | Task & project discussions | `id` | `client_id` | `chk_comment_target`, soft-delete | `idx_task_comments_task` |
| `task_attachments` | Private Storage file metadata | `id` | `client_id` | `file_size_bytes <= 52428800`, completion evidence flag | `idx_task_attachments_task` |
| `task_approvals` | Approval submission & decisions | `id` | `client_id` | Composite FK to `tasks`, anti-self-approval RPC | FK |
| `task_extension_requests` | Deadline extension workflow | `id` | `client_id` | Composite FK to `tasks` | FK |
| `task_reminders` | Scheduled / relative / urgent reminders | `id` | `client_id` | `idempotency_key UNIQUE` | `idx_task_reminders_pending` |
| `task_notifications` | Unified in-app notification inbox | `id` | `client_id` | `idempotency_key UNIQUE` | `idx_task_notifications_recipient` |
| `task_notification_preferences` | Per-user alert preferences | `user_id` | User-scoped | PK/FK `auth.users(id)` | PK |
| `task_escalation_rules` | Per-company escalation policies | `id` | `client_id` | `throttle_hours >= 1` | FK |
| `task_escalation_logs` | Escalation execution history | `id` | `client_id` | FK `task_escalation_rules(id)` | FK |
| `task_saved_filters` | Parameterized filter ASTs | `id` | `client_id` (nullable for super_admin) | `filter_ast JSONB` | FK |
| `task_templates` | Reusable task/project/KPI templates | `id` | `client_id` (nullable for platform) | `payload JSONB` | FK |
| `task_user_preferences` | Favorites, goals, streaks, table configs | `user_id` | User-scoped | PK/FK `auth.users(id)` | PK |
| `task_activity_logs` | Append-only entity timeline | `id` | `client_id` | `ON DELETE RESTRICT` on client | `idx_task_activity_entity` |
| `task_external_integrations` | Integration status & config metadata | `id` | `client_id` | `UNIQUE(client_id, provider)` | FK |
