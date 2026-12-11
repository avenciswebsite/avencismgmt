-- ==============================================================================
-- MIGRATION 28: Tasks, Subtasks, Checklists, Recurrence, Dependencies, Approvals,
--               Comments, Attachments, Reminders, Notifications, Escalations,
--               Saved Filters, Templates, Preferences & Activity Logs
-- File: supabase/migrations/20261211000028_tasks_subtasks_recurrence_dependencies_collaboration.sql
-- Target: PostgreSQL 17.11 (Supabase)
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Task Recurrence Rules (Fixed & Completion-Relative)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.task_recurrence_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    frequency VARCHAR(30) NOT NULL CHECK (frequency IN (
        'daily', 'weekly', 'monthly', 'quarterly', 'yearly',
        'every_n_days', 'every_n_weeks', 'working_days', 'custom'
    )),
    interval_value INT NOT NULL DEFAULT 1 CHECK (interval_value BETWEEN 1 AND 365),
    weekdays INT[], -- 0=Sunday..6=Saturday
    month_day INT CHECK (month_day IS NULL OR month_day BETWEEN 1 AND 31),
    month_weekday_ordinal INT CHECK (month_weekday_ordinal IS NULL OR month_weekday_ordinal IN (1, 2, 3, 4, -1)), -- -1 = last
    month_weekday INT CHECK (month_weekday IS NULL OR month_weekday BETWEEN 0 AND 6),
    use_working_days_only BOOLEAN NOT NULL DEFAULT FALSE,
    schedule_mode VARCHAR(20) NOT NULL DEFAULT 'fixed' CHECK (schedule_mode IN ('fixed', 'from_completion')),
    end_type VARCHAR(25) NOT NULL DEFAULT 'never' CHECK (end_type IN ('never', 'on_date', 'after_occurrences')),
    end_date DATE,
    max_occurrences INT CHECK (max_occurrences IS NULL OR max_occurrences > 0),
    occurrences_generated INT NOT NULL DEFAULT 0,
    timezone VARCHAR(80) NOT NULL DEFAULT 'Asia/Kolkata',
    rule_summary VARCHAR(200),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_task_recurrence_rules_client_id UNIQUE (client_id, id)
);

-- Per-client sequence counter for human-readable task references (e.g. AVC-1001)
CREATE TABLE IF NOT EXISTS public.task_client_sequences (
    client_id UUID PRIMARY KEY REFERENCES public.clients(id) ON DELETE CASCADE,
    last_number BIGINT NOT NULL DEFAULT 1000
);

-- ------------------------------------------------------------------------------
-- 2. Core Tasks Table (Multi-Tenant, Hierarchical, Approval & Concurrency-Safe)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
    task_ref VARCHAR(40) NOT NULL,
    title VARCHAR(300) NOT NULL,
    description TEXT,
    task_type VARCHAR(30) NOT NULL DEFAULT 'operational' CHECK (
        task_type IN ('operational', 'project', 'personal', 'company_initiative', 'kpi_action', 'approval_item')
    ),
    assignment_scope VARCHAR(20) NOT NULL DEFAULT 'individual' CHECK (
        assignment_scope IN ('individual', 'department', 'company', 'personal')
    ),
    primary_assignee_id UUID, -- employee_id (nullable for company/department/inbox tasks)
    creator_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    creator_employee_id UUID,
    department_id UUID,
    project_id UUID,
    section_id UUID,
    parent_task_id UUID,
    root_task_id UUID,
    nesting_depth INT NOT NULL DEFAULT 0 CHECK (nesting_depth BETWEEN 0 AND 10),
    objective_id UUID,
    kpi_id UUID,
    workflow_status_id UUID,
    status_key VARCHAR(40) NOT NULL DEFAULT 'todo' CHECK (
        status_key IN ('inbox', 'todo', 'in_progress', 'waiting', 'blocked', 'in_review', 'completed', 'cancelled')
    ),
    priority VARCHAR(10) NOT NULL DEFAULT 'p3' CHECK (priority IN ('p1', 'p2', 'p3', 'p4')),
    start_date DATE,
    scheduled_date DATE, -- Planned work date (calendar / Today / Upcoming)
    scheduled_time TIME,
    hard_deadline TIMESTAMPTZ, -- Unmoving final cutoff independent of scheduled_date
    timezone VARCHAR(80) NOT NULL DEFAULT 'Asia/Kolkata',
    estimated_minutes INT CHECK (estimated_minutes IS NULL OR estimated_minutes BETWEEN 0 AND 10080),
    actual_minutes INT CHECK (actual_minutes IS NULL OR actual_minutes BETWEEN 0 AND 100800),
    completion_percent NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (completion_percent BETWEEN 0 AND 100),
    recurrence_rule_id UUID,
    recurrence_series_id UUID,
    requires_approval BOOLEAN NOT NULL DEFAULT FALSE,
    reviewer_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    approval_status VARCHAR(25) NOT NULL DEFAULT 'not_required' CHECK (
        approval_status IN ('not_required', 'pending', 'approved', 'rejected', 'changes_requested')
    ),
    visibility VARCHAR(25) NOT NULL DEFAULT 'company' CHECK (
        visibility IN ('company', 'department', 'project', 'private_personal')
    ),
    sort_position NUMERIC(12,4) NOT NULL DEFAULT 1000,
    is_archived BOOLEAN NOT NULL DEFAULT FALSE,
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    completed_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    version INT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT unq_tasks_client_ref UNIQUE (client_id, task_ref),
    CONSTRAINT unq_tasks_client_id UNIQUE (client_id, id),
    CONSTRAINT chk_task_not_self_parent CHECK (parent_task_id IS NULL OR parent_task_id <> id),
    CONSTRAINT fk_task_assignee FOREIGN KEY (client_id, primary_assignee_id) REFERENCES public.employees(client_id, id) ON DELETE SET NULL,
    CONSTRAINT fk_task_creator_emp FOREIGN KEY (client_id, creator_employee_id) REFERENCES public.employees(client_id, id) ON DELETE SET NULL,
    CONSTRAINT fk_task_dept FOREIGN KEY (client_id, department_id) REFERENCES public.departments(client_id, id) ON DELETE SET NULL,
    CONSTRAINT fk_task_project FOREIGN KEY (client_id, project_id) REFERENCES public.task_projects(client_id, id) ON DELETE SET NULL,
    CONSTRAINT fk_task_section FOREIGN KEY (client_id, section_id) REFERENCES public.task_sections(client_id, id) ON DELETE SET NULL,
    CONSTRAINT fk_task_parent FOREIGN KEY (client_id, parent_task_id) REFERENCES public.tasks(client_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_task_objective FOREIGN KEY (client_id, objective_id) REFERENCES public.company_objectives(client_id, id) ON DELETE SET NULL,
    CONSTRAINT fk_task_kpi FOREIGN KEY (client_id, kpi_id) REFERENCES public.company_kpis(client_id, id) ON DELETE SET NULL,
    CONSTRAINT fk_task_wf_status FOREIGN KEY (client_id, workflow_status_id) REFERENCES public.task_workflow_statuses(client_id, id) ON DELETE SET NULL,
    CONSTRAINT fk_task_rec_rule FOREIGN KEY (client_id, recurrence_rule_id) REFERENCES public.task_recurrence_rules(client_id, id) ON DELETE SET NULL
);

-- ------------------------------------------------------------------------------
-- 3. Task Collaborators, Checklists, Labels, Dependencies, Occurrences
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.task_collaborators (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    task_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    employee_id UUID,
    collaboration_role VARCHAR(25) NOT NULL DEFAULT 'collaborator' CHECK (
        collaboration_role IN ('collaborator', 'follower', 'contributor')
    ),
    added_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_task_collaborator UNIQUE (task_id, user_id),
    CONSTRAINT fk_tc_task FOREIGN KEY (client_id, task_id) REFERENCES public.tasks(client_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_tc_emp FOREIGN KEY (client_id, employee_id) REFERENCES public.employees(client_id, id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.task_checklist_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    task_id UUID NOT NULL,
    title VARCHAR(250) NOT NULL,
    is_completed BOOLEAN NOT NULL DEFAULT FALSE,
    completed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    completed_at TIMESTAMPTZ,
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_cli_task FOREIGN KEY (client_id, task_id) REFERENCES public.tasks(client_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.task_label_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    task_id UUID NOT NULL,
    label_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_task_label UNIQUE (task_id, label_id),
    CONSTRAINT fk_tla_task FOREIGN KEY (client_id, task_id) REFERENCES public.tasks(client_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_tla_label FOREIGN KEY (client_id, label_id) REFERENCES public.task_labels(client_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.task_dependencies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    source_task_id UUID NOT NULL,
    target_task_id UUID NOT NULL,
    dependency_type VARCHAR(25) NOT NULL CHECK (
        dependency_type IN ('blocks', 'blocked_by', 'related_to', 'duplicate_of')
    ),
    override_allowed BOOLEAN NOT NULL DEFAULT FALSE,
    override_reason TEXT,
    overridden_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    overridden_at TIMESTAMPTZ,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_dep_not_self CHECK (source_task_id <> target_task_id),
    CONSTRAINT unq_task_dependency UNIQUE (source_task_id, target_task_id, dependency_type),
    CONSTRAINT fk_dep_src FOREIGN KEY (client_id, source_task_id) REFERENCES public.tasks(client_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_dep_tgt FOREIGN KEY (client_id, target_task_id) REFERENCES public.tasks(client_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.task_occurrences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    recurrence_rule_id UUID NOT NULL,
    series_id UUID NOT NULL,
    task_id UUID,
    occurrence_index INT NOT NULL,
    occurrence_date DATE NOT NULL,
    status VARCHAR(25) NOT NULL DEFAULT 'scheduled' CHECK (
        status IN ('scheduled', 'completed', 'skipped', 'rescheduled', 'cancelled')
    ),
    rescheduled_to DATE,
    completed_at TIMESTAMPTZ,
    completed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_rec_rule_date UNIQUE (recurrence_rule_id, occurrence_date),
    CONSTRAINT fk_occ_rule FOREIGN KEY (client_id, recurrence_rule_id) REFERENCES public.task_recurrence_rules(client_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_occ_task FOREIGN KEY (client_id, task_id) REFERENCES public.tasks(client_id, id) ON DELETE SET NULL
);

-- ------------------------------------------------------------------------------
-- 4. Comments, Attachments, Approvals, Extensions, Reminders, Notifications
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.task_comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    task_id UUID,
    project_id UUID,
    parent_comment_id UUID REFERENCES public.task_comments(id) ON DELETE SET NULL,
    author_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    body TEXT NOT NULL,
    mentions JSONB NOT NULL DEFAULT '[]'::jsonb,
    voice_note_path TEXT,
    is_edited BOOLEAN NOT NULL DEFAULT FALSE,
    edited_at TIMESTAMPTZ,
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_comment_target CHECK (task_id IS NOT NULL OR project_id IS NOT NULL),
    CONSTRAINT fk_cmt_task FOREIGN KEY (client_id, task_id) REFERENCES public.tasks(client_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_cmt_proj FOREIGN KEY (client_id, project_id) REFERENCES public.task_projects(client_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.task_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    task_id UUID,
    project_id UUID,
    comment_id UUID REFERENCES public.task_comments(id) ON DELETE SET NULL,
    bucket_name VARCHAR(80) NOT NULL DEFAULT 'task-attachments',
    storage_path TEXT NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(120) NOT NULL,
    file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 52428800),
    is_completion_evidence BOOLEAN NOT NULL DEFAULT FALSE,
    uploaded_by_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_attach_target CHECK (task_id IS NOT NULL OR project_id IS NOT NULL),
    CONSTRAINT fk_att_task FOREIGN KEY (client_id, task_id) REFERENCES public.tasks(client_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_att_proj FOREIGN KEY (client_id, project_id) REFERENCES public.task_projects(client_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.task_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
    task_id UUID NOT NULL,
    submitted_by_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    submission_notes TEXT,
    evidence_attachment_id UUID REFERENCES public.task_attachments(id) ON DELETE SET NULL,
    reviewer_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    decision VARCHAR(25) NOT NULL DEFAULT 'pending' CHECK (
        decision IN ('pending', 'approved', 'rejected', 'changes_requested')
    ),
    decision_notes TEXT,
    decided_at TIMESTAMPTZ,
    CONSTRAINT fk_app_task FOREIGN KEY (client_id, task_id) REFERENCES public.tasks(client_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.task_extension_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    task_id UUID NOT NULL,
    requested_by_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    current_deadline TIMESTAMPTZ,
    requested_deadline TIMESTAMPTZ NOT NULL,
    reason TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    reviewed_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    review_notes TEXT,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_ext_task FOREIGN KEY (client_id, task_id) REFERENCES public.tasks(client_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.task_reminders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    task_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    reminder_type VARCHAR(25) NOT NULL DEFAULT 'scheduled' CHECK (
        reminder_type IN ('scheduled', 'relative', 'recurring', 'urgent', 'location')
    ),
    remind_at TIMESTAMPTZ,
    relative_minutes_before INT,
    is_urgent BOOLEAN NOT NULL DEFAULT FALSE,
    channel VARCHAR(20) NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app', 'email', 'push')),
    delivery_status VARCHAR(25) NOT NULL DEFAULT 'pending' CHECK (
        delivery_status IN ('pending', 'sent', 'acknowledged', 'cancelled', 'failed', 'deferred')
    ),
    retry_count INT NOT NULL DEFAULT 0,
    last_error TEXT,
    idempotency_key VARCHAR(120) UNIQUE,
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_rem_task FOREIGN KEY (client_id, task_id) REFERENCES public.tasks(client_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.task_notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    recipient_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    event_type VARCHAR(40) NOT NULL,
    title VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    entity_type VARCHAR(30) NOT NULL,
    entity_id UUID NOT NULL,
    deep_link VARCHAR(255) NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    read_at TIMESTAMPTZ,
    idempotency_key VARCHAR(120) UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.task_notification_preferences (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    in_app_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    email_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    push_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    quiet_hours_start TIME,
    quiet_hours_end TIME,
    events_config JSONB NOT NULL DEFAULT '{
        "assigned": true,
        "reassigned": true,
        "deadline_upcoming": true,
        "overdue": true,
        "comment": true,
        "mention": true,
        "status_change": true,
        "approval_request": true,
        "approval_decision": true,
        "dependency_resolved": true,
        "kpi_review_due": true,
        "kpi_target_missed": true,
        "objective_update": true
    }'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- 5. Escalations, Saved Filters, Templates, Preferences, Activity, Integrations
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.task_escalation_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    trigger_condition VARCHAR(40) NOT NULL CHECK (trigger_condition IN (
        'before_deadline_hours', 'overdue_days', 'urgent_blocked_hours', 'kpi_review_overdue_days'
    )),
    threshold_value INT NOT NULL CHECK (threshold_value >= 0),
    notify_role VARCHAR(40) NOT NULL CHECK (notify_role IN (
        'assignee', 'department_head', 'client_manager', 'client_admin', 'super_admin'
    )),
    throttle_hours INT NOT NULL DEFAULT 24 CHECK (throttle_hours >= 1),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.task_escalation_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    rule_id UUID NOT NULL REFERENCES public.task_escalation_rules(id) ON DELETE CASCADE,
    entity_type VARCHAR(30) NOT NULL,
    entity_id UUID NOT NULL,
    notified_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    message TEXT NOT NULL,
    triggered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.task_saved_filters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID REFERENCES public.clients(id) ON DELETE CASCADE, -- NULL only for super_admin global filters
    owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL,
    description TEXT,
    query_expression TEXT,
    filter_ast JSONB NOT NULL,
    preferred_layout VARCHAR(20) NOT NULL DEFAULT 'list' CHECK (preferred_layout IN ('list', 'board', 'calendar', 'table')),
    scope VARCHAR(20) NOT NULL DEFAULT 'personal' CHECK (scope IN ('personal', 'company_shared', 'platform_shared')),
    is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.task_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID REFERENCES public.clients(id) ON DELETE CASCADE, -- NULL = platform template by super_admin
    template_type VARCHAR(25) NOT NULL CHECK (template_type IN ('task', 'recurring_task', 'project', 'checklist', 'objective', 'kpi')),
    name VARCHAR(150) NOT NULL,
    description TEXT,
    scope VARCHAR(20) NOT NULL DEFAULT 'company' CHECK (scope IN ('platform', 'company', 'personal')),
    payload JSONB NOT NULL,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.task_user_preferences (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    daily_goal INT NOT NULL DEFAULT 5 CHECK (daily_goal BETWEEN 1 AND 100),
    weekly_goal INT NOT NULL DEFAULT 25 CHECK (weekly_goal BETWEEN 1 AND 500),
    current_streak INT NOT NULL DEFAULT 0,
    longest_streak INT NOT NULL DEFAULT 0,
    vacation_mode BOOLEAN NOT NULL DEFAULT FALSE,
    default_layout VARCHAR(20) NOT NULL DEFAULT 'list',
    favorite_items JSONB NOT NULL DEFAULT '[]'::jsonb,
    recent_searches JSONB NOT NULL DEFAULT '[]'::jsonb,
    table_column_configs JSONB NOT NULL DEFAULT '{}'::jsonb,
    keyboard_shortcuts_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.task_activity_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
    entity_type VARCHAR(30) NOT NULL,
    entity_id UUID NOT NULL,
    action VARCHAR(60) NOT NULL,
    actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    actor_name VARCHAR(150) NOT NULL,
    previous_values JSONB,
    new_values JSONB,
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.task_external_integrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    provider VARCHAR(40) NOT NULL CHECK (provider IN ('google_calendar', 'outlook_calendar', 'email_to_task', 'webhook', 'ai_assist')),
    display_name VARCHAR(120) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'configured_pending_credentials' CHECK (
        status IN ('active', 'disabled', 'configured_pending_credentials', 'error')
    ),
    config_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    configured_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_client_integration UNIQUE (client_id, provider)
);

-- ------------------------------------------------------------------------------
-- 6. Integrity Triggers (Task Ref Generation, Tenant Immutability, Cycle Guards)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prepare_and_guard_task()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_client_code VARCHAR(20);
    v_seq BIGINT;
    v_parent_depth INT;
    v_parent_root UUID;
    v_max_depth INT := 5;
    v_cursor UUID;
    v_hops INT := 0;
BEGIN
    IF TG_OP = 'INSERT' THEN
        -- Generate per-client sequential task_ref if omitted
        IF NEW.task_ref IS NULL OR btrim(NEW.task_ref) = '' THEN
            SELECT code INTO v_client_code FROM public.clients WHERE id = NEW.client_id;
            INSERT INTO public.task_client_sequences (client_id, last_number)
            VALUES (NEW.client_id, 1000)
            ON CONFLICT (client_id) DO NOTHING;

            UPDATE public.task_client_sequences
            SET last_number = last_number + 1
            WHERE client_id = NEW.client_id
            RETURNING last_number INTO v_seq;

            NEW.task_ref := COALESCE(upper(regexp_replace(v_client_code, '[^A-Za-z0-9]', '', 'g')), 'TSK') || '-' || v_seq::text;
        END IF;

        -- Enforce creator_user_id matches authenticated caller when inside Supabase Auth
        IF auth.uid() IS NOT NULL AND public.get_user_role() <> 'super_admin' THEN
            NEW.creator_user_id := auth.uid();
        END IF;

        -- Subtask depth & root resolution
        IF NEW.parent_task_id IS NOT NULL THEN
            SELECT COALESCE(max_subtask_depth, 5) INTO v_max_depth
            FROM public.task_module_settings WHERE client_id = NEW.client_id;

            SELECT nesting_depth, COALESCE(root_task_id, id)
            INTO v_parent_depth, v_parent_root
            FROM public.tasks
            WHERE id = NEW.parent_task_id AND client_id = NEW.client_id;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Parent task does not exist in this client tenant.' USING ERRCODE = '23503';
            END IF;

            NEW.nesting_depth := v_parent_depth + 1;
            IF NEW.nesting_depth > v_max_depth THEN
                RAISE EXCEPTION 'Maximum subtask nesting depth (%) exceeded.', v_max_depth USING ERRCODE = '22023';
            END IF;
            NEW.root_task_id := v_parent_root;
        ELSE
            NEW.nesting_depth := 0;
            NEW.root_task_id := NEW.id;
        END IF;

        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        -- Prevent cross-tenant transfer or creator tampering
        IF NEW.client_id IS DISTINCT FROM OLD.client_id THEN
            RAISE EXCEPTION 'SECURITY VIOLATION: Task tenant ownership (client_id) is immutable.' USING ERRCODE = '42501';
        END IF;
        IF NEW.creator_user_id IS DISTINCT FROM OLD.creator_user_id THEN
            RAISE EXCEPTION 'SECURITY VIOLATION: Task creator_user_id is immutable.' USING ERRCODE = '42501';
        END IF;

        -- Prevent circular parent_task_id loops
        IF NEW.parent_task_id IS DISTINCT FROM OLD.parent_task_id AND NEW.parent_task_id IS NOT NULL THEN
            v_cursor := NEW.parent_task_id;
            WHILE v_cursor IS NOT NULL AND v_hops < 20 LOOP
                IF v_cursor = NEW.id THEN
                    RAISE EXCEPTION 'Circular parent-child task relationship detected.' USING ERRCODE = '22023';
                END IF;
                SELECT parent_task_id INTO v_cursor FROM public.tasks WHERE id = v_cursor;
                v_hops := v_hops + 1;
            END LOOP;
        END IF;

        -- Maintain completed_at and version increment
        IF NEW.status_key = 'completed' AND OLD.status_key <> 'completed' THEN
            NEW.completed_at := COALESCE(NEW.completed_at, NOW());
            NEW.completion_percent := 100;
            IF auth.uid() IS NOT NULL THEN
                NEW.completed_by_user_id := auth.uid();
            END IF;
        ELSIF NEW.status_key <> 'completed' AND OLD.status_key = 'completed' THEN
            NEW.completed_at := NULL;
            NEW.completed_by_user_id := NULL;
        END IF;

        NEW.version := OLD.version + 1;
        NEW.updated_at := NOW();
        RETURN NEW;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prepare_and_guard_task ON public.tasks;
CREATE TRIGGER trg_prepare_and_guard_task
BEFORE INSERT OR UPDATE ON public.tasks
FOR EACH ROW EXECUTE FUNCTION public.prepare_and_guard_task();

-- Cycle prevention trigger for task_dependencies
CREATE OR REPLACE FUNCTION public.guard_task_dependency_cycle()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_has_cycle BOOLEAN := FALSE;
BEGIN
    IF NEW.dependency_type IN ('blocks', 'blocked_by') THEN
        WITH RECURSIVE walk AS (
            SELECT NEW.target_task_id AS node_id
            UNION
            SELECT td.target_task_id
            FROM public.task_dependencies td
            JOIN walk w ON td.source_task_id = w.node_id
            WHERE td.dependency_type = NEW.dependency_type
        )
        SELECT EXISTS(SELECT 1 FROM walk WHERE node_id = NEW.source_task_id) INTO v_has_cycle;

        IF v_has_cycle THEN
            RAISE EXCEPTION 'Circular task dependency detected between % and %.', NEW.source_task_id, NEW.target_task_id
                USING ERRCODE = '22023';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_task_dependency_cycle ON public.task_dependencies;
CREATE TRIGGER trg_guard_task_dependency_cycle
BEFORE INSERT OR UPDATE ON public.task_dependencies
FOR EACH ROW EXECUTE FUNCTION public.guard_task_dependency_cycle();

-- ------------------------------------------------------------------------------
-- 7. Performance Indexes
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_tasks_client_status_sched ON public.tasks(client_id, status_key, scheduled_date) WHERE is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS idx_tasks_assignee_status ON public.tasks(primary_assignee_id, status_key) WHERE is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS idx_tasks_project_section ON public.tasks(project_id, section_id, sort_position) WHERE is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS idx_tasks_parent ON public.tasks(parent_task_id) WHERE is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS idx_tasks_deadline ON public.tasks(client_id, hard_deadline) WHERE is_deleted = FALSE AND status_key NOT IN ('completed', 'cancelled');
CREATE INDEX IF NOT EXISTS idx_tasks_objective_kpi ON public.tasks(objective_id, kpi_id) WHERE is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS idx_tasks_creator ON public.tasks(creator_user_id, client_id);
CREATE INDEX IF NOT EXISTS idx_task_comments_task ON public.task_comments(task_id, created_at);
CREATE INDEX IF NOT EXISTS idx_task_attachments_task ON public.task_attachments(task_id);
CREATE INDEX IF NOT EXISTS idx_task_notifications_recipient ON public.task_notifications(recipient_user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_task_reminders_pending ON public.task_reminders(delivery_status, remind_at) WHERE delivery_status = 'pending';
CREATE INDEX IF NOT EXISTS idx_task_activity_entity ON public.task_activity_logs(client_id, entity_type, entity_id, created_at DESC);

-- Explicit Grants (Authenticated & Service Role only)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_recurrence_rules TO authenticated;
GRANT ALL ON public.task_recurrence_rules TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.task_client_sequences TO authenticated;
GRANT ALL ON public.task_client_sequences TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.tasks TO authenticated;
GRANT ALL ON public.tasks TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_collaborators TO authenticated;
GRANT ALL ON public.task_collaborators TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_checklist_items TO authenticated;
GRANT ALL ON public.task_checklist_items TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_label_assignments TO authenticated;
GRANT ALL ON public.task_label_assignments TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_dependencies TO authenticated;
GRANT ALL ON public.task_dependencies TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_occurrences TO authenticated;
GRANT ALL ON public.task_occurrences TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_comments TO authenticated;
GRANT ALL ON public.task_comments TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_attachments TO authenticated;
GRANT ALL ON public.task_attachments TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_approvals TO authenticated;
GRANT ALL ON public.task_approvals TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_extension_requests TO authenticated;
GRANT ALL ON public.task_extension_requests TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_reminders TO authenticated;
GRANT ALL ON public.task_reminders TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_notifications TO authenticated;
GRANT ALL ON public.task_notifications TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_notification_preferences TO authenticated;
GRANT ALL ON public.task_notification_preferences TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_escalation_rules TO authenticated;
GRANT ALL ON public.task_escalation_rules TO service_role;

GRANT SELECT, INSERT ON public.task_escalation_logs TO authenticated;
GRANT ALL ON public.task_escalation_logs TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_saved_filters TO authenticated;
GRANT ALL ON public.task_saved_filters TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_templates TO authenticated;
GRANT ALL ON public.task_templates TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_user_preferences TO authenticated;
GRANT ALL ON public.task_user_preferences TO service_role;

GRANT SELECT, INSERT ON public.task_activity_logs TO authenticated;
GRANT ALL ON public.task_activity_logs TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_external_integrations TO authenticated;
GRANT ALL ON public.task_external_integrations TO service_role;

REVOKE EXECUTE ON FUNCTION public.prepare_and_guard_task() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prepare_and_guard_task() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.guard_task_dependency_cycle() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guard_task_dependency_cycle() TO authenticated, service_role;

COMMIT;
