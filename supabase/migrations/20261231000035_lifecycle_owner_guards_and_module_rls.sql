-- ==============================================================================
-- MIGRATION 35: Employee Lifecycle Sync, System Owner Purge Gate, & Module RLS
-- Applied via Supabase MCP parts:
--   lifecycle_owner_guards_part1_rpc
--   lifecycle_owner_guards_part2_provision_purge
--   lifecycle_owner_guards_part3_emp_trigger
--   lifecycle_owner_guards_part4_purge_gate
--   lifecycle_owner_guards_part5_att_exit_guard
--   lifecycle_owner_guards_part6_recurrence_guards
--   lifecycle_owner_guards_part7a_wfm_rls
--   lifecycle_owner_guards_part7b_payroll_task_rls
-- ==============================================================================

-- 1. Privilege escalation guard with internal lifecycle trigger gate (pg_trigger_depth >= 2)
CREATE OR REPLACE FUNCTION public.guard_user_profile_privilege_escalation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'auth', 'pg_temp' AS $$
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
    IF current_setting('avencis.system_lifecycle_op', true) = 'true' AND pg_trigger_depth() >= 2 THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    v_caller_role := public.get_user_role();
    v_caller_client_id := public.get_user_client_id();
    v_is_owner := public.is_system_owner();

    IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.employee_id IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.employees e JOIN public.clients c ON c.id = e.client_id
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
$$;

CREATE OR REPLACE FUNCTION public.sync_employee_lifecycle_to_profile()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_is_internal BOOLEAN := FALSE;
BEGIN
    SELECT COALESCE(is_internal, FALSE) INTO v_is_internal FROM public.clients WHERE id = NEW.client_id;
    PERFORM set_config('avencis.system_lifecycle_op', 'true', true);
    IF NEW.status IN ('TERMINATED', 'SUSPENDED') THEN
        UPDATE public.user_profiles
        SET is_active = FALSE,
            is_avencis_staff = CASE WHEN NEW.status = 'TERMINATED' AND NOT is_system_owner THEN FALSE ELSE is_avencis_staff END,
            updated_at = NOW()
        WHERE employee_id = NEW.id;
    ELSIF NEW.status IN ('ACTIVE', 'ON_NOTICE') THEN
        UPDATE public.user_profiles
        SET is_active = TRUE,
            is_avencis_staff = CASE WHEN v_is_internal THEN TRUE ELSE is_avencis_staff END,
            role = CASE WHEN v_is_internal THEN 'super_admin' ELSE role END,
            updated_at = NOW()
        WHERE employee_id = NEW.id;
    END IF;
    PERFORM set_config('avencis.system_lifecycle_op', 'false', true);
    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_sync_employee_lifecycle_to_profile ON public.employees;
CREATE TRIGGER trg_sync_employee_lifecycle_to_profile
AFTER INSERT OR UPDATE OF status, client_id ON public.employees
FOR EACH ROW EXECUTE FUNCTION public.sync_employee_lifecycle_to_profile();

-- 2. Provision user account auto-promotes active internal Avencis staff
CREATE OR REPLACE FUNCTION public.provision_user_account(p_email text, p_password text, p_full_name text, p_role text, p_client_id uuid DEFAULT NULL::uuid, p_employee_id uuid DEFAULT NULL::uuid, p_must_change_password boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_user_id uuid;
  v_caller_role text;
  v_caller_client_id uuid;
  v_is_avencis_emp boolean := false;
  v_eff_role text := p_role;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    SELECT role, client_id INTO v_caller_role, v_caller_client_id FROM public.user_profiles WHERE id = auth.uid();
    IF public.is_platform_super_admin() THEN NULL;
    ELSIF v_caller_role IN ('client_admin', 'hr_admin') THEN
      IF p_role = 'super_admin' THEN RAISE EXCEPTION 'Permission Denied: Cannot provision super_admin user.'; END IF;
      IF p_client_id IS DISTINCT FROM v_caller_client_id THEN RAISE EXCEPTION 'Permission Denied: Cannot provision user for external organization.'; END IF;
    ELSE
      RAISE EXCEPTION 'Permission Denied: Insufficient privileges to provision user accounts.';
    END IF;
  END IF;

  IF p_email IS NULL OR p_email NOT LIKE '%@%.%' THEN RAISE EXCEPTION 'A valid email address is required.'; END IF;
  IF p_password IS NULL OR length(p_password) < 6 THEN RAISE EXCEPTION 'Initial password must be at least 6 characters.'; END IF;
  IF p_role NOT IN ('super_admin', 'client_admin', 'hr_admin', 'payroll_admin', 'client_manager', 'location_manager', 'employee') THEN
    RAISE EXCEPTION 'Invalid role specified: %', p_role;
  END IF;

  IF p_employee_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.employees e JOIN public.clients c ON c.id = e.client_id
      WHERE e.id = p_employee_id AND c.is_internal = TRUE AND e.status = 'ACTIVE'
    ) INTO v_is_avencis_emp;
  ELSIF p_client_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.clients c WHERE c.id = p_client_id AND c.is_internal = TRUE
    ) INTO v_is_avencis_emp;
  END IF;

  IF v_is_avencis_emp THEN
    v_eff_role := 'super_admin';
  END IF;

  SELECT id INTO v_user_id FROM auth.users WHERE lower(email) = lower(p_email);
  IF v_user_id IS NULL THEN
    v_user_id := gen_random_uuid();
    INSERT INTO auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous
    ) VALUES (
      '00000000-0000-0000-0000-000000000000', v_user_id, 'authenticated', 'authenticated',
      lower(p_email), crypt(p_password, gen_salt('bf')), now(),
      '', '', '', '', '', '', '', '',
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', p_full_name, 'role', v_eff_role),
      now(), now(), false, false
    );
    INSERT INTO auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    VALUES (v_user_id, v_user_id::text, v_user_id, jsonb_build_object('sub', v_user_id, 'email', lower(p_email)), 'email', now(), now(), now());
  ELSE
    UPDATE auth.users
    SET encrypted_password = crypt(p_password, gen_salt('bf')),
        email_confirmed_at = COALESCE(email_confirmed_at, now()),
        confirmation_token = COALESCE(confirmation_token, ''),
        recovery_token = COALESCE(recovery_token, ''),
        email_change_token_new = COALESCE(email_change_token_new, ''),
        email_change = COALESCE(email_change, ''),
        raw_user_meta_data = raw_user_meta_data || jsonb_build_object('full_name', p_full_name, 'role', v_eff_role),
        updated_at = now()
    WHERE id = v_user_id;
  END IF;

  INSERT INTO public.user_profiles (id, email, full_name, role, client_id, employee_id, is_active, is_avencis_staff, must_change_password, created_at, updated_at)
  VALUES (v_user_id, lower(p_email), p_full_name, v_eff_role, p_client_id, p_employee_id, true, v_is_avencis_emp, COALESCE(p_must_change_password, false), now(), now())
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email, full_name = EXCLUDED.full_name, role = EXCLUDED.role,
    client_id = EXCLUDED.client_id, employee_id = EXCLUDED.employee_id,
    is_active = true, is_avencis_staff = EXCLUDED.is_avencis_staff OR public.user_profiles.is_system_owner,
    must_change_password = COALESCE(p_must_change_password, false), updated_at = now();

  RETURN jsonb_build_object(
    'success', true, 'user_id', v_user_id, 'email', lower(p_email),
    'role', v_eff_role, 'is_avencis_staff', v_is_avencis_emp,
    'client_id', p_client_id, 'employee_id', p_employee_id,
    'must_change_password', COALESCE(p_must_change_password, false)
  );
END;
$function$;

-- 3. Restrict permanent wipe strictly to System Owners
CREATE OR REPLACE FUNCTION public.superadmin_purge_user_completely(p_user_id uuid DEFAULT NULL::uuid, p_employee_id uuid DEFAULT NULL::uuid, p_confirmation_name text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
    v_caller_uid UUID;
    v_caller_role TEXT;
    v_caller_emp_id UUID;
    v_target_user_id UUID := p_user_id;
    v_target_emp_id UUID := p_employee_id;
    v_user_email TEXT;
    v_user_full_name TEXT;
    v_emp_email TEXT;
    v_emp_full_name TEXT;
    v_trimmed_confirm TEXT := btrim(COALESCE(p_confirmation_name, ''));
    v_name_matches BOOLEAN := FALSE;
    v_affected_run_ids VARCHAR(100)[];
    v_deleted_events INT := 0;
    v_deleted_attendance INT := 0;
    v_deleted_corrections INT := 0;
    v_deleted_leaves INT := 0;
    v_deleted_payroll_items INT := 0;
    v_deleted_payslips INT := 0;
    v_deleted_audits INT := 0;
BEGIN
    -- Step 1: Strict Super Admin Authorization
    v_caller_uid := auth.uid();
    IF v_caller_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required to perform user purge.'
            USING ERRCODE = '42501';
    END IF;

    v_caller_role := public.get_user_role();
    v_caller_emp_id := public.get_user_employee_id();

    IF NOT public.is_system_owner() THEN
        RAISE EXCEPTION 'Permission Denied: Only an active System Owner can permanently wipe users and history.'
            USING ERRCODE = '42501';
    END IF;

    IF v_target_user_id IS NULL AND v_target_emp_id IS NULL THEN
        RAISE EXCEPTION 'At least one target identifier (user_id or employee_id) must be provided.'
            USING ERRCODE = '22023';
    END IF;

    -- Step 2: Cross-resolve linked User Profile and Employee Profile
    IF v_target_user_id IS NOT NULL THEN
        SELECT email, full_name, employee_id
        INTO v_user_email, v_user_full_name, v_target_emp_id
        FROM public.user_profiles
        WHERE id = v_target_user_id;

        IF NOT FOUND THEN
            -- Fallback check in auth.users in case profile row is already missing
            SELECT email, COALESCE(raw_user_meta_data->>'full_name', email)
            INTO v_user_email, v_user_full_name
            FROM auth.users
            WHERE id = v_target_user_id;
        END IF;

        -- Preserve caller-supplied employee_id if profile didn't have one linked
        IF v_target_emp_id IS NULL AND p_employee_id IS NOT NULL THEN
            v_target_emp_id := p_employee_id;
        END IF;

        -- Fallback employee lookup by matching email
        IF v_target_emp_id IS NULL AND v_user_email IS NOT NULL THEN
            SELECT id INTO v_target_emp_id
            FROM public.employees
            WHERE lower(email) = lower(v_user_email)
            LIMIT 1;
        END IF;
    END IF;

    IF v_target_emp_id IS NOT NULL THEN
        SELECT email, btrim(COALESCE(first_name, '') || ' ' || COALESCE(last_name, ''))
        INTO v_emp_email, v_emp_full_name
        FROM public.employees
        WHERE id = v_target_emp_id;

        -- Resolve linked user_profile if purge started from Employee Directory / Profile
        IF v_target_user_id IS NULL THEN
            SELECT id, email, full_name
            INTO v_target_user_id, v_user_email, v_user_full_name
            FROM public.user_profiles
            WHERE employee_id = v_target_emp_id
               OR (v_emp_email IS NOT NULL AND lower(email) = lower(v_emp_email))
            LIMIT 1;
        END IF;
    END IF;

    IF v_user_full_name IS NULL AND v_emp_full_name IS NULL THEN
        RAISE EXCEPTION 'Target user or employee record not found.'
            USING ERRCODE = 'P0002';
    END IF;

    -- Step 3: Anti-self-purge guard
    IF v_target_user_id IS NOT NULL AND v_target_user_id = v_caller_uid THEN
        RAISE EXCEPTION 'Safety Guard: You cannot permanently delete your own active Super Admin account.'
            USING ERRCODE = '42501';
    END IF;
    IF v_target_emp_id IS NOT NULL AND v_caller_emp_id IS NOT NULL AND v_target_emp_id = v_caller_emp_id THEN
        RAISE EXCEPTION 'Safety Guard: You cannot permanently delete your own linked employee record.'
            USING ERRCODE = '42501';
    END IF;

    -- Step 4: Exact Name Confirmation Verification
    IF v_trimmed_confirm = '' THEN
        RAISE EXCEPTION 'Confirmation name is required to permanently wipe this user.'
            USING ERRCODE = '22023';
    END IF;

    IF (v_user_full_name IS NOT NULL AND v_trimmed_confirm = btrim(v_user_full_name))
       OR (v_emp_full_name IS NOT NULL AND v_trimmed_confirm = btrim(v_emp_full_name)) THEN
        v_name_matches := TRUE;
    END IF;

    IF NOT v_name_matches THEN
        RAISE EXCEPTION 'Confirmation name mismatch. Please type the exact full name to confirm permanent deletion.'
            USING ERRCODE = '22023';
    END IF;

    -- Step 5: Enable transaction-local purge flag for immutability guards
    PERFORM set_config('avencis.allow_superadmin_purge', 'true', true);

    -- Step 6: Wipe Audit Logs tied to this user/employee email or target ID
    DELETE FROM public.audit_logs
    WHERE (v_target_emp_id IS NOT NULL AND target_id = v_target_emp_id::text)
       OR (v_target_user_id IS NOT NULL AND target_id = v_target_user_id::text)
       OR (v_user_email IS NOT NULL AND lower(actor_email) = lower(v_user_email))
       OR (v_emp_email IS NOT NULL AND lower(actor_email) = lower(v_emp_email));
    GET DIAGNOSTICS v_deleted_audits = ROW_COUNT;

    -- Step 7: Wipe Employee History & Record (if employee record exists)
    IF v_target_emp_id IS NOT NULL THEN
        -- Capture payroll run IDs so totals stay accurate after wiping line items
        SELECT ARRAY_AGG(DISTINCT run_id)
        INTO v_affected_run_ids
        FROM public.payroll_items
        WHERE employee_id = v_target_emp_id;

        DELETE FROM public.payslips WHERE employee_id = v_target_emp_id;
        GET DIAGNOSTICS v_deleted_payslips = ROW_COUNT;

        DELETE FROM public.payroll_items WHERE employee_id = v_target_emp_id;
        GET DIAGNOSTICS v_deleted_payroll_items = ROW_COUNT;

        -- Recalculate affected payroll runs so aggregate figures remain accurate
        IF v_affected_run_ids IS NOT NULL THEN
            UPDATE public.payroll_runs pr
            SET
                total_employees = COALESCE((SELECT COUNT(*) FROM public.payroll_items pi WHERE pi.run_id = pr.id), 0),
                total_gross = COALESCE((SELECT SUM(gross_earned) FROM public.payroll_items pi WHERE pi.run_id = pr.id), 0),
                total_deductions = COALESCE((SELECT SUM(total_deductions) FROM public.payroll_items pi WHERE pi.run_id = pr.id), 0),
                total_net = COALESCE((SELECT SUM(net_salary) FROM public.payroll_items pi WHERE pi.run_id = pr.id), 0)
            WHERE pr.id = ANY(v_affected_run_ids);
        END IF;

        DELETE FROM public.attendance_events WHERE employee_id = v_target_emp_id;
        GET DIAGNOSTICS v_deleted_events = ROW_COUNT;

        DELETE FROM public.attendance_corrections WHERE employee_id = v_target_emp_id;
        GET DIAGNOSTICS v_deleted_corrections = ROW_COUNT;

        DELETE FROM public.daily_attendance_records WHERE employee_id = v_target_emp_id;
        GET DIAGNOSTICS v_deleted_attendance = ROW_COUNT;

        DELETE FROM public.leave_requests WHERE employee_id = v_target_emp_id;
        GET DIAGNOSTICS v_deleted_leaves = ROW_COUNT;

        DELETE FROM public.leave_balances WHERE employee_id = v_target_emp_id;
        DELETE FROM public.employee_salary_structures WHERE employee_id = v_target_emp_id;
        DELETE FROM public.employee_bank_details WHERE employee_id = v_target_emp_id;

        -- Nullify cross-references
        UPDATE public.departments SET head_employee_id = NULL WHERE head_employee_id = v_target_emp_id;
        UPDATE public.employees SET manager_id = NULL WHERE manager_id = v_target_emp_id;
        UPDATE public.user_profiles SET employee_id = NULL WHERE employee_id = v_target_emp_id;

        -- Delete core employee row
        DELETE FROM public.employees WHERE id = v_target_emp_id;
    END IF;

    -- Step 8: Wipe User Account & Auth Credentials (if user account exists)
    IF v_target_user_id IS NOT NULL THEN
        UPDATE public.attendance_corrections SET reviewed_by = NULL WHERE reviewed_by = v_target_user_id;
        UPDATE public.leave_requests SET reviewed_by = NULL WHERE reviewed_by = v_target_user_id;
        DELETE FROM public.user_work_locations WHERE user_id = v_target_user_id;
        DELETE FROM public.user_profiles WHERE id = v_target_user_id;
        DELETE FROM auth.users WHERE id = v_target_user_id;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'purged_user_id', v_target_user_id,
        'purged_employee_id', v_target_emp_id,
        'deleted_counts', jsonb_build_object(
            'attendance_events', v_deleted_events,
            'daily_attendance', v_deleted_attendance,
            'corrections', v_deleted_corrections,
            'leave_requests', v_deleted_leaves,
            'payroll_items', v_deleted_payroll_items,
            'payslips', v_deleted_payslips,
            'audit_logs', v_deleted_audits
        )
    );
END;
$function$;

-- 4. Attendance override guard blocking post-exit edits
CREATE OR REPLACE FUNCTION public.superadmin_correct_attendance_atomic(p_employee_id uuid, p_date date, p_new_status text, p_reason text, p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
    v_uid UUID := auth.uid();
    v_actor_name TEXT := 'Super Admin';
    v_actor_email TEXT := 'system@avencis.com';
    v_actor_role TEXT := 'super_admin';
    v_emp RECORD;
    v_existing RECORD;
    v_prev_status TEXT := 'UNMARKED';
    v_ist_today DATE := (NOW() AT TIME ZONE 'Asia/Kolkata')::DATE;
    v_corr_id UUID := gen_random_uuid();
    v_rec_id UUID;
    v_updated_at TIMESTAMPTZ;
    v_reason TEXT := btrim(COALESCE(p_reason, ''));
    v_loc_name TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED: Valid session required.' USING ERRCODE = '42501';
    END IF;
    IF NOT public.is_platform_super_admin() THEN
        RAISE EXCEPTION 'FORBIDDEN: Only Avencis Super Admins can override attendance from the Master Panel.' USING ERRCODE = '42501';
    END IF;
    IF v_reason = '' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Correction reason is mandatory.' USING ERRCODE = '22023';
    END IF;
    IF p_new_status NOT IN ('PRESENT', 'ABSENT', 'WORK_FROM_HOME', 'HALF_DAY', 'LATE', 'ON_DUTY', 'PAID_LEAVE', 'UNPAID_LEAVE', 'WEEKLY_OFF', 'HOLIDAY') THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Unsupported attendance status: %', p_new_status USING ERRCODE = '22023';
    END IF;

    SELECT full_name, email, role INTO v_actor_name, v_actor_email, v_actor_role
    FROM public.user_profiles WHERE id = v_uid;

    SELECT id, client_id, legal_entity_id, first_name, last_name, joining_date, last_working_day, status
    INTO v_emp FROM public.employees WHERE id = p_employee_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'EMPLOYEE_NOT_FOUND: Employee record does not exist.' USING ERRCODE = 'P0002';
    END IF;
    IF NOT public.is_client_module_enabled(v_emp.client_id, 'attendance_workforce') THEN
        RAISE EXCEPTION 'MODULE_DISABLED: Attendance module is disabled for this client.' USING ERRCODE = '42501';
    END IF;
    IF p_date > v_ist_today AND p_new_status IN ('ABSENT', 'LATE', 'HALF_DAY') THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Future dates cannot be marked absent, late, or half-day.' USING ERRCODE = '22023';
    END IF;
    IF v_emp.last_working_day IS NOT NULL AND p_date > v_emp.last_working_day THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Attendance cannot be modified after employee last working day (%).', v_emp.last_working_day USING ERRCODE = '22023';
    END IF;
    IF p_date < v_emp.joining_date THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Attendance cannot be modified prior to employee joining date (%).', v_emp.joining_date USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.payroll_runs
        WHERE client_id = v_emp.client_id
          AND period_month = EXTRACT(MONTH FROM p_date)::INT
          AND period_year = EXTRACT(YEAR FROM p_date)::INT
          AND (legal_entity_id = v_emp.legal_entity_id OR legal_entity_id IS NULL)
          AND status = 'locked'
    ) THEN
        RAISE EXCEPTION 'PAYROLL_LOCKED: Payroll for %/% is finalized and locked. Reopen payroll before altering attendance.',
            EXTRACT(MONTH FROM p_date)::INT, EXTRACT(YEAR FROM p_date)::INT USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_existing
    FROM public.daily_attendance_records
    WHERE employee_id = p_employee_id AND date = p_date
    FOR UPDATE;

    IF FOUND THEN
        v_prev_status := v_existing.status;
        IF p_expected_updated_at IS NOT NULL AND v_existing.updated_at IS DISTINCT FROM p_expected_updated_at THEN
            RAISE EXCEPTION 'CONCURRENCY_CONFLICT: Attendance cell was modified concurrently by another administrator. Please refresh.' USING ERRCODE = '40001';
        END IF;
        v_loc_name := CASE WHEN p_new_status = 'WORK_FROM_HOME' THEN COALESCE(v_existing.location_name, 'Work From Home') ELSE v_existing.location_name END;
    ELSE
        v_loc_name := CASE WHEN p_new_status = 'WORK_FROM_HOME' THEN 'Work From Home' ELSE NULL END;
    END IF;

    INSERT INTO public.attendance_corrections (
        id, client_id, employee_id, date,
        original_check_in, original_check_out,
        requested_check_in, requested_check_out,
        reason, manager_remarks, status,
        reviewed_by, reviewed_at,
        correction_source, previous_status, new_status
    ) VALUES (
        v_corr_id, v_emp.client_id, p_employee_id, p_date,
        v_existing.check_in_time, v_existing.check_out_time,
        COALESCE(v_existing.check_in_time, '--:--'), COALESCE(v_existing.check_out_time, '--:--'),
        v_reason, 'Master Attendance Panel Override by ' || COALESCE(v_actor_name, 'Super Admin'), 'APPROVED',
        v_uid, NOW(),
        'MASTER_PANEL_OVERRIDE', v_prev_status, p_new_status
    );

    INSERT INTO public.daily_attendance_records (
        client_id, employee_id, date,
        check_in_time, check_out_time, total_hours,
        status, location_name, is_regularised,
        correction_source, last_corrected_by, last_corrected_at, correction_reason
    ) VALUES (
        v_emp.client_id, p_employee_id, p_date,
        v_existing.check_in_time, v_existing.check_out_time, v_existing.total_hours,
        p_new_status, v_loc_name, TRUE,
        'MASTER_PANEL_OVERRIDE', v_uid, NOW(), v_reason
    )
    ON CONFLICT (employee_id, date) DO UPDATE SET
        status = EXCLUDED.status,
        location_name = EXCLUDED.location_name,
        is_regularised = TRUE,
        correction_source = 'MASTER_PANEL_OVERRIDE',
        last_corrected_by = v_uid,
        last_corrected_at = NOW(),
        correction_reason = v_reason,
        updated_at = NOW()
    RETURNING id, updated_at INTO v_rec_id, v_updated_at;

    INSERT INTO public.audit_logs (
        id, client_id, actor_name, actor_email, actor_role, action,
        target_entity, target_id, details, ip_address, severity
    ) VALUES (
        'audit-att-' || replace(gen_random_uuid()::text, '-', ''),
        v_emp.client_id,
        COALESCE(v_actor_name, 'Super Admin'),
        COALESCE(v_actor_email, 'system@avencis.com'),
        COALESCE(v_actor_role, 'super_admin'),
        'ATTENDANCE_MASTER_CORRECTION',
        'daily_attendance_records',
        v_rec_id::text,
        format('%s %s (%s): %s -> %s | Reason: %s', v_emp.first_name, v_emp.last_name, p_date::text, v_prev_status, p_new_status, v_reason),
        'app-client',
        'warning'
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'record_id', v_rec_id,
        'correction_id', v_corr_id,
        'employee_id', p_employee_id,
        'date', p_date,
        'previous_status', v_prev_status,
        'new_status', p_new_status,
        'updated_at', v_updated_at
    );
END;
$function$;

-- 5. Recurrence personal privacy & module guards
CREATE OR REPLACE FUNCTION public.complete_task_occurrence_atomic(p_task_id uuid DEFAULT NULL::uuid, p_occurrence_id uuid DEFAULT NULL::uuid, p_notes text DEFAULT NULL::text, p_as_of_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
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

    IF v_rule.context_type = 'personal' OR v_rule.visibility = 'private_personal' THEN
        IF v_rule.created_by IS DISTINCT FROM v_uid AND v_rule.assignee_user_id IS DISTINCT FROM v_uid AND (v_emp_id IS NULL OR v_occ.assignee_id IS DISTINCT FROM v_emp_id) THEN
            RAISE EXCEPTION 'Personal recurring responsibilities are private to their owner.' USING ERRCODE = '42501';
        END IF;
    END IF;
    IF NOT public.is_platform_super_admin() THEN
        IF v_rule.context_type = 'avencis' OR v_rule.visibility = 'avencis_internal' THEN
            RAISE EXCEPTION 'Forbidden: Internal Avencis task.' USING ERRCODE = '42501';
        END IF;
        IF NOT public.is_client_module_enabled(v_occ.client_id, 'task_management') THEN
            RAISE EXCEPTION 'MODULE_DISABLED: Task Management module is disabled.' USING ERRCODE = '42501';
        END IF;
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
            SET status_key = 'in_review', approval_status = 'pending', updated_at = NOW()
            WHERE id = v_occ.task_id;

            UPDATE public.task_occurrences
            SET status = 'in_review', approval_status = 'pending',
                notes = COALESCE(p_notes, notes), updated_at = NOW()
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

    IF v_rule.schedule_status = 'active' THEN
        v_anchor := CASE
            WHEN v_rule.schedule_mode = 'from_completion' THEN v_today
            ELSE COALESCE(v_occ.period_end, v_occ.occurrence_date)
        END;

        SELECT * INTO v_next_win FROM public.calculate_occurrence_window(v_rule, v_anchor, FALSE);

        IF v_next_win.occ_date IS NOT NULL AND v_next_win.occ_key <> v_occ.occurrence_key THEN
            UPDATE public.task_recurrence_rules
            SET next_occurrence_date = v_next_win.occ_date, updated_at = NOW()
            WHERE id = v_rule.id;

            IF v_next_win.period_start <= v_today AND NOT v_approval_submitted THEN
                v_next_occ_id := public._materialize_occurrence_internal(
                    v_rule, v_next_win.occ_date, v_next_win.occ_key, v_next_win.period_start, v_next_win.period_end
                );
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
$function$;

CREATE OR REPLACE FUNCTION public.manage_recurrence_schedule_atomic(p_rule_id uuid, p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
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

    IF v_rule.context_type = 'personal' OR v_rule.visibility = 'private_personal' THEN
        IF v_rule.created_by IS DISTINCT FROM v_uid AND v_rule.assignee_user_id IS DISTINCT FROM v_uid THEN
            RAISE EXCEPTION 'Personal recurring schedules can only be managed by their owner.' USING ERRCODE = '42501';
        END IF;
    END IF;
    IF NOT public.is_platform_super_admin() THEN
        IF v_rule.context_type = 'avencis' OR v_rule.visibility = 'avencis_internal' THEN
            RAISE EXCEPTION 'Forbidden: Internal Avencis schedule.' USING ERRCODE = '42501';
        END IF;
        IF NOT public.is_client_module_enabled(v_rule.client_id, 'task_management') THEN
            RAISE EXCEPTION 'MODULE_DISABLED: Task Management module is disabled.' USING ERRCODE = '42501';
        END IF;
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
        SET schedule_status = 'paused', is_active = FALSE, paused_at = NOW(),
            paused_until = v_paused_until, paused_periods_remaining = v_periods,
            version = version + 1, updated_at = NOW()
        WHERE id = p_rule_id;

        v_notif_title := 'Recurring Schedule Paused';
        v_notif_msg := v_rule.title || COALESCE(' until ' || v_paused_until::text, ' indefinitely.');

    ELSIF p_action = 'resume' THEN
        UPDATE public.task_recurrence_rules
        SET schedule_status = 'active', is_active = TRUE, paused_at = NULL,
            paused_until = NULL, paused_periods_remaining = NULL,
            version = version + 1, updated_at = NOW()
        WHERE id = p_rule_id RETURNING * INTO v_rule;

        SELECT * INTO v_win FROM public.calculate_occurrence_window(v_rule, v_today, TRUE);
        IF v_win.occ_date IS NOT NULL THEN
            UPDATE public.task_recurrence_rules SET next_occurrence_date = v_win.occ_date WHERE id = p_rule_id;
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
        SET schedule_status = 'discontinued', is_active = FALSE, discontinued_at = NOW(),
            discontinued_by = v_uid, version = version + 1, updated_at = NOW()
        WHERE id = p_rule_id;

        UPDATE public.task_occurrences
        SET status = 'cancelled', updated_at = NOW()
        WHERE recurrence_rule_id = p_rule_id AND status IN ('scheduled', 'pending') AND period_start > v_today;

        v_notif_title := 'Recurring Schedule Discontinued';
        v_notif_msg := v_rule.title || ' has been permanently stopped.';

    ELSIF p_action = 'archive' THEN
        UPDATE public.task_recurrence_rules
        SET schedule_status = 'archived', is_active = FALSE, archived_at = NOW(), version = version + 1, updated_at = NOW()
        WHERE id = p_rule_id;

    ELSIF p_action = 'soft_delete' THEN
        UPDATE public.task_recurrence_rules
        SET schedule_status = 'deleted', is_active = FALSE, deleted_at = NOW(), version = version + 1, updated_at = NOW()
        WHERE id = p_rule_id;

    ELSIF p_action = 'edit_schedule' THEN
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
            version = version + 1, updated_at = NOW()
        WHERE id = p_rule_id RETURNING * INTO v_rule;

        UPDATE public.task_occurrences o
        SET assignee_id = v_rule.primary_assignee_id,
            assignee_name_snapshot = (SELECT e.first_name || ' ' || e.last_name FROM public.employees e WHERE e.id = v_rule.primary_assignee_id),
            scheduled_time = v_rule.scheduled_time, updated_at = NOW()
        WHERE o.recurrence_rule_id = p_rule_id AND o.status IN ('scheduled', 'pending') AND NOT o.is_edited_single;

        UPDATE public.tasks t
        SET title = v_rule.title, description = v_rule.description, priority = v_rule.priority,
            primary_assignee_id = v_rule.primary_assignee_id, department_id = v_rule.department_id,
            project_id = v_rule.project_id, scheduled_time = v_rule.scheduled_time,
            requires_approval = v_rule.requires_approval
        FROM public.task_occurrences o
        WHERE t.occurrence_id = o.id AND o.recurrence_rule_id = p_rule_id
          AND o.status IN ('scheduled', 'pending') AND NOT o.is_edited_single;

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
        SELECT id INTO v_assignee_uid FROM public.user_profiles
        WHERE employee_id = v_rule.primary_assignee_id AND is_active = TRUE LIMIT 1;
        IF v_assignee_uid IS NOT NULL AND v_assignee_uid <> v_uid THEN
            INSERT INTO public.task_notifications (
                client_id, recipient_user_id, event_type, title, message,
                entity_type, entity_id, deep_link, idempotency_key
            ) VALUES (
                v_rule.client_id, v_assignee_uid, 'schedule_' || p_action,
                v_notif_title, v_notif_msg, 'recurrence_rule', p_rule_id, '/tasks/recurring',
                'rec_action:' || p_rule_id::text || ':' || p_action || ':' || floor(extract(epoch from now()))::text
            ) ON CONFLICT (idempotency_key) DO NOTHING;
        END IF;
    END IF;

    PERFORM set_config('avencis.system_recurrence_op', 'false', true);
    RETURN jsonb_build_object('success', true, 'rule_id', p_rule_id, 'action', p_action);
END;
$function$;

CREATE OR REPLACE FUNCTION public.reconcile_recurring_schedules(p_client_id uuid DEFAULT NULL::uuid, p_as_of_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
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
    v_was_auto_resumed BOOLEAN := FALSE;
    v_occ_row RECORD;
BEGIN
    IF v_uid IS NOT NULL AND NOT public.is_platform_super_admin() THEN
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
        PERFORM pg_advisory_xact_lock(hashtext('rec_rule:' || v_rule.id::text));
        SELECT * INTO v_rule FROM public.task_recurrence_rules WHERE id = v_rule.id FOR UPDATE;
        v_today := COALESCE(p_as_of_date, (NOW() AT TIME ZONE COALESCE(v_rule.timezone, 'Asia/Kolkata'))::DATE);
        v_was_auto_resumed := FALSE;

        IF v_rule.schedule_status = 'paused' AND v_rule.paused_until IS NOT NULL AND v_rule.paused_until <= v_today THEN
            UPDATE public.task_recurrence_rules
            SET schedule_status = 'active', is_active = TRUE,
                paused_at = NULL, paused_until = NULL, paused_periods_remaining = NULL, updated_at = NOW()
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
                SET status = 'missed', missed_at = NOW(), updated_at = NOW()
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
                SET status = 'overdue', missed_at = COALESCE(missed_at, NOW()), updated_at = NOW()
                WHERE id = v_occ_row.id;
            END IF;
        END LOOP;

        IF v_rule.missed_policy = 'require_completion' THEN
            SELECT count(*) INTO v_blocking_pending
            FROM public.task_occurrences
            WHERE recurrence_rule_id = v_rule.id
              AND status IN ('scheduled', 'pending', 'in_progress', 'overdue', 'in_review');
            IF v_blocking_pending > 0 THEN
                CONTINUE;
            END IF;
        END IF;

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

            IF v_win.period_start <= v_today THEN
                v_occ_id := public._materialize_occurrence_internal(
                    v_rule, v_win.occ_date, v_win.occ_key, v_win.period_start, v_win.period_end
                );
                IF v_occ_id IS NULL THEN
                    EXIT;
                END IF;
                v_generated := v_generated + 1;
                v_last_date := v_win.occ_date;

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
                UPDATE public.task_recurrence_rules
                SET next_occurrence_date = v_win.occ_date,
                    last_reconciled_at = NOW(),
                    last_generation_error = NULL
                WHERE id = v_rule.id;
                EXIT;
            END IF;
        END LOOP;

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
$function$;

-- 6. WFM & Task RLS parity for is_platform_super_admin() and disabled-module API blocking
ALTER POLICY "clients_super_admin_all" ON public.clients
USING (public.is_platform_super_admin()) WITH CHECK (public.is_platform_super_admin());

ALTER POLICY "employees_super_admin_all" ON public.employees
USING (public.is_platform_super_admin()) WITH CHECK (public.is_platform_super_admin());

ALTER POLICY "daily_attendance_super_admin_all" ON public.daily_attendance_records
USING (public.is_platform_super_admin()) WITH CHECK (public.is_platform_super_admin());

ALTER POLICY "daily_attendance_employee_insert" ON public.daily_attendance_records
WITH CHECK (employee_id = get_user_employee_id() AND client_id = get_user_client_id() AND public.is_client_module_enabled(client_id, 'attendance_workforce'));

ALTER POLICY "daily_attendance_employee_update" ON public.daily_attendance_records
USING (employee_id = get_user_employee_id() AND client_id = get_user_client_id() AND public.is_client_module_enabled(client_id, 'attendance_workforce'))
WITH CHECK (employee_id = get_user_employee_id() AND client_id = get_user_client_id() AND public.is_client_module_enabled(client_id, 'attendance_workforce'));

ALTER POLICY "daily_attendance_tenant_admin_all" ON public.daily_attendance_records
USING (client_id = get_user_client_id() AND get_user_role() = ANY (ARRAY['client_admin', 'hr_admin', 'client_manager']) AND public.is_client_module_enabled(client_id, 'attendance_workforce'))
WITH CHECK (client_id = get_user_client_id() AND get_user_role() = ANY (ARRAY['client_admin', 'hr_admin', 'client_manager']) AND public.is_client_module_enabled(client_id, 'attendance_workforce'));

ALTER POLICY "corrections_super_admin_all" ON public.attendance_corrections
USING (public.is_platform_super_admin()) WITH CHECK (public.is_platform_super_admin());

ALTER POLICY "corrections_employee_apply" ON public.attendance_corrections
WITH CHECK (employee_id = get_user_employee_id() AND client_id = get_user_client_id() AND public.is_client_module_enabled(client_id, 'attendance_workforce'));

ALTER POLICY "leave_requests_super_admin_all" ON public.leave_requests
USING (public.is_platform_super_admin()) WITH CHECK (public.is_platform_super_admin());

ALTER POLICY "leave_requests_employee_insert" ON public.leave_requests
WITH CHECK (employee_id = get_user_employee_id() AND client_id = get_user_client_id() AND (status)::text = 'PENDING' AND reviewed_by IS NULL AND reviewed_at IS NULL AND public.is_client_module_enabled(client_id, 'attendance_workforce'));

ALTER POLICY "payroll_runs_admin_all" ON public.payroll_runs
USING (public.is_platform_super_admin() OR (client_id = get_user_client_id() AND get_user_role() = ANY (ARRAY['client_admin', 'payroll_admin']) AND public.is_client_module_enabled(client_id, 'payroll')))
WITH CHECK (public.is_platform_super_admin() OR (client_id = get_user_client_id() AND get_user_role() = ANY (ARRAY['client_admin', 'payroll_admin']) AND public.is_client_module_enabled(client_id, 'payroll')));

ALTER POLICY "payroll_items_admin_all" ON public.payroll_items
USING (public.is_platform_super_admin() OR (client_id = get_user_client_id() AND get_user_role() = ANY (ARRAY['client_admin', 'payroll_admin']) AND public.is_client_module_enabled(client_id, 'payroll')))
WITH CHECK (public.is_platform_super_admin() OR (client_id = get_user_client_id() AND get_user_role() = ANY (ARRAY['client_admin', 'payroll_admin']) AND public.is_client_module_enabled(client_id, 'payroll')));

ALTER POLICY "task_recurrence_insert" ON public.task_recurrence_rules
WITH CHECK (
    public.is_platform_super_admin()
    OR (
        client_id = get_user_client_id()
        AND context_type <> 'avencis'
        AND visibility <> 'avencis_internal'
        AND public.is_client_module_enabled(client_id, 'task_management')
        AND COALESCE(created_by, auth.uid()) = auth.uid()
        AND (
            is_tenant_manager_or_admin()
            OR (
                get_user_role() = 'employee'
                AND assignment_scope = 'personal'
                AND (primary_assignee_id IS NULL OR primary_assignee_id = get_user_employee_id())
            )
        )
    )
);

ALTER POLICY "tasks_insert" ON public.tasks
WITH CHECK (
    public.is_platform_super_admin()
    OR (
        client_id = get_user_client_id()
        AND context_type <> 'avencis'
        AND visibility <> 'avencis_internal'
        AND public.is_client_module_enabled(client_id, 'task_management')
        AND creator_user_id = auth.uid()
        AND (
            is_tenant_manager_or_admin()
            OR (
                get_user_role() = 'employee'
                AND assignment_scope = 'personal'
                AND (primary_assignee_id IS NULL OR primary_assignee_id = get_user_employee_id())
            )
            OR (
                get_user_role() = 'employee'
                AND COALESCE((SELECT allow_employee_task_creation FROM public.task_module_settings WHERE client_id = get_user_client_id()), true)
                AND (primary_assignee_id IS NULL OR primary_assignee_id = get_user_employee_id())
            )
        )
    )
);

-- 7. Relax cross-client employee FKs on tasks, collaborators, projects & members so Avencis staff work across clients cleanly
ALTER TABLE public.tasks
    DROP CONSTRAINT IF EXISTS fk_task_creator_emp,
    ADD CONSTRAINT fk_task_creator_emp FOREIGN KEY (creator_employee_id) REFERENCES public.employees(id) ON DELETE SET NULL;

ALTER TABLE public.task_collaborators
    DROP CONSTRAINT IF EXISTS fk_tc_emp,
    ADD CONSTRAINT fk_tc_emp FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE SET NULL;

ALTER TABLE public.task_projects
    DROP CONSTRAINT IF EXISTS fk_proj_owner,
    ADD CONSTRAINT fk_proj_owner FOREIGN KEY (owner_employee_id) REFERENCES public.employees(id) ON DELETE SET NULL;

ALTER TABLE public.task_project_members
    DROP CONSTRAINT IF EXISTS fk_pm_emp,
    ADD CONSTRAINT fk_pm_emp FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE SET NULL;
