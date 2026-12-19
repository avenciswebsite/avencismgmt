# 04 — RBAC and Tenant Isolation

## PostgreSQL Row-Level Security (RLS)
Migration 30 replaced permissive tenant-wide `FOR ALL` policies on `task_recurrence_rules` and `task_occurrences` with granular role-aware policies:

### `public.task_recurrence_rules`
- **SELECT**: `is_platform_super_admin()` OR within user's `client_id` (excluding soft-deleted rows) for tenant managers/admins, creator, assigned employee, same-department members (`assignment_scope = 'department'`), or company-visible routines (`assignment_scope = 'company'`).
- **INSERT**: Tenant-scoped (`client_id = get_user_client_id()` for non-super-admins) with `created_by = auth.uid()`. Ordinary employees are restricted to `assignment_scope = 'personal'` for themselves.
- **UPDATE / DELETE**: Restricted to Super Admin, tenant managers/admins, or the creator of a `personal` routine. Ordinary employees **cannot** modify, pause, reassign, discontinue, or delete managerial, departmental, or company recurring responsibilities.

### `public.task_occurrences`
- **SELECT**: Restricted to Super Admin, tenant managers/admins, the period's assignee, schedule creator, or authorized company/department scope members.
- **UPDATE**: Restricted to Super Admin and tenant managers/admins, plus `guard_task_occurrence_history` trigger rejecting direct mutations to historical completion timestamps (`completed_at`, `completed_by`), dates, or assignees.
- Normal employee completions, reopens, and skips execute cleanly through audited `SECURITY DEFINER` RPCs (`complete_task_occurrence_atomic`, `reopen_task_occurrence_atomic`, `skip_task_occurrence_atomic`) which verify tenant membership and assignee/scope authorization before calling internal system writes.

## Multi-Company Context
- Every schedule requires a valid `client_id` (`clients` table; Avencis Internal `AVENCIS` is handled identically to client organizations).
- Super Administrators operating in **All Companies** mode must explicitly select the destination company before creating a schedule (`QuickAddModal.tsx` and `RecurringScheduleModal.tsx`).
- Cross-tenant employee or department links are rejected at both service and database levels.
