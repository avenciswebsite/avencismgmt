# Database Migration Execution Guide

**Document:** `docs/task-management/11_DATABASE_MIGRATION_EXECUTION_GUIDE.md`  
**Target Project:** `mlopgvkvzhwhkbewhefb` (`avencismgmt`, PostgreSQL 17.11)  

> [!NOTE]
> Migrations 26–29 have been verified cleanly on local Docker Supabase (`127.0.0.1:54321`) AND applied sequentially to target Supabase project `mlopgvkvzhwhkbewhefb` following explicit project-owner authorization.
> Note: On `mlopgvkvzhwhkbewhefb`, Migrations 26–29 were applied cleanly via sequential MCP migration steps (`20261211135046` through `20261211135853`), while local `supabase/migrations/20261115000020_security_hardening.sql` was updated with an `IF EXISTS` guard around `public.rls_auto_enable()` for local Docker PostgreSQL portability.

## 1. Prerequisites
1. Ensure Migrations 01–25 are already applied on the target Supabase instance (verified present on `mlopgvkvzhwhkbewhefb`).
2. Take a pre-migration database snapshot/backup via Supabase Dashboard before applying to production.

## 2. Execution Order
Execute the following four files strictly in order in Supabase SQL Editor (or via `supabase db push` after linking in a staged environment):
1. `supabase/migrations/20261211000026_avencis_internal_client_and_module_registry.sql`
2. `supabase/migrations/20261211000027_task_projects_workflows_labels_objectives_kpis.sql`
3. `supabase/migrations/20261211000028_tasks_subtasks_recurrence_dependencies_collaboration.sql`
4. `supabase/migrations/20261211000029_task_module_rls_rpcs_and_storage.sql`

## 3. Post-Migration Verification Queries
```sql
-- 1. Verify Avencis internal organization registered once
SELECT id, code, name, is_internal, organization_type, status
FROM public.clients WHERE code = 'AVENCIS';

-- 2. Verify all Module 02 tables have RLS enabled
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND (tablename LIKE 'task_%' OR tablename LIKE 'company_%' OR tablename IN ('module_definitions', 'client_module_subscriptions'))
ORDER BY tablename;

-- 3. Verify private storage bucket exists
SELECT id, name, public, file_size_limit FROM storage.buckets WHERE id = 'task-attachments';
```
