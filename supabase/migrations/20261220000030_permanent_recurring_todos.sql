-- ==============================================================================
-- Avencis Workforce Management (WFM) — Module 02 Enhancement
-- Migration 30: Permanent Daily, Weekly & Monthly Recurring To-Dos,
--               Schedule vs Occurrence Architecture, Hardened RBAC/RLS,
--               Idempotent Catch-up Reconciliation & Atomic Lifecycle RPCs
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Extend task_recurrence_rules (Permanent Schedule Definitions)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_constraint TEXT;
BEGIN
    SELECT conname INTO v_constraint
    FROM pg_constraint
    WHERE conrelid = 'public.task_recurrence_rules'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%schedule_mode%';
    IF v_constraint IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.task_recurrence_rules DROP CONSTRAINT %I', v_constraint);
    END IF;
END $$;

ALTER TABLE public.task_recurrence_rules
    ADD COLUMN IF NOT EXISTS source_task_id UUID REFERENCES public.tasks(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS title VARCHAR(255) NOT NULL DEFAULT 'Recurring Responsibility',
    ADD COLUMN IF NOT EXISTS description TEXT,
    ADD COLUMN IF NOT EXISTS assignment_scope VARCHAR(25) NOT NULL DEFAULT 'individual'
        CHECK (assignment_scope IN ('personal', 'individual', 'department', 'company', 'collaborative')),
    ADD COLUMN IF NOT EXISTS primary_assignee_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES public.task_projects(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS priority VARCHAR(10) NOT NULL DEFAULT 'p3'
        CHECK (priority IN ('p1', 'p2', 'p3', 'p4')),
    ADD COLUMN IF NOT EXISTS visibility VARCHAR(25) NOT NULL DEFAULT 'company'
        CHECK (visibility IN ('private_personal', 'individual', 'department', 'project', 'company', 'client_admin_only')),
    ADD COLUMN IF NOT EXISTS label_ids UUID[] NOT NULL DEFAULT '{}'::UUID[],
    ADD COLUMN IF NOT EXISTS requires_approval BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS start_date DATE NOT NULL DEFAULT CURRENT_DATE,
    ADD COLUMN IF NOT EXISTS scheduled_time TIME,
    ADD COLUMN IF NOT EXISTS deadline_time TIME,
    ADD COLUMN IF NOT EXISTS deadline_offset_hours INT,
    ADD COLUMN IF NOT EXISTS week_start_day INT NOT NULL DEFAULT 1 CHECK (week_start_day BETWEEN 0 AND 6),
    ADD COLUMN IF NOT EXISTS month_end_policy VARCHAR(30) NOT NULL DEFAULT 'clamp_to_last_day'
        CHECK (month_end_policy IN ('clamp_to_last_day', 'skip_month')),
    ADD COLUMN IF NOT EXISTS monthly_rule VARCHAR(35) NOT NULL DEFAULT 'specific_date'
        CHECK (monthly_rule IN (
            'specific_date', 'first_day', 'last_day',
            'first_working_day', 'last_working_day',
            'nth_weekday', 'flexible_month'
        )),
    ADD COLUMN IF NOT EXISTS missed_policy VARCHAR(30) NOT NULL DEFAULT 'record_as_missed'
        CHECK (missed_policy IN ('record_as_missed', 'carry_forward', 'require_completion')),
    ADD COLUMN IF NOT EXISTS schedule_status VARCHAR(25) NOT NULL DEFAULT 'active'
        CHECK (schedule_status IN ('active', 'paused', 'discontinued', 'archived', 'deleted')),
    ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS paused_until DATE,
    ADD COLUMN IF NOT EXISTS paused_periods_remaining INT,
    ADD COLUMN IF NOT EXISTS discontinued_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS discontinued_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS next_occurrence_date DATE,
    ADD COLUMN IF NOT EXISTS last_reconciled_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_generation_error TEXT,
    ADD COLUMN IF NOT EXISTS reminder_minutes_before INT,
    ADD COLUMN IF NOT EXISTS reminder_time TIME,
    ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1;

ALTER TABLE public.task_recurrence_rules
    ADD CONSTRAINT chk_task_recurrence_schedule_mode
    CHECK (schedule_mode IN ('fixed', 'flexible_period', 'from_completion'));

-- Backfill existing rows safely
UPDATE public.task_recurrence_rules r
SET schedule_status = CASE WHEN r.is_active THEN 'active' ELSE 'discontinued' END,
    title = COALESCE(
        NULLIF(btrim(r.title), 'Recurring Responsibility'),
        (SELECT t.title FROM public.tasks t WHERE t.recurrence_rule_id = r.id ORDER BY t.created_at LIMIT 1),
        'Recurring Responsibility'
    ),
    source_task_id = COALESCE(
        r.source_task_id,
        (SELECT t.id FROM public.tasks t WHERE t.recurrence_rule_id = r.id ORDER BY t.created_at LIMIT 1)
    )
WHERE r.schedule_status IS NULL OR r.source_task_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_rec_rules_client_status
    ON public.task_recurrence_rules (client_id, schedule_status, frequency);
CREATE INDEX IF NOT EXISTS idx_rec_rules_assignee
    ON public.task_recurrence_rules (client_id, primary_assignee_id)
    WHERE deleted_at IS NULL;

-- ------------------------------------------------------------------------------
-- 2. Extend task_occurrences & Link tasks <-> occurrences 1:1
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_constraint TEXT;
BEGIN
    SELECT conname INTO v_constraint
    FROM pg_constraint
    WHERE conrelid = 'public.task_occurrences'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%status%';
    IF v_constraint IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.task_occurrences DROP CONSTRAINT %I', v_constraint);
    END IF;
END $$;

ALTER TABLE public.task_occurrences
    ADD COLUMN IF NOT EXISTS occurrence_key VARCHAR(80),
    ADD COLUMN IF NOT EXISTS period_start DATE,
    ADD COLUMN IF NOT EXISTS period_end DATE,
    ADD COLUMN IF NOT EXISTS scheduled_time TIME,
    ADD COLUMN IF NOT EXISTS due_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS assignee_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS assignee_name_snapshot VARCHAR(150),
    ADD COLUMN IF NOT EXISTS completed_by_name VARCHAR(150),
    ADD COLUMN IF NOT EXISTS is_late BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS reopened_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS reopened_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS skipped_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS skipped_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS skipped_reason TEXT,
    ADD COLUMN IF NOT EXISTS missed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS approval_status VARCHAR(25) NOT NULL DEFAULT 'not_required'
        CHECK (approval_status IN ('not_required', 'pending', 'approved', 'rejected', 'changes_requested')),
    ADD COLUMN IF NOT EXISTS is_edited_single BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.task_occurrences
    ADD CONSTRAINT chk_task_occurrences_status
    CHECK (status IN (
        'scheduled', 'pending', 'in_progress', 'in_review',
        'completed', 'skipped', 'missed', 'overdue', 'rescheduled', 'cancelled'
    ));

UPDATE public.task_occurrences
SET occurrence_key = COALESCE(occurrence_key, occurrence_date::text),
    period_start = COALESCE(period_start, occurrence_date),
    period_end = COALESCE(period_end, occurrence_date)
WHERE occurrence_key IS NULL OR period_start IS NULL OR period_end IS NULL;

ALTER TABLE public.task_occurrences
    ALTER COLUMN occurrence_key SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_task_occurrences_rule_key
    ON public.task_occurrences (recurrence_rule_id, occurrence_key);

CREATE UNIQUE INDEX IF NOT EXISTS uq_task_occurrences_task_id
    ON public.task_occurrences (task_id)
    WHERE task_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_task_occurrences_rule_status_date
    ON public.task_occurrences (recurrence_rule_id, status, occurrence_date DESC);

CREATE INDEX IF NOT EXISTS idx_task_occurrences_client_date
    ON public.task_occurrences (client_id, occurrence_date, status);

ALTER TABLE public.tasks
    ADD COLUMN IF NOT EXISTS occurrence_id UUID REFERENCES public.task_occurrences(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_tasks_recurrence_occurrence
    ON public.tasks (recurrence_rule_id, occurrence_id)
    WHERE recurrence_rule_id IS NOT NULL;

-- Backfill tasks.occurrence_id where linked
UPDATE public.tasks t
SET occurrence_id = o.id
FROM public.task_occurrences o
WHERE o.task_id = t.id AND t.occurrence_id IS NULL;

-- ------------------------------------------------------------------------------
-- 3. Update Task Guard Trigger & Add Immutable History Guard on Occurrences
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prepare_and_guard_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
    v_client_code VARCHAR(20);
    v_seq BIGINT;
    v_parent_depth INT;
    v_parent_root UUID;
    v_max_depth INT := 5;
    v_cursor UUID;
    v_hops INT := 0;
    v_is_sys_rec BOOLEAN := COALESCE(current_setting('avencis.system_recurrence_op', true), 'false') = 'true';
BEGIN
    IF TG_OP = 'INSERT' THEN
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

        IF NOT v_is_sys_rec AND auth.uid() IS NOT NULL AND public.get_user_role() <> 'super_admin' THEN
            NEW.creator_user_id := auth.uid();
        END IF;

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
        IF NEW.client_id IS DISTINCT FROM OLD.client_id THEN
            RAISE EXCEPTION 'SECURITY VIOLATION: Task tenant ownership (client_id) is immutable.' USING ERRCODE = '42501';
        END IF;
        IF NEW.creator_user_id IS DISTINCT FROM OLD.creator_user_id THEN
            RAISE EXCEPTION 'SECURITY VIOLATION: Task creator_user_id is immutable.' USING ERRCODE = '42501';
        END IF;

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

        IF NEW.status_key = 'completed' AND OLD.status_key <> 'completed' THEN
            NEW.completed_at := COALESCE(NEW.completed_at, NOW());
            NEW.completion_percent := 100;
            IF auth.uid() IS NOT NULL THEN
                NEW.completed_by_user_id := COALESCE(NEW.completed_by_user_id, auth.uid());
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

-- Guard historical completion & missed records against unauthorized tampering
CREATE OR REPLACE FUNCTION public.guard_task_occurrence_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
    v_is_sys_rec BOOLEAN := COALESCE(current_setting('avencis.system_recurrence_op', true), 'false') = 'true';
    v_role TEXT := public.get_user_role();
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.client_id IS DISTINCT FROM OLD.client_id OR NEW.recurrence_rule_id IS DISTINCT FROM OLD.recurrence_rule_id THEN
            RAISE EXCEPTION 'SECURITY VIOLATION: Occurrence tenant & schedule ownership are immutable.' USING ERRCODE = '42501';
        END IF;

        IF NOT v_is_sys_rec AND v_role <> 'super_admin' THEN
            IF OLD.status IN ('completed', 'missed') AND (
                NEW.completed_at IS DISTINCT FROM OLD.completed_at
                OR NEW.completed_by IS DISTINCT FROM OLD.completed_by
                OR NEW.occurrence_date IS DISTINCT FROM OLD.occurrence_date
                OR NEW.occurrence_key IS DISTINCT FROM OLD.occurrence_key
                OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id
            ) THEN
                RAISE EXCEPTION 'SECURITY VIOLATION: Historical completion and assignee records cannot be altered directly.' USING ERRCODE = '42501';
            END IF;
        END IF;

        NEW.updated_at := NOW();
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_task_occurrence_history ON public.task_occurrences;
CREATE TRIGGER trg_guard_task_occurrence_history
    BEFORE UPDATE ON public.task_occurrences
    FOR EACH ROW EXECUTE FUNCTION public.guard_task_occurrence_history();

-- Sync occurrence status when approval RPC or task status completes an approval-gated recurring task
CREATE OR REPLACE FUNCTION public.sync_task_status_to_occurrence()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_occ_status TEXT;
    v_comp_name TEXT;
BEGIN
    IF NEW.occurrence_id IS NULL THEN
        RETURN NEW;
    END IF;
    IF COALESCE(current_setting('avencis.system_recurrence_op', true), 'false') = 'true' THEN
        RETURN NEW;
    END IF;

    IF NEW.status_key IS DISTINCT FROM OLD.status_key OR NEW.approval_status IS DISTINCT FROM OLD.approval_status THEN
        v_occ_status := CASE NEW.status_key
            WHEN 'completed' THEN 'completed'
            WHEN 'in_progress' THEN 'in_progress'
            WHEN 'in_review' THEN 'in_review'
            ELSE NULL
        END;

        IF v_occ_status IS NOT NULL THEN
            IF v_occ_status = 'completed' AND NEW.completed_by_user_id IS NOT NULL THEN
                SELECT full_name INTO v_comp_name FROM public.user_profiles WHERE id = NEW.completed_by_user_id;
            END IF;
            PERFORM set_config('avencis.system_recurrence_op', 'true', true);
            UPDATE public.task_occurrences
            SET status = v_occ_status,
                approval_status = COALESCE(NEW.approval_status, approval_status),
                completed_at = CASE WHEN v_occ_status = 'completed' THEN COALESCE(NEW.completed_at, NOW()) ELSE completed_at END,
                completed_by = CASE WHEN v_occ_status = 'completed' THEN COALESCE(NEW.completed_by_user_id, completed_by) ELSE completed_by END,
                completed_by_name = CASE WHEN v_occ_status = 'completed' THEN COALESCE(v_comp_name, completed_by_name) ELSE completed_by_name END,
                updated_at = NOW()
            WHERE id = NEW.occurrence_id AND status NOT IN ('missed', 'skipped');
            PERFORM set_config('avencis.system_recurrence_op', 'false', true);
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_task_status_to_occurrence ON public.tasks;
CREATE TRIGGER trg_sync_task_status_to_occurrence
    AFTER UPDATE OF status_key, approval_status ON public.tasks
    FOR EACH ROW EXECUTE FUNCTION public.sync_task_status_to_occurrence();

-- ------------------------------------------------------------------------------
-- 4. Hardened RBAC & Tenant Isolation RLS for Schedules & Occurrences
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "task_recurrence_select" ON public.task_recurrence_rules;
DROP POLICY IF EXISTS "task_recurrence_write" ON public.task_recurrence_rules;
DROP POLICY IF EXISTS "task_recurrence_insert" ON public.task_recurrence_rules;
DROP POLICY IF EXISTS "task_recurrence_update" ON public.task_recurrence_rules;
DROP POLICY IF EXISTS "task_recurrence_delete" ON public.task_recurrence_rules;

CREATE POLICY "task_recurrence_select" ON public.task_recurrence_rules
FOR SELECT TO authenticated
USING (
    public.is_platform_super_admin()
    OR (
        client_id = public.get_user_client_id()
        AND deleted_at IS NULL
        AND (
            public.is_tenant_manager_or_admin()
            OR created_by = auth.uid()
            OR (public.get_user_employee_id() IS NOT NULL AND primary_assignee_id = public.get_user_employee_id())
            OR (
                assignment_scope = 'department'
                AND department_id IS NOT NULL
                AND EXISTS (
                    SELECT 1 FROM public.employees e
                    WHERE e.id = public.get_user_employee_id() AND e.department_id = task_recurrence_rules.department_id
                )
            )
            OR (assignment_scope = 'company' AND visibility IN ('company', 'department'))
        )
    )
);

CREATE POLICY "task_recurrence_insert" ON public.task_recurrence_rules
FOR INSERT TO authenticated
WITH CHECK (
    public.is_platform_super_admin()
    OR (
        client_id = public.get_user_client_id()
        AND COALESCE(created_by, auth.uid()) = auth.uid()
        AND (
            public.is_tenant_manager_or_admin()
            OR (
                public.get_user_role() = 'employee'
                AND assignment_scope = 'personal'
                AND (primary_assignee_id IS NULL OR primary_assignee_id = public.get_user_employee_id())
            )
        )
    )
);

CREATE POLICY "task_recurrence_update" ON public.task_recurrence_rules
FOR UPDATE TO authenticated
USING (
    public.is_platform_super_admin()
    OR (
        client_id = public.get_user_client_id()
        AND (
            public.is_tenant_manager_or_admin()
            OR (created_by = auth.uid() AND assignment_scope = 'personal')
        )
    )
)
WITH CHECK (
    public.is_platform_super_admin()
    OR (
        client_id = public.get_user_client_id()
        AND (
            public.is_tenant_manager_or_admin()
            OR (created_by = auth.uid() AND assignment_scope = 'personal')
        )
    )
);

CREATE POLICY "task_recurrence_delete" ON public.task_recurrence_rules
FOR DELETE TO authenticated
USING (
    public.is_platform_super_admin()
    OR (
        client_id = public.get_user_client_id()
        AND (
            public.get_user_role() IN ('client_admin', 'hr_admin')
            OR (created_by = auth.uid() AND assignment_scope = 'personal')
        )
    )
);

DROP POLICY IF EXISTS "task_occurrences_access" ON public.task_occurrences;
DROP POLICY IF EXISTS "task_occurrences_select" ON public.task_occurrences;
DROP POLICY IF EXISTS "task_occurrences_insert" ON public.task_occurrences;
DROP POLICY IF EXISTS "task_occurrences_update" ON public.task_occurrences;
DROP POLICY IF EXISTS "task_occurrences_delete" ON public.task_occurrences;

CREATE POLICY "task_occurrences_select" ON public.task_occurrences
FOR SELECT TO authenticated
USING (
    public.is_platform_super_admin()
    OR (
        client_id = public.get_user_client_id()
        AND (
            public.is_tenant_manager_or_admin()
            OR assignee_id = public.get_user_employee_id()
            OR EXISTS (
                SELECT 1 FROM public.task_recurrence_rules r
                WHERE r.id = task_occurrences.recurrence_rule_id
                  AND r.client_id = public.get_user_client_id()
                  AND (
                      r.created_by = auth.uid()
                      OR r.primary_assignee_id = public.get_user_employee_id()
                      OR r.assignment_scope = 'company'
                      OR (
                          r.assignment_scope = 'department'
                          AND r.department_id IS NOT NULL
                          AND EXISTS (
                              SELECT 1 FROM public.employees e
                              WHERE e.id = public.get_user_employee_id() AND e.department_id = r.department_id
                          )
                      )
                  )
            )
        )
    )
);

CREATE POLICY "task_occurrences_insert" ON public.task_occurrences
FOR INSERT TO authenticated
WITH CHECK (
    public.is_platform_super_admin()
    OR (
        client_id = public.get_user_client_id()
        AND (
            public.is_tenant_manager_or_admin()
            OR EXISTS (
                SELECT 1 FROM public.task_recurrence_rules r
                WHERE r.id = recurrence_rule_id
                  AND r.created_by = auth.uid()
                  AND r.assignment_scope = 'personal'
            )
        )
    )
);

CREATE POLICY "task_occurrences_update" ON public.task_occurrences
FOR UPDATE TO authenticated
USING (
    public.is_platform_super_admin()
    OR (client_id = public.get_user_client_id() AND public.is_tenant_manager_or_admin())
)
WITH CHECK (
    public.is_platform_super_admin()
    OR (client_id = public.get_user_client_id() AND public.is_tenant_manager_or_admin())
);

CREATE POLICY "task_occurrences_delete" ON public.task_occurrences
FOR DELETE TO authenticated
USING (
    public.is_platform_super_admin()
    OR (client_id = public.get_user_client_id() AND public.get_user_role() IN ('client_admin', 'hr_admin'))
);

-- ------------------------------------------------------------------------------
-- 5. Deterministic Calendar, Working-Day & Period Window Helpers
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_company_working_day(
    p_client_id UUID,
    p_date DATE
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_weekly_off TEXT[];
    v_day_name TEXT;
    v_is_holiday BOOLEAN;
BEGIN
    SELECT COALESCE(weekly_off_days, ARRAY['SUNDAY'])
    INTO v_weekly_off
    FROM public.client_policies
    WHERE client_id = p_client_id;

    v_weekly_off := COALESCE(v_weekly_off, ARRAY['SUNDAY']);
    v_day_name := upper(btrim(to_char(p_date, 'DAY')));

    IF v_day_name = ANY(v_weekly_off) THEN
        RETURN FALSE;
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.statutory_holidays h
        WHERE h.date = p_date
          AND (h.client_id IS NULL OR h.client_id = p_client_id)
    ) INTO v_is_holiday;

    RETURN NOT COALESCE(v_is_holiday, FALSE);
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_month_target_date(
    p_client_id UUID,
    p_year INT,
    p_month INT,
    p_monthly_rule TEXT,
    p_month_day INT,
    p_ordinal INT,
    p_weekday INT
)
RETURNS DATE
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_first DATE := make_date(p_year, p_month, 1);
    v_last DATE := (make_date(p_year, p_month, 1) + INTERVAL '1 month - 1 day')::DATE;
    v_last_dom INT := EXTRACT(DAY FROM v_last)::INT;
    v_cursor DATE;
    v_target_dow INT;
    v_matches INT := 0;
BEGIN
    IF p_monthly_rule = 'first_day' THEN
        RETURN v_first;
    ELSIF p_monthly_rule = 'last_day' THEN
        RETURN v_last;
    ELSIF p_monthly_rule = 'first_working_day' THEN
        v_cursor := v_first;
        WHILE v_cursor <= v_last LOOP
            IF public.is_company_working_day(p_client_id, v_cursor) THEN
                RETURN v_cursor;
            END IF;
            v_cursor := v_cursor + 1;
        END LOOP;
        RETURN v_first;
    ELSIF p_monthly_rule = 'last_working_day' THEN
        v_cursor := v_last;
        WHILE v_cursor >= v_first LOOP
            IF public.is_company_working_day(p_client_id, v_cursor) THEN
                RETURN v_cursor;
            END IF;
            v_cursor := v_cursor - 1;
        END LOOP;
        RETURN v_last;
    ELSIF p_monthly_rule = 'nth_weekday' THEN
        v_target_dow := COALESCE(p_weekday, 1);
        IF COALESCE(p_ordinal, 1) = -1 THEN
            v_cursor := v_last;
            WHILE v_cursor >= v_first LOOP
                IF EXTRACT(DOW FROM v_cursor)::INT = v_target_dow THEN
                    RETURN v_cursor;
                END IF;
                v_cursor := v_cursor - 1;
            END LOOP;
        ELSE
            v_cursor := v_first;
            WHILE v_cursor <= v_last LOOP
                IF EXTRACT(DOW FROM v_cursor)::INT = v_target_dow THEN
                    v_matches := v_matches + 1;
                    IF v_matches = COALESCE(p_ordinal, 1) THEN
                        RETURN v_cursor;
                    END IF;
                END IF;
                v_cursor := v_cursor + 1;
            END LOOP;
        END IF;
        RETURN v_last;
    ELSIF p_monthly_rule = 'flexible_month' THEN
        RETURN v_first;
    ELSE
        -- specific_date with month-end clamping (29/30/31 -> Feb 28/29 etc.)
        RETURN make_date(p_year, p_month, LEAST(GREATEST(COALESCE(p_month_day, 1), 1), v_last_dom));
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.calculate_occurrence_window(
    p_rule public.task_recurrence_rules,
    p_after_date DATE,
    p_include_on_or_after BOOLEAN DEFAULT FALSE
)
RETURNS TABLE(occ_date DATE, occ_key TEXT, period_start DATE, period_end DATE)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_interval INT := GREATEST(1, COALESCE(p_rule.interval_value, 1));
    v_cursor DATE;
    v_limit_steps INT := 0;
    v_week_start DATE;
    v_week_end DATE;
    v_start_week_monday DATE;
    v_weeks_diff INT;
    v_year INT;
    v_month INT;
    v_months_diff INT;
    v_candidate DATE;
    v_end_of_month DATE;
    v_week_offset INT;
BEGIN
    v_cursor := CASE WHEN p_include_on_or_after THEN p_after_date ELSE p_after_date + 1 END;
    IF v_cursor < p_rule.start_date THEN
        v_cursor := p_rule.start_date;
    END IF;

    -- Flexible weekly period: one occurrence per week [week_start..week_end]
    IF p_rule.frequency IN ('weekly', 'every_n_weeks') AND p_rule.schedule_mode = 'flexible_period' THEN
        v_week_offset := ((EXTRACT(DOW FROM p_rule.start_date)::INT - COALESCE(p_rule.week_start_day, 1) + 7) % 7);
        v_start_week_monday := p_rule.start_date - v_week_offset;

        v_week_offset := ((EXTRACT(DOW FROM v_cursor)::INT - COALESCE(p_rule.week_start_day, 1) + 7) % 7);
        v_week_start := v_cursor - v_week_offset;

        WHILE v_limit_steps < 400 LOOP
            v_limit_steps := v_limit_steps + 1;
            v_weeks_diff := (v_week_start - v_start_week_monday) / 7;
            IF v_weeks_diff >= 0 AND (v_weeks_diff % v_interval) = 0 THEN
                v_week_end := v_week_start + 6;
                IF p_include_on_or_after THEN
                    IF v_week_end >= p_after_date AND v_week_end >= p_rule.start_date THEN
                        occ_date := GREATEST(v_week_start, p_rule.start_date);
                        occ_key := 'W:' || to_char(v_week_start, 'YYYY-MM-DD');
                        period_start := v_week_start;
                        period_end := v_week_end;
                        IF p_rule.end_type = 'on_date' AND p_rule.end_date IS NOT NULL AND occ_date > p_rule.end_date THEN
                            RETURN;
                        END IF;
                        RETURN NEXT;
                        RETURN;
                    END IF;
                ELSE
                    IF v_week_start > p_after_date THEN
                        occ_date := v_week_start;
                        occ_key := 'W:' || to_char(v_week_start, 'YYYY-MM-DD');
                        period_start := v_week_start;
                        period_end := v_week_end;
                        IF p_rule.end_type = 'on_date' AND p_rule.end_date IS NOT NULL AND occ_date > p_rule.end_date THEN
                            RETURN;
                        END IF;
                        RETURN NEXT;
                        RETURN;
                    END IF;
                END IF;
            END IF;
            v_week_start := v_week_start + 7;
        END LOOP;
        RETURN;
    END IF;

    -- Flexible monthly period OR fixed/relative monthly
    IF p_rule.frequency = 'monthly' THEN
        v_year := EXTRACT(YEAR FROM v_cursor)::INT;
        v_month := EXTRACT(MONTH FROM v_cursor)::INT;

        WHILE v_limit_steps < 120 LOOP
            v_limit_steps := v_limit_steps + 1;
            v_months_diff := (v_year - EXTRACT(YEAR FROM p_rule.start_date)::INT) * 12
                           + (v_month - EXTRACT(MONTH FROM p_rule.start_date)::INT);
            v_end_of_month := (make_date(v_year, v_month, 1) + INTERVAL '1 month - 1 day')::DATE;

            IF v_months_diff >= 0 AND (v_months_diff % v_interval) = 0 THEN
                IF p_rule.schedule_mode = 'flexible_period' OR p_rule.monthly_rule = 'flexible_month' THEN
                    v_candidate := GREATEST(make_date(v_year, v_month, 1), p_rule.start_date);
                    IF (p_include_on_or_after AND v_end_of_month >= v_cursor)
                       OR (NOT p_include_on_or_after AND make_date(v_year, v_month, 1) > p_after_date) THEN
                        occ_date := v_candidate;
                        occ_key := 'M:' || to_char(make_date(v_year, v_month, 1), 'YYYY-MM');
                        period_start := make_date(v_year, v_month, 1);
                        period_end := v_end_of_month;
                        IF p_rule.end_type = 'on_date' AND p_rule.end_date IS NOT NULL AND occ_date > p_rule.end_date THEN
                            RETURN;
                        END IF;
                        RETURN NEXT;
                        RETURN;
                    END IF;
                ELSE
                    -- Skip month option if requested for 29/30/31
                    IF p_rule.monthly_rule = 'specific_date'
                       AND p_rule.month_end_policy = 'skip_month'
                       AND COALESCE(p_rule.month_day, 1) > EXTRACT(DAY FROM v_end_of_month)::INT THEN
                        v_candidate := NULL;
                    ELSE
                        v_candidate := public.resolve_month_target_date(
                            p_rule.client_id,
                            v_year,
                            v_month,
                            COALESCE(p_rule.monthly_rule, CASE
                                WHEN p_rule.month_weekday_ordinal IS NOT NULL THEN 'nth_weekday'
                                WHEN p_rule.use_working_days_only AND p_rule.month_day = -1 THEN 'last_working_day'
                                WHEN p_rule.month_day = -1 THEN 'last_day'
                                ELSE 'specific_date'
                            END),
                            COALESCE(p_rule.month_day, EXTRACT(DAY FROM p_rule.start_date)::INT),
                            p_rule.month_weekday_ordinal,
                            p_rule.month_weekday
                        );
                    END IF;

                    IF v_candidate IS NOT NULL AND v_candidate >= v_cursor AND v_candidate >= p_rule.start_date THEN
                        IF p_rule.use_working_days_only AND p_rule.monthly_rule NOT IN ('first_working_day', 'last_working_day') THEN
                            WHILE NOT public.is_company_working_day(p_rule.client_id, v_candidate) LOOP
                                v_candidate := v_candidate + 1;
                            END LOOP;
                        END IF;
                        IF p_rule.end_type = 'on_date' AND p_rule.end_date IS NOT NULL AND v_candidate > p_rule.end_date THEN
                            RETURN;
                        END IF;
                        occ_date := v_candidate;
                        occ_key := to_char(v_candidate, 'YYYY-MM-DD');
                        period_start := v_candidate;
                        period_end := v_candidate;
                        RETURN NEXT;
                        RETURN;
                    END IF;
                END IF;
            END IF;

            IF v_month = 12 THEN
                v_month := 1;
                v_year := v_year + 1;
            ELSE
                v_month := v_month + 1;
            END IF;
        END LOOP;
        RETURN;
    END IF;

    -- Daily, working_days, every_n_days, fixed weekly/every_n_weeks, quarterly, yearly
    WHILE v_limit_steps < 730 LOOP
        v_limit_steps := v_limit_steps + 1;

        IF p_rule.end_type = 'on_date' AND p_rule.end_date IS NOT NULL AND v_cursor > p_rule.end_date THEN
            RETURN;
        END IF;

        IF p_rule.frequency = 'daily' THEN
            IF (p_rule.weekdays IS NOT NULL AND array_length(p_rule.weekdays, 1) > 0) THEN
                IF EXTRACT(DOW FROM v_cursor)::INT = ANY(p_rule.weekdays)
                   AND (NOT p_rule.use_working_days_only OR public.is_company_working_day(p_rule.client_id, v_cursor)) THEN
                    occ_date := v_cursor;
                    occ_key := to_char(v_cursor, 'YYYY-MM-DD');
                    period_start := v_cursor;
                    period_end := v_cursor;
                    RETURN NEXT;
                    RETURN;
                END IF;
            ELSIF ((v_cursor - p_rule.start_date) % v_interval) = 0 OR p_rule.use_working_days_only THEN
                IF (NOT p_rule.use_working_days_only OR public.is_company_working_day(p_rule.client_id, v_cursor))
                   AND (p_rule.use_working_days_only OR ((v_cursor - p_rule.start_date) % v_interval) = 0) THEN
                    occ_date := v_cursor;
                    occ_key := to_char(v_cursor, 'YYYY-MM-DD');
                    period_start := v_cursor;
                    period_end := v_cursor;
                    RETURN NEXT;
                    RETURN;
                END IF;
            END IF;
        ELSIF p_rule.frequency = 'working_days' THEN
            IF public.is_company_working_day(p_rule.client_id, v_cursor) THEN
                occ_date := v_cursor;
                occ_key := to_char(v_cursor, 'YYYY-MM-DD');
                period_start := v_cursor;
                period_end := v_cursor;
                RETURN NEXT;
                RETURN;
            END IF;
        ELSIF p_rule.frequency = 'every_n_days' THEN
            IF ((v_cursor - p_rule.start_date) % v_interval) = 0 THEN
                IF NOT p_rule.use_working_days_only OR public.is_company_working_day(p_rule.client_id, v_cursor) THEN
                    occ_date := v_cursor;
                    occ_key := to_char(v_cursor, 'YYYY-MM-DD');
                    period_start := v_cursor;
                    period_end := v_cursor;
                    RETURN NEXT;
                    RETURN;
                END IF;
            END IF;
        ELSIF p_rule.frequency IN ('weekly', 'every_n_weeks') THEN
            v_week_offset := ((EXTRACT(DOW FROM p_rule.start_date)::INT - COALESCE(p_rule.week_start_day, 1) + 7) % 7);
            v_start_week_monday := p_rule.start_date - v_week_offset;
            v_week_offset := ((EXTRACT(DOW FROM v_cursor)::INT - COALESCE(p_rule.week_start_day, 1) + 7) % 7);
            v_week_start := v_cursor - v_week_offset;
            v_weeks_diff := (v_week_start - v_start_week_monday) / 7;

            IF v_weeks_diff >= 0 AND (v_weeks_diff % v_interval) = 0 THEN
                IF (p_rule.weekdays IS NOT NULL AND array_length(p_rule.weekdays, 1) > 0) THEN
                    IF EXTRACT(DOW FROM v_cursor)::INT = ANY(p_rule.weekdays)
                       AND (NOT p_rule.use_working_days_only OR public.is_company_working_day(p_rule.client_id, v_cursor)) THEN
                        occ_date := v_cursor;
                        occ_key := to_char(v_cursor, 'YYYY-MM-DD');
                        period_start := v_cursor;
                        period_end := v_cursor;
                        RETURN NEXT;
                        RETURN;
                    END IF;
                ELSIF EXTRACT(DOW FROM v_cursor)::INT = EXTRACT(DOW FROM p_rule.start_date)::INT THEN
                    IF NOT p_rule.use_working_days_only OR public.is_company_working_day(p_rule.client_id, v_cursor) THEN
                        occ_date := v_cursor;
                        occ_key := to_char(v_cursor, 'YYYY-MM-DD');
                        period_start := v_cursor;
                        period_end := v_cursor;
                        RETURN NEXT;
                        RETURN;
                    END IF;
                END IF;
            END IF;
        ELSIF p_rule.frequency IN ('quarterly', 'yearly') THEN
            v_months_diff := (EXTRACT(YEAR FROM v_cursor)::INT - EXTRACT(YEAR FROM p_rule.start_date)::INT) * 12
                           + (EXTRACT(MONTH FROM v_cursor)::INT - EXTRACT(MONTH FROM p_rule.start_date)::INT);
            IF v_months_diff >= 0
               AND (v_months_diff % (CASE WHEN p_rule.frequency = 'quarterly' THEN 3 * v_interval ELSE 12 * v_interval END)) = 0
               AND EXTRACT(DAY FROM v_cursor)::INT = LEAST(
                   EXTRACT(DAY FROM p_rule.start_date)::INT,
                   EXTRACT(DAY FROM ((date_trunc('month', v_cursor) + INTERVAL '1 month - 1 day')::DATE))::INT
               ) THEN
                occ_date := v_cursor;
                occ_key := to_char(v_cursor, 'YYYY-MM-DD');
                period_start := v_cursor;
                period_end := v_cursor;
                RETURN NEXT;
                RETURN;
            END IF;
        END IF;

        v_cursor := v_cursor + 1;
    END LOOP;
    RETURN;
END;
$$;

-- ------------------------------------------------------------------------------
-- 6. Internal Helper to Materialize One Actionable Occurrence + Task Row
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._materialize_occurrence_internal(
    p_rule public.task_recurrence_rules,
    p_occ_date DATE,
    p_occ_key TEXT,
    p_period_start DATE,
    p_period_end DATE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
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
    SELECT id INTO v_existing_id
    FROM public.task_occurrences
    WHERE recurrence_rule_id = p_rule.id AND occurrence_key = p_occ_key;

    IF v_existing_id IS NOT NULL THEN
        RETURN v_existing_id;
    END IF;

    -- Respect max_occurrences limit if end_type = 'after_occurrences'
    IF p_rule.end_type = 'after_occurrences' AND p_rule.max_occurrences IS NOT NULL THEN
        IF (SELECT count(*) FROM public.task_occurrences WHERE recurrence_rule_id = p_rule.id) >= p_rule.max_occurrences THEN
            RETURN NULL;
        END IF;
    END IF;

    SELECT COALESCE(MAX(occurrence_index), 0) + 1,
           COALESCE(MAX(series_id::text)::uuid, p_rule.id)
    INTO v_next_idx, v_series_id
    FROM public.task_occurrences
    WHERE recurrence_rule_id = p_rule.id;

    IF p_rule.primary_assignee_id IS NOT NULL THEN
        SELECT first_name || ' ' || last_name INTO v_emp_name
        FROM public.employees WHERE id = p_rule.primary_assignee_id;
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
        scheduled_time, due_at, status, assignee_id, assignee_name_snapshot,
        approval_status
    ) VALUES (
        v_occ_id, p_rule.client_id, p_rule.id, v_series_id, v_next_idx,
        p_occ_date, p_occ_key, p_period_start, p_period_end,
        p_rule.scheduled_time, v_due_at, 'pending', p_rule.primary_assignee_id, v_emp_name,
        CASE WHEN p_rule.requires_approval THEN 'pending' ELSE 'not_required' END
    );

    INSERT INTO public.tasks (
        client_id, task_ref, title, description, task_type, assignment_scope,
        primary_assignee_id, creator_user_id, department_id, project_id,
        status_key, priority, start_date, scheduled_date, scheduled_time,
        hard_deadline, timezone, recurrence_rule_id, recurrence_series_id,
        occurrence_id, requires_approval, approval_status, visibility
    ) VALUES (
        p_rule.client_id, '', p_rule.title, p_rule.description, 'operational', p_rule.assignment_scope,
        p_rule.primary_assignee_id, COALESCE(p_rule.created_by, (SELECT id FROM public.user_profiles WHERE role = 'super_admin' LIMIT 1)),
        p_rule.department_id, p_rule.project_id,
        'todo', p_rule.priority, p_period_start, p_occ_date, p_rule.scheduled_time,
        v_due_at, COALESCE(p_rule.timezone, 'Asia/Kolkata'), p_rule.id, v_series_id,
        v_occ_id, p_rule.requires_approval, 'not_required', p_rule.visibility
    ) RETURNING id INTO v_task_id;

    UPDATE public.task_occurrences SET task_id = v_task_id WHERE id = v_occ_id;

    -- Assign labels if present
    IF p_rule.label_ids IS NOT NULL AND array_length(p_rule.label_ids, 1) > 0 THEN
        INSERT INTO public.task_label_assignments (client_id, task_id, label_id)
        SELECT p_rule.client_id, v_task_id, unnest(p_rule.label_ids)
        ON CONFLICT DO NOTHING;
    END IF;

    UPDATE public.task_recurrence_rules
    SET occurrences_generated = v_next_idx,
        updated_at = NOW()
    WHERE id = p_rule.id;

    -- Record generation audit event
    INSERT INTO public.task_activity_logs (
        client_id, entity_type, entity_id, action, actor_user_id, actor_name, new_values, reason
    ) VALUES (
        p_rule.client_id, 'task', v_task_id, 'occurrence_generated', p_rule.created_by, 'System Scheduler',
        jsonb_build_object('rule_id', p_rule.id, 'occurrence_id', v_occ_id, 'occurrence_key', p_occ_key, 'occurrence_date', p_occ_date),
        'Generated recurring occurrence'
    );

    -- Notify primary assignee idempotently if mapped to user_profiles
    IF p_rule.primary_assignee_id IS NOT NULL THEN
        SELECT id INTO v_recipient_uid
        FROM public.user_profiles
        WHERE employee_id = p_rule.primary_assignee_id AND is_active = TRUE
        LIMIT 1;
        IF v_recipient_uid IS NOT NULL THEN
            INSERT INTO public.task_notifications (
                client_id, recipient_user_id, event_type, title, message,
                entity_type, entity_id, deep_link, idempotency_key
            ) VALUES (
                p_rule.client_id, v_recipient_uid, 'recurring_due',
                'Recurring Task Due: ' || left(p_rule.title, 120),
                'Scheduled for ' || p_occ_date::text || ' (' || COALESCE(p_rule.rule_summary, p_rule.frequency) || ')',
                'task', v_task_id, '/tasks/recurring',
                'rec_occ_due:' || v_occ_id::text || ':' || v_recipient_uid::text
            )
            ON CONFLICT (idempotency_key) DO NOTHING;
        END IF;
    END IF;

    PERFORM set_config('avencis.system_recurrence_op', 'false', true);
    RETURN v_occ_id;
END;
$$;

-- ------------------------------------------------------------------------------
-- 7. Idempotent Server-Side Reconciliation & Catch-up Engine RPC
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reconcile_recurring_schedules(
    p_client_id UUID DEFAULT NULL,
    p_as_of_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role TEXT := public.get_user_role();
    v_user_client UUID := public.get_user_client_id();
    v_rule public.task_recurrence_rules%ROWTYPE;
    v_today DATE;
    v_last_date DATE;
    v_win RECORD;
    v_loop INT;
    v_generated INT := 0;
    v_missed INT := 0;
    v_resumed INT := 0;
    v_blocking_pending INT := 0;
    v_occ_id UUID;
    v_has_open_for_today BOOLEAN;
    v_was_auto_resumed BOOLEAN := FALSE;
    v_occ_row RECORD;
BEGIN
    -- Enforce tenant isolation when called from authenticated client
    IF v_uid IS NOT NULL AND v_role IS DISTINCT FROM 'super_admin' THEN
        IF p_client_id IS NOT NULL AND p_client_id IS DISTINCT FROM v_user_client THEN
            RAISE EXCEPTION 'Tenant isolation denied for schedule reconciliation.' USING ERRCODE = '42501';
        END IF;
        p_client_id := v_user_client;
    END IF;

    PERFORM set_config('avencis.system_recurrence_op', 'true', true);

    FOR v_rule IN
        SELECT * FROM public.task_recurrence_rules r
        WHERE (p_client_id IS NULL OR r.client_id = p_client_id)
          AND r.deleted_at IS NULL
          AND r.schedule_status IN ('active', 'paused')
        ORDER BY r.created_at
    LOOP
        -- Concurrency guard per schedule across tabs, workers & users
        PERFORM pg_advisory_xact_lock(hashtext('rec_rule:' || v_rule.id::text));

        -- Re-read locked state
        SELECT * INTO v_rule FROM public.task_recurrence_rules WHERE id = v_rule.id FOR UPDATE;
        v_today := COALESCE(p_as_of_date, (NOW() AT TIME ZONE COALESCE(v_rule.timezone, 'Asia/Kolkata'))::DATE);
        v_was_auto_resumed := FALSE;

        -- Auto-resume if paused_until has arrived
        IF v_rule.schedule_status = 'paused' AND v_rule.paused_until IS NOT NULL AND v_rule.paused_until <= v_today THEN
            UPDATE public.task_recurrence_rules
            SET schedule_status = 'active',
                is_active = TRUE,
                paused_at = NULL,
                paused_until = NULL,
                paused_periods_remaining = NULL,
                updated_at = NOW()
            WHERE id = v_rule.id;
            v_rule.schedule_status := 'active';
            v_rule.is_active := TRUE;
            v_resumed := v_resumed + 1;
            v_was_auto_resumed := TRUE;

            INSERT INTO public.task_activity_logs (
                client_id, entity_type, entity_id, action, actor_user_id, actor_name, new_values, reason
            ) VALUES (
                v_rule.client_id, 'recurrence_rule', v_rule.id, 'schedule_resumed', v_rule.created_by, 'System Scheduler',
                jsonb_build_object('rule_id', v_rule.id), 'Pause period ended automatically'
            );
        END IF;

        IF v_rule.schedule_status <> 'active' THEN
            CONTINUE;
        END IF;

        -- 1. Evaluate expired past incomplete occurrences according to missed_policy
        FOR v_occ_row IN
            SELECT o.*, u.id AS recipient_uid
            FROM public.task_occurrences o
            LEFT JOIN public.user_profiles u ON u.employee_id = o.assignee_id AND u.is_active = TRUE
            WHERE o.recurrence_rule_id = v_rule.id
              AND o.status IN ('scheduled', 'pending', 'in_progress')
              AND COALESCE(o.period_end, o.occurrence_date) < v_today
        LOOP
            IF v_rule.missed_policy = 'record_as_missed' THEN
                UPDATE public.task_occurrences
                SET status = 'missed',
                    missed_at = NOW(),
                    updated_at = NOW()
                WHERE id = v_occ_row.id;

                IF v_occ_row.task_id IS NOT NULL THEN
                    UPDATE public.tasks
                    SET status_key = 'cancelled', updated_at = NOW()
                    WHERE id = v_occ_row.task_id AND status_key NOT IN ('completed', 'cancelled');
                END IF;

                v_missed := v_missed + 1;

                INSERT INTO public.task_activity_logs (
                    client_id, entity_type, entity_id, action, actor_user_id, actor_name, new_values, reason
                ) VALUES (
                    v_rule.client_id, 'task', COALESCE(v_occ_row.task_id, v_occ_row.id), 'occurrence_missed', v_rule.created_by, 'System Scheduler',
                    jsonb_build_object('rule_id', v_rule.id, 'occurrence_id', v_occ_row.id, 'occurrence_date', v_occ_row.occurrence_date),
                    'Period ended without completion'
                );

                IF v_occ_row.recipient_uid IS NOT NULL THEN
                    INSERT INTO public.task_notifications (
                        client_id, recipient_user_id, event_type, title, message,
                        entity_type, entity_id, deep_link, idempotency_key
                    ) VALUES (
                        v_rule.client_id, v_occ_row.recipient_uid, 'recurring_missed',
                        'Missed Recurring Task: ' || left(v_rule.title, 120),
                        'Occurrence for ' || v_occ_row.occurrence_date::text || ' was missed.',
                        'task', COALESCE(v_occ_row.task_id, v_occ_row.id), '/tasks/recurring',
                        'rec_occ_missed:' || v_occ_row.id::text || ':' || v_occ_row.recipient_uid::text
                    )
                    ON CONFLICT (idempotency_key) DO NOTHING;
                END IF;
            ELSIF v_rule.missed_policy IN ('carry_forward', 'require_completion') THEN
                UPDATE public.task_occurrences
                SET status = 'overdue',
                    missed_at = COALESCE(missed_at, NOW()),
                    updated_at = NOW()
                WHERE id = v_occ_row.id;
            END IF;
        END LOOP;

        -- 2. If require_completion policy is set, do NOT generate new occurrence while open/overdue exists
        IF v_rule.missed_policy = 'require_completion' THEN
            SELECT count(*) INTO v_blocking_pending
            FROM public.task_occurrences
            WHERE recurrence_rule_id = v_rule.id
              AND status IN ('scheduled', 'pending', 'in_progress', 'overdue', 'in_review');
            IF v_blocking_pending > 0 THEN
                CONTINUE;
            END IF;
        END IF;

        -- 3. Generate current period & catch-up missing occurrences safely up to v_today (capped at 90 iterations)
        SELECT MAX(o.occurrence_date) INTO v_last_date
        FROM public.task_occurrences o
        WHERE o.recurrence_rule_id = v_rule.id;

        v_loop := 0;
        WHILE v_loop < 90 LOOP
            v_loop := v_loop + 1;
            IF v_was_auto_resumed AND v_loop = 1 THEN
                SELECT * INTO v_win FROM public.calculate_occurrence_window(v_rule, v_today, TRUE);
            ELSIF v_last_date IS NULL THEN
                SELECT * INTO v_win FROM public.calculate_occurrence_window(v_rule, GREATEST(v_rule.start_date, v_today - 90), TRUE);
            ELSE
                SELECT * INTO v_win FROM public.calculate_occurrence_window(v_rule, v_last_date, FALSE);
            END IF;

            IF v_win.occ_date IS NULL THEN
                EXIT;
            END IF;

            -- Only materialize occurrences whose period starts on or before v_today (unless zero open occurrences exist and next is upcoming)
            IF v_win.period_start <= v_today THEN
                v_occ_id := public._materialize_occurrence_internal(
                    v_rule, v_win.occ_date, v_win.occ_key, v_win.period_start, v_win.period_end
                );
                IF v_occ_id IS NULL THEN
                    EXIT;
                END IF;
                v_generated := v_generated + 1;
                v_last_date := v_win.occ_date;

                -- If this caught-up occurrence is already strictly in the past relative to v_today, process its missed policy immediately
                IF v_win.period_end < v_today THEN
                    IF v_rule.missed_policy = 'record_as_missed' THEN
                        UPDATE public.task_occurrences
                        SET status = 'missed', missed_at = NOW(), updated_at = NOW()
                        WHERE id = v_occ_id AND status = 'pending';
                        UPDATE public.tasks
                        SET status_key = 'cancelled', updated_at = NOW()
                        WHERE occurrence_id = v_occ_id AND status_key NOT IN ('completed', 'cancelled');
                        v_missed := v_missed + 1;
                    ELSE
                        UPDATE public.task_occurrences
                        SET status = 'overdue', missed_at = NOW(), updated_at = NOW()
                        WHERE id = v_occ_id AND status = 'pending';
                        IF v_rule.missed_policy = 'require_completion' THEN
                            EXIT;
                        END IF;
                    END IF;
                END IF;
            ELSE
                -- Ensure at least the next upcoming date is reflected on rule metadata
                UPDATE public.task_recurrence_rules
                SET next_occurrence_date = v_win.occ_date,
                    last_reconciled_at = NOW(),
                    last_generation_error = NULL
                WHERE id = v_rule.id;
                EXIT;
            END IF;
        END LOOP;

        -- Compute and store next_occurrence_date
        SELECT * INTO v_win
        FROM public.calculate_occurrence_window(v_rule, GREATEST(COALESCE(v_last_date, v_today - 1), v_today), v_last_date IS NULL);

        UPDATE public.task_recurrence_rules
        SET next_occurrence_date = COALESCE(v_win.occ_date, next_occurrence_date),
            last_reconciled_at = NOW(),
            last_generation_error = NULL
        WHERE id = v_rule.id;
    END LOOP;

    PERFORM set_config('avencis.system_recurrence_op', 'false', true);

    RETURN jsonb_build_object(
        'success', true,
        'generated', v_generated,
        'missed_marked', v_missed,
        'auto_resumed', v_resumed
    );
END;
$$;

-- ------------------------------------------------------------------------------
-- 8. Complete / Reopen / Skip Occurrence & Schedule Lifecycle RPCs
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complete_task_occurrence_atomic(
    p_task_id UUID DEFAULT NULL,
    p_occurrence_id UUID DEFAULT NULL,
    p_notes TEXT DEFAULT NULL,
    p_as_of_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role TEXT := public.get_user_role();
    v_client_id UUID := public.get_user_client_id();
    v_emp_id UUID := public.get_user_employee_id();
    v_actor_name TEXT;
    v_occ public.task_occurrences%ROWTYPE;
    v_rule public.task_recurrence_rules%ROWTYPE;
    v_today DATE;
    v_is_late BOOLEAN := FALSE;
    v_next_win RECORD;
    v_next_occ_id UUID;
    v_anchor DATE;
    v_task RECORD;
    v_approval_submitted BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

    SELECT full_name INTO v_actor_name FROM public.user_profiles WHERE id = v_uid;

    IF p_occurrence_id IS NOT NULL THEN
        SELECT * INTO v_occ FROM public.task_occurrences WHERE id = p_occurrence_id FOR UPDATE;
    ELSIF p_task_id IS NOT NULL THEN
        SELECT * INTO v_occ FROM public.task_occurrences WHERE task_id = p_task_id FOR UPDATE;
    END IF;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Task occurrence not found.' USING ERRCODE = 'P0002';
    END IF;

    SELECT * INTO v_rule FROM public.task_recurrence_rules WHERE id = v_occ.recurrence_rule_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Recurring schedule not found.' USING ERRCODE = 'P0002';
    END IF;

    -- Permission check: super_admin, tenant manager/admin, schedule creator, or assigned employee
    IF v_role <> 'super_admin' THEN
        IF v_occ.client_id IS DISTINCT FROM v_client_id THEN
            RAISE EXCEPTION 'Cross-tenant completion denied.' USING ERRCODE = '42501';
        END IF;
        IF NOT public.is_tenant_manager_or_admin()
           AND v_rule.created_by IS DISTINCT FROM v_uid
           AND (v_emp_id IS NULL OR (v_occ.assignee_id IS DISTINCT FROM v_emp_id AND v_rule.primary_assignee_id IS DISTINCT FROM v_emp_id))
           AND v_rule.assignment_scope NOT IN ('company', 'department') THEN
            RAISE EXCEPTION 'Permission denied to complete this recurring occurrence.' USING ERRCODE = '42501';
        END IF;
    END IF;

    IF v_occ.status = 'completed' THEN
        -- Idempotent return on double-click / multi-tab completion
        RETURN jsonb_build_object(
            'success', true,
            'already_completed', true,
            'occurrence_id', v_occ.id,
            'next_occurrence_date', v_rule.next_occurrence_date
        );
    END IF;

    v_today := COALESCE(p_as_of_date, (NOW() AT TIME ZONE COALESCE(v_rule.timezone, 'Asia/Kolkata'))::DATE);
    v_is_late := v_today > COALESCE(v_occ.period_end, v_occ.occurrence_date)
                 OR (v_occ.due_at IS NOT NULL AND p_as_of_date IS NULL AND NOW() > v_occ.due_at);

    PERFORM set_config('avencis.system_recurrence_op', 'true', true);

    IF v_rule.requires_approval AND v_occ.task_id IS NOT NULL THEN
        SELECT * INTO v_task FROM public.tasks WHERE id = v_occ.task_id;
        IF v_task.approval_status <> 'approved' THEN
            UPDATE public.tasks
            SET status_key = 'in_review',
                approval_status = 'pending',
                updated_at = NOW()
            WHERE id = v_occ.task_id;

            UPDATE public.task_occurrences
            SET status = 'in_review',
                approval_status = 'pending',
                notes = COALESCE(p_notes, notes),
                updated_at = NOW()
            WHERE id = v_occ.id;

            INSERT INTO public.task_approvals (
                client_id, task_id, submitted_by_user_id, submission_notes, decision
            ) VALUES (
                v_occ.client_id, v_occ.task_id, v_uid, p_notes, 'pending'
            );

            v_approval_submitted := TRUE;
        END IF;
    END IF;

    IF NOT v_approval_submitted THEN
        UPDATE public.task_occurrences
        SET status = 'completed',
            completed_at = COALESCE(
                CASE WHEN p_as_of_date IS NOT NULL THEN (p_as_of_date::text || ' 12:00:00')::timestamp AT TIME ZONE COALESCE(v_rule.timezone, 'Asia/Kolkata') ELSE NOW() END,
                NOW()
            ),
            completed_by = v_uid,
            completed_by_name = COALESCE(v_actor_name, 'User'),
            is_late = v_is_late,
            approval_status = CASE WHEN v_rule.requires_approval THEN 'approved' ELSE approval_status END,
            notes = COALESCE(p_notes, notes),
            updated_at = NOW()
        WHERE id = v_occ.id;

        IF v_occ.task_id IS NOT NULL THEN
            UPDATE public.tasks
            SET status_key = 'completed',
                completed_at = NOW(),
                completed_by_user_id = v_uid,
                completion_percent = 100
            WHERE id = v_occ.task_id;
        END IF;

        INSERT INTO public.task_activity_logs (
            client_id, entity_type, entity_id, action, actor_user_id, actor_name, new_values, reason
        ) VALUES (
            v_occ.client_id, 'task', COALESCE(v_occ.task_id, v_occ.id), 'occurrence_completed', v_uid, COALESCE(v_actor_name, 'User'),
            jsonb_build_object('rule_id', v_rule.id, 'occurrence_id', v_occ.id, 'occurrence_date', v_occ.occurrence_date, 'is_late', v_is_late),
            'Completed current recurring occurrence'
        );
    END IF;

    -- Advance next occurrence ONLY metadata (do not shift fixed dates when completed late/early!)
    IF v_rule.schedule_status = 'active' THEN
        v_anchor := CASE
            WHEN v_rule.schedule_mode = 'from_completion' THEN v_today
            ELSE COALESCE(v_occ.period_end, v_occ.occurrence_date)
        END;

        SELECT * INTO v_next_win FROM public.calculate_occurrence_window(v_rule, v_anchor, FALSE);

        IF v_next_win.occ_date IS NOT NULL THEN
            -- Do NOT create a duplicate occurrence inside the same period; compute strictly after period_end
            IF v_next_win.occ_key <> v_occ.occurrence_key THEN
                UPDATE public.task_recurrence_rules
                SET next_occurrence_date = v_next_win.occ_date,
                    updated_at = NOW()
                WHERE id = v_rule.id;

                -- If the next occurrence period has already begun (or for catch-up), materialize immediately
                IF v_next_win.period_start <= v_today AND NOT v_approval_submitted THEN
                    v_next_occ_id := public._materialize_occurrence_internal(
                        v_rule, v_next_win.occ_date, v_next_win.occ_key, v_next_win.period_start, v_next_win.period_end
                    );
                END IF;
            END IF;
        END IF;
    END IF;

    PERFORM set_config('avencis.system_recurrence_op', 'false', true);

    RETURN jsonb_build_object(
        'success', true,
        'occurrence_id', v_occ.id,
        'submitted_for_approval', v_approval_submitted,
        'is_late', v_is_late,
        'next_occurrence_date', COALESCE(v_next_win.occ_date, v_rule.next_occurrence_date),
        'frequency', v_rule.frequency,
        'scheduling_mode', v_rule.schedule_mode,
        'schedule_status', v_rule.schedule_status
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.reopen_task_occurrence_atomic(
    p_task_id UUID DEFAULT NULL,
    p_occurrence_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role TEXT := public.get_user_role();
    v_client_id UUID := public.get_user_client_id();
    v_emp_id UUID := public.get_user_employee_id();
    v_actor_name TEXT;
    v_occ public.task_occurrences%ROWTYPE;
    v_rule public.task_recurrence_rules%ROWTYPE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;
    SELECT full_name INTO v_actor_name FROM public.user_profiles WHERE id = v_uid;

    IF p_occurrence_id IS NOT NULL THEN
        SELECT * INTO v_occ FROM public.task_occurrences WHERE id = p_occurrence_id FOR UPDATE;
    ELSIF p_task_id IS NOT NULL THEN
        SELECT * INTO v_occ FROM public.task_occurrences WHERE task_id = p_task_id FOR UPDATE;
    END IF;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Task occurrence not found.' USING ERRCODE = 'P0002';
    END IF;

    SELECT * INTO v_rule FROM public.task_recurrence_rules WHERE id = v_occ.recurrence_rule_id;

    IF v_role <> 'super_admin' THEN
        IF v_occ.client_id IS DISTINCT FROM v_client_id THEN
            RAISE EXCEPTION 'Cross-tenant reopen denied.' USING ERRCODE = '42501';
        END IF;
        IF NOT public.is_tenant_manager_or_admin()
           AND v_occ.completed_by IS DISTINCT FROM v_uid
           AND v_rule.created_by IS DISTINCT FROM v_uid
           AND (v_emp_id IS NULL OR v_occ.assignee_id IS DISTINCT FROM v_emp_id) THEN
            RAISE EXCEPTION 'Permission denied to reopen this occurrence.' USING ERRCODE = '42501';
        END IF;
    END IF;

    PERFORM set_config('avencis.system_recurrence_op', 'true', true);
    UPDATE public.task_occurrences
    SET status = 'pending',
        completed_at = NULL,
        completed_by = NULL,
        completed_by_name = NULL,
        is_late = FALSE,
        reopened_at = NOW(),
        reopened_by = v_uid,
        updated_at = NOW()
    WHERE id = v_occ.id;

    IF v_occ.task_id IS NOT NULL THEN
        UPDATE public.tasks
        SET status_key = 'todo',
            completed_at = NULL,
            completed_by_user_id = NULL,
            completion_percent = 0
        WHERE id = v_occ.task_id;
    END IF;

    INSERT INTO public.task_activity_logs (
        client_id, entity_type, entity_id, action, actor_user_id, actor_name, new_values, reason
    ) VALUES (
        v_occ.client_id, 'task', COALESCE(v_occ.task_id, v_occ.id), 'occurrence_reopened', v_uid, COALESCE(v_actor_name, 'User'),
        jsonb_build_object('rule_id', v_occ.recurrence_rule_id, 'occurrence_id', v_occ.id, 'occurrence_date', v_occ.occurrence_date),
        'Reopened recurring occurrence'
    );
    PERFORM set_config('avencis.system_recurrence_op', 'false', true);

    RETURN jsonb_build_object('success', true, 'occurrence_id', v_occ.id);
END;
$$;

CREATE OR REPLACE FUNCTION public.skip_task_occurrence_atomic(
    p_task_id UUID DEFAULT NULL,
    p_occurrence_id UUID DEFAULT NULL,
    p_reason TEXT DEFAULT NULL,
    p_as_of_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role TEXT := public.get_user_role();
    v_client_id UUID := public.get_user_client_id();
    v_emp_id UUID := public.get_user_employee_id();
    v_actor_name TEXT;
    v_occ public.task_occurrences%ROWTYPE;
    v_rule public.task_recurrence_rules%ROWTYPE;
    v_next_win RECORD;
    v_today DATE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;
    SELECT full_name INTO v_actor_name FROM public.user_profiles WHERE id = v_uid;

    IF p_occurrence_id IS NOT NULL THEN
        SELECT * INTO v_occ FROM public.task_occurrences WHERE id = p_occurrence_id FOR UPDATE;
    ELSIF p_task_id IS NOT NULL THEN
        SELECT * INTO v_occ FROM public.task_occurrences WHERE task_id = p_task_id FOR UPDATE;
    END IF;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Task occurrence not found.' USING ERRCODE = 'P0002';
    END IF;

    SELECT * INTO v_rule FROM public.task_recurrence_rules WHERE id = v_occ.recurrence_rule_id FOR UPDATE;

    IF v_role <> 'super_admin' THEN
        IF v_occ.client_id IS DISTINCT FROM v_client_id THEN
            RAISE EXCEPTION 'Cross-tenant skip denied.' USING ERRCODE = '42501';
        END IF;
        IF NOT public.is_tenant_manager_or_admin()
           AND v_rule.created_by IS DISTINCT FROM v_uid
           AND (v_emp_id IS NULL OR v_occ.assignee_id IS DISTINCT FROM v_emp_id) THEN
            RAISE EXCEPTION 'Permission denied to skip this occurrence.' USING ERRCODE = '42501';
        END IF;
    END IF;

    v_today := COALESCE(p_as_of_date, (NOW() AT TIME ZONE COALESCE(v_rule.timezone, 'Asia/Kolkata'))::DATE);

    PERFORM set_config('avencis.system_recurrence_op', 'true', true);
    UPDATE public.task_occurrences
    SET status = 'skipped',
        skipped_by = v_uid,
        skipped_at = NOW(),
        skipped_reason = NULLIF(btrim(COALESCE(p_reason, '')), ''),
        updated_at = NOW()
    WHERE id = v_occ.id;

    IF v_occ.task_id IS NOT NULL THEN
        UPDATE public.tasks
        SET status_key = 'cancelled', updated_at = NOW()
        WHERE id = v_occ.task_id;
    END IF;

    SELECT * INTO v_next_win
    FROM public.calculate_occurrence_window(v_rule, COALESCE(v_occ.period_end, v_occ.occurrence_date), FALSE);

    IF v_next_win.occ_date IS NOT NULL THEN
        UPDATE public.task_recurrence_rules
        SET next_occurrence_date = v_next_win.occ_date, updated_at = NOW()
        WHERE id = v_rule.id;
    END IF;

    INSERT INTO public.task_activity_logs (
        client_id, entity_type, entity_id, action, actor_user_id, actor_name, new_values, reason
    ) VALUES (
        v_occ.client_id, 'task', COALESCE(v_occ.task_id, v_occ.id), 'occurrence_skipped', v_uid, COALESCE(v_actor_name, 'User'),
        jsonb_build_object('rule_id', v_rule.id, 'occurrence_id', v_occ.id, 'next_occurrence_date', v_next_win.occ_date),
        COALESCE(NULLIF(btrim(COALESCE(p_reason, '')), ''), 'Occurrence intentionally skipped')
    );
    PERFORM set_config('avencis.system_recurrence_op', 'false', true);

    RETURN jsonb_build_object(
        'success', true,
        'occurrence_id', v_occ.id,
        'next_occurrence_date', v_next_win.occ_date
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.manage_recurrence_schedule_atomic(
    p_rule_id UUID,
    p_action TEXT,
    p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role TEXT := public.get_user_role();
    v_client_id UUID := public.get_user_client_id();
    v_actor_name TEXT;
    v_rule public.task_recurrence_rules%ROWTYPE;
    v_paused_until DATE;
    v_periods INT;
    v_win RECORD;
    v_today DATE;
    v_assignee_uid UUID;
    v_notif_title TEXT;
    v_notif_msg TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;
    SELECT full_name INTO v_actor_name FROM public.user_profiles WHERE id = v_uid;

    SELECT * INTO v_rule FROM public.task_recurrence_rules WHERE id = p_rule_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Recurring schedule not found.' USING ERRCODE = 'P0002';
    END IF;

    -- Employees can ONLY manage their own personal schedules, never managerial/company/department assignments
    IF v_role <> 'super_admin' THEN
        IF v_rule.client_id IS DISTINCT FROM v_client_id THEN
            RAISE EXCEPTION 'Cross-tenant schedule modification denied.' USING ERRCODE = '42501';
        END IF;
        IF NOT public.is_tenant_manager_or_admin() THEN
            IF NOT (v_rule.created_by = v_uid AND v_rule.assignment_scope = 'personal') THEN
                RAISE EXCEPTION 'Employees cannot pause, edit, or discontinue managerial recurring responsibilities.' USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

    v_today := (NOW() AT TIME ZONE COALESCE(v_rule.timezone, 'Asia/Kolkata'))::DATE;
    PERFORM set_config('avencis.system_recurrence_op', 'true', true);

    IF p_action = 'pause' THEN
        v_paused_until := NULLIF(p_payload->>'paused_until', '')::DATE;
        v_periods := NULLIF(p_payload->>'paused_periods', '')::INT;
        IF v_paused_until IS NULL AND v_periods IS NOT NULL AND v_periods > 0 THEN
            v_paused_until := CASE v_rule.frequency
                WHEN 'daily' THEN v_today + v_periods
                WHEN 'working_days' THEN v_today + v_periods
                WHEN 'every_n_days' THEN v_today + (v_periods * GREATEST(1, v_rule.interval_value))
                WHEN 'weekly' THEN v_today + (v_periods * 7)
                WHEN 'every_n_weeks' THEN v_today + (v_periods * 7 * GREATEST(1, v_rule.interval_value))
                WHEN 'monthly' THEN (v_today + make_interval(months => v_periods * GREATEST(1, v_rule.interval_value)))::DATE
                ELSE v_today + v_periods * 7
            END;
        END IF;

        UPDATE public.task_recurrence_rules
        SET schedule_status = 'paused',
            is_active = FALSE,
            paused_at = NOW(),
            paused_until = v_paused_until,
            paused_periods_remaining = v_periods,
            version = version + 1,
            updated_at = NOW()
        WHERE id = p_rule_id;

        v_notif_title := 'Recurring Schedule Paused';
        v_notif_msg := v_rule.title || COALESCE(' until ' || v_paused_until::text, ' indefinitely.');

    ELSIF p_action = 'resume' THEN
        UPDATE public.task_recurrence_rules
        SET schedule_status = 'active',
            is_active = TRUE,
            paused_at = NULL,
            paused_until = NULL,
            paused_periods_remaining = NULL,
            version = version + 1,
            updated_at = NOW()
        WHERE id = p_rule_id
        RETURNING * INTO v_rule;

        -- Compute next from v_today onward (do NOT backfill missed occurrences during authorized pause)
        SELECT * INTO v_win FROM public.calculate_occurrence_window(v_rule, v_today, TRUE);
        IF v_win.occ_date IS NOT NULL THEN
            UPDATE public.task_recurrence_rules
            SET next_occurrence_date = v_win.occ_date
            WHERE id = p_rule_id;
            IF v_win.period_start <= v_today THEN
                PERFORM public._materialize_occurrence_internal(
                    v_rule, v_win.occ_date, v_win.occ_key, v_win.period_start, v_win.period_end
                );
            END IF;
        END IF;

        v_notif_title := 'Recurring Schedule Resumed';
        v_notif_msg := v_rule.title || ' is active again.';

    ELSIF p_action = 'discontinue' THEN
        UPDATE public.task_recurrence_rules
        SET schedule_status = 'discontinued',
            is_active = FALSE,
            discontinued_at = NOW(),
            discontinued_by = v_uid,
            version = version + 1,
            updated_at = NOW()
        WHERE id = p_rule_id;

        -- Cancel only strictly future unstarted occurrences; preserve all completed/missed/skipped history!
        UPDATE public.task_occurrences
        SET status = 'cancelled', updated_at = NOW()
        WHERE recurrence_rule_id = p_rule_id
          AND status IN ('scheduled', 'pending')
          AND period_start > v_today;

        v_notif_title := 'Recurring Schedule Discontinued';
        v_notif_msg := v_rule.title || ' has been permanently stopped.';

    ELSIF p_action = 'archive' THEN
        UPDATE public.task_recurrence_rules
        SET schedule_status = 'archived',
            is_active = FALSE,
            archived_at = NOW(),
            version = version + 1,
            updated_at = NOW()
        WHERE id = p_rule_id;

    ELSIF p_action = 'soft_delete' THEN
        UPDATE public.task_recurrence_rules
        SET schedule_status = 'deleted',
            is_active = FALSE,
            deleted_at = NOW(),
            version = version + 1,
            updated_at = NOW()
        WHERE id = p_rule_id;

    ELSIF p_action = 'edit_schedule' THEN
        -- Update permanent schedule definition while leaving completed/missed historical records intact
        UPDATE public.task_recurrence_rules
        SET title = COALESCE(NULLIF(btrim(p_payload->>'title'), ''), title),
            description = CASE WHEN p_payload ? 'description' THEN p_payload->>'description' ELSE description END,
            assignment_scope = COALESCE(NULLIF(p_payload->>'assignment_scope', ''), assignment_scope),
            primary_assignee_id = CASE
                WHEN p_payload ? 'primary_assignee_id' THEN NULLIF(p_payload->>'primary_assignee_id', '')::UUID
                ELSE primary_assignee_id
            END,
            department_id = CASE
                WHEN p_payload ? 'department_id' THEN NULLIF(p_payload->>'department_id', '')::UUID
                ELSE department_id
            END,
            project_id = CASE
                WHEN p_payload ? 'project_id' THEN NULLIF(p_payload->>'project_id', '')::UUID
                ELSE project_id
            END,
            priority = COALESCE(NULLIF(p_payload->>'priority', ''), priority),
            frequency = COALESCE(NULLIF(p_payload->>'frequency', ''), frequency),
            interval_value = COALESCE(NULLIF(p_payload->>'interval_value', '')::INT, interval_value),
            schedule_mode = COALESCE(NULLIF(p_payload->>'schedule_mode', ''), schedule_mode),
            monthly_rule = COALESCE(NULLIF(p_payload->>'monthly_rule', ''), monthly_rule),
            month_day = CASE WHEN p_payload ? 'month_day' THEN NULLIF(p_payload->>'month_day', '')::INT ELSE month_day END,
            month_weekday_ordinal = CASE WHEN p_payload ? 'month_weekday_ordinal' THEN NULLIF(p_payload->>'month_weekday_ordinal', '')::INT ELSE month_weekday_ordinal END,
            month_weekday = CASE WHEN p_payload ? 'month_weekday' THEN NULLIF(p_payload->>'month_weekday', '')::INT ELSE month_weekday END,
            weekdays = CASE
                WHEN p_payload ? 'weekdays' AND jsonb_typeof(p_payload->'weekdays') = 'array'
                THEN ARRAY(SELECT jsonb_array_elements_text(p_payload->'weekdays')::INT)
                ELSE weekdays
            END,
            use_working_days_only = COALESCE((p_payload->>'use_working_days_only')::BOOLEAN, use_working_days_only),
            missed_policy = COALESCE(NULLIF(p_payload->>'missed_policy', ''), missed_policy),
            month_end_policy = COALESCE(NULLIF(p_payload->>'month_end_policy', ''), month_end_policy),
            scheduled_time = CASE WHEN p_payload ? 'scheduled_time' THEN NULLIF(p_payload->>'scheduled_time', '')::TIME ELSE scheduled_time END,
            deadline_time = CASE WHEN p_payload ? 'deadline_time' THEN NULLIF(p_payload->>'deadline_time', '')::TIME ELSE deadline_time END,
            end_type = COALESCE(NULLIF(p_payload->>'end_type', ''), end_type),
            end_date = CASE WHEN p_payload ? 'end_date' THEN NULLIF(p_payload->>'end_date', '')::DATE ELSE end_date END,
            max_occurrences = CASE WHEN p_payload ? 'max_occurrences' THEN NULLIF(p_payload->>'max_occurrences', '')::INT ELSE max_occurrences END,
            rule_summary = COALESCE(NULLIF(p_payload->>'rule_summary', ''), rule_summary),
            requires_approval = COALESCE((p_payload->>'requires_approval')::BOOLEAN, requires_approval),
            version = version + 1,
            updated_at = NOW()
        WHERE id = p_rule_id
        RETURNING * INTO v_rule;

        -- Sync open future pending occurrences (strictly status IN ('scheduled','pending')) cleanly
        UPDATE public.task_occurrences o
        SET assignee_id = v_rule.primary_assignee_id,
            assignee_name_snapshot = (
                SELECT e.first_name || ' ' || e.last_name FROM public.employees e WHERE e.id = v_rule.primary_assignee_id
            ),
            scheduled_time = v_rule.scheduled_time,
            updated_at = NOW()
        WHERE o.recurrence_rule_id = p_rule_id
          AND o.status IN ('scheduled', 'pending')
          AND NOT o.is_edited_single;

        UPDATE public.tasks t
        SET title = v_rule.title,
            description = v_rule.description,
            priority = v_rule.priority,
            primary_assignee_id = v_rule.primary_assignee_id,
            department_id = v_rule.department_id,
            project_id = v_rule.project_id,
            scheduled_time = v_rule.scheduled_time,
            requires_approval = v_rule.requires_approval
        FROM public.task_occurrences o
        WHERE t.occurrence_id = o.id
          AND o.recurrence_rule_id = p_rule_id
          AND o.status IN ('scheduled', 'pending')
          AND NOT o.is_edited_single;

        SELECT * INTO v_win FROM public.calculate_occurrence_window(v_rule, v_today, TRUE);
        IF v_win.occ_date IS NOT NULL THEN
            UPDATE public.task_recurrence_rules SET next_occurrence_date = v_win.occ_date WHERE id = p_rule_id;
        END IF;
    ELSE
        RAISE EXCEPTION 'Unsupported schedule action: %', p_action USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.task_activity_logs (
        client_id, entity_type, entity_id, action, actor_user_id, actor_name, new_values, reason
    ) VALUES (
        v_rule.client_id, 'recurrence_rule', p_rule_id, 'schedule_' || p_action, v_uid, COALESCE(v_actor_name, 'User'),
        jsonb_build_object('rule_id', p_rule_id, 'action', p_action, 'payload', p_payload),
        COALESCE(p_payload->>'reason', 'Schedule management action: ' || p_action)
    );

    IF v_notif_title IS NOT NULL AND v_rule.primary_assignee_id IS NOT NULL THEN
        SELECT id INTO v_assignee_uid
        FROM public.user_profiles
        WHERE employee_id = v_rule.primary_assignee_id AND is_active = TRUE
        LIMIT 1;
        IF v_assignee_uid IS NOT NULL AND v_assignee_uid <> v_uid THEN
            INSERT INTO public.task_notifications (
                client_id, recipient_user_id, event_type, title, message,
                entity_type, entity_id, deep_link, idempotency_key
            ) VALUES (
                v_rule.client_id, v_assignee_uid, 'schedule_' || p_action,
                v_notif_title, v_notif_msg, 'recurrence_rule', p_rule_id, '/tasks/recurring',
                'rec_action:' || p_rule_id::text || ':' || p_action || ':' || floor(extract(epoch from now()))::text
            )
            ON CONFLICT (idempotency_key) DO NOTHING;
        END IF;
    END IF;

    PERFORM set_config('avencis.system_recurrence_op', 'false', true);
    RETURN jsonb_build_object('success', true, 'rule_id', p_rule_id, 'action', p_action);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.is_company_working_day(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_company_working_day(UUID, DATE) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.reconcile_recurring_schedules(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reconcile_recurring_schedules(UUID, DATE) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.complete_task_occurrence_atomic(UUID, UUID, TEXT, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_task_occurrence_atomic(UUID, UUID, TEXT, DATE) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.reopen_task_occurrence_atomic(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reopen_task_occurrence_atomic(UUID, UUID) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.skip_task_occurrence_atomic(UUID, UUID, TEXT, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.skip_task_occurrence_atomic(UUID, UUID, TEXT, DATE) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.manage_recurrence_schedule_atomic(UUID, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_recurrence_schedule_atomic(UUID, TEXT, JSONB) TO authenticated, service_role;

COMMIT;
