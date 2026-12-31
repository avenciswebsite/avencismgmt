-- ==============================================================================
-- MIGRATION 32: Attendance Master Panel, Correction Audit & Payroll Date Fix
-- Applied via Supabase MCP parts: attendance_master_part1/2/3
-- ==============================================================================

DO $$
DECLARE v_cname TEXT;
BEGIN
    SELECT conname INTO v_cname FROM pg_constraint
    WHERE conrelid = 'public.daily_attendance_records'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%status%';
    IF v_cname IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.daily_attendance_records DROP CONSTRAINT %I', v_cname);
    END IF;
END $$;

ALTER TABLE public.daily_attendance_records
    ADD CONSTRAINT daily_attendance_records_status_check
    CHECK (status IN (
        'PRESENT', 'ABSENT', 'WORK_FROM_HOME', 'HALF_DAY', 'LATE',
        'ON_DUTY', 'PAID_LEAVE', 'UNPAID_LEAVE', 'WEEKLY_OFF', 'HOLIDAY'
    ));

ALTER TABLE public.daily_attendance_records
    ADD COLUMN IF NOT EXISTS correction_source VARCHAR(40),
    ADD COLUMN IF NOT EXISTS last_corrected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS last_corrected_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS correction_reason TEXT;

ALTER TABLE public.attendance_corrections
    ADD COLUMN IF NOT EXISTS correction_source VARCHAR(40) NOT NULL DEFAULT 'EMPLOYEE_REGULARISATION',
    ADD COLUMN IF NOT EXISTS previous_status VARCHAR(30),
    ADD COLUMN IF NOT EXISTS new_status VARCHAR(30);

CREATE INDEX IF NOT EXISTS idx_daily_attendance_client_date ON public.daily_attendance_records (client_id, date, employee_id);
CREATE INDEX IF NOT EXISTS idx_attendance_corrections_client_date ON public.attendance_corrections (client_id, date, status);

CREATE OR REPLACE FUNCTION public.generate_payroll_run(p_client_id uuid, p_period_month integer, p_period_year integer, p_legal_entity_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
    v_auth_uid UUID := auth.uid();
    v_caller_role TEXT;
    v_caller_client_id UUID;
    v_client RECORD; v_legal_entity RECORD; v_policy RECORD;
    v_target_legal_entity_id UUID;
    v_start_date DATE; v_end_date DATE; v_days_in_month INT;
    v_pending_corrections INT;
    v_run_id VARCHAR(150);
    v_total_employees INT := 0; v_total_gross NUMERIC(14,2) := 0;
    v_total_deductions NUMERIC(14,2) := 0; v_total_net NUMERIC(14,2) := 0;
    v_emp RECORD; v_sal RECORD; v_loc RECORD;
    v_pt_amount NUMERIC(6,2);
    v_paid_days NUMERIC(4,1); v_unpaid_days NUMERIC(4,1);
    v_effective_divisor NUMERIC(4,1); v_proration_ratio NUMERIC(6,4);
    v_payable_base NUMERIC(12,2); v_payable_basic NUMERIC(12,2);
    v_payable_hra NUMERIC(12,2); v_payable_conveyance NUMERIC(12,2);
    v_payable_special NUMERIC(12,2); v_unpaid_deduction NUMERIC(12,2);
    v_gross_earned NUMERIC(12,2);
    v_pf_wage NUMERIC(12,2); v_pf_deduction NUMERIC(12,2); v_pf_employer NUMERIC(12,2);
    v_esic_deduction NUMERIC(12,2); v_esic_employer NUMERIC(12,2);
    v_tds_deduction NUMERIC(12,2); v_item_total_deductions NUMERIC(12,2);
    v_net_salary NUMERIC(12,2); v_item_id VARCHAR(150);
BEGIN
    IF v_auth_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED: Valid Supabase auth session is required.'; END IF;
    SELECT role, client_id INTO v_caller_role, v_caller_client_id FROM public.user_profiles WHERE id = v_auth_uid;
    IF v_caller_role IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED: User profile not found.'; END IF;
    IF v_caller_role NOT IN ('super_admin', 'client_admin', 'payroll_admin') THEN
        RAISE EXCEPTION 'FORBIDDEN: Role % lacks payroll processing authority.', v_caller_role;
    END IF;
    IF v_caller_role <> 'super_admin' AND v_caller_client_id <> p_client_id THEN
        RAISE EXCEPTION 'CROSS_TENANT_VIOLATION: Cannot process payroll for another client tenant.';
    END IF;

    SELECT * INTO v_client FROM public.clients WHERE id = p_client_id;
    IF v_client.id IS NULL THEN RAISE EXCEPTION 'CLIENT_NOT_FOUND: Client % does not exist.', p_client_id; END IF;
    IF NOT public.is_client_module_enabled(p_client_id, 'payroll') THEN
        RAISE EXCEPTION 'MODULE_DISABLED: Payroll module is not enabled for %.', v_client.name;
    END IF;
    SELECT * INTO v_policy FROM public.client_policies WHERE client_id = p_client_id;
    IF v_policy.id IS NULL OR NOT v_policy.is_configured THEN
        RAISE EXCEPTION 'POLICY_NOT_CONFIGURED: Mandatory policy configuration missing for %.', v_client.name;
    END IF;

    IF p_legal_entity_id IS NOT NULL THEN v_target_legal_entity_id := p_legal_entity_id;
    ELSE
        SELECT id INTO v_target_legal_entity_id FROM public.client_legal_entities WHERE client_id = p_client_id AND is_primary = TRUE LIMIT 1;
        IF v_target_legal_entity_id IS NULL THEN
            SELECT id INTO v_target_legal_entity_id FROM public.client_legal_entities WHERE client_id = p_client_id ORDER BY created_at ASC LIMIT 1;
        END IF;
    END IF;
    IF v_target_legal_entity_id IS NULL THEN RAISE EXCEPTION 'LEGAL_ENTITY_REQUIRED: No legal entity registered for client %.', p_client_id; END IF;
    SELECT * INTO v_legal_entity FROM public.client_legal_entities WHERE id = v_target_legal_entity_id AND client_id = p_client_id;
    IF v_legal_entity.id IS NULL THEN RAISE EXCEPTION 'LEGAL_ENTITY_NOT_FOUND: Legal entity does not belong to client.'; END IF;

    v_start_date := MAKE_DATE(p_period_year, p_period_month, 1);
    v_end_date := (v_start_date + INTERVAL '1 month - 1 day')::DATE;
    v_days_in_month := EXTRACT(DAY FROM v_end_date)::INT;

    SELECT COUNT(*) INTO v_pending_corrections
    FROM public.attendance_corrections ac
    JOIN public.employees e ON ac.employee_id = e.id
    WHERE ac.client_id = p_client_id
      AND e.legal_entity_id = v_target_legal_entity_id
      AND ac.status = 'PENDING'
      AND ac.date BETWEEN v_start_date AND v_end_date;

    IF v_pending_corrections > 0 THEN
        RAISE EXCEPTION 'ATTENDANCE_NOT_FINALIZED: Cannot process payroll. % pending regularisation request(s) remain unresolved for "%" in period %/%',
            v_pending_corrections, v_legal_entity.legal_name, p_period_month, p_period_year;
    END IF;

    v_run_id := 'payrun-' || p_client_id::text || '-' || v_target_legal_entity_id::text || '-' || p_period_month::text || '-' || p_period_year::text;
    IF EXISTS (SELECT 1 FROM public.payroll_runs WHERE id = v_run_id AND status = 'locked') THEN
        RAISE EXCEPTION 'PAYROLL_LOCKED: Payroll run % for "%" is locked.', v_run_id, v_legal_entity.legal_name;
    END IF;

    INSERT INTO public.payroll_runs (id, client_id, legal_entity_id, payroll_responsibility, period_month, period_year, total_employees, total_gross, total_deductions, total_net, status, processed_at, policy_snapshot)
    VALUES (v_run_id, p_client_id, v_target_legal_entity_id, v_legal_entity.payroll_responsibility, p_period_month, p_period_year, 0, 0, 0, 0, 'under_review', NOW(), to_jsonb(v_policy))
    ON CONFLICT (client_id, legal_entity_id, period_month, period_year) DO UPDATE SET
        payroll_responsibility = EXCLUDED.payroll_responsibility, status = 'under_review', processed_at = NOW(), policy_snapshot = EXCLUDED.policy_snapshot;

    FOR v_emp IN SELECT e.* FROM public.employees e WHERE e.client_id = p_client_id AND e.legal_entity_id = v_target_legal_entity_id AND e.status = 'ACTIVE' AND e.joining_date <= v_end_date ORDER BY e.employee_code ASC LOOP
        SELECT * INTO v_sal FROM public.employee_salary_structures WHERE employee_id = v_emp.id AND is_active = TRUE AND effective_from <= v_end_date AND (effective_to IS NULL OR effective_to >= v_start_date) ORDER BY effective_from DESC LIMIT 1;
        IF v_sal.id IS NULL THEN CONTINUE; END IF;

        SELECT
            COALESCE(SUM(CASE WHEN status IN ('PRESENT', 'WORK_FROM_HOME', 'ON_DUTY', 'WEEKLY_OFF', 'HOLIDAY', 'PAID_LEAVE', 'LATE') THEN 1.0 WHEN status = 'HALF_DAY' THEN 0.5 ELSE 0.0 END), 0.0),
            COALESCE(SUM(CASE WHEN status IN ('UNPAID_LEAVE', 'ABSENT') THEN 1.0 WHEN status = 'HALF_DAY' THEN 0.5 ELSE 0.0 END), 0.0)
        INTO v_paid_days, v_unpaid_days
        FROM public.daily_attendance_records
        WHERE employee_id = v_emp.id AND date BETWEEN v_start_date AND v_end_date;

        IF (v_paid_days + v_unpaid_days) = 0 THEN v_paid_days := v_days_in_month; v_unpaid_days := 0.0; END IF;
        IF v_emp.joining_date > v_start_date THEN
            v_paid_days := LEAST(v_paid_days, (v_days_in_month - EXTRACT(DAY FROM v_emp.joining_date)::INT + 1)::NUMERIC);
        END IF;

        v_effective_divisor := CASE v_policy.salary_divisor WHEN '26' THEN 26.0 WHEN '30' THEN 30.0 ELSE v_days_in_month::NUMERIC END;
        v_proration_ratio := LEAST(1.0, v_paid_days / v_effective_divisor);
        v_payable_base := ROUND((v_sal.fixed_monthly_base / v_effective_divisor) * v_paid_days, 2);
        v_payable_basic := ROUND(v_sal.fixed_monthly_base * 0.50 * v_proration_ratio, 2);
        v_payable_hra := ROUND(v_sal.hra * v_proration_ratio, 2);
        v_payable_conveyance := ROUND(v_sal.conveyance * v_proration_ratio, 2);
        v_payable_special := GREATEST(0.0, v_payable_base - (v_payable_basic + v_payable_hra + v_payable_conveyance));
        v_unpaid_deduction := GREATEST(0.0, v_sal.fixed_monthly_base - v_payable_base);
        v_gross_earned := v_payable_basic + v_payable_hra + v_payable_conveyance + v_payable_special + v_sal.variable_incentives;

        IF v_policy.pf_enabled THEN
            v_pf_wage := CASE WHEN v_policy.pf_uncapped_basic THEN v_payable_basic ELSE LEAST(v_payable_basic, 15000.00) END;
            v_pf_deduction := ROUND(v_pf_wage * (v_policy.pf_employee_percent / 100.0), 2);
            v_pf_employer := ROUND(v_pf_wage * (v_policy.pf_employer_percent / 100.0), 2);
        ELSE v_pf_deduction := 0; v_pf_employer := 0; END IF;

        IF v_policy.esic_enabled AND v_gross_earned <= 21000.00 THEN
            v_esic_deduction := ROUND(v_gross_earned * (v_policy.esic_employee_percent / 100.0), 2);
            v_esic_employer := ROUND(v_gross_earned * (v_policy.esic_employer_percent / 100.0), 2);
        ELSE v_esic_deduction := 0; v_esic_employer := 0; END IF;

        IF v_policy.pt_enabled THEN
            SELECT state INTO v_loc FROM public.work_locations WHERE id = v_emp.work_location_id;
            SELECT CASE WHEN p_period_month = 2 AND february_tax_amount IS NOT NULL THEN february_tax_amount ELSE tax_amount END INTO v_pt_amount
            FROM public.statutory_pt_slabs
            WHERE state = COALESCE(v_loc.state, 'Maharashtra') AND is_active = TRUE
              AND v_gross_earned >= monthly_gross_min AND (monthly_gross_max IS NULL OR v_gross_earned <= monthly_gross_max) LIMIT 1;
            v_pt_amount := COALESCE(v_pt_amount, 200.00);
        ELSE v_pt_amount := 0; END IF;

        v_tds_deduction := CASE WHEN v_policy.tds_enabled THEN COALESCE(v_sal.tds_withholding_amount, 0) ELSE 0 END;
        v_item_total_deductions := v_pf_deduction + v_esic_deduction + v_pt_amount + v_tds_deduction;
        v_net_salary := GREATEST(0.00, v_gross_earned - v_item_total_deductions);
        v_item_id := 'pitem-' || v_emp.id::text || '-' || p_period_month::text || '-' || p_period_year::text;

        INSERT INTO public.payroll_items (id, run_id, client_id, employee_id, fixed_salary, incentives, other_allowances, calendar_days, paid_days, unpaid_days, gross_earned, unpaid_deduction, pf_deduction, esic_deduction, pt_deduction, tds_deduction, total_deductions, net_salary, basic_pay, hra, conveyance, special_allowance, overtime_pay, pf_employer, esic_employer)
        VALUES (v_item_id, v_run_id, p_client_id, v_emp.id, v_sal.fixed_monthly_base, v_sal.variable_incentives, (v_sal.conveyance + v_sal.special_allowances), v_days_in_month, v_paid_days, v_unpaid_days, v_gross_earned, v_unpaid_deduction, v_pf_deduction, v_esic_deduction, v_pt_amount, v_tds_deduction, v_item_total_deductions, v_net_salary, v_payable_basic, v_payable_hra, v_payable_conveyance, v_payable_special, 0.00, v_pf_employer, v_esic_employer)
        ON CONFLICT (run_id, employee_id) DO UPDATE SET
            fixed_salary = EXCLUDED.fixed_salary, incentives = EXCLUDED.incentives, other_allowances = EXCLUDED.other_allowances,
            calendar_days = EXCLUDED.calendar_days, paid_days = EXCLUDED.paid_days, unpaid_days = EXCLUDED.unpaid_days,
            gross_earned = EXCLUDED.gross_earned, unpaid_deduction = EXCLUDED.unpaid_deduction, pf_deduction = EXCLUDED.pf_deduction,
            esic_deduction = EXCLUDED.esic_deduction, pt_deduction = EXCLUDED.pt_deduction, tds_deduction = EXCLUDED.tds_deduction,
            total_deductions = EXCLUDED.total_deductions, net_salary = EXCLUDED.net_salary, basic_pay = EXCLUDED.basic_pay,
            hra = EXCLUDED.hra, conveyance = EXCLUDED.conveyance, special_allowance = EXCLUDED.special_allowance,
            pf_employer = EXCLUDED.pf_employer, esic_employer = EXCLUDED.esic_employer;

        v_total_employees := v_total_employees + 1; v_total_gross := v_total_gross + v_gross_earned;
        v_total_deductions := v_total_deductions + v_item_total_deductions; v_total_net := v_total_net + v_net_salary;
    END LOOP;

    UPDATE public.payroll_runs SET total_employees = v_total_employees, total_gross = v_total_gross, total_deductions = v_total_deductions, total_net = v_total_net WHERE id = v_run_id;
    RETURN jsonb_build_object('success', TRUE, 'run_id', v_run_id, 'legal_entity_id', v_target_legal_entity_id, 'legal_entity_name', v_legal_entity.legal_name,
        'payroll_responsibility', v_legal_entity.payroll_responsibility, 'status', 'under_review', 'total_employees', v_total_employees,
        'total_gross', v_total_gross, 'total_deductions', v_total_deductions, 'total_net', v_total_net);
END;
$function$;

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

    SELECT id, client_id, legal_entity_id, first_name, last_name, joining_date, status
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

REVOKE EXECUTE ON FUNCTION public.superadmin_correct_attendance_atomic(UUID, DATE, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.superadmin_correct_attendance_atomic(UUID, DATE, TEXT, TEXT, TIMESTAMPTZ) TO authenticated, service_role;
