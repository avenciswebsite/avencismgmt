-- ==============================================================================
-- MIGRATION 26: Avencis Internal Organization, Module Registry & Task Settings
-- File: supabase/migrations/20261211000026_avencis_internal_client_and_module_registry.sql
-- Target: PostgreSQL 17.11 (Supabase)
-- Safety: Idempotent, non-destructive, strictly additive to Module 01 schema
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Extend public.clients with internal organization flag (never check display name!)
-- ------------------------------------------------------------------------------
ALTER TABLE public.clients
ADD COLUMN IF NOT EXISTS is_internal BOOLEAN NOT NULL DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS organization_type VARCHAR(30) NOT NULL DEFAULT 'CLIENT';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_clients_organization_type'
    ) THEN
        ALTER TABLE public.clients
        ADD CONSTRAINT chk_clients_organization_type
        CHECK (organization_type IN ('INTERNAL', 'CLIENT'));
    END IF;
END $$;

-- Composite uniqueness constraints on existing core tables for strict tenant FK enforcement
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'unq_departments_client_id') THEN
        ALTER TABLE public.departments ADD CONSTRAINT unq_departments_client_id UNIQUE (client_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'unq_employees_client_id') THEN
        ALTER TABLE public.employees ADD CONSTRAINT unq_employees_client_id UNIQUE (client_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'unq_work_locations_client_id') THEN
        ALTER TABLE public.work_locations ADD CONSTRAINT unq_work_locations_client_id UNIQUE (client_id, id);
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 2. Idempotent Registration of Avencis as an Internal Organization
--    NOTE: Membership in Avencis alone NEVER grants super_admin privileges.
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_avencis_id UUID;
    v_le_exists BOOLEAN;
    v_loc_exists BOOLEAN;
    v_pol_exists BOOLEAN;
BEGIN
    -- Look up existing Avencis record by stable code OR case-insensitive name
    SELECT id INTO v_avencis_id
    FROM public.clients
    WHERE upper(code) = 'AVENCIS' OR lower(btrim(name)) = 'avencis'
    ORDER BY created_at ASC
    LIMIT 1;

    IF v_avencis_id IS NULL THEN
        INSERT INTO public.clients (
            code, name, industry, status, contact_person, contact_email, contact_phone,
            is_internal, organization_type
        ) VALUES (
            'AVENCIS',
            'Avencis',
            'Management Consultancy',
            'active',
            'Avencis Operations Lead',
            'operations@avencis.com',
            '+91 90000 00001',
            TRUE,
            'INTERNAL'
        )
        RETURNING id INTO v_avencis_id;
    ELSE
        UPDATE public.clients
        SET is_internal = TRUE,
            organization_type = 'INTERNAL',
            status = 'active',
            updated_at = NOW()
        WHERE id = v_avencis_id;
    END IF;

    -- Ensure primary legal entity exists for Avencis
    SELECT EXISTS(SELECT 1 FROM public.client_legal_entities WHERE client_id = v_avencis_id) INTO v_le_exists;
    IF NOT v_le_exists THEN
        INSERT INTO public.client_legal_entities (
            client_id, legal_name, trade_name, registration_type, pan,
            registered_address, payroll_responsibility, is_primary
        ) VALUES (
            v_avencis_id,
            'Avencis Management Consultancy Pvt Ltd',
            'Avencis',
            'PRIVATE_LIMITED',
            'AAACA0001A',
            'Avencis Corporate Headquarters, Mumbai, Maharashtra',
            'SELF_MANAGED',
            TRUE
        )
        ON CONFLICT (client_id, pan) DO NOTHING;
    END IF;

    -- Ensure primary work location exists for Avencis
    SELECT EXISTS(SELECT 1 FROM public.work_locations WHERE client_id = v_avencis_id) INTO v_loc_exists;
    IF NOT v_loc_exists THEN
        INSERT INTO public.work_locations (
            client_id, name, code, address, state, latitude, longitude, radius_meters, active_headcount
        ) VALUES (
            v_avencis_id,
            'Avencis Corporate HQ',
            'AVC-HQ',
            'Mumbai Corporate Office, Maharashtra',
            'Maharashtra',
            19.0760,
            72.8777,
            250,
            0
        );
    END IF;

    -- Ensure client_policies row exists for Avencis
    SELECT EXISTS(SELECT 1 FROM public.client_policies WHERE client_id = v_avencis_id) INTO v_pol_exists;
    IF NOT v_pol_exists THEN
        INSERT INTO public.client_policies (client_id, is_configured, updated_by)
        VALUES (v_avencis_id, TRUE, 'System Migration 26')
        ON CONFLICT (client_id) DO NOTHING;
    END IF;

    -- Ensure standard Avencis internal departments exist idempotently
    INSERT INTO public.departments (client_id, name, code)
    VALUES
        (v_avencis_id, 'Executive & Strategy', 'EXEC'),
        (v_avencis_id, 'Operations Consulting', 'OPS'),
        (v_avencis_id, 'Human Resources & Compliance', 'HR'),
        (v_avencis_id, 'Finance & Advisory', 'FIN'),
        (v_avencis_id, 'Technology & Delivery', 'TECH')
    ON CONFLICT (client_id, code) DO NOTHING;
END $$;

-- ------------------------------------------------------------------------------
-- 3. ERP Module Registry & Client Module Availability
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.module_definitions (
    id VARCHAR(60) PRIMARY KEY,
    code VARCHAR(30) NOT NULL UNIQUE,
    name VARCHAR(150) NOT NULL,
    description TEXT NOT NULL,
    base_route VARCHAR(100) NOT NULL,
    display_order INT NOT NULL DEFAULT 1,
    is_core BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.module_definitions (id, code, name, description, base_route, display_order, is_core, is_active)
VALUES
    ('attendance_payroll', 'MOD-01', 'Attendance & Payroll', 'Workforce attendance, geofencing, leave management, and statutory payroll', '/workspace/overview', 1, TRUE, TRUE),
    ('task_performance', 'MOD-02', 'Task & Performance', 'Enterprise task, project, objective, KPI, approval, and workload management', '/tasks/overview', 2, FALSE, TRUE)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    base_route = EXCLUDED.base_route,
    is_active = EXCLUDED.is_active;

CREATE TABLE IF NOT EXISTS public.client_module_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    module_id VARCHAR(60) NOT NULL REFERENCES public.module_definitions(id) ON DELETE RESTRICT,
    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    enabled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    configured_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    config_notes TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_client_module UNIQUE (client_id, module_id)
);

-- Enable both modules for all existing active/onboarding clients idempotently
INSERT INTO public.client_module_subscriptions (client_id, module_id, is_enabled)
SELECT c.id, m.id, TRUE
FROM public.clients c
CROSS JOIN public.module_definitions m
ON CONFLICT (client_id, module_id) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 4. Per-Client Task Module Settings & Granular Role Permissions
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.task_module_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE UNIQUE,
    default_priority VARCHAR(10) NOT NULL DEFAULT 'p3' CHECK (default_priority IN ('p1', 'p2', 'p3', 'p4')),
    require_approval_by_default BOOLEAN NOT NULL DEFAULT FALSE,
    allow_self_approval BOOLEAN NOT NULL DEFAULT FALSE,
    default_reviewer_role VARCHAR(40) NOT NULL DEFAULT 'client_manager',
    working_days TEXT[] NOT NULL DEFAULT ARRAY['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'],
    max_subtask_depth INT NOT NULL DEFAULT 5 CHECK (max_subtask_depth BETWEEN 1 AND 10),
    max_attachment_size_mb INT NOT NULL DEFAULT 10 CHECK (max_attachment_size_mb BETWEEN 1 AND 50),
    allow_employee_task_creation BOOLEAN NOT NULL DEFAULT TRUE,
    allow_employee_reassignment BOOLEAN NOT NULL DEFAULT FALSE,
    allow_guest_access BOOLEAN NOT NULL DEFAULT FALSE,
    personal_task_visibility_policy VARCHAR(40) NOT NULL DEFAULT 'PRIVATE_TO_CREATOR' CHECK (
        personal_task_visibility_policy IN ('PRIVATE_TO_CREATOR', 'VISIBLE_TO_MANAGERS_WITH_DISCLOSURE')
    ),
    default_kpi_review_frequency VARCHAR(20) NOT NULL DEFAULT 'monthly' CHECK (
        default_kpi_review_frequency IN ('weekly', 'monthly', 'quarterly', 'annually')
    ),
    escalation_throttling_minutes INT NOT NULL DEFAULT 720 CHECK (escalation_throttling_minutes >= 15),
    enabled_features JSONB NOT NULL DEFAULT '{
        "kanban": true,
        "calendar": true,
        "table": true,
        "objectives": true,
        "kpis": true,
        "approvals": true,
        "escalations": true,
        "recurrence": true,
        "attachments": true,
        "voice_notes": true,
        "personal_goals": true
    }'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);

INSERT INTO public.task_module_settings (client_id)
SELECT id FROM public.clients
ON CONFLICT (client_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.task_role_permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    role_name VARCHAR(40) NOT NULL CHECK (role_name IN (
        'super_admin',
        'client_admin',
        'hr_admin',
        'payroll_admin',
        'client_manager',
        'location_manager',
        'employee',
        'project_manager',
        'reviewer',
        'external_guest',
        'auditor',
        'department_coordinator',
        'objective_owner'
    )),
    can_view_company_tasks BOOLEAN NOT NULL DEFAULT FALSE,
    can_create_tasks BOOLEAN NOT NULL DEFAULT TRUE,
    can_assign_tasks BOOLEAN NOT NULL DEFAULT FALSE,
    can_assign_company_wide BOOLEAN NOT NULL DEFAULT FALSE,
    can_approve_tasks BOOLEAN NOT NULL DEFAULT FALSE,
    can_manage_projects BOOLEAN NOT NULL DEFAULT FALSE,
    can_manage_objectives BOOLEAN NOT NULL DEFAULT FALSE,
    can_manage_kpis BOOLEAN NOT NULL DEFAULT FALSE,
    can_record_kpi_measurements BOOLEAN NOT NULL DEFAULT FALSE,
    can_manage_templates BOOLEAN NOT NULL DEFAULT FALSE,
    can_manage_workflows BOOLEAN NOT NULL DEFAULT FALSE,
    can_view_reports BOOLEAN NOT NULL DEFAULT FALSE,
    can_export_data BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_task_role_perm UNIQUE (client_id, role_name)
);

-- Seed sensible defaults for existing clients
INSERT INTO public.task_role_permissions (
    client_id, role_name,
    can_view_company_tasks, can_create_tasks, can_assign_tasks, can_assign_company_wide,
    can_approve_tasks, can_manage_projects, can_manage_objectives, can_manage_kpis,
    can_record_kpi_measurements, can_manage_templates, can_manage_workflows,
    can_view_reports, can_export_data
)
SELECT c.id, r.role_name,
    r.can_view_company_tasks, r.can_create_tasks, r.can_assign_tasks, r.can_assign_company_wide,
    r.can_approve_tasks, r.can_manage_projects, r.can_manage_objectives, r.can_manage_kpis,
    r.can_record_kpi_measurements, r.can_manage_templates, r.can_manage_workflows,
    r.can_view_reports, r.can_export_data
FROM public.clients c
CROSS JOIN (
    VALUES
        ('client_admin',          true,  true,  true,  true,  true,  true,  true,  true,  true,  true,  true,  true,  true),
        ('hr_admin',              true,  true,  true,  false, true,  true,  false, false, true,  true,  false, true,  true),
        ('payroll_admin',         false, true,  false, false, false, false, false, false, false, false, false, true,  true),
        ('client_manager',        false, true,  true,  false, true,  true,  true,  false, true,  true,  false, true,  true),
        ('location_manager',      false, true,  true,  false, true,  true,  false, false, true,  false, false, true,  false),
        ('employee',              false, true,  false, false, false, false, false, false, false, false, false, false, false),
        ('project_manager',       false, true,  true,  false, true,  true,  false, false, false, true,  false, true,  true),
        ('reviewer',              false, false, false, false, true,  false, false, false, false, false, false, true,  false),
        ('external_guest',        false, false, false, false, false, false, false, false, false, false, false, false, false),
        ('auditor',               true,  false, false, false, false, false, false, false, false, false, false, true,  true),
        ('department_coordinator',false, true,  true,  false, false, true,  false, false, true,  false, false, true,  false),
        ('objective_owner',       false, true,  true,  false, true,  true,  true,  true,  true,  false, false, true,  true)
) AS r(
    role_name,
    can_view_company_tasks, can_create_tasks, can_assign_tasks, can_assign_company_wide,
    can_approve_tasks, can_manage_projects, can_manage_objectives, can_manage_kpis,
    can_record_kpi_measurements, can_manage_templates, can_manage_workflows,
    can_view_reports, can_export_data
)
ON CONFLICT (client_id, role_name) DO NOTHING;

-- Trigger to auto-provision module subscriptions & task settings for newly onboarded clients
CREATE OR REPLACE FUNCTION public.initialize_client_task_module_defaults()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    INSERT INTO public.client_module_subscriptions (client_id, module_id, is_enabled)
    SELECT NEW.id, m.id, TRUE FROM public.module_definitions m
    ON CONFLICT (client_id, module_id) DO NOTHING;

    INSERT INTO public.task_module_settings (client_id)
    VALUES (NEW.id)
    ON CONFLICT (client_id) DO NOTHING;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_initialize_client_task_defaults ON public.clients;
CREATE TRIGGER trg_initialize_client_task_defaults
AFTER INSERT ON public.clients
FOR EACH ROW EXECUTE FUNCTION public.initialize_client_task_module_defaults();

-- Indexes
CREATE INDEX IF NOT EXISTS idx_client_module_subs_client ON public.client_module_subscriptions(client_id, module_id);
CREATE INDEX IF NOT EXISTS idx_task_role_perms_client_role ON public.task_role_permissions(client_id, role_name);

-- Grants (Authenticated + Service Role only; no anon access to task module configuration)
GRANT SELECT ON public.module_definitions TO authenticated;
GRANT ALL ON public.module_definitions TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.client_module_subscriptions TO authenticated;
GRANT ALL ON public.client_module_subscriptions TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_module_settings TO authenticated;
GRANT ALL ON public.task_module_settings TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_role_permissions TO authenticated;
GRANT ALL ON public.task_role_permissions TO service_role;

REVOKE EXECUTE ON FUNCTION public.initialize_client_task_module_defaults() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.initialize_client_task_module_defaults() TO authenticated, service_role;

COMMIT;
