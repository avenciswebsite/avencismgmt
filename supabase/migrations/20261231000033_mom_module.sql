-- ==============================================================================
-- MIGRATION 33: Minutes of Meeting (MOM) Module
-- Applied via Supabase MCP parts: mom_module_part1/2/3/4
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.mom_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
    context_type VARCHAR(20) NOT NULL DEFAULT 'client' CHECK (context_type IN ('avencis', 'client')),
    title VARCHAR(255) NOT NULL,
    meeting_date DATE NOT NULL DEFAULT CURRENT_DATE,
    content TEXT NOT NULL,
    visibility VARCHAR(25) NOT NULL DEFAULT 'avencis_internal' CHECK (visibility IN ('avencis_internal', 'client_visible')),
    attendees TEXT,
    meeting_mode VARCHAR(80),
    extra_notes TEXT,
    is_archived BOOLEAN NOT NULL DEFAULT FALSE,
    archived_at TIMESTAMPTZ,
    archived_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    created_by_name VARCHAR(150),
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    updated_by_name VARCHAR(150),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_mom_avencis_internal_visibility CHECK (context_type <> 'avencis' OR visibility = 'avencis_internal')
);

CREATE INDEX IF NOT EXISTS idx_mom_client_date ON public.mom_records (client_id, meeting_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mom_visibility_archived ON public.mom_records (visibility, is_archived, meeting_date DESC);

ALTER TABLE public.mom_records ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.guard_and_audit_mom_record()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, pg_temp AS $$
DECLARE
    v_uid UUID := auth.uid(); v_role TEXT := public.get_user_role(); v_client_id UUID := public.get_user_client_id();
    v_actor_name TEXT := 'System'; v_actor_email TEXT := 'system@avencis.com'; v_action TEXT;
BEGIN
    IF v_uid IS NOT NULL THEN SELECT full_name, email INTO v_actor_name, v_actor_email FROM public.user_profiles WHERE id = v_uid; END IF;
    IF v_uid IS NOT NULL AND NOT public.is_platform_super_admin() THEN
        IF v_role NOT IN ('client_admin', 'hr_admin', 'client_manager', 'location_manager') THEN
            RAISE EXCEPTION 'FORBIDDEN: Role % is not permitted to manage MOM records.', v_role USING ERRCODE = '42501';
        END IF;
        IF NEW.client_id IS DISTINCT FROM v_client_id THEN
            RAISE EXCEPTION 'CROSS_TENANT_VIOLATION: Client managers can only manage MOM records for their own client.' USING ERRCODE = '42501';
        END IF;
        IF NOT public.is_client_module_enabled(NEW.client_id, 'mom') THEN
            RAISE EXCEPTION 'MODULE_DISABLED: Minutes of Meeting module is disabled for this client.' USING ERRCODE = '42501';
        END IF;
        NEW.context_type := 'client'; NEW.visibility := 'client_visible';
    END IF;
    IF TG_OP = 'INSERT' THEN
        IF v_uid IS NOT NULL THEN NEW.created_by := COALESCE(NEW.created_by, v_uid); NEW.created_by_name := COALESCE(NEW.created_by_name, v_actor_name); END IF;
        NEW.updated_by := NEW.created_by; NEW.updated_by_name := NEW.created_by_name; v_action := 'MOM_CREATED';
    ELSIF TG_OP = 'UPDATE' THEN
        IF NEW.client_id IS DISTINCT FROM OLD.client_id THEN RAISE EXCEPTION 'SECURITY_VIOLATION: MOM client_id is immutable.' USING ERRCODE = '42501'; END IF;
        IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN RAISE EXCEPTION 'SECURITY_VIOLATION: MOM created_by is immutable.' USING ERRCODE = '42501'; END IF;
        NEW.updated_by := COALESCE(v_uid, OLD.updated_by); NEW.updated_by_name := COALESCE(v_actor_name, OLD.updated_by_name); NEW.updated_at := NOW();
        IF NEW.is_archived = TRUE AND OLD.is_archived = FALSE THEN
            NEW.archived_at := COALESCE(NEW.archived_at, NOW()); NEW.archived_by := COALESCE(NEW.archived_by, v_uid); v_action := 'MOM_ARCHIVED';
        ELSE v_action := 'MOM_UPDATED'; END IF;
    END IF;
    INSERT INTO public.audit_logs (id, client_id, actor_name, actor_email, actor_role, action, target_entity, target_id, details, ip_address, severity)
    VALUES ('audit-mom-' || replace(gen_random_uuid()::text, '-', ''), NEW.client_id, COALESCE(v_actor_name, 'Super Admin'),
        COALESCE(v_actor_email, 'system@avencis.com'), COALESCE(v_role, 'super_admin'), v_action, 'mom_records', NEW.id::text,
        format('%s (%s) [%s]', NEW.title, NEW.meeting_date::text, NEW.visibility), 'app-client', 'info');
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_and_audit_mom BEFORE INSERT OR UPDATE ON public.mom_records FOR EACH ROW EXECUTE FUNCTION public.guard_and_audit_mom_record();

CREATE POLICY "mom_select" ON public.mom_records FOR SELECT TO authenticated
USING (public.is_platform_super_admin() OR (public.get_user_role() IN ('client_admin', 'hr_admin', 'client_manager', 'location_manager') AND client_id = public.get_user_client_id() AND visibility = 'client_visible' AND public.is_client_module_enabled(client_id, 'mom')));
CREATE POLICY "mom_insert" ON public.mom_records FOR INSERT TO authenticated
WITH CHECK (public.is_platform_super_admin() OR (public.get_user_role() IN ('client_admin', 'hr_admin', 'client_manager', 'location_manager') AND client_id = public.get_user_client_id() AND context_type = 'client' AND visibility = 'client_visible' AND created_by = auth.uid() AND public.is_client_module_enabled(client_id, 'mom')));
CREATE POLICY "mom_update" ON public.mom_records FOR UPDATE TO authenticated
USING (public.is_platform_super_admin() OR (public.get_user_role() IN ('client_admin', 'hr_admin', 'client_manager', 'location_manager') AND client_id = public.get_user_client_id() AND visibility = 'client_visible' AND public.is_client_module_enabled(client_id, 'mom')))
WITH CHECK (public.is_platform_super_admin() OR (public.get_user_role() IN ('client_admin', 'hr_admin', 'client_manager', 'location_manager') AND client_id = public.get_user_client_id() AND context_type = 'client' AND visibility = 'client_visible' AND public.is_client_module_enabled(client_id, 'mom')));
