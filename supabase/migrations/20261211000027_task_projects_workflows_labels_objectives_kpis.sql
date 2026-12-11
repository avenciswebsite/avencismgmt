-- ==============================================================================
-- MIGRATION 27: Task Workflows, Objectives, KPIs, Projects, Sections & Labels
-- File: supabase/migrations/20261211000027_task_projects_workflows_labels_objectives_kpis.sql
-- Target: PostgreSQL 17.11 (Supabase)
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Configurable Task Workflows & Statuses
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.task_workflows (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL,
    description TEXT,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_task_workflows_client_id UNIQUE (client_id, id)
);

CREATE TABLE IF NOT EXISTS public.task_workflow_statuses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    workflow_id UUID NOT NULL,
    status_key VARCHAR(40) NOT NULL CHECK (status_key IN (
        'inbox', 'todo', 'in_progress', 'waiting', 'blocked', 'in_review', 'completed', 'cancelled'
    )),
    label VARCHAR(80) NOT NULL,
    color VARCHAR(24) NOT NULL DEFAULT '#515c88',
    category VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (category IN ('backlog', 'active', 'blocked', 'review', 'done', 'cancelled')),
    sort_order INT NOT NULL DEFAULT 0,
    is_terminal BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_status_workflow FOREIGN KEY (client_id, workflow_id) REFERENCES public.task_workflows(client_id, id) ON DELETE CASCADE,
    CONSTRAINT unq_workflow_status_key UNIQUE (workflow_id, status_key),
    CONSTRAINT unq_task_workflow_statuses_client_id UNIQUE (client_id, id)
);

-- Seed default workflow and 8 statuses for every existing client
DO $$
DECLARE
    v_client RECORD;
    v_wf_id UUID;
BEGIN
    FOR v_client IN SELECT id FROM public.clients LOOP
        SELECT id INTO v_wf_id FROM public.task_workflows WHERE client_id = v_client.id AND is_default = TRUE LIMIT 1;
        IF v_wf_id IS NULL THEN
            INSERT INTO public.task_workflows (client_id, name, description, is_default)
            VALUES (v_client.id, 'Standard Enterprise Workflow', 'Default 8-stage Avencis operational task lifecycle', TRUE)
            RETURNING id INTO v_wf_id;
        END IF;

        INSERT INTO public.task_workflow_statuses (client_id, workflow_id, status_key, label, color, category, sort_order, is_terminal)
        VALUES
            (v_client.id, v_wf_id, 'inbox',       'Inbox',       '#757683', 'backlog',   1, FALSE),
            (v_client.id, v_wf_id, 'todo',        'To Do',       '#515c88', 'active',    2, FALSE),
            (v_client.id, v_wf_id, 'in_progress', 'In Progress', '#0284c7', 'active',    3, FALSE),
            (v_client.id, v_wf_id, 'waiting',     'Waiting',     '#d97706', 'blocked',   4, FALSE),
            (v_client.id, v_wf_id, 'blocked',     'Blocked',     '#ba1a1a', 'blocked',   5, FALSE),
            (v_client.id, v_wf_id, 'in_review',   'In Review',   '#e4692d', 'review',    6, FALSE),
            (v_client.id, v_wf_id, 'completed',   'Completed',   '#1e7e34', 'done',      7, TRUE),
            (v_client.id, v_wf_id, 'cancelled',   'Cancelled',   '#454651', 'cancelled', 8, TRUE)
        ON CONFLICT (workflow_id, status_key) DO NOTHING;
    END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- 2. Company Strategic Objectives & Measurable KPIs
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.company_objectives (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
    department_id UUID,
    owner_employee_id UUID,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    strategic_category VARCHAR(80) NOT NULL DEFAULT 'Operational Excellence',
    priority VARCHAR(10) NOT NULL DEFAULT 'p2' CHECK (priority IN ('p1', 'p2', 'p3', 'p4')),
    status VARCHAR(30) NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'at_risk', 'achieved', 'missed', 'archived')),
    review_frequency VARCHAR(20) NOT NULL DEFAULT 'monthly' CHECK (review_frequency IN ('weekly', 'monthly', 'quarterly', 'annually')),
    start_date DATE,
    target_date DATE,
    progress_percent NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
    progress_formula VARCHAR(40) NOT NULL DEFAULT 'WEIGHTED_KPI_AND_MANUAL' CHECK (
        progress_formula IN ('KPI_AVERAGE', 'MANUAL', 'WEIGHTED_KPI_AND_MANUAL')
    ),
    supporting_evidence_notes TEXT,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    version INT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_company_objectives_client_id UNIQUE (client_id, id),
    CONSTRAINT fk_obj_department FOREIGN KEY (client_id, department_id) REFERENCES public.departments(client_id, id) ON DELETE SET NULL,
    CONSTRAINT fk_obj_owner FOREIGN KEY (client_id, owner_employee_id) REFERENCES public.employees(client_id, id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.company_kpis (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
    objective_id UUID,
    department_id UUID,
    responsible_employee_id UUID,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    unit VARCHAR(40) NOT NULL DEFAULT '%',
    kpi_type VARCHAR(20) NOT NULL DEFAULT 'increasing' CHECK (kpi_type IN ('increasing', 'decreasing', 'threshold', 'milestone')),
    baseline_value NUMERIC(14,4) NOT NULL DEFAULT 0,
    current_value NUMERIC(14,4) NOT NULL DEFAULT 0,
    target_value NUMERIC(14,4) NOT NULL,
    threshold_min NUMERIC(14,4),
    threshold_max NUMERIC(14,4),
    weight NUMERIC(5,2) NOT NULL DEFAULT 1.0 CHECK (weight > 0),
    reporting_frequency VARCHAR(20) NOT NULL DEFAULT 'monthly' CHECK (reporting_frequency IN ('weekly', 'monthly', 'quarterly', 'annually')),
    measurement_period VARCHAR(60),
    data_source VARCHAR(120) DEFAULT 'Manual Review & Operational Evidence',
    target_date DATE,
    next_review_date DATE,
    review_status VARCHAR(30) NOT NULL DEFAULT 'pending_review' CHECK (
        review_status IN ('on_target', 'below_target', 'at_risk', 'pending_review', 'achieved')
    ),
    requires_evidence BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    version INT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_company_kpis_client_id UNIQUE (client_id, id),
    CONSTRAINT fk_kpi_objective FOREIGN KEY (client_id, objective_id) REFERENCES public.company_objectives(client_id, id) ON DELETE SET NULL,
    CONSTRAINT fk_kpi_department FOREIGN KEY (client_id, department_id) REFERENCES public.departments(client_id, id) ON DELETE SET NULL,
    CONSTRAINT fk_kpi_responsible FOREIGN KEY (client_id, responsible_employee_id) REFERENCES public.employees(client_id, id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.company_kpi_measurements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
    kpi_id UUID NOT NULL,
    measured_value NUMERIC(14,4) NOT NULL,
    measurement_date DATE NOT NULL DEFAULT CURRENT_DATE,
    notes TEXT,
    evidence_url TEXT,
    submitted_by_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    review_status VARCHAR(20) NOT NULL DEFAULT 'submitted' CHECK (review_status IN ('submitted', 'verified', 'disputed')),
    reviewed_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_kpi_meas_kpi FOREIGN KEY (client_id, kpi_id) REFERENCES public.company_kpis(client_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.company_objective_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
    objective_id UUID NOT NULL,
    reviewer_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    review_date DATE NOT NULL DEFAULT CURRENT_DATE,
    status_snapshot VARCHAR(30) NOT NULL,
    progress_snapshot NUMERIC(5,2) NOT NULL DEFAULT 0,
    summary TEXT NOT NULL,
    corrective_actions TEXT,
    next_review_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_obj_rev_obj FOREIGN KEY (client_id, objective_id) REFERENCES public.company_objectives(client_id, id) ON DELETE CASCADE
);

-- ------------------------------------------------------------------------------
-- 3. Projects, Folders, Members, Sections & Milestones
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.task_project_folders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    color VARCHAR(24) DEFAULT '#000a3f',
    sort_order INT NOT NULL DEFAULT 0,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_task_project_folders_client_id UNIQUE (client_id, id)
);

CREATE TABLE IF NOT EXISTS public.task_projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
    folder_id UUID,
    parent_project_id UUID,
    department_id UUID,
    objective_id UUID,
    kpi_id UUID,
    workflow_id UUID,
    name VARCHAR(200) NOT NULL,
    description TEXT,
    icon VARCHAR(40) NOT NULL DEFAULT 'folder',
    color VARCHAR(24) NOT NULL DEFAULT '#000a3f',
    owner_employee_id UUID,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    visibility VARCHAR(25) NOT NULL DEFAULT 'company_public' CHECK (visibility IN ('company_public', 'restricted', 'personal')),
    status VARCHAR(25) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'on_hold', 'completed', 'archived')),
    default_layout VARCHAR(20) NOT NULL DEFAULT 'list' CHECK (default_layout IN ('list', 'board', 'calendar', 'table')),
    start_date DATE,
    target_date DATE,
    progress_percent NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
    is_template BOOLEAN NOT NULL DEFAULT FALSE,
    is_archived BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order INT NOT NULL DEFAULT 0,
    version INT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_task_projects_client_id UNIQUE (client_id, id),
    CONSTRAINT fk_proj_folder FOREIGN KEY (client_id, folder_id) REFERENCES public.task_project_folders(client_id, id) ON DELETE SET NULL,
    CONSTRAINT fk_proj_parent FOREIGN KEY (client_id, parent_project_id) REFERENCES public.task_projects(client_id, id) ON DELETE SET NULL,
    CONSTRAINT fk_proj_dept FOREIGN KEY (client_id, department_id) REFERENCES public.departments(client_id, id) ON DELETE SET NULL,
    CONSTRAINT fk_proj_obj FOREIGN KEY (client_id, objective_id) REFERENCES public.company_objectives(client_id, id) ON DELETE SET NULL,
    CONSTRAINT fk_proj_kpi FOREIGN KEY (client_id, kpi_id) REFERENCES public.company_kpis(client_id, id) ON DELETE SET NULL,
    CONSTRAINT fk_proj_wf FOREIGN KEY (client_id, workflow_id) REFERENCES public.task_workflows(client_id, id) ON DELETE SET NULL,
    CONSTRAINT fk_proj_owner FOREIGN KEY (client_id, owner_employee_id) REFERENCES public.employees(client_id, id) ON DELETE SET NULL,
    CONSTRAINT chk_proj_not_self_parent CHECK (parent_project_id IS NULL OR parent_project_id <> id)
);

CREATE TABLE IF NOT EXISTS public.task_project_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    project_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    employee_id UUID,
    project_role VARCHAR(30) NOT NULL DEFAULT 'member' CHECK (
        project_role IN ('owner', 'project_manager', 'member', 'reviewer', 'external_guest', 'auditor')
    ),
    added_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_project_member UNIQUE (project_id, user_id),
    CONSTRAINT fk_pm_project FOREIGN KEY (client_id, project_id) REFERENCES public.task_projects(client_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_pm_emp FOREIGN KEY (client_id, employee_id) REFERENCES public.employees(client_id, id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.task_sections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    project_id UUID NOT NULL,
    name VARCHAR(150) NOT NULL,
    sort_order INT NOT NULL DEFAULT 0,
    wip_limit INT CHECK (wip_limit IS NULL OR wip_limit > 0),
    is_collapsed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_task_sections_client_id UNIQUE (client_id, id),
    CONSTRAINT fk_sec_project FOREIGN KEY (client_id, project_id) REFERENCES public.task_projects(client_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.task_project_milestones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    project_id UUID NOT NULL,
    title VARCHAR(200) NOT NULL,
    description TEXT,
    target_date DATE NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'completed', 'missed')),
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_ms_project FOREIGN KEY (client_id, project_id) REFERENCES public.task_projects(client_id, id) ON DELETE CASCADE
);

-- ------------------------------------------------------------------------------
-- 4. Labels (Company, Shared, Personal)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.task_labels (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL,
    color VARCHAR(24) NOT NULL DEFAULT '#515c88',
    description TEXT,
    scope VARCHAR(20) NOT NULL DEFAULT 'company' CHECK (scope IN ('company', 'shared', 'personal')),
    owner_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_task_labels_client_id UNIQUE (client_id, id)
);

-- Performance Indexes
CREATE INDEX IF NOT EXISTS idx_task_workflows_client ON public.task_workflows(client_id);
CREATE INDEX IF NOT EXISTS idx_task_workflow_statuses_wf ON public.task_workflow_statuses(workflow_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_objectives_client_status ON public.company_objectives(client_id, status, target_date);
CREATE INDEX IF NOT EXISTS idx_objectives_dept ON public.company_objectives(department_id);
CREATE INDEX IF NOT EXISTS idx_kpis_client_obj ON public.company_kpis(client_id, objective_id, review_status);
CREATE INDEX IF NOT EXISTS idx_kpi_meas_kpi_date ON public.company_kpi_measurements(kpi_id, measurement_date DESC);
CREATE INDEX IF NOT EXISTS idx_projects_client_status ON public.task_projects(client_id, status, is_archived);
CREATE INDEX IF NOT EXISTS idx_project_members_user ON public.task_project_members(user_id, project_id);
CREATE INDEX IF NOT EXISTS idx_sections_project ON public.task_sections(project_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_labels_client_scope ON public.task_labels(client_id, scope, owner_user_id);

-- Explicit Grants (Authenticated & Service Role only)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_workflows TO authenticated;
GRANT ALL ON public.task_workflows TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_workflow_statuses TO authenticated;
GRANT ALL ON public.task_workflow_statuses TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_objectives TO authenticated;
GRANT ALL ON public.company_objectives TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_kpis TO authenticated;
GRANT ALL ON public.company_kpis TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_kpi_measurements TO authenticated;
GRANT ALL ON public.company_kpi_measurements TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_objective_reviews TO authenticated;
GRANT ALL ON public.company_objective_reviews TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_project_folders TO authenticated;
GRANT ALL ON public.task_project_folders TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_projects TO authenticated;
GRANT ALL ON public.task_projects TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_project_members TO authenticated;
GRANT ALL ON public.task_project_members TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_sections TO authenticated;
GRANT ALL ON public.task_sections TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_project_milestones TO authenticated;
GRANT ALL ON public.task_project_milestones TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_labels TO authenticated;
GRANT ALL ON public.task_labels TO service_role;

COMMIT;
