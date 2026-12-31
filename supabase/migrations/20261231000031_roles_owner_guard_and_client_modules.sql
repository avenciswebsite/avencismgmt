-- ==============================================================================
-- MIGRATION 31: Role Hierarchy, System Owner Guards & Client Module Configuration
-- Applied via Supabase MCP parts: roles_owner_guard_part1/2/3 & client_modules_part1/2
-- ==============================================================================

ALTER TABLE public.user_profiles
    ADD COLUMN IF NOT EXISTS is_system_owner BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS is_avencis_staff BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.user_profiles
SET is_system_owner = TRUE,
    is_avencis_staff = TRUE,
    updated_at = NOW()
WHERE role = 'super_admin'
  AND (is_system_owner = FALSE OR is_avencis_staff = FALSE);

UPDATE public.user_profiles up
SET is_avencis_staff = TRUE,
    role = 'super_admin',
    updated_at = NOW()
FROM public.employees e
JOIN public.clients c ON c.id = e.client_id
WHERE up.employee_id = e.id
  AND c.is_internal = TRUE
  AND e.status = 'ACTIVE'
  AND up.is_active = TRUE
  AND (up.is_avencis_staff = FALSE OR up.role <> 'super_admin');

CREATE OR REPLACE FUNCTION public.is_system_owner()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth, pg_temp AS $$
    SELECT COALESCE(
        EXISTS (
            SELECT 1 FROM public.user_profiles
            WHERE id = auth.uid() AND is_system_owner = TRUE AND is_active = TRUE
        ), FALSE
    );
$$;
REVOKE EXECUTE ON FUNCTION public.is_system_owner() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_system_owner() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_platform_super_admin()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth, pg_temp AS $$
    SELECT COALESCE(
        public.get_user_role() = 'super_admin'
        OR EXISTS (
            SELECT 1 FROM public.user_profiles
            WHERE id = auth.uid() AND is_avencis_staff = TRUE AND is_active = TRUE
        ), FALSE
    );
$$;
REVOKE EXECUTE ON FUNCTION public.is_platform_super_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_super_admin() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.guard_immutable_attendance_events()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'DELETE' AND current_setting('avencis.allow_superadmin_purge', true) = 'true' AND public.is_system_owner() THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'AUDIT SECURITY VIOLATION: Raw attendance events are immutable. Deletions and updates are strictly prohibited.';
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_immutable_audit_logs()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'DELETE' AND current_setting('avencis.allow_superadmin_purge', true) = 'true' AND public.is_system_owner() THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'AUDIT SECURITY VIOLATION: Audit log records are cryptographically protected and immutable.';
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_locked_payroll_items()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE v_status VARCHAR(30);
BEGIN
    IF TG_OP = 'DELETE' AND current_setting('avencis.allow_superadmin_purge', true) = 'true' AND public.is_system_owner() THEN
        RETURN OLD;
    END IF;
    SELECT status INTO v_status FROM public.payroll_runs WHERE id = OLD.run_id;
    IF v_status = 'locked' THEN
        RAISE EXCEPTION 'CRITICAL SECURITY VIOLATION: Payroll items for locked run % cannot be modified or deleted.', OLD.run_id;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;

ALTER TABLE public.clients
    ADD COLUMN IF NOT EXISTS is_consultancy BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.module_definitions
SET is_active = FALSE,
    code = CASE id WHEN 'attendance_payroll' THEN 'MOD-01-LEGACY' WHEN 'task_performance' THEN 'MOD-02-LEGACY' ELSE code END
WHERE id IN ('attendance_payroll', 'task_performance');

INSERT INTO public.module_definitions (id, code, name, description, base_route, display_order, is_core, is_active)
VALUES
    ('attendance_workforce', 'MOD-01A', 'Attendance & Workforce', 'Employee directory, GPS/biometric punch logs, leave management, regularisations and monthly attendance matrix.', '/workspace/:clientId/attendance', 1, FALSE, TRUE),
    ('payroll', 'MOD-01B', 'Payroll & Statutory', 'Monthly salary proration, PF/ESIC/PT/TDS compliance, payroll locking and Form XIX payslips. Requires Attendance.', '/workspace/:clientId/payroll', 2, FALSE, TRUE),
    ('task_management', 'MOD-02', 'Task Management', 'Client-facing operational tasks, Kanban boards, projects, objectives, KPIs and recurring to-do schedules.', '/tasks', 3, FALSE, TRUE),
    ('mom', 'MOD-03', 'Minutes of Meeting (MOM)', 'Centralized repository for internal consultancy and client-visible meeting records.', '/mom', 4, FALSE, TRUE)
ON CONFLICT (id) DO UPDATE SET
    code = EXCLUDED.code, name = EXCLUDED.name, description = EXCLUDED.description,
    base_route = EXCLUDED.base_route, display_order = EXCLUDED.display_order,
    is_core = EXCLUDED.is_core, is_active = EXCLUDED.is_active;

INSERT INTO public.client_module_subscriptions (client_id, module_id, is_enabled, config_notes)
SELECT c.id, m.module_id,
       CASE
           WHEN m.module_id IN ('attendance_workforce', 'payroll') THEN COALESCE(
               (SELECT cms.is_enabled FROM public.client_module_subscriptions cms WHERE cms.client_id = c.id AND cms.module_id = 'attendance_payroll'), TRUE)
           WHEN m.module_id = 'task_management' THEN COALESCE(
               (SELECT cms.is_enabled FROM public.client_module_subscriptions cms WHERE cms.client_id = c.id AND cms.module_id = 'task_performance'), TRUE)
           ELSE TRUE
       END,
       'Backfilled from baseline configuration preserving existing client access'
FROM public.clients c
CROSS JOIN (VALUES ('attendance_workforce'), ('payroll'), ('task_management'), ('mom')) AS m(module_id)
ON CONFLICT (client_id, module_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.is_client_module_enabled(p_client_id UUID, p_module_id TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_enabled BOOLEAN;
BEGIN
    IF p_client_id IS NULL THEN RETURN FALSE; END IF;
    IF p_module_id = 'attendance_payroll' THEN
        SELECT EXISTS (
            SELECT 1 FROM public.client_module_subscriptions
            WHERE client_id = p_client_id AND module_id IN ('attendance_workforce', 'payroll', 'attendance_payroll') AND is_enabled = TRUE
        ) INTO v_enabled;
        RETURN COALESCE(v_enabled, FALSE);
    ELSIF p_module_id = 'task_performance' THEN
        SELECT is_enabled INTO v_enabled FROM public.client_module_subscriptions WHERE client_id = p_client_id AND module_id = 'task_management';
        IF v_enabled IS NULL THEN
            SELECT is_enabled INTO v_enabled FROM public.client_module_subscriptions WHERE client_id = p_client_id AND module_id = 'task_performance';
        END IF;
        RETURN COALESCE(v_enabled, FALSE);
    END IF;
    SELECT is_enabled INTO v_enabled FROM public.client_module_subscriptions WHERE client_id = p_client_id AND module_id = p_module_id;
    RETURN COALESCE(v_enabled, FALSE);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.is_client_module_enabled(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_client_module_enabled(UUID, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_client_module_subscriptions_atomic(p_client_id UUID, p_modules JSONB, p_notes TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, pg_temp AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_actor_name TEXT := 'System'; v_actor_email TEXT := 'system@avencis.com'; v_actor_role TEXT := 'super_admin';
    v_client_name TEXT; v_attendance BOOLEAN; v_payroll BOOLEAN; v_tasks BOOLEAN; v_mom BOOLEAN;
BEGIN
    IF v_uid IS NOT NULL THEN
        IF NOT public.is_platform_super_admin() THEN
            RAISE EXCEPTION 'Permission Denied: Only Avencis Super Admins can configure client module availability.' USING ERRCODE = '42501';
        END IF;
        SELECT full_name, email, role INTO v_actor_name, v_actor_email, v_actor_role FROM public.user_profiles WHERE id = v_uid;
    END IF;
    SELECT name INTO v_client_name FROM public.clients WHERE id = p_client_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Client organization not found.' USING ERRCODE = 'P0002'; END IF;
    v_attendance := COALESCE((p_modules->>'attendance_workforce')::BOOLEAN, FALSE);
    v_payroll    := COALESCE((p_modules->>'payroll')::BOOLEAN, FALSE);
    v_tasks      := COALESCE((p_modules->>'task_management')::BOOLEAN, FALSE);
    v_mom        := COALESCE((p_modules->>'mom')::BOOLEAN, FALSE);
    IF v_payroll AND NOT v_attendance THEN
        RAISE EXCEPTION 'MODULE_DEPENDENCY_ERROR: Payroll requires Attendance & Workforce Management to be enabled for %.', v_client_name USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.client_module_subscriptions (client_id, module_id, is_enabled, configured_by, config_notes, enabled_at, updated_at)
    VALUES
        (p_client_id, 'attendance_workforce', v_attendance, v_uid, p_notes, NOW(), NOW()),
        (p_client_id, 'payroll',              v_payroll,    v_uid, p_notes, NOW(), NOW()),
        (p_client_id, 'task_management',      v_tasks,      v_uid, p_notes, NOW(), NOW()),
        (p_client_id, 'mom',                  v_mom,        v_uid, p_notes, NOW(), NOW()),
        (p_client_id, 'attendance_payroll',   (v_attendance OR v_payroll), v_uid, 'Synced with Attendance/Payroll modules', NOW(), NOW()),
        (p_client_id, 'task_performance',     v_tasks,      v_uid, 'Synced with Task Management module', NOW(), NOW())
    ON CONFLICT (client_id, module_id) DO UPDATE SET
        is_enabled = EXCLUDED.is_enabled, configured_by = EXCLUDED.configured_by,
        config_notes = COALESCE(EXCLUDED.config_notes, client_module_subscriptions.config_notes), updated_at = NOW();
    INSERT INTO public.audit_logs (id, client_id, actor_name, actor_email, actor_role, action, target_entity, target_id, details, ip_address, severity)
    VALUES ('audit-mod-' || replace(gen_random_uuid()::text, '-', ''), p_client_id, COALESCE(v_actor_name, 'Super Admin'), COALESCE(v_actor_email, 'system@avencis.com'),
        COALESCE(v_actor_role, 'super_admin'), 'CLIENT_MODULES_UPDATED', 'client_module_subscriptions', p_client_id::text,
        format('Updated modules for %s: attendance=%s, payroll=%s, tasks=%s, mom=%s', v_client_name, v_attendance, v_payroll, v_tasks, v_mom), 'app-client', 'info');
    RETURN jsonb_build_object('success', TRUE, 'client_id', p_client_id,
        'modules', jsonb_build_object('attendance_workforce', v_attendance, 'payroll', v_payroll, 'task_management', v_tasks, 'mom', v_mom));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.set_client_module_subscriptions_atomic(UUID, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_client_module_subscriptions_atomic(UUID, JSONB, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.guard_user_profile_privilege_escalation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
    v_caller_role TEXT;
    v_caller_client_id UUID;
    v_caller_uid UUID;
    v_is_owner BOOLEAN;
    v_is_verified_avencis_emp BOOLEAN := FALSE;
BEGIN
    v_caller_uid := auth.uid();
    IF v_caller_uid IS NULL THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    v_caller_role := public.get_user_role();
    v_caller_client_id := public.get_user_client_id();
    v_is_owner := public.is_system_owner();

    IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.employee_id IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.employees e
            JOIN public.clients c ON c.id = e.client_id
            WHERE e.id = NEW.employee_id AND c.is_internal = TRUE AND e.status = 'ACTIVE'
        ) INTO v_is_verified_avencis_emp;
    END IF;

    IF v_is_owner THEN
        IF TG_OP = 'DELETE' AND OLD.id = v_caller_uid THEN
            RAISE EXCEPTION 'System owners cannot delete their own profile.' USING ERRCODE = '42501';
        END IF;
        RETURN COALESCE(NEW, OLD);
    END IF;

    IF TG_OP = 'INSERT' AND NEW.is_system_owner = TRUE THEN
        RAISE EXCEPTION 'Only a System Owner can create system owner accounts.' USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.is_system_owner IS DISTINCT FROM OLD.is_system_owner THEN
        RAISE EXCEPTION 'Only a System Owner can alter system owner privileges.' USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'DELETE' AND OLD.is_system_owner = TRUE THEN
        RAISE EXCEPTION 'Only a System Owner can delete a system owner account.' USING ERRCODE = '42501';
    END IF;

    IF v_caller_role = 'super_admin' THEN
        IF TG_OP = 'INSERT' THEN
            IF (NEW.role = 'super_admin' OR NEW.is_avencis_staff = TRUE) AND NOT v_is_verified_avencis_emp THEN
                RAISE EXCEPTION 'Operational Super Admins can only grant super_admin access to verified active Avencis employees.' USING ERRCODE = '42501';
            END IF;
            RETURN NEW;
        ELSIF TG_OP = 'UPDATE' THEN
            IF OLD.id = v_caller_uid AND (NEW.role IS DISTINCT FROM OLD.role OR NEW.is_avencis_staff IS DISTINCT FROM OLD.is_avencis_staff) THEN
                RAISE EXCEPTION 'Operational Super Admins cannot alter their own role privileges.' USING ERRCODE = '42501';
            END IF;
            IF (NEW.role = 'super_admin' OR NEW.is_avencis_staff = TRUE) AND NOT (OLD.role = 'super_admin' OR v_is_verified_avencis_emp) THEN
                RAISE EXCEPTION 'Unrestricted role escalation requires System Owner or verified active Avencis employment.' USING ERRCODE = '42501';
            END IF;
            IF OLD.role = 'super_admin' AND NEW.role IS DISTINCT FROM OLD.role THEN
                RAISE EXCEPTION 'Only a System Owner can demote an existing Super Admin account.' USING ERRCODE = '42501';
            END IF;
            RETURN NEW;
        ELSIF TG_OP = 'DELETE' THEN
            IF OLD.role = 'super_admin' THEN
                RAISE EXCEPTION 'Only a System Owner can delete a Super Admin profile.' USING ERRCODE = '42501';
            END IF;
            RETURN OLD;
        END IF;
    END IF;

    IF v_caller_role = 'client_admin' THEN
        IF TG_OP = 'INSERT' THEN
            IF NEW.role = 'super_admin' OR NEW.is_avencis_staff = TRUE THEN
                RAISE EXCEPTION 'Client admins cannot create super_admin or Avencis staff profiles.' USING ERRCODE = '42501';
            END IF;
            IF NEW.client_id IS DISTINCT FROM v_caller_client_id THEN
                RAISE EXCEPTION 'Client admins can only create profiles within their own client tenant.' USING ERRCODE = '42501';
            END IF;
            RETURN NEW;
        ELSIF TG_OP = 'UPDATE' THEN
            IF OLD.role = 'super_admin' OR NEW.role = 'super_admin' OR NEW.is_avencis_staff = TRUE THEN
                RAISE EXCEPTION 'Client admins cannot modify or grant super_admin roles.' USING ERRCODE = '42501';
            END IF;
            IF OLD.client_id IS DISTINCT FROM v_caller_client_id OR NEW.client_id IS DISTINCT FROM v_caller_client_id THEN
                RAISE EXCEPTION 'Client admins cannot transfer profiles across client tenants.' USING ERRCODE = '42501';
            END IF;
            IF OLD.id = v_caller_uid AND (NEW.role IS DISTINCT FROM OLD.role OR NEW.client_id IS DISTINCT FROM OLD.client_id) THEN
                RAISE EXCEPTION 'Administrators cannot alter their own role or tenant.' USING ERRCODE = '42501';
            END IF;
            RETURN NEW;
        ELSIF TG_OP = 'DELETE' THEN
            IF OLD.role = 'super_admin' OR OLD.is_system_owner = TRUE THEN
                RAISE EXCEPTION 'Client admins cannot delete super_admin profiles.' USING ERRCODE = '42501';
            END IF;
            IF OLD.client_id IS DISTINCT FROM v_caller_client_id THEN
                RAISE EXCEPTION 'Client admins can only delete profiles within their own client tenant.' USING ERRCODE = '42501';
            END IF;
            IF OLD.id = v_caller_uid THEN
                RAISE EXCEPTION 'Administrators cannot delete their own profile.' USING ERRCODE = '42501';
            END IF;
            RETURN OLD;
        END IF;
    END IF;

    IF TG_OP = 'UPDATE' AND OLD.id = v_caller_uid THEN
        IF NEW.role IS DISTINCT FROM OLD.role OR NEW.client_id IS DISTINCT FROM OLD.client_id OR NEW.employee_id IS DISTINCT FROM OLD.employee_id
           OR NEW.is_system_owner IS DISTINCT FROM OLD.is_system_owner OR NEW.is_avencis_staff IS DISTINCT FROM OLD.is_avencis_staff OR NEW.id IS DISTINCT FROM OLD.id THEN
            RAISE EXCEPTION 'Users cannot alter protected role, tenant, employee linkage, or privilege flags.' USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Unauthorized profile modification.' USING ERRCODE = '42501';
END;
$function$;
