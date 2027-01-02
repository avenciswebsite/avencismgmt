CREATE OR REPLACE FUNCTION public.superadmin_correct_attendance_atomic(
    p_employee_id uuid,
    p_date date,
    p_new_status text,
    p_reason text,
    p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
    v_uid UUID := auth.uid();
    v_actor RECORD;
    v_is_sa BOOLEAN := FALSE;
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

    SELECT role, client_id, employee_id, full_name, email
    INTO v_actor FROM public.user_profiles WHERE id = v_uid;

    v_is_sa := public.is_platform_super_admin();
    IF NOT v_is_sa AND COALESCE(v_actor.role, '') NOT IN ('client_admin', 'hr_admin', 'client_manager', 'location_manager') THEN
        RAISE EXCEPTION 'FORBIDDEN: Only Avencis Super Admins or authorized Client/Location Managers can edit the Attendance Master Panel.' USING ERRCODE = '42501';
    END IF;

    IF v_reason = '' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Correction reason is mandatory.' USING ERRCODE = '22023';
    END IF;
    IF p_new_status NOT IN ('PRESENT', 'ABSENT', 'WORK_FROM_HOME', 'HALF_DAY', 'LATE', 'ON_DUTY', 'PAID_LEAVE', 'UNPAID_LEAVE', 'WEEKLY_OFF', 'HOLIDAY') THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Unsupported attendance status: %', p_new_status USING ERRCODE = '22023';
    END IF;

    SELECT id, client_id, legal_entity_id, first_name, last_name, joining_date, last_working_day, status
    INTO v_emp FROM public.employees WHERE id = p_employee_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'EMPLOYEE_NOT_FOUND: Employee record does not exist.' USING ERRCODE = 'P0002';
    END IF;

    IF NOT v_is_sa THEN
        IF v_actor.client_id IS DISTINCT FROM v_emp.client_id THEN
            RAISE EXCEPTION 'FORBIDDEN: Cross-tenant attendance editing is prohibited.' USING ERRCODE = '42501';
        END IF;
        IF v_actor.role = 'location_manager' AND NOT public.is_employee_in_user_location(p_employee_id) THEN
            RAISE EXCEPTION 'FORBIDDEN: Location Managers may only edit attendance for employees at their assigned location.' USING ERRCODE = '42501';
        END IF;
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

    SELECT * INTO v_existing FROM public.daily_attendance_records
    WHERE employee_id = p_employee_id AND date = p_date FOR UPDATE;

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
        v_reason, 'Master Attendance Panel Edit by ' || COALESCE(v_actor.full_name, 'Manager'), 'APPROVED',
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
        COALESCE(v_actor.full_name, 'Manager'),
        COALESCE(v_actor.email, 'system@avencis.com'),
        COALESCE(v_actor.role, 'super_admin'),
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
