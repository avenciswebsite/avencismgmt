-- ==============================================================================
-- MIGRATION 24: Super Admin Complete User & History Wipe (Hard Purge RPC)
-- File: supabase/migrations/20261203000024_superadmin_complete_user_purge.sql
-- ==============================================================================
-- Purpose:
--   Grants ONLY authenticated active Super Admins the ability to permanently
--   erase a user account, linked employee profile, authentication credentials,
--   and all associated historical data (attendance, regularisations, leaves,
--   salary structures, bank details, payroll items, payslips, and audit traces).
--
-- Safety Layers:
--   1. Strict role check: public.get_user_role() = 'super_admin' (Fail-Closed).
--   2. Anti-self-purge guard: Super Admin cannot wipe their own active account.
--   3. Server-side exact-name confirmation check (p_confirmation_name).
--   4. Scoped transaction-local bypass flag ('avencis.allow_superadmin_purge')
--      for immutability triggers, verified against get_user_role() = 'super_admin'.
-- ==============================================================================

-- 1. Update immutability & lock triggers to permit Super Admin hard purge
--    ONLY inside the authorized purge transaction, while also fixing
--    BEFORE DELETE return behavior (OLD instead of NEW).

CREATE OR REPLACE FUNCTION public.guard_immutable_attendance_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    IF TG_OP = 'DELETE'
       AND current_setting('avencis.allow_superadmin_purge', true) = 'true'
       AND public.get_user_role() = 'super_admin' THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'AUDIT SECURITY VIOLATION: Raw attendance events are immutable. Deletions and updates are strictly prohibited.';
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_immutable_audit_logs()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    IF TG_OP = 'DELETE'
       AND current_setting('avencis.allow_superadmin_purge', true) = 'true'
       AND public.get_user_role() = 'super_admin' THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'AUDIT SECURITY VIOLATION: Audit log records are cryptographically protected and immutable.';
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_locked_payroll_items()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_status VARCHAR(30);
BEGIN
    IF TG_OP = 'DELETE'
       AND current_setting('avencis.allow_superadmin_purge', true) = 'true'
       AND public.get_user_role() = 'super_admin' THEN
        RETURN OLD;
    END IF;

    SELECT status INTO v_status FROM public.payroll_runs WHERE id = OLD.run_id;
    IF v_status = 'locked' THEN
        RAISE EXCEPTION 'CRITICAL SECURITY VIOLATION: Payroll items for locked run % cannot be modified or deleted.', OLD.run_id;
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_locked_payroll_modification()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    IF current_setting('avencis.allow_superadmin_purge', true) = 'true'
       AND public.get_user_role() = 'super_admin' THEN
        IF TG_OP = 'DELETE' THEN
            RETURN OLD;
        END IF;
        RETURN NEW;
    END IF;

    IF OLD.status = 'locked' THEN
        RAISE EXCEPTION 'CRITICAL SECURITY VIOLATION: Payroll run % is locked and immutable. Modifications are prohibited.', OLD.id;
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

-- 2. Super Admin Complete User & History Wipe RPC
CREATE OR REPLACE FUNCTION public.superadmin_purge_user_completely(
    p_user_id UUID DEFAULT NULL,
    p_employee_id UUID DEFAULT NULL,
    p_confirmation_name TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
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

    IF v_caller_role IS DISTINCT FROM 'super_admin' THEN
        RAISE EXCEPTION 'Permission Denied: Only an active Master Super Admin can permanently wipe users and history.'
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
$$;

REVOKE EXECUTE ON FUNCTION public.superadmin_purge_user_completely(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.superadmin_purge_user_completely(UUID, UUID, TEXT) TO authenticated, service_role;
