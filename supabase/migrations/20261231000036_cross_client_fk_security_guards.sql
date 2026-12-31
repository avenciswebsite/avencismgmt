-- ==============================================================================
-- MIGRATION 36: Cross-Client FK Security Guards & Task Project RLS Parity
-- Applied via Supabase MCP parts:
--   cross_client_fk_guards_part1_fn_triggers
--   cross_client_fk_guards_part2_creator_and_projects_rls
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.guard_cross_client_task_employee_refs()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'auth', 'pg_temp' AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_emp_id UUID;
    v_user_id UUID;
    v_emp RECORD;
    v_prof RECORD;
    v_is_sys_rec BOOLEAN := COALESCE(current_setting('avencis.system_recurrence_op', true), 'false') = 'true';
BEGIN
    IF v_uid IS NOT NULL AND NOT v_is_sys_rec AND NOT public.is_platform_super_admin() THEN
        IF NOT public.is_client_module_enabled(NEW.client_id, 'task_management') THEN
            RAISE EXCEPTION 'MODULE_DISABLED: Task Management module is disabled for this organization.' USING ERRCODE = '42501';
        END IF;
    END IF;

    IF TG_TABLE_NAME = 'task_collaborators' THEN
        IF NOT EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = NEW.task_id AND t.client_id = NEW.client_id) THEN
            RAISE EXCEPTION 'CROSS_CLIENT_VIOLATION: Task does not belong to target client.' USING ERRCODE = '42501';
        END IF;
        v_emp_id := NEW.employee_id;
        v_user_id := NEW.user_id;
    ELSIF TG_TABLE_NAME = 'task_project_members' THEN
        IF NOT EXISTS (SELECT 1 FROM public.task_projects p WHERE p.id = NEW.project_id AND p.client_id = NEW.client_id) THEN
            RAISE EXCEPTION 'CROSS_CLIENT_VIOLATION: Project does not belong to target client.' USING ERRCODE = '42501';
        END IF;
        v_emp_id := NEW.employee_id;
        v_user_id := NEW.user_id;
    ELSIF TG_TABLE_NAME = 'task_projects' THEN
        v_emp_id := NEW.owner_employee_id;
        v_user_id := NULL;
    END IF;

    IF v_emp_id IS NOT NULL THEN
        SELECT e.id, e.client_id, e.status, c.is_internal INTO v_emp
        FROM public.employees e JOIN public.clients c ON c.id = e.client_id WHERE e.id = v_emp_id;
        IF NOT FOUND OR v_emp.status <> 'ACTIVE' THEN
            RAISE EXCEPTION 'INVALID_EMPLOYEE_REF: Referenced employee must exist and be ACTIVE.' USING ERRCODE = '22023';
        END IF;
        IF NOT v_emp.is_internal AND v_emp.client_id IS DISTINCT FROM NEW.client_id THEN
            RAISE EXCEPTION 'CROSS_CLIENT_ASSIGNMENT_DENIED: External client employees cannot be linked across organizations.' USING ERRCODE = '42501';
        END IF;
    END IF;

    IF v_user_id IS NOT NULL THEN
        SELECT id, role, client_id, is_avencis_staff, is_active INTO v_prof
        FROM public.user_profiles WHERE id = v_user_id;
        IF NOT FOUND OR NOT v_prof.is_active THEN
            RAISE EXCEPTION 'INVALID_USER_REF: Referenced user account is inactive or missing.' USING ERRCODE = '22023';
        END IF;
        IF v_prof.role <> 'super_admin' AND NOT COALESCE(v_prof.is_avencis_staff, FALSE) AND v_prof.client_id IS DISTINCT FROM NEW.client_id THEN
            RAISE EXCEPTION 'CROSS_CLIENT_ASSIGNMENT_DENIED: External client users cannot be linked across organizations.' USING ERRCODE = '42501';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_guard_task_collaborators_refs
BEFORE INSERT OR UPDATE ON public.task_collaborators
FOR EACH ROW EXECUTE FUNCTION public.guard_cross_client_task_employee_refs();

CREATE OR REPLACE TRIGGER trg_guard_task_project_members_refs
BEFORE INSERT OR UPDATE ON public.task_project_members
FOR EACH ROW EXECUTE FUNCTION public.guard_cross_client_task_employee_refs();

CREATE OR REPLACE TRIGGER trg_guard_task_projects_refs
BEFORE INSERT OR UPDATE ON public.task_projects
FOR EACH ROW EXECUTE FUNCTION public.guard_cross_client_task_employee_refs();

CREATE OR REPLACE FUNCTION public.prepare_and_guard_task()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'auth', 'pg_temp' AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_client_code VARCHAR(20);
    v_seq BIGINT;
    v_parent_depth INT; v_parent_root UUID; v_max_depth INT := 5;
    v_cursor UUID; v_hops INT := 0;
    v_is_sys_rec BOOLEAN := COALESCE(current_setting('avencis.system_recurrence_op', true), 'false') = 'true';
    v_emp RECORD;
    v_assignee_prof RECORD;
BEGIN
    IF v_uid IS NOT NULL AND NOT v_is_sys_rec AND NOT public.is_platform_super_admin() THEN
        IF NOT public.is_client_module_enabled(NEW.client_id, 'task_management') THEN
            RAISE EXCEPTION 'MODULE_DISABLED: Client-facing Task Management module is disabled for this organization.' USING ERRCODE = '42501';
        END IF;
        IF NEW.context_type = 'avencis' OR NEW.visibility = 'avencis_internal' THEN
            RAISE EXCEPTION 'FORBIDDEN: Client users cannot create internal Avencis tasks.' USING ERRCODE = '42501';
        END IF;
    END IF;

    IF NEW.context_type = 'personal' THEN
        NEW.visibility := 'private_personal';
        NEW.assignment_scope := 'personal';
    END IF;

    IF NEW.primary_assignee_id IS NOT NULL AND NEW.assignee_user_id IS NULL THEN
        SELECT id INTO NEW.assignee_user_id FROM public.user_profiles WHERE employee_id = NEW.primary_assignee_id AND is_active = TRUE LIMIT 1;
    ELSIF NEW.assignee_user_id IS NOT NULL AND NEW.primary_assignee_id IS NULL THEN
        SELECT employee_id INTO NEW.primary_assignee_id FROM public.user_profiles WHERE id = NEW.assignee_user_id AND is_active = TRUE LIMIT 1;
    END IF;

    IF NEW.creator_employee_id IS NOT NULL THEN
        SELECT e.id, e.client_id, e.status, c.is_internal INTO v_emp
        FROM public.employees e JOIN public.clients c ON c.id = e.client_id WHERE e.id = NEW.creator_employee_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'INVALID_CREATOR_EMP: Referenced creator employee does not exist.' USING ERRCODE = '23503';
        END IF;
        IF NOT v_emp.is_internal AND v_emp.client_id IS DISTINCT FROM NEW.client_id THEN
            RAISE EXCEPTION 'CROSS_CLIENT_CREATOR_DENIED: External client employee cannot author tasks for another client.' USING ERRCODE = '42501';
        END IF;
    END IF;
    IF NEW.primary_assignee_id IS NOT NULL THEN
        SELECT e.id, e.client_id, e.status, c.is_internal INTO v_emp
        FROM public.employees e JOIN public.clients c ON c.id = e.client_id
        WHERE e.id = NEW.primary_assignee_id;
        IF NOT FOUND OR v_emp.status <> 'ACTIVE' THEN
            RAISE EXCEPTION 'INVALID_ASSIGNEE: Target employee must exist and be ACTIVE.' USING ERRCODE = '22023';
        END IF;
        IF NOT v_emp.is_internal THEN
            IF NEW.context_type <> 'client' OR v_emp.client_id IS DISTINCT FROM NEW.client_id THEN
                RAISE EXCEPTION 'CROSS_CLIENT_ASSIGNMENT_DENIED: Client employees can only be assigned tasks within their own organization.' USING ERRCODE = '42501';
            END IF;
            IF NOT public.is_client_module_enabled(NEW.client_id, 'task_management') THEN
                RAISE EXCEPTION 'MODULE_DISABLED: Cannot assign tasks to client employees when Task Management is disabled for the client.' USING ERRCODE = '42501';
            END IF;
        END IF;
    ELSIF NEW.assignee_user_id IS NOT NULL THEN
        SELECT id, role, client_id, is_avencis_staff, is_active INTO v_assignee_prof
        FROM public.user_profiles WHERE id = NEW.assignee_user_id;
        IF NOT FOUND OR NOT v_assignee_prof.is_active THEN
            RAISE EXCEPTION 'INVALID_ASSIGNEE: Target user account is inactive or missing.' USING ERRCODE = '22023';
        END IF;
        IF v_assignee_prof.role <> 'super_admin' AND NOT COALESCE(v_assignee_prof.is_avencis_staff, FALSE) THEN
            IF NEW.context_type <> 'client' OR v_assignee_prof.client_id IS DISTINCT FROM NEW.client_id THEN
                RAISE EXCEPTION 'CROSS_CLIENT_ASSIGNMENT_DENIED: Client users cannot be assigned tasks from another organization.' USING ERRCODE = '42501';
            END IF;
            IF NOT public.is_client_module_enabled(NEW.client_id, 'task_management') THEN
                RAISE EXCEPTION 'MODULE_DISABLED: Cannot assign tasks to client users when Task Management is disabled.' USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.task_ref IS NULL OR btrim(NEW.task_ref) = '' THEN
            SELECT code INTO v_client_code FROM public.clients WHERE id = NEW.client_id;
            INSERT INTO public.task_client_sequences (client_id, last_number) VALUES (NEW.client_id, 1000) ON CONFLICT (client_id) DO NOTHING;
            UPDATE public.task_client_sequences SET last_number = last_number + 1 WHERE client_id = NEW.client_id RETURNING last_number INTO v_seq;
            NEW.task_ref := COALESCE(upper(regexp_replace(v_client_code, '[^A-Za-z0-9]', '', 'g')), 'TSK') || '-' || v_seq::text;
        END IF;
        IF NOT v_is_sys_rec AND v_uid IS NOT NULL AND NOT public.is_platform_super_admin() THEN
            NEW.creator_user_id := v_uid;
            NEW.creator_employee_id := public.get_user_employee_id();
        END IF;
        IF NEW.parent_task_id IS NOT NULL THEN
            SELECT COALESCE(max_subtask_depth, 5) INTO v_max_depth FROM public.task_module_settings WHERE client_id = NEW.client_id;
            SELECT nesting_depth, COALESCE(root_task_id, id) INTO v_parent_depth, v_parent_root FROM public.tasks WHERE id = NEW.parent_task_id AND client_id = NEW.client_id;
            IF NOT FOUND THEN RAISE EXCEPTION 'Parent task does not exist in this client tenant.' USING ERRCODE = '23503'; END IF;
            NEW.nesting_depth := v_parent_depth + 1;
            IF NEW.nesting_depth > v_max_depth THEN RAISE EXCEPTION 'Maximum subtask nesting depth (%) exceeded.', v_max_depth USING ERRCODE = '22023'; END IF;
            NEW.root_task_id := v_parent_root;
        ELSE
            NEW.nesting_depth := 0;
            NEW.root_task_id := NEW.id;
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF NEW.client_id IS DISTINCT FROM OLD.client_id THEN RAISE EXCEPTION 'SECURITY VIOLATION: Task client_id is immutable.' USING ERRCODE = '42501'; END IF;
        IF NEW.creator_user_id IS DISTINCT FROM OLD.creator_user_id THEN RAISE EXCEPTION 'SECURITY VIOLATION: Task creator_user_id is immutable.' USING ERRCODE = '42501'; END IF;
        IF NEW.parent_task_id IS DISTINCT FROM OLD.parent_task_id AND NEW.parent_task_id IS NOT NULL THEN
            v_cursor := NEW.parent_task_id;
            WHILE v_cursor IS NOT NULL AND v_hops < 20 LOOP
                IF v_cursor = NEW.id THEN RAISE EXCEPTION 'Circular parent-child task relationship detected.' USING ERRCODE = '22023'; END IF;
                SELECT parent_task_id INTO v_cursor FROM public.tasks WHERE id = v_cursor;
                v_hops := v_hops + 1;
            END LOOP;
        END IF;
        IF NEW.status_key = 'completed' AND OLD.status_key <> 'completed' THEN
            NEW.completed_at := COALESCE(NEW.completed_at, NOW()); NEW.completion_percent := 100;
            IF v_uid IS NOT NULL THEN NEW.completed_by_user_id := COALESCE(NEW.completed_by_user_id, v_uid); END IF;
        ELSIF NEW.status_key <> 'completed' AND OLD.status_key = 'completed' THEN
            NEW.completed_at := NULL; NEW.completed_by_user_id := NULL;
        END IF;
        NEW.version := OLD.version + 1; NEW.updated_at := NOW();
        RETURN NEW;
    END IF;
    RETURN NEW;
END;
$$;

ALTER POLICY "projects_select" ON public.task_projects
USING (
    public.is_platform_super_admin()
    OR (
        client_id = public.get_user_client_id()
        AND public.is_client_module_enabled(client_id, 'task_management')
        AND (
            public.get_user_role() = ANY (ARRAY['client_admin', 'hr_admin'])
            OR visibility::text = 'company_public'
            OR created_by = auth.uid()
            OR (visibility::text = 'restricted' AND EXISTS (
                SELECT 1 FROM public.task_project_members pm
                WHERE pm.project_id = task_projects.id AND pm.user_id = auth.uid()
            ))
        )
    )
);

ALTER POLICY "projects_write" ON public.task_projects
USING (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.is_client_module_enabled(client_id, 'task_management') AND (public.is_tenant_manager_or_admin() OR (visibility::text = 'personal' AND created_by = auth.uid()))))
WITH CHECK (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.is_client_module_enabled(client_id, 'task_management') AND (public.is_tenant_manager_or_admin() OR (visibility::text = 'personal' AND created_by = auth.uid()))));

ALTER POLICY "task_collab_access" ON public.task_collaborators
USING (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.is_client_module_enabled(client_id, 'task_management')))
WITH CHECK (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.is_client_module_enabled(client_id, 'task_management')));

ALTER POLICY "project_members_write" ON public.task_project_members
USING (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.is_client_module_enabled(client_id, 'task_management') AND public.is_tenant_manager_or_admin()))
WITH CHECK (public.is_platform_super_admin() OR (client_id = public.get_user_client_id() AND public.is_client_module_enabled(client_id, 'task_management') AND public.is_tenant_manager_or_admin()));
