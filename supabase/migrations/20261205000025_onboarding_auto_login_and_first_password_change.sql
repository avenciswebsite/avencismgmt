-- ==============================================================================
-- MIGRATION 25: Auto-Provisioned Onboarding Login & Forced First-Login Password Change
-- File: supabase/migrations/20261205000025_onboarding_auto_login_and_first_password_change.sql
-- ==============================================================================
-- Purpose:
--   1. Adds `must_change_password` boolean flag on `public.user_profiles`.
--   2. Extends `public.provision_user_account` to accept `p_must_change_password`
--      (default FALSE) so newly onboarded employees given their phone number
--      as an initial temporary password are required to change it on first login.
-- ==============================================================================

-- 1. Add must_change_password flag to user_profiles
ALTER TABLE public.user_profiles
ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Drop legacy 6-arg overload and recreate with 7th optional parameter
DROP FUNCTION IF EXISTS public.provision_user_account(text, text, text, text, uuid, uuid);

CREATE OR REPLACE FUNCTION public.provision_user_account(
    p_email text,
    p_password text,
    p_full_name text,
    p_role text,
    p_client_id uuid DEFAULT NULL,
    p_employee_id uuid DEFAULT NULL,
    p_must_change_password boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_caller_role text;
  v_caller_client_id uuid;
BEGIN
  -- 1. Authorization check
  IF auth.uid() IS NOT NULL THEN
    SELECT role, client_id INTO v_caller_role, v_caller_client_id
    FROM public.user_profiles
    WHERE id = auth.uid();

    IF v_caller_role = 'super_admin' THEN
      NULL;
    ELSIF v_caller_role IN ('client_admin', 'hr_admin') THEN
      IF p_role = 'super_admin' THEN
        RAISE EXCEPTION 'Permission Denied: Cannot provision super_admin user.';
      END IF;
      IF p_client_id IS DISTINCT FROM v_caller_client_id THEN
        RAISE EXCEPTION 'Permission Denied: Cannot provision user for external organization.';
      END IF;
    ELSE
      RAISE EXCEPTION 'Permission Denied: Insufficient privileges to provision user accounts.';
    END IF;
  END IF;

  -- 2. Validate input
  IF p_email IS NULL OR p_email NOT LIKE '%@%.%' THEN
    RAISE EXCEPTION 'A valid email address is required.';
  END IF;
  IF p_password IS NULL OR length(p_password) < 6 THEN
    RAISE EXCEPTION 'Initial password must be at least 6 characters.';
  END IF;
  IF p_role NOT IN ('super_admin', 'client_admin', 'hr_admin', 'payroll_admin', 'client_manager', 'location_manager', 'employee') THEN
    RAISE EXCEPTION 'Invalid role specified: %', p_role;
  END IF;

  -- 3. Check if user already exists in auth.users
  SELECT id INTO v_user_id FROM auth.users WHERE lower(email) = lower(p_email);

  IF v_user_id IS NULL THEN
    v_user_id := gen_random_uuid();

    INSERT INTO auth.users (
      instance_id,
      id,
      aud,
      role,
      email,
      encrypted_password,
      email_confirmed_at,
      confirmation_token,
      recovery_token,
      email_change_token_new,
      email_change,
      email_change_token_current,
      phone_change,
      phone_change_token,
      reauthentication_token,
      raw_app_meta_data,
      raw_user_meta_data,
      created_at,
      updated_at,
      is_sso_user,
      is_anonymous
    ) VALUES (
      '00000000-0000-0000-0000-000000000000',
      v_user_id,
      'authenticated',
      'authenticated',
      lower(p_email),
      crypt(p_password, gen_salt('bf')),
      now(),
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', p_full_name, 'role', p_role),
      now(),
      now(),
      false,
      false
    );

    INSERT INTO auth.identities (
      id,
      provider_id,
      user_id,
      identity_data,
      provider,
      last_sign_in_at,
      created_at,
      updated_at
    ) VALUES (
      v_user_id,
      v_user_id::text,
      v_user_id,
      jsonb_build_object('sub', v_user_id, 'email', lower(p_email)),
      'email',
      now(),
      now(),
      now()
    );
  ELSE
    UPDATE auth.users
    SET encrypted_password = crypt(p_password, gen_salt('bf')),
        email_confirmed_at = COALESCE(email_confirmed_at, now()),
        confirmation_token = COALESCE(confirmation_token, ''),
        recovery_token = COALESCE(recovery_token, ''),
        email_change_token_new = COALESCE(email_change_token_new, ''),
        email_change = COALESCE(email_change, ''),
        raw_user_meta_data = raw_user_meta_data || jsonb_build_object('full_name', p_full_name, 'role', p_role),
        updated_at = now()
    WHERE id = v_user_id;
  END IF;

  -- 4. Upsert into public.user_profiles
  INSERT INTO public.user_profiles (
    id,
    email,
    full_name,
    role,
    client_id,
    employee_id,
    is_active,
    must_change_password,
    created_at,
    updated_at
  ) VALUES (
    v_user_id,
    lower(p_email),
    p_full_name,
    p_role,
    p_client_id,
    p_employee_id,
    true,
    COALESCE(p_must_change_password, false),
    now(),
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = EXCLUDED.full_name,
    role = EXCLUDED.role,
    client_id = EXCLUDED.client_id,
    employee_id = EXCLUDED.employee_id,
    is_active = true,
    must_change_password = COALESCE(p_must_change_password, false),
    updated_at = now();

  RETURN jsonb_build_object(
    'success', true,
    'user_id', v_user_id,
    'email', lower(p_email),
    'role', p_role,
    'client_id', p_client_id,
    'employee_id', p_employee_id,
    'must_change_password', COALESCE(p_must_change_password, false)
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.provision_user_account(text, text, text, text, uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provision_user_account(text, text, text, text, uuid, uuid, boolean) TO authenticated, service_role;
