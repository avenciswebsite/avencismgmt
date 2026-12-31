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
