-- ==============================================================================
-- MIGRATION 34: Cross-Client Task Context, Personal Context & Confidentiality RLS
-- Applied via Supabase MCP parts: cross_client_tasks_part1/2/3/4/5
-- ==============================================================================

DO $$
DECLARE v_cname TEXT;
BEGIN
    SELECT conname INTO v_cname FROM pg_constraint WHERE conrelid = 'public.tasks'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%visibility%';
    IF v_cname IS NOT NULL THEN EXECUTE format('ALTER TABLE public.tasks DROP CONSTRAINT %I', v_cname); END IF;
    SELECT conname INTO v_cname FROM pg_constraint WHERE conrelid = 'public.task_recurrence_rules'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%visibility%';
    IF v_cname IS NOT NULL THEN EXECUTE format('ALTER TABLE public.task_recurrence_rules DROP CONSTRAINT %I', v_cname); END IF;
END $$;

ALTER TABLE public.tasks
    DROP CONSTRAINT IF EXISTS fk_task_assignee,
    ADD COLUMN IF NOT EXISTS context_type VARCHAR(20) NOT NULL DEFAULT 'client' CHECK (context_type IN ('personal', 'avencis', 'client')),
    ADD COLUMN IF NOT EXISTS assignee_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.tasks
    ADD CONSTRAINT fk_task_assignee_emp FOREIGN KEY (primary_assignee_id) REFERENCES public.employees(id) ON DELETE SET NULL,
    ADD CONSTRAINT tasks_visibility_check CHECK (visibility IN ('company', 'department', 'project', 'private_personal', 'avencis_internal', 'client_visible'));

ALTER TABLE public.task_recurrence_rules
    ADD COLUMN IF NOT EXISTS context_type VARCHAR(20) NOT NULL DEFAULT 'client' CHECK (context_type IN ('personal', 'avencis', 'client')),
    ADD COLUMN IF NOT EXISTS assignee_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD CONSTRAINT task_recurrence_rules_visibility_check CHECK (visibility IN ('private_personal', 'individual', 'department', 'project', 'company', 'client_admin_only', 'avencis_internal', 'client_visible'));

UPDATE public.tasks t
SET context_type = CASE
        WHEN t.visibility = 'private_personal' OR t.assignment_scope = 'personal' THEN 'personal'
        WHEN EXISTS (SELECT 1 FROM public.clients c WHERE c.id = t.client_id AND c.is_internal = TRUE) THEN 'avencis'
        ELSE 'client'
    END,
    assignee_user_id = COALESCE(t.assignee_user_id, (SELECT up.id FROM public.user_profiles up WHERE up.employee_id = t.primary_assignee_id AND up.is_active = TRUE LIMIT 1));

UPDATE public.task_recurrence_rules r
SET context_type = CASE
        WHEN r.visibility = 'private_personal' OR r.assignment_scope = 'personal' THEN 'personal'
        WHEN EXISTS (SELECT 1 FROM public.clients c WHERE c.id = r.client_id AND c.is_internal = TRUE) THEN 'avencis'
        ELSE 'client'
    END,
    assignee_user_id = COALESCE(r.assignee_user_id, (SELECT up.id FROM public.user_profiles up WHERE up.employee_id = r.primary_assignee_id AND up.is_active = TRUE LIMIT 1));

CREATE INDEX IF NOT EXISTS idx_tasks_assignee_user ON public.tasks (assignee_user_id, status_key) WHERE is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS idx_tasks_context_type ON public.tasks (context_type, client_id, visibility) WHERE is_deleted = FALSE;

CREATE OR REPLACE FUNCTION public.can_access_task_row(p_client_id uuid, p_visibility text, p_creator_user_id uuid, p_primary_assignee_id uuid, p_project_id uuid, p_department_id uuid, p_task_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
    v_uid UUID := auth.uid();
    v_role TEXT := public.get_user_role();
    v_client_id UUID;
    v_emp_id UUID;
    v_task_context TEXT;
    v_assignee_uid UUID;
    v_assignment_scope TEXT;
BEGIN
    IF v_uid IS NULL OR v_role IS NULL THEN
        RETURN FALSE;
    END IF;

    v_emp_id := public.get_user_employee_id();

    SELECT context_type, assignee_user_id, assignment_scope
    INTO v_task_context, v_assignee_uid, v_assignment_scope
    FROM public.tasks WHERE id = p_task_id;

    -- 1. Personal / private tasks are strictly isolated to owner/creator/assignee even across Super Admins
    IF p_visibility = 'private_personal' OR v_task_context = 'personal' THEN
        RETURN (
            p_creator_user_id = v_uid
            OR v_assignee_uid = v_uid
            OR (v_emp_id IS NOT NULL AND p_primary_assignee_id = v_emp_id)
        );
    END IF;

    -- 2. Verified Avencis Super Admins can access all non-personal Avencis & client-context tasks
    IF public.is_platform_super_admin() THEN
        RETURN TRUE;
    END IF;

    -- 3. Non-Avencis tenant isolation + confidentiality + client module enforcement
    v_client_id := public.get_user_client_id();
    IF v_client_id IS NULL OR p_client_id IS DISTINCT FROM v_client_id THEN
        RETURN FALSE;
    END IF;
    IF v_task_context = 'avencis' OR p_visibility = 'avencis_internal' THEN
        RETURN FALSE;
    END IF;
    IF NOT public.is_client_module_enabled(p_client_id, 'task_management') THEN
        RETURN FALSE;
    END IF;

    IF v_role IN ('client_admin', 'hr_admin') THEN
        RETURN TRUE;
    END IF;

    IF p_creator_user_id = v_uid OR v_assignee_uid = v_uid OR (v_emp_id IS NOT NULL AND p_primary_assignee_id = v_emp_id) THEN
        RETURN TRUE;
    END IF;

    IF EXISTS (SELECT 1 FROM public.task_collaborators tc WHERE tc.task_id = p_task_id AND tc.user_id = v_uid) THEN
        RETURN TRUE;
    END IF;

    IF v_role IN ('client_manager', 'location_manager') THEN
        IF p_visibility IN ('company', 'department', 'client_visible') THEN
            RETURN TRUE;
        END IF;
        IF p_project_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.task_projects tp WHERE tp.id = p_project_id AND (
                tp.visibility = 'company_public'
                OR EXISTS (SELECT 1 FROM public.task_project_members pm WHERE pm.project_id = tp.id AND pm.user_id = v_uid)
            )
        ) THEN
            RETURN TRUE;
        END IF;
        RETURN FALSE;
    END IF;

    IF p_visibility = 'company' OR (p_visibility = 'client_visible' AND v_assignment_scope = 'company') THEN
        RETURN TRUE;
    END IF;
    IF p_visibility IN ('department', 'client_visible') AND p_department_id IS NOT NULL AND v_emp_id IS NOT NULL THEN
        IF EXISTS (SELECT 1 FROM public.employees e WHERE e.id = v_emp_id AND e.department_id = p_department_id) THEN
            RETURN TRUE;
        END IF;
    END IF;
    IF p_project_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.task_projects tp WHERE tp.id = p_project_id AND (
            tp.visibility = 'company_public'
            OR EXISTS (SELECT 1 FROM public.task_project_members pm WHERE pm.project_id = tp.id AND pm.user_id = v_uid)
        )
    ) THEN
        RETURN TRUE;
    END IF;

    RETURN FALSE;
END;
$function$;

CREATE OR REPLACE FUNCTION public.prepare_and_guard_task()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public._materialize_occurrence_internal(p_rule task_recurrence_rules, p_occ_date date, p_occ_key text, p_period_start date, p_period_end date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_existing_id UUID;
    v_next_idx INT;
    v_occ_id UUID;
    v_task_id UUID;
    v_emp_name TEXT;
    v_due_at TIMESTAMPTZ;
    v_series_id UUID;
    v_recipient_uid UUID;
BEGIN
    SELECT id INTO v_existing_id FROM public.task_occurrences
    WHERE recurrence_rule_id = p_rule.id AND occurrence_key = p_occ_key;
    IF v_existing_id IS NOT NULL THEN RETURN v_existing_id; END IF;

    IF p_rule.end_type = 'after_occurrences' AND p_rule.max_occurrences IS NOT NULL THEN
        IF (SELECT count(*) FROM public.task_occurrences WHERE recurrence_rule_id = p_rule.id) >= p_rule.max_occurrences THEN
            RETURN NULL;
        END IF;
    END IF;

    SELECT COALESCE(MAX(occurrence_index), 0) + 1, COALESCE(MAX(series_id::text)::uuid, p_rule.id)
    INTO v_next_idx, v_series_id FROM public.task_occurrences WHERE recurrence_rule_id = p_rule.id;

    IF p_rule.primary_assignee_id IS NOT NULL THEN
        SELECT first_name || ' ' || last_name INTO v_emp_name FROM public.employees WHERE id = p_rule.primary_assignee_id;
    ELSIF p_rule.assignee_user_id IS NOT NULL THEN
        SELECT full_name INTO v_emp_name FROM public.user_profiles WHERE id = p_rule.assignee_user_id;
    END IF;

    IF p_rule.deadline_time IS NOT NULL THEN
        v_due_at := ((p_period_end::text || ' ' || p_rule.deadline_time::text)::timestamp AT TIME ZONE COALESCE(p_rule.timezone, 'Asia/Kolkata'));
    ELSIF p_rule.scheduled_time IS NOT NULL AND p_rule.deadline_offset_hours IS NOT NULL THEN
        v_due_at := ((p_occ_date::text || ' ' || p_rule.scheduled_time::text)::timestamp AT TIME ZONE COALESCE(p_rule.timezone, 'Asia/Kolkata'))
                    + make_interval(hours => p_rule.deadline_offset_hours);
    ELSE
        v_due_at := ((p_period_end::text || ' 23:59:59')::timestamp AT TIME ZONE COALESCE(p_rule.timezone, 'Asia/Kolkata'));
    END IF;

    PERFORM set_config('avencis.system_recurrence_op', 'true', true);

    v_occ_id := gen_random_uuid();
    INSERT INTO public.task_occurrences (
        id, client_id, recurrence_rule_id, series_id, occurrence_index,
        occurrence_date, occurrence_key, period_start, period_end,
        scheduled_time, due_at, status, assignee_id, assignee_name_snapshot, approval_status
    ) VALUES (
        v_occ_id, p_rule.client_id, p_rule.id, v_series_id, v_next_idx,
        p_occ_date, p_occ_key, p_period_start, p_period_end,
        p_rule.scheduled_time, v_due_at, 'pending', p_rule.primary_assignee_id, v_emp_name,
        CASE WHEN p_rule.requires_approval THEN 'pending' ELSE 'not_required' END
    );

    INSERT INTO public.tasks (
        client_id, context_type, task_ref, title, description, task_type, assignment_scope,
        primary_assignee_id, assignee_user_id, creator_user_id, department_id, project_id,
        status_key, priority, start_date, scheduled_date, scheduled_time,
        hard_deadline, timezone, recurrence_rule_id, recurrence_series_id,
        occurrence_id, requires_approval, approval_status, visibility
    ) VALUES (
        p_rule.client_id, COALESCE(p_rule.context_type, 'client'), '', p_rule.title, p_rule.description, 'operational', p_rule.assignment_scope,
        p_rule.primary_assignee_id, p_rule.assignee_user_id,
        COALESCE(p_rule.created_by, (SELECT id FROM public.user_profiles WHERE role = 'super_admin' LIMIT 1)),
        p_rule.department_id, p_rule.project_id,
        'todo', p_rule.priority, p_period_start, p_occ_date, p_rule.scheduled_time,
        v_due_at, COALESCE(p_rule.timezone, 'Asia/Kolkata'), p_rule.id, v_series_id,
        v_occ_id, p_rule.requires_approval, 'not_required', p_rule.visibility
    ) RETURNING id INTO v_task_id;

    UPDATE public.task_occurrences SET task_id = v_task_id WHERE id = v_occ_id;

    IF p_rule.label_ids IS NOT NULL AND array_length(p_rule.label_ids, 1) > 0 THEN
        INSERT INTO public.task_label_assignments (client_id, task_id, label_id)
        SELECT p_rule.client_id, v_task_id, unnest(p_rule.label_ids)
        ON CONFLICT DO NOTHING;
    END IF;

    UPDATE public.task_recurrence_rules SET occurrences_generated = v_next_idx, updated_at = NOW() WHERE id = p_rule.id;

    INSERT INTO public.task_activity_logs (
        client_id, entity_type, entity_id, action, actor_user_id, actor_name, new_values, reason
    ) VALUES (
        p_rule.client_id, 'task', v_task_id, 'occurrence_generated', p_rule.created_by, 'System Scheduler',
        jsonb_build_object('rule_id', p_rule.id, 'occurrence_id', v_occ_id, 'occurrence_key', p_occ_key, 'occurrence_date', p_occ_date),
        'Generated recurring occurrence'
    );

    v_recipient_uid := p_rule.assignee_user_id;
    IF v_recipient_uid IS NULL AND p_rule.primary_assignee_id IS NOT NULL THEN
        SELECT id INTO v_recipient_uid FROM public.user_profiles WHERE employee_id = p_rule.primary_assignee_id AND is_active = TRUE LIMIT 1;
    END IF;
    IF v_recipient_uid IS NOT NULL THEN
        INSERT INTO public.task_notifications (
            client_id, recipient_user_id, event_type, title, message, entity_type, entity_id, deep_link, idempotency_key
        ) VALUES (
            p_rule.client_id, v_recipient_uid, 'recurring_due', 'Recurring Task Due: ' || left(p_rule.title, 120),
            'Scheduled for ' || p_occ_date::text || ' (' || COALESCE(p_rule.rule_summary, p_rule.frequency) || ')',
            'task', v_task_id, '/tasks/recurring', 'rec_occ_due:' || v_occ_id::text || ':' || v_recipient_uid::text
        ) ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

    PERFORM set_config('avencis.system_recurrence_op', 'false', true);
    RETURN v_occ_id;
END;
$function$;

DROP POLICY IF EXISTS "tasks_select" ON public.tasks;
CREATE POLICY "tasks_select" ON public.tasks FOR SELECT TO authenticated
USING (public.can_access_task_row(client_id, visibility::text, creator_user_id, primary_assignee_id, project_id, department_id, id));

DROP POLICY IF EXISTS "task_recurrence_select" ON public.task_recurrence_rules;
CREATE POLICY "task_recurrence_select" ON public.task_recurrence_rules FOR SELECT TO authenticated
USING (
    deleted_at IS NULL AND (
        CASE
            WHEN context_type::text = 'personal' OR visibility::text = 'private_personal' THEN (
                created_by = auth.uid() OR assignee_user_id = auth.uid()
                OR (public.get_user_employee_id() IS NOT NULL AND primary_assignee_id = public.get_user_employee_id())
            )
            WHEN public.is_platform_super_admin() THEN TRUE
            ELSE (
                client_id = public.get_user_client_id()
                AND context_type::text = 'client'
                AND visibility::text <> 'avencis_internal'
                AND public.is_client_module_enabled(client_id, 'task_management')
                AND (
                    public.is_tenant_manager_or_admin()
                    OR created_by = auth.uid()
                    OR assignee_user_id = auth.uid()
                    OR (public.get_user_employee_id() IS NOT NULL AND primary_assignee_id = public.get_user_employee_id())
                    OR (assignment_scope::text = 'department' AND department_id IS NOT NULL AND EXISTS (
                        SELECT 1 FROM public.employees e WHERE e.id = public.get_user_employee_id() AND e.department_id = task_recurrence_rules.department_id
                    ))
                    OR (assignment_scope::text = 'company' AND visibility::text IN ('company', 'department', 'client_visible'))
                )
            )
        END
    )
);
