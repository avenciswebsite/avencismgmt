CREATE OR REPLACE FUNCTION public.resolve_employee_request_atomic(
    p_request_id uuid,
    p_decision text,
    p_reply text DEFAULT NULL::text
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
    v_req RECORD;
    v_reply TEXT := NULLIF(btrim(COALESCE(p_reply, '')), '');
    v_now TIMESTAMPTZ := NOW();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED: Valid session required.' USING ERRCODE = '42501';
    END IF;

    SELECT id, role, client_id, employee_id, full_name, email
    INTO v_actor FROM public.user_profiles WHERE id = v_uid;

    v_is_sa := public.is_platform_super_admin();
    IF NOT v_is_sa AND COALESCE(v_actor.role, '') NOT IN ('client_admin', 'hr_admin', 'client_manager', 'location_manager') THEN
        RAISE EXCEPTION 'FORBIDDEN: Role % cannot resolve employee queries.', v_actor.role USING ERRCODE = '42501';
    END IF;

    IF p_decision NOT IN ('RESOLVED', 'REJECTED') THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Decision must be RESOLVED or REJECTED.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_req FROM public.employee_requests WHERE id = p_request_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'NOT_FOUND: Employee request does not exist.' USING ERRCODE = 'P0002';
    END IF;

    IF v_req.status <> 'PENDING' THEN
        RAISE EXCEPTION 'STATE_ERROR: Request is already %.', v_req.status USING ERRCODE = '22023';
    END IF;

    IF NOT v_is_sa THEN
        IF v_actor.client_id IS DISTINCT FROM v_req.client_id THEN
            RAISE EXCEPTION 'FORBIDDEN: Cross-tenant request review is prohibited.' USING ERRCODE = '42501';
        END IF;
        IF v_actor.employee_id IS NOT NULL AND v_actor.employee_id = v_req.employee_id THEN
            RAISE EXCEPTION 'GOVERNANCE_VIOLATION: Employees cannot resolve their own request.' USING ERRCODE = '42501';
        END IF;
        IF v_actor.role = 'location_manager' AND NOT public.is_employee_in_user_location(v_req.employee_id) THEN
            RAISE EXCEPTION 'FORBIDDEN: Location Managers may only resolve requests for employees at their location.' USING ERRCODE = '42501';
        END IF;
    END IF;

    UPDATE public.employee_requests
    SET status = p_decision,
        manager_reply = v_reply,
        decided_by = v_uid,
        decided_by_name = COALESCE(v_actor.full_name, v_actor.email, 'Manager'),
        decided_at = v_now,
        updated_at = v_now
    WHERE id = v_req.id;

    INSERT INTO public.audit_logs (
        id, client_id, actor_name, actor_email, actor_role, action,
        target_entity, target_id, details, ip_address, severity
    ) VALUES (
        'audit-req-' || replace(gen_random_uuid()::text, '-', ''),
        v_req.client_id,
        COALESCE(v_actor.full_name, 'Manager'),
        COALESCE(v_actor.email, 'system@avencis.com'),
        COALESCE(v_actor.role, 'super_admin'),
        CASE WHEN p_decision = 'RESOLVED' THEN 'EMPLOYEE_REQUEST_RESOLVE' ELSE 'EMPLOYEE_REQUEST_REJECT' END,
        'employee_requests',
        v_req.id::text,
        format('Category: %s | Date: %s | Subject: %s | Reply: %s', v_req.category, v_req.target_date, v_req.subject, COALESCE(v_reply, '-')),
        'app-client',
        'info'
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'id', v_req.id,
        'status', p_decision,
        'decided_by_name', COALESCE(v_actor.full_name, 'Manager'),
        'decided_at', v_now,
        'manager_reply', v_reply
    );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.resolve_employee_request_atomic(uuid, text, text) TO authenticated;

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['attendance_corrections', 'leave_requests', 'employee_requests'] LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
        ) THEN
            EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
        END IF;
    END LOOP;
END $$;
