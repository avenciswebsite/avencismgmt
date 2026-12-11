# Tenant Isolation, RLS & Database Security Architecture

**Document:** `docs/task-management/06_TENANT_ISOLATION_AND_RLS.md`  

## 1. Defense-in-Depth Mechanisms
1. **PostgreSQL Row-Level Security (RLS)** enabled on all 37 new tables in Migration 29 (`TO authenticated` only; zero `anon` privileges).
2. **Fail-Closed Helper Functions**: Reuses `public.get_user_role()`, `public.get_user_client_id()`, `public.get_user_employee_id()` (which return `NULL` when `is_active = false`), plus `is_platform_super_admin()`, `is_tenant_manager_or_admin()`, `can_access_task_row()` with `SET search_path = public, auth, pg_temp` and `REVOKE EXECUTE ... FROM PUBLIC, anon`.
3. **Composite Tenant Foreign Keys**: `tasks`, `task_projects`, `company_objectives`, `company_kpis`, and child tables enforce `(client_id, foreign_id)` constraints so cross-tenant links (e.g. assigning a Client B employee to a Client A task) fail at the database level.
4. **Immutability Trigger (`prepare_and_guard_task`)**: Rejects `UPDATE` changing `client_id` or `creator_user_id`, prevents circular parent-child loops, enforces `max_subtask_depth`, and increments `version` on every write.
5. **Anti-Cycle Trigger (`guard_task_dependency_cycle`)**: Recursive CTE detects and blocks circular `blocks`/`blocked_by` graphs.
6. **Atomic Anti-Self-Approval RPC (`review_task_approval_atomic`)**: Locks approval row (`FOR UPDATE`), verifies tenant & managerial role, rejects `submitted_by_user_id = auth.uid()` unless `allow_self_approval` is explicitly enabled.
7. **Private Storage (`task-attachments`)**: `public = false`, 10MB file limit, tenant-prefixed paths `<client_id>/<entity_id>/<file>`, accessed exclusively via short-lived signed URLs.
8. **XSS & CSV Injection Protection**: `sanitizeAndFormatComment()` HTML-escapes all input before applying safe formatting tokens; `sanitizeCsvCell()` neutralizes formula-leading characters (`=`, `+`, `-`, `@`).
