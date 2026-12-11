-- ==============================================================================
-- MIGRATION 29: Task Module Row-Level Security, Atomic RPCs & Private Storage
-- File: supabase/migrations/20261211000029_task_module_rls_rpcs_and_storage.sql
-- Target: PostgreSQL 17.11 (Supabase)
-- Security: Fail-closed RLS, pinned search_path, zero anon access, anti-self-approval
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Security Helper Functions (Fail-Closed, Pinned Search Path)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_platform_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT COALESCE(public.get_user_role() = 'super_admin', FALSE);
$$;

CREATE OR REPLACE FUNCTION public.is_tenant_manager_or_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT COALESCE(
        public.get_user_role() IN ('super_admin', 'client_admin', 'hr_admin', 'client_manager', 'location_manager'),
        FALSE
    );
$$;

CREATE OR REPLACE FUNCTION public.is_tenant_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT COALESCE(public.get_user_role() IN ('super_admin', 'client_admin'), FALSE);
$$;

CREATE OR REPLACE FUNCTION public.can_access_task_row(
    p_client_id UUID,
    p_visibility TEXT,
    p_creator_user_id UUID,
    p_primary_assignee_id UUID,
    p_project_id UUID,
    p_department_id UUID,
    p_task_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_role TEXT;
    v_client_id UUID;
    v_emp_id UUID;
    v_uid UUID;
    v_personal_policy TEXT;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RETURN FALSE;
    END IF;

    v_role := public.get_user_role();
    IF v_role IS NULL THEN
        RETURN FALSE;
    END IF;

    IF v_role = 'super_admin' THEN
        RETURN TRUE;
    END IF;

    v_client_id := public.get_user_client_id();
    IF v_client_id IS NULL OR p_client_id IS DISTINCT FROM v_client_id THEN
        RETURN FALSE;
    END IF;

    v_emp_id := public.get_user_employee_id();

    -- Personal visibility rules
    IF p_visibility = 'private_personal' THEN
        IF p_creator_user_id = v_uid OR (v_emp_id IS NOT NULL AND p_primary_assignee_id = v_emp_id) THEN
            RETURN TRUE;
        END IF;
        SELECT personal_task_visibility_policy INTO v_personal_policy
        FROM public.task_module_settings WHERE client_id = p_client_id;
        IF v_personal_policy = 'VISIBLE_TO_MANAGERS_WITH_DISCLOSURE'
           AND v_role IN ('client_admin', 'client_manager') THEN
            RETURN TRUE;
        END IF;
        RETURN FALSE;
    END IF;

    -- Client Admin & HR Admin see non-private tasks within their tenant
    IF v_role IN ('client_admin', 'hr_admin') THEN
        RETURN TRUE;
    END IF;

    -- Creator, primary assignee, or collaborator always has access within tenant
    IF p_creator_user_id = v_uid OR (v_emp_id IS NOT NULL AND p_primary_assignee_id = v_emp_id) THEN
        RETURN TRUE;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.task_collaborators tc
        WHERE tc.task_id = p_task_id AND tc.user_id = v_uid
    ) THEN
        RETURN TRUE;
    END IF;

    -- Managers see departmental / company tasks in their tenant
    IF v_role IN ('client_manager', 'location_manager') THEN
        IF p_visibility IN ('company', 'department') THEN
            RETURN TRUE;
        END IF;
        IF p_project_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.task_projects tp
            WHERE tp.id = p_project_id AND (
                tp.visibility = 'company_public'
                OR EXISTS (SELECT 1 FROM public.task_project_members pm WHERE pm.project_id = tp.id AND pm.user_id = v_uid)
            )
        ) THEN
            RETURN TRUE;
        END IF;
        RETURN FALSE;
    END IF;

    -- Employees see company-wide tasks or public/member projects
    IF p_visibility = 'company' THEN
        RETURN TRUE;
    END IF;
    IF p_visibility = 'department' AND p_department_id IS NOT NULL AND v_emp_id IS NOT NULL THEN
        IF EXISTS (SELECT 1 FROM public.employees e WHERE e.id = v_emp_id AND e.department_id = p_department_id) THEN
            RETURN TRUE;
        END IF;
    END IF;
    IF p_project_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.task_projects tp
        WHERE tp.id = p_project_id AND (
            tp.visibility = 'company_public'
            OR EXISTS (SELECT 1 FROM public.task_project_members pm WHERE pm.project_id = tp.id AND pm.user_id = v_uid)
        )
    ) THEN
        RETURN TRUE;
    END IF;

    RETURN FALSE;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.is_platform_super_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_tenant_manager_or_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_tenant_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.can_access_task_row(UUID, TEXT, UUID, UUID, UUID, UUID, UUID) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.is_platform_super_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_tenant_manager_or_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_tenant_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_access_task_row(UUID, TEXT, UUID, UUID, UUID, UUID, UUID) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 2. Enable RLS on All Module 02 Tables
-- ------------------------------------------------------------------------------
ALTER TABLE public.module_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_module_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_module_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_workflow_statuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_objectives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_kpis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_kpi_measurements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_objective_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_project_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_project_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_labels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_recurrence_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_client_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_collaborators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_checklist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_label_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_dependencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_extension_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_escalation_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_escalation_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_saved_filters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_external_integrations ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 3. RLS Policies: Module Registry & Settings
-- ------------------------------------------------------------------------------
CREATE POLICY "module_defs_auth_select" ON public.module_definitions
FOR SELECT TO authenticated USING (is_active = TRUE OR public.is_platform_super_admin());

CREATE POLICY "client_mod_subs_select" ON public.client_module_subscriptions
FOR SELECT TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "client_mod_subs_super_write" ON public.client_module_subscriptions
FOR ALL TO authenticated
USING (public.is_platform_super_admin())
WITH CHECK (public.is_platform_super_admin());

CREATE POLICY "task_settings_select" ON public.task_module_settings
FOR SELECT TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_settings_admin_write" ON public.task_module_settings
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.get_user_role() = 'client_admin'))
WITH CHECK (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.get_user_role() = 'client_admin'));

CREATE POLICY "task_role_perms_select" ON public.task_role_permissions
FOR SELECT TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_role_perms_admin_write" ON public.task_role_permissions
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.get_user_role() = 'client_admin'))
WITH CHECK (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.get_user_role() = 'client_admin'));

-- ------------------------------------------------------------------------------
-- 4. RLS Policies: Workflows, Objectives, KPIs, Projects, Labels
-- ------------------------------------------------------------------------------
CREATE POLICY "task_workflows_select" ON public.task_workflows
FOR SELECT TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_workflows_admin_write" ON public.task_workflows
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.get_user_role() = 'client_admin'))
WITH CHECK (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.get_user_role() = 'client_admin'));

CREATE POLICY "task_wf_statuses_select" ON public.task_workflow_statuses
FOR SELECT TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_wf_statuses_admin_write" ON public.task_workflow_statuses
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.get_user_role() = 'client_admin'))
WITH CHECK (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.get_user_role() = 'client_admin'));

CREATE POLICY "objectives_tenant_select" ON public.company_objectives
FOR SELECT TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "objectives_manager_write" ON public.company_objectives
FOR ALL TO authenticated
USING (
    public.is_platform_super_admin()
    OR (client_id = public.get_user_client_id() AND public.get_user_role() IN ('client_admin', 'client_manager', 'hr_admin'))
)
WITH CHECK (
    public.is_platform_super_admin()
    OR (client_id = public.get_user_client_id() AND public.get_user_role() IN ('client_admin', 'client_manager', 'hr_admin'))
);

CREATE POLICY "kpis_tenant_select" ON public.company_kpis
FOR SELECT TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "kpis_admin_write" ON public.company_kpis
FOR ALL TO authenticated
USING (
    public.is_platform_super_admin()
    OR (client_id = public.get_user_client_id() AND public.get_user_role() IN ('client_admin', 'client_manager'))
)
WITH CHECK (
    public.is_platform_super_admin()
    OR (client_id = public.get_user_client_id() AND public.get_user_role() IN ('client_admin', 'client_manager'))
);

CREATE POLICY "kpi_meas_tenant_select" ON public.company_kpi_measurements
FOR SELECT TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "kpi_meas_authorized_insert" ON public.company_kpi_measurements
FOR INSERT TO authenticated
WITH CHECK (
    (public.is_platform_super_admin()
     OR (client_id = public.get_user_client_id() AND public.get_user_role() IN ('client_admin', 'client_manager', 'hr_admin', 'location_manager')))
    AND submitted_by_user_id = auth.uid()
);

CREATE POLICY "kpi_meas_admin_update" ON public.company_kpi_measurements
FOR UPDATE TO authenticated
USING (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.get_user_role() = 'client_admin'))
WITH CHECK (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.get_user_role() = 'client_admin'));

CREATE POLICY "obj_reviews_tenant_select" ON public.company_objective_reviews
FOR SELECT TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "obj_reviews_manager_insert" ON public.company_objective_reviews
FOR INSERT TO authenticated
WITH CHECK (
    (public.is_platform_super_admin()
     OR (client_id = public.get_user_client_id() AND public.get_user_role() IN ('client_admin', 'client_manager')))
    AND reviewer_user_id = auth.uid()
);

CREATE POLICY "proj_folders_tenant_select" ON public.task_project_folders
FOR SELECT TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "proj_folders_manager_write" ON public.task_project_folders
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.is_tenant_manager_or_admin()))
WITH CHECK (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.is_tenant_manager_or_admin()));

CREATE POLICY "projects_select" ON public.task_projects
FOR SELECT TO authenticated
USING (
    public.is_platform_super_admin()
    OR (
        client_id = public.get_user_client_id()
        AND (
            public.get_user_role() IN ('client_admin', 'hr_admin')
            OR visibility = 'company_public'
            OR created_by = auth.uid()
            OR (visibility = 'restricted' AND EXISTS (
                SELECT 1 FROM public.task_project_members pm WHERE pm.project_id = id AND pm.user_id = auth.uid()
            ))
        )
    )
);

CREATE POLICY "projects_write" ON public.task_projects
FOR ALL TO authenticated
USING (
    public.is_platform_super_admin()
    OR (
        client_id = public.get_user_client_id()
        AND (
            public.is_tenant_manager_or_admin()
            OR (visibility = 'personal' AND created_by = auth.uid())
        )
    )
)
WITH CHECK (
    public.is_platform_super_admin()
    OR (
        client_id = public.get_user_client_id()
        AND (
            public.is_tenant_manager_or_admin()
            OR (visibility = 'personal' AND created_by = auth.uid())
        )
    )
);

CREATE POLICY "project_members_select" ON public.task_project_members
FOR SELECT TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "project_members_write" ON public.task_project_members
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.is_tenant_manager_or_admin()))
WITH CHECK (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.is_tenant_manager_or_admin()));

CREATE POLICY "sections_select" ON public.task_sections
FOR SELECT TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "sections_write" ON public.task_sections
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.is_tenant_manager_or_admin()))
WITH CHECK (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.is_tenant_manager_or_admin()));

CREATE POLICY "milestones_select" ON public.task_project_milestones
FOR SELECT TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "milestones_write" ON public.task_project_milestones
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.is_tenant_manager_or_admin()))
WITH CHECK (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.is_tenant_manager_or_admin()));

CREATE POLICY "labels_select" ON public.task_labels
FOR SELECT TO authenticated
USING (
    public.is_platform_super_admin()
    OR (
        client_id = public.get_user_client_id()
        AND (scope IN ('company', 'shared') OR owner_user_id = auth.uid())
    )
);

CREATE POLICY "labels_write" ON public.task_labels
FOR ALL TO authenticated
USING (
    public.is_platform_super_admin()
    OR (
        client_id = public.get_user_client_id()
        AND (
            (scope = 'personal' AND owner_user_id = auth.uid())
            OR (scope IN ('company', 'shared') AND public.is_tenant_manager_or_admin())
        )
    )
)
WITH CHECK (
    public.is_platform_super_admin()
    OR (
        client_id = public.get_user_client_id()
        AND (
            (scope = 'personal' AND owner_user_id = auth.uid())
            OR (scope IN ('company', 'shared') AND public.is_tenant_manager_or_admin())
        )
    )
);

-- ------------------------------------------------------------------------------
-- 5. RLS Policies: Tasks & Child Entities
-- ------------------------------------------------------------------------------
CREATE POLICY "tasks_select" ON public.tasks
FOR SELECT TO authenticated
USING (
    public.can_access_task_row(client_id, visibility, creator_user_id, primary_assignee_id, project_id, department_id, id)
);

CREATE POLICY "tasks_insert" ON public.tasks
FOR INSERT TO authenticated
WITH CHECK (
    public.is_platform_super_admin()
    OR (
        client_id = public.get_user_client_id()
        AND creator_user_id = auth.uid()
        AND (
            public.is_tenant_manager_or_admin()
            OR (
                public.get_user_role() = 'employee'
                AND assignment_scope = 'personal'
                AND (primary_assignee_id IS NULL OR primary_assignee_id = public.get_user_employee_id())
            )
            OR (
                public.get_user_role() = 'employee'
                AND COALESCE((SELECT allow_employee_task_creation FROM public.task_module_settings WHERE client_id = public.get_user_client_id()), TRUE)
                AND (primary_assignee_id IS NULL OR primary_assignee_id = public.get_user_employee_id())
            )
        )
    )
);

CREATE POLICY "tasks_update" ON public.tasks
FOR UPDATE TO authenticated
USING (
    public.can_access_task_row(client_id, visibility, creator_user_id, primary_assignee_id, project_id, department_id, id)
    AND (
        public.is_platform_super_admin()
        OR public.is_tenant_manager_or_admin()
        OR creator_user_id = auth.uid()
        OR (public.get_user_employee_id() IS NOT NULL AND primary_assignee_id = public.get_user_employee_id())
    )
)
WITH CHECK (
    public.is_platform_super_admin()
    OR (
        client_id = public.get_user_client_id()
        AND (
            public.is_tenant_manager_or_admin()
            OR creator_user_id = auth.uid()
            OR (public.get_user_employee_id() IS NOT NULL AND primary_assignee_id = public.get_user_employee_id())
        )
    )
);

CREATE POLICY "tasks_delete" ON public.tasks
FOR DELETE TO authenticated
USING (
    public.is_platform_super_admin()
    OR (client_id = public.get_user_client_id() AND (public.get_user_role() = 'client_admin' OR creator_user_id = auth.uid()))
);

-- Child tables inherit parent task visibility / tenant scoping
CREATE POLICY "task_recurrence_select" ON public.task_recurrence_rules
FOR SELECT TO authenticated USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_recurrence_write" ON public.task_recurrence_rules
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id())
WITH CHECK (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_client_seq_access" ON public.task_client_sequences
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id())
WITH CHECK (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_collab_access" ON public.task_collaborators
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id())
WITH CHECK (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_checklist_access" ON public.task_checklist_items
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id())
WITH CHECK (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_label_assign_access" ON public.task_label_assignments
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id())
WITH CHECK (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_dependencies_access" ON public.task_dependencies
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id())
WITH CHECK (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_occurrences_access" ON public.task_occurrences
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id())
WITH CHECK (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_comments_select" ON public.task_comments
FOR SELECT TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_comments_insert" ON public.task_comments
FOR INSERT TO authenticated
WITH CHECK (
    (public.is_platform_super_admin() OR client_id = public.get_user_client_id())
    AND author_user_id = auth.uid()
);

CREATE POLICY "task_comments_update_delete" ON public.task_comments
FOR UPDATE TO authenticated
USING (author_user_id = auth.uid() OR public.is_tenant_admin())
WITH CHECK (author_user_id = auth.uid() OR public.is_tenant_admin());

CREATE POLICY "task_attachments_access" ON public.task_attachments
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id())
WITH CHECK ((public.is_platform_super_admin() OR client_id = public.get_user_client_id()) AND uploaded_by_user_id = auth.uid());

CREATE POLICY "task_approvals_select" ON public.task_approvals
FOR SELECT TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_approvals_insert" ON public.task_approvals
FOR INSERT TO authenticated
WITH CHECK ((public.is_platform_super_admin() OR client_id = public.get_user_client_id()) AND submitted_by_user_id = auth.uid());

CREATE POLICY "task_approvals_review_update" ON public.task_approvals
FOR UPDATE TO authenticated
USING (
    public.is_platform_super_admin()
    OR (client_id = public.get_user_client_id() AND public.is_tenant_manager_or_admin() AND submitted_by_user_id <> auth.uid())
)
WITH CHECK (
    public.is_platform_super_admin()
    OR (client_id = public.get_user_client_id() AND public.is_tenant_manager_or_admin() AND submitted_by_user_id <> auth.uid())
);

CREATE POLICY "task_extensions_access" ON public.task_extension_requests
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id())
WITH CHECK (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_reminders_self_or_admin" ON public.task_reminders
FOR ALL TO authenticated
USING (user_id = auth.uid() OR public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.is_tenant_manager_or_admin()))
WITH CHECK (user_id = auth.uid() OR public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.is_tenant_manager_or_admin()));

CREATE POLICY "task_notifications_recipient" ON public.task_notifications
FOR SELECT TO authenticated
USING (recipient_user_id = auth.uid() OR public.is_platform_super_admin());

CREATE POLICY "task_notifications_update_read" ON public.task_notifications
FOR UPDATE TO authenticated
USING (recipient_user_id = auth.uid())
WITH CHECK (recipient_user_id = auth.uid());

CREATE POLICY "task_notifications_insert_tenant" ON public.task_notifications
FOR INSERT TO authenticated
WITH CHECK (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_notif_prefs_self" ON public.task_notification_preferences
FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY "task_escalations_select" ON public.task_escalation_rules
FOR SELECT TO authenticated USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_escalations_admin_write" ON public.task_escalation_rules
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.get_user_role() = 'client_admin'))
WITH CHECK (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.get_user_role() = 'client_admin'));

CREATE POLICY "task_escalation_logs_select" ON public.task_escalation_logs
FOR SELECT TO authenticated USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_escalation_logs_insert" ON public.task_escalation_logs
FOR INSERT TO authenticated WITH CHECK (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "saved_filters_select" ON public.task_saved_filters
FOR SELECT TO authenticated
USING (
    public.is_platform_super_admin()
    OR owner_user_id = auth.uid()
    OR (scope = 'company_shared' AND client_id = public.get_user_client_id())
    OR scope = 'platform_shared'
);

CREATE POLICY "saved_filters_write" ON public.task_saved_filters
FOR ALL TO authenticated
USING (owner_user_id = auth.uid() OR public.is_platform_super_admin())
WITH CHECK (owner_user_id = auth.uid() OR public.is_platform_super_admin());

CREATE POLICY "templates_select" ON public.task_templates
FOR SELECT TO authenticated
USING (
    public.is_platform_super_admin()
    OR scope = 'platform'
    OR (client_id = public.get_user_client_id() AND (scope = 'company' OR created_by = auth.uid()))
);

CREATE POLICY "templates_write" ON public.task_templates
FOR ALL TO authenticated
USING (
    public.is_platform_super_admin()
    OR (client_id = public.get_user_client_id() AND (public.is_tenant_manager_or_admin() OR (scope = 'personal' AND created_by = auth.uid())))
)
WITH CHECK (
    public.is_platform_super_admin()
    OR (client_id = public.get_user_client_id() AND (public.is_tenant_manager_or_admin() OR (scope = 'personal' AND created_by = auth.uid())))
);

CREATE POLICY "task_user_prefs_self" ON public.task_user_preferences
FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY "task_activity_select" ON public.task_activity_logs
FOR SELECT TO authenticated USING (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_activity_insert" ON public.task_activity_logs
FOR INSERT TO authenticated WITH CHECK (public.is_platform_super_admin() OR client_id = public.get_user_client_id());

CREATE POLICY "task_integrations_select" ON public.task_external_integrations
FOR SELECT TO authenticated USING (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.get_user_role() = 'client_admin'));

CREATE POLICY "task_integrations_write" ON public.task_external_integrations
FOR ALL TO authenticated
USING (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.get_user_role() = 'client_admin'))
WITH CHECK (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.get_user_role() = 'client_admin'));

-- ------------------------------------------------------------------------------
-- 6. Atomic Transactional RPCs
-- ------------------------------------------------------------------------------

-- 6.1 Review Task Approval Atomically (with anti-self-approval guard)
CREATE OR REPLACE FUNCTION public.review_task_approval_atomic(
    p_approval_id UUID,
    p_decision TEXT,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID;
    v_role TEXT;
    v_client_id UUID;
    v_app RECORD;
    v_allow_self BOOLEAN := FALSE;
    v_new_task_status TEXT;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;
    v_role := public.get_user_role();
    v_client_id := public.get_user_client_id();

    IF p_decision NOT IN ('approved', 'rejected', 'changes_requested') THEN
        RAISE EXCEPTION 'Invalid approval decision: %', p_decision USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_app FROM public.task_approvals WHERE id = p_approval_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Approval record not found.' USING ERRCODE = 'P0002';
    END IF;

    IF v_role <> 'super_admin' THEN
        IF v_app.client_id IS DISTINCT FROM v_client_id
           OR v_role NOT IN ('client_admin', 'hr_admin', 'client_manager', 'location_manager') THEN
            RAISE EXCEPTION 'Permission denied to review this task approval.' USING ERRCODE = '42501';
        END IF;
    END IF;

    SELECT COALESCE(allow_self_approval, FALSE) INTO v_allow_self
    FROM public.task_module_settings WHERE client_id = v_app.client_id;

    IF v_app.submitted_by_user_id = v_uid AND NOT v_allow_self AND v_role <> 'super_admin' THEN
        RAISE EXCEPTION 'Self-approval is prohibited by organizational policy.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.task_approvals
    SET decision = p_decision,
        decision_notes = p_notes,
        reviewer_user_id = v_uid,
        decided_at = NOW()
    WHERE id = p_approval_id;

    v_new_task_status := CASE
        WHEN p_decision = 'approved' THEN 'completed'
        WHEN p_decision = 'rejected' THEN 'todo'
        ELSE 'in_progress'
    END;

    UPDATE public.tasks
    SET approval_status = p_decision,
        status_key = v_new_task_status,
        reviewer_user_id = v_uid
    WHERE id = v_app.task_id;

    RETURN jsonb_build_object(
        'success', true,
        'approval_id', p_approval_id,
        'task_id', v_app.task_id,
        'decision', p_decision,
        'new_status', v_new_task_status
    );
END;
$$;

-- 6.2 Record KPI Measurement Atomically & Recompute Objective Progress
CREATE OR REPLACE FUNCTION public.record_kpi_measurement_atomic(
    p_kpi_id UUID,
    p_measured_value NUMERIC,
    p_measurement_date DATE DEFAULT CURRENT_DATE,
    p_notes TEXT DEFAULT NULL,
    p_evidence_url TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID;
    v_role TEXT;
    v_client_id UUID;
    v_kpi RECORD;
    v_meas_id UUID;
    v_review_status TEXT;
    v_obj_progress NUMERIC;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;
    v_role := public.get_user_role();
    v_client_id := public.get_user_client_id();

    SELECT * INTO v_kpi FROM public.company_kpis WHERE id = p_kpi_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'KPI record not found.' USING ERRCODE = 'P0002';
    END IF;

    IF v_role <> 'super_admin' THEN
        IF v_kpi.client_id IS DISTINCT FROM v_client_id
           OR v_role NOT IN ('client_admin', 'client_manager', 'hr_admin', 'location_manager') THEN
            RAISE EXCEPTION 'Permission denied to record KPI measurements.' USING ERRCODE = '42501';
        END IF;
    END IF;

    INSERT INTO public.company_kpi_measurements (
        client_id, kpi_id, measured_value, measurement_date, notes, evidence_url, submitted_by_user_id
    ) VALUES (
        v_kpi.client_id, p_kpi_id, p_measured_value, p_measurement_date, p_notes, p_evidence_url, v_uid
    )
    RETURNING id INTO v_meas_id;

    -- Evaluate review_status transparently
    IF v_kpi.kpi_type = 'increasing' THEN
        v_review_status := CASE
            WHEN p_measured_value >= v_kpi.target_value THEN 'achieved'
            WHEN p_measured_value >= (v_kpi.baseline_value + (v_kpi.target_value - v_kpi.baseline_value) * 0.7) THEN 'on_target'
            ELSE 'below_target'
        END;
    ELSIF v_kpi.kpi_type = 'decreasing' THEN
        v_review_status := CASE
            WHEN p_measured_value <= v_kpi.target_value THEN 'achieved'
            WHEN p_measured_value <= (v_kpi.baseline_value - (v_kpi.baseline_value - v_kpi.target_value) * 0.7) THEN 'on_target'
            ELSE 'below_target'
        END;
    ELSIF v_kpi.kpi_type = 'threshold' THEN
        v_review_status := CASE
            WHEN p_measured_value BETWEEN COALESCE(v_kpi.threshold_min, v_kpi.target_value) AND COALESCE(v_kpi.threshold_max, v_kpi.target_value)
            THEN 'on_target' ELSE 'below_target'
        END;
    ELSE
        v_review_status := CASE WHEN p_measured_value >= v_kpi.target_value THEN 'achieved' ELSE 'on_target' END;
    END IF;

    UPDATE public.company_kpis
    SET current_value = p_measured_value,
        review_status = v_review_status,
        version = version + 1,
        updated_at = NOW()
    WHERE id = p_kpi_id;

    -- Recompute linked objective progress from KPI achievements (not raw task counts)
    IF v_kpi.objective_id IS NOT NULL THEN
        SELECT COALESCE(AVG(
            CASE
                WHEN k.kpi_type = 'increasing' AND k.target_value <> k.baseline_value THEN
                    LEAST(100, GREATEST(0, ((k.current_value - k.baseline_value) / NULLIF(k.target_value - k.baseline_value, 0)) * 100))
                WHEN k.kpi_type = 'decreasing' AND k.baseline_value <> k.target_value THEN
                    LEAST(100, GREATEST(0, ((k.baseline_value - k.current_value) / NULLIF(k.baseline_value - k.target_value, 0)) * 100))
                WHEN k.review_status IN ('achieved', 'on_target') THEN 100
                ELSE 40
            END
        ), 0) INTO v_obj_progress
        FROM public.company_kpis k
        WHERE k.objective_id = v_kpi.objective_id AND k.status = 'active';

        UPDATE public.company_objectives
        SET progress_percent = ROUND(v_obj_progress, 2),
            status = CASE WHEN v_obj_progress >= 100 THEN 'achieved' ELSE status END,
            updated_at = NOW()
        WHERE id = v_kpi.objective_id AND progress_formula IN ('KPI_AVERAGE', 'WEIGHTED_KPI_AND_MANUAL');
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'measurement_id', v_meas_id,
        'kpi_id', p_kpi_id,
        'review_status', v_review_status
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.review_task_approval_atomic(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_task_approval_atomic(UUID, TEXT, TEXT) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.record_kpi_measurement_atomic(UUID, NUMERIC, DATE, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_kpi_measurement_atomic(UUID, NUMERIC, DATE, TEXT, TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 7. Private Storage Bucket for Task Attachments & Completion Evidence
-- ------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('task-attachments', 'task-attachments', FALSE, 10485760)
ON CONFLICT (id) DO UPDATE SET public = FALSE, file_size_limit = 10485760;

DROP POLICY IF EXISTS "task_attachments_storage_select" ON storage.objects;
DROP POLICY IF EXISTS "task_attachments_storage_insert" ON storage.objects;
DROP POLICY IF EXISTS "task_attachments_storage_update" ON storage.objects;
DROP POLICY IF EXISTS "task_attachments_storage_delete" ON storage.objects;

-- Storage path convention: <client_id>/<task_or_project_id>/<filename>
CREATE POLICY "task_attachments_storage_select" ON storage.objects
FOR SELECT TO authenticated
USING (
    bucket_id = 'task-attachments'
    AND (
        public.is_platform_super_admin()
        OR split_part(name, '/', 1) = public.get_user_client_id()::text
    )
);

CREATE POLICY "task_attachments_storage_insert" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
    bucket_id = 'task-attachments'
    AND (
        public.is_platform_super_admin()
        OR split_part(name, '/', 1) = public.get_user_client_id()::text
    )
);

CREATE POLICY "task_attachments_storage_update" ON storage.objects
FOR UPDATE TO authenticated
USING (
    bucket_id = 'task-attachments'
    AND (
        public.is_platform_super_admin()
        OR split_part(name, '/', 1) = public.get_user_client_id()::text
    )
)
WITH CHECK (
    bucket_id = 'task-attachments'
    AND (
        public.is_platform_super_admin()
        OR split_part(name, '/', 1) = public.get_user_client_id()::text
    )
);

CREATE POLICY "task_attachments_storage_delete" ON storage.objects
FOR DELETE TO authenticated
USING (
    bucket_id = 'task-attachments'
    AND (
        public.is_platform_super_admin()
        OR (split_part(name, '/', 1) = public.get_user_client_id()::text AND public.is_tenant_manager_or_admin())
    )
);

COMMIT;
