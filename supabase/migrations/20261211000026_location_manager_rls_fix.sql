-- ==============================================================================
-- MIGRATION 26: Location & Client Manager RLS Visibility Remediation
-- File: supabase/migrations/20261211000026_location_manager_rls_fix.sql
-- ==============================================================================
-- Root Cause:
--   Policies on attendance_corrections, daily_attendance_records, leave_requests,
--   and leave_balances for `location_manager` evaluated subqueries against
--   `public.employees`. However, `public.employees` had no SELECT policy for
--   `location_manager` or `client_manager`, causing RLS subqueries to return only
--   the manager's own row and hiding all subordinates' WFH requests, attendance,
--   leaves, and directory entries.
--
-- Remediation:
--   1. Create non-recursive SECURITY DEFINER helper `get_user_work_location_id()`
--      and `is_employee_in_user_location(uuid)`.
--   2. Grant `location_manager` (scoped to same work_location_id) and
--      `client_manager` (scoped to client_id) SELECT access on `public.employees`
--      (sensitive salary/bank tables remain strictly restricted).
--   3. Simplify `location_manager` policies on `attendance_corrections`,
--      `daily_attendance_records`, `leave_requests`, and `leave_balances` to use
--      `is_employee_in_user_location(employee_id)`.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.get_user_work_location_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT work_location_id
    FROM public.employees
    WHERE id = public.get_user_employee_id();
$$;

REVOKE EXECUTE ON FUNCTION public.get_user_work_location_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_work_location_id() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_employee_in_user_location(p_employee_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.employees e
        WHERE e.id = p_employee_id
          AND e.client_id = public.get_user_client_id()
          AND e.work_location_id = public.get_user_work_location_id()
    );
$$;

REVOKE EXECUTE ON FUNCTION public.is_employee_in_user_location(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_employee_in_user_location(UUID) TO authenticated, service_role;

-- 1. Grant facility-scoped / tenant-scoped directory SELECT to managers
DROP POLICY IF EXISTS "employees_manager_select" ON public.employees;
CREATE POLICY "employees_manager_select" ON public.employees
FOR SELECT TO authenticated
USING (
    client_id = public.get_user_client_id()
    AND (
        public.get_user_role() = 'client_manager'
        OR (
            public.get_user_role() = 'location_manager'
            AND work_location_id = public.get_user_work_location_id()
        )
    )
);

-- 2. Update attendance_corrections policies for location_manager
DROP POLICY IF EXISTS "corrections_location_manager_modify" ON public.attendance_corrections;
CREATE POLICY "corrections_location_manager_modify" ON public.attendance_corrections
FOR ALL TO authenticated
USING (
    client_id = public.get_user_client_id()
    AND employee_id <> public.get_user_employee_id()
    AND public.get_user_role() = 'location_manager'
    AND public.is_employee_in_user_location(employee_id)
)
WITH CHECK (
    client_id = public.get_user_client_id()
    AND employee_id <> public.get_user_employee_id()
    AND public.get_user_role() = 'location_manager'
    AND public.is_employee_in_user_location(employee_id)
);

DROP POLICY IF EXISTS "corrections_tenant_manager_select" ON public.attendance_corrections;
CREATE POLICY "corrections_tenant_manager_select" ON public.attendance_corrections
FOR SELECT TO authenticated
USING (
    client_id = public.get_user_client_id()
    AND (
        public.get_user_role() IN ('client_admin', 'hr_admin', 'client_manager')
        OR (
            public.get_user_role() = 'location_manager'
            AND (
                employee_id = public.get_user_employee_id()
                OR public.is_employee_in_user_location(employee_id)
            )
        )
    )
);

-- 3. Update daily_attendance_records policy for location_manager
DROP POLICY IF EXISTS "daily_attendance_location_manager_all" ON public.daily_attendance_records;
CREATE POLICY "daily_attendance_location_manager_all" ON public.daily_attendance_records
FOR ALL TO authenticated
USING (
    client_id = public.get_user_client_id()
    AND public.get_user_role() = 'location_manager'
    AND public.is_employee_in_user_location(employee_id)
)
WITH CHECK (
    client_id = public.get_user_client_id()
    AND public.get_user_role() = 'location_manager'
    AND public.is_employee_in_user_location(employee_id)
);

-- 4. Update leave_requests & leave_balances policies for location_manager
DROP POLICY IF EXISTS "leave_requests_tenant_admin_select" ON public.leave_requests;
CREATE POLICY "leave_requests_tenant_admin_select" ON public.leave_requests
FOR SELECT TO authenticated
USING (
    client_id = public.get_user_client_id()
    AND (
        public.get_user_role() IN ('client_admin', 'hr_admin', 'client_manager')
        OR (
            public.get_user_role() = 'location_manager'
            AND public.is_employee_in_user_location(employee_id)
        )
    )
);

DROP POLICY IF EXISTS "leave_requests_tenant_admin_modify" ON public.leave_requests;
CREATE POLICY "leave_requests_tenant_admin_modify" ON public.leave_requests
FOR UPDATE TO authenticated
USING (
    client_id = public.get_user_client_id()
    AND employee_id <> public.get_user_employee_id()
    AND (
        public.get_user_role() IN ('client_admin', 'hr_admin', 'client_manager')
        OR (
            public.get_user_role() = 'location_manager'
            AND public.is_employee_in_user_location(employee_id)
        )
    )
)
WITH CHECK (
    client_id = public.get_user_client_id()
    AND employee_id <> public.get_user_employee_id()
    AND (
        public.get_user_role() IN ('client_admin', 'hr_admin', 'client_manager')
        OR (
            public.get_user_role() = 'location_manager'
            AND public.is_employee_in_user_location(employee_id)
        )
    )
);

DROP POLICY IF EXISTS "leave_balances_tenant_admin_select" ON public.leave_balances;
CREATE POLICY "leave_balances_tenant_admin_select" ON public.leave_balances
FOR SELECT TO authenticated
USING (
    client_id = public.get_user_client_id()
    AND (
        public.get_user_role() IN ('client_admin', 'hr_admin', 'client_manager')
        OR (
            public.get_user_role() = 'location_manager'
            AND public.is_employee_in_user_location(employee_id)
        )
    )
);
