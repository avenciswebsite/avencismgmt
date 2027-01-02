CREATE TABLE IF NOT EXISTS public.employee_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
    employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
    category VARCHAR(40) NOT NULL CHECK (category IN ('ATTENDANCE_CORRECTION', 'WFH_EXCEPTION', 'WEEKLY_OFF_WORK', 'PAYROLL_QUESTION', 'OTHER')),
    target_date DATE NOT NULL,
    subject VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'RESOLVED', 'REJECTED')),
    manager_reply TEXT,
    decided_by UUID REFERENCES public.user_profiles(id),
    decided_by_name VARCHAR(150),
    decided_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_employee_requests_client_status
    ON public.employee_requests (client_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_employee_requests_employee
    ON public.employee_requests (employee_id, created_at DESC);

ALTER TABLE public.employee_requests ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.employee_requests TO authenticated;

CREATE POLICY "employee_requests_select_policy" ON public.employee_requests
    FOR SELECT TO authenticated
    USING (
        public.is_platform_super_admin()
        OR (
            public.is_client_module_enabled(client_id, 'attendance_workforce')
            AND (
                employee_id = public.get_user_employee_id()
                OR (
                    client_id = public.get_user_client_id()
                    AND (
                        public.get_user_role() IN ('client_admin', 'hr_admin', 'client_manager')
                        OR (public.get_user_role() = 'location_manager' AND public.is_employee_in_user_location(employee_id))
                    )
                )
            )
        )
    );

CREATE POLICY "employee_requests_insert_policy" ON public.employee_requests
    FOR INSERT TO authenticated
    WITH CHECK (
        status = 'PENDING'
        AND (
            public.is_platform_super_admin()
            OR (
                public.is_client_module_enabled(client_id, 'attendance_workforce')
                AND client_id = public.get_user_client_id()
                AND employee_id = public.get_user_employee_id()
            )
        )
    );

CREATE POLICY "employee_requests_update_policy" ON public.employee_requests
    FOR UPDATE TO authenticated
    USING (
        public.is_platform_super_admin()
        OR (
            public.is_client_module_enabled(client_id, 'attendance_workforce')
            AND client_id = public.get_user_client_id()
            AND (
                public.get_user_role() IN ('client_admin', 'hr_admin', 'client_manager')
                OR (public.get_user_role() = 'location_manager' AND public.is_employee_in_user_location(employee_id))
            )
        )
    );
