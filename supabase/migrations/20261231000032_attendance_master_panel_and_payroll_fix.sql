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
