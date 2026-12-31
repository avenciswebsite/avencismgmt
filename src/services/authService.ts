/**
 * Avencis Workforce Management (WFM)
 * Authentication & Identity Service
 *
 * Wraps Supabase GoTrue authentication and user profile resolution.
 * Strictly prevents client-side role self-elevation and preserves
 * developer personas exclusively for offline development previews.
 */

import { supabase } from '../lib/supabase';
import { isMockMode, isDevPersonaAllowed } from './serviceConfig';
import { 
  ServiceResponse, 
  UserProfileRow, 
  EmployeeRow, 
  CallerScope,
  successResponse, 
  errorResponse 
} from './serviceTypes';
import { 
  handleSupabaseError, 
  createAuthError, 
  createValidationError, 
  createNotFoundError,
  createPermissionError,
} from './serviceErrors';
import { store } from '../data/store';
import type { Session, User } from '@supabase/supabase-js';

// Development mock persona state tracker
let activeDevPersonaEmail: string | null = null;

export interface ResolvedUserContext {
  userId: string;
  email: string;
  fullName: string;
  role: UserProfileRow['role'];
  clientId: string | null;
  employeeId: string | null;
  employeeProfile?: EmployeeRow | null;
  isActive: boolean;
  mustChangePassword?: boolean;
  isSystemOwner?: boolean;
  isAvencisStaff?: boolean;
}

/**
 * Derives a consistent initial portal password from an employee's mobile/phone number.
 * Strips non-digits and takes the last 10 digits (e.g. "+91 98765 43210" -> "9876543210").
 */
export function deriveInitialPasswordFromPhone(phone: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return digits;
}

export const authService = {
  /**
   * Retrieves the current Supabase session.
   */
  async getSession(): Promise<ServiceResponse<Session | null>> {
    if (isMockMode()) {
      return successResponse<Session | null>(null);
    }

    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) {
        return errorResponse(handleSupabaseError(error, 'authService.getSession'));
      }
      return successResponse(data.session);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'authService.getSession'));
    }
  },

  /**
   * Retrieves the current authenticated user from GoTrue.
   */
  async getCurrentUser(): Promise<ServiceResponse<User | null>> {
    if (isMockMode()) {
      return successResponse<User | null>(null);
    }

    try {
      const { data, error } = await supabase.auth.getUser();
      if (error) {
        return errorResponse(handleSupabaseError(error, 'authService.getCurrentUser'));
      }
      return successResponse(data.user);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'authService.getCurrentUser'));
    }
  },

  /**
   * Subscribes to Supabase authentication state changes.
   */
  onAuthStateChange(
    callback: (event: string, session: Session | null) => void
  ): { unsubscribe: () => void } {
    if (isMockMode()) {
      return { unsubscribe: () => {} };
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      callback(event, session);
    });

    return {
      unsubscribe: () => subscription.unsubscribe(),
    };
  },

  /**
   * Signs in a user using email and password.
   */
  async signIn(credentials: { email: string; password?: string }): Promise<ServiceResponse<{ session: Session | null; user: User | null }>> {
    if (!credentials.email || !credentials.email.includes('@')) {
      return errorResponse(createValidationError('A valid email address is required.', 'email'));
    }

    if (isMockMode()) {
      const mockUser = store.getUserByEmail(credentials.email);
      if (!mockUser) {
        return errorResponse(createNotFoundError('User persona', credentials.email));
      }
      return successResponse({ session: null, user: null });
    }

    if (!credentials.password) {
      return errorResponse(createValidationError('Password is required for production authentication.', 'password'));
    }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: credentials.email.trim(),
        password: credentials.password,
      });

      if (error) {
        return errorResponse(handleSupabaseError(error, 'authService.signIn'));
      }

      return successResponse({ session: data.session, user: data.user });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'authService.signIn'));
    }
  },

  /**
   * Signs out the currently authenticated user.
   */
  async signOut(): Promise<ServiceResponse<void>> {
    if (isMockMode()) {
      return successResponse(undefined);
    }

    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        return errorResponse(handleSupabaseError(error, 'authService.signOut'));
      }
      return successResponse(undefined);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'authService.signOut'));
    }
  },

  /**
   * Securely updates the password for the current active user session.
   * Available to all roles (Super Admin, Client Admin, HR Admin, Employee, etc.)
   */
  async changePassword(newPassword: string): Promise<ServiceResponse<void>> {
    if (!newPassword || newPassword.length < 6) {
      return errorResponse(createValidationError('New password must be at least 6 characters long.', 'newPassword'));
    }

    if (isMockMode()) {
      const users = store.getUsers();
      const activeUser = activeDevPersonaEmail
        ? users.find(u => u.email.toLowerCase() === activeDevPersonaEmail!.toLowerCase())
        : users[0];
      if (activeUser) {
        activeUser.mustChangePassword = false;
      }
      return successResponse(undefined);
    }

    try {
      const { data: updateData, error } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (error) {
        return errorResponse(handleSupabaseError(error, 'authService.changePassword'));
      }

      // Clear first-login password change requirement on user_profiles
      const uid = updateData?.user?.id || (await supabase.auth.getUser()).data?.user?.id;
      if (uid) {
        try {
          await supabase
            .from('user_profiles')
            .update({
              must_change_password: false,
              updated_at: new Date().toISOString(),
            })
            .eq('id', uid);
        } catch (profileErr) {
          console.warn('Could not clear must_change_password flag on user_profiles:', profileErr);
        }
      }

      return successResponse(undefined);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'authService.changePassword'));
    }
  },

  /**
   * Provisions a new user account with initial password in Supabase.
   * Super Admins can provision Client Admins; Client Admins can provision Employees/Managers.
   */
  async provisionUserAccount(params: {
    email: string;
    password: string;
    fullName: string;
    role: UserProfileRow['role'];
    clientId?: string | null;
    employeeId?: string | null;
    mustChangePassword?: boolean;
  }): Promise<ServiceResponse<{ userId: string }>> {
    if (!params.email || !params.email.includes('@')) {
      return errorResponse(createValidationError('A valid email address is required.', 'email'));
    }
    if (!params.password || params.password.length < 6) {
      return errorResponse(createValidationError('Initial password must be at least 6 characters long.', 'password'));
    }
    if (!params.fullName || params.fullName.trim().length === 0) {
      return errorResponse(createValidationError('Full name is required.', 'fullName'));
    }

    if (isMockMode()) {
      const mockId = `user-${Date.now()}`;
      const existingUsers = store.getUsers();
      const cleanEmail = params.email.trim().toLowerCase();
      const existing = existingUsers.find(u => u.email.toLowerCase() === cleanEmail);
      if (existing) {
        existing.fullName = params.fullName.trim();
        existing.name = params.fullName.trim();
        existing.role = params.role as any;
        existing.clientId = params.clientId || undefined;
        existing.employeeId = params.employeeId || undefined;
        existing.mustChangePassword = Boolean(params.mustChangePassword);
        return successResponse({ userId: existing.id });
      }
      existingUsers.push({
        id: mockId,
        email: cleanEmail,
        fullName: params.fullName.trim(),
        name: params.fullName.trim(),
        role: params.role as any,
        clientId: params.clientId || undefined,
        employeeId: params.employeeId || undefined,
        mustChangePassword: Boolean(params.mustChangePassword),
      });
      return successResponse({ userId: mockId });
    }

    try {
      const baseArgs = {
        p_email: params.email.trim().toLowerCase(),
        p_password: params.password,
        p_full_name: params.fullName.trim(),
        p_role: params.role,
        p_client_id: params.clientId || null,
        p_employee_id: params.employeeId || null,
      };

      let { data, error } = await (supabase.rpc as any)('provision_user_account', {
        ...baseArgs,
        p_must_change_password: Boolean(params.mustChangePassword),
      });

      // Graceful fallback if DB still has legacy 6-arg signature before migration 25 runs
      if (error && (error.code === 'PGRST202' || String(error.message || '').includes('provision_user_account'))) {
        const retry = await (supabase.rpc as any)('provision_user_account', baseArgs);
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        return errorResponse(handleSupabaseError(error, 'authService.provisionUserAccount'));
      }

      const res = data as any;
      return successResponse({ userId: res?.user_id || '' });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'authService.provisionUserAccount'));
    }
  },

  /**
   * Retrieves all user profile accounts accessible to the current user.
   */
  async getAllUsers(): Promise<ServiceResponse<UserProfileRow[]>> {
    if (isMockMode()) {
      const mockUsers = store.getUsers().map(u => ({
        id: u.id,
        email: u.email,
        full_name: u.fullName || u.name || 'User',
        role: u.role as UserProfileRow['role'],
        client_id: u.clientId || null,
        employee_id: u.employeeId || null,
        is_active: true,
        last_login_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }));
      return successResponse(mockUsers);
    }

    try {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        return errorResponse(handleSupabaseError(error, 'authService.getAllUsers'));
      }

      return successResponse(data || []);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'authService.getAllUsers'));
    }
  },

  /**
   * Resolves the user_profiles record corresponding to an auth user ID.
   */
  async getUserProfile(userId: string): Promise<ServiceResponse<UserProfileRow>> {
    if (!userId) {
      return errorResponse(createValidationError('User ID is required.', 'userId'));
    }

    if (isMockMode()) {
      const users = store.getUsers();
      const match = users.find(u => u.id === userId);
      if (!match) {
        return errorResponse(createNotFoundError('User Profile', userId));
      }
      const mockProfile: UserProfileRow = {
        id: match.id,
        email: match.email,
        full_name: match.fullName || match.name || 'Mock User',
        role: match.role as UserProfileRow['role'],
        client_id: match.clientId || null,
        employee_id: match.employeeId || null,
        is_active: true,
        last_login_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      return successResponse(mockProfile);
    }

    try {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('*')
        .eq('id', userId)
        .single();

      if (error) {
        return errorResponse(handleSupabaseError(error, 'authService.getUserProfile'));
      }

      if (!data) {
        return errorResponse(createNotFoundError('User Profile', userId));
      }

      return successResponse(data);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'authService.getUserProfile'));
    }
  },

  /**
   * Resolves the linked employee record for an employee user account.
   */
  async getEmployeeProfile(employeeId: string): Promise<ServiceResponse<EmployeeRow>> {
    if (!employeeId) {
      return errorResponse(createValidationError('Employee ID is required.', 'employeeId'));
    }

    if (isMockMode()) {
      const emp = store.getEmployee(employeeId);
      if (!emp) {
        return errorResponse(createNotFoundError('Employee', employeeId));
      }
      const mockEmp: EmployeeRow = {
        id: emp.id,
        client_id: emp.clientId,
        legal_entity_id: emp.legalEntityId || '',
        work_location_id: emp.workLocationId || '',
        department_id: emp.departmentId || null,
        employee_code: emp.employeeCode,
        first_name: emp.firstName,
        last_name: emp.lastName,
        email: emp.email,
        mobile: emp.mobile,
        designation: emp.designation,
        joining_date: emp.joiningDate,
        employment_arrangement: (emp.employmentType === 'CONTRACT' ? 'DIRECT_CONTRACT' : 'DIRECT_PERMANENT') as EmployeeRow['employment_arrangement'],
        status: (emp.status || 'ACTIVE') as EmployeeRow['status'],
        pan_number: emp.panNumber || 'MOCKPAN123',
        aadhaar_number: emp.aadhaarNumber || '0000 0000 0000',
        uan_number: emp.uanNumber || null,
        esic_number: emp.esicNumber || null,
        avatar_url: emp.avatarUrl || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      return successResponse(mockEmp);
    }

    try {
      const { data, error } = await supabase
        .from('employees')
        .select('*')
        .eq('id', employeeId)
        .single();

      if (error) {
        return errorResponse(handleSupabaseError(error, 'authService.getEmployeeProfile'));
      }

      if (!data) {
        return errorResponse(createNotFoundError('Employee', employeeId));
      }

      return successResponse(data);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'authService.getEmployeeProfile'));
    }
  },

  /**
   * Resolves full user context including RBAC role, client scope, and linked employee.
   */
  async resolveUserContext(): Promise<ServiceResponse<ResolvedUserContext>> {
    if (isMockMode()) {
      const users = store.getUsers();
      const u = (activeDevPersonaEmail ? users.find(x => x.email.toLowerCase() === activeDevPersonaEmail!.toLowerCase()) : null) || users[0];
      return successResponse<ResolvedUserContext>({
        userId: u.id,
        email: u.email,
        fullName: u.fullName || u.name || 'Administrator',
        role: u.role as UserProfileRow['role'],
        clientId: u.clientId || null,
        employeeId: u.employeeId || null,
        isActive: true,
        mustChangePassword: Boolean(u.mustChangePassword),
        isSystemOwner: u.role === 'super_admin',
        isAvencisStaff: u.role === 'super_admin',
      });
    }

    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) {
        return errorResponse(createAuthError('No active authenticated session found.'));
      }

      const profileRes = await this.getUserProfile(user.id);
      if (!profileRes.success || !profileRes.data) {
        return errorResponse(profileRes.error || createNotFoundError('User Profile', user.id));
      }

      const profile = profileRes.data;
      if (!profile.is_active) {
        return errorResponse(createAuthError('User account has been deactivated. Please contact your system administrator.'));
      }

      let employeeProfile: EmployeeRow | null = null;
      if (profile.employee_id) {
        const empRes = await this.getEmployeeProfile(profile.employee_id);
        if (empRes.success) {
          employeeProfile = empRes.data;
        }
      }

      return successResponse<ResolvedUserContext>({
        userId: profile.id,
        email: profile.email,
        fullName: profile.full_name,
        role: profile.role,
        clientId: profile.client_id,
        employeeId: profile.employee_id,
        employeeProfile,
        isActive: profile.is_active,
        mustChangePassword: Boolean((profile as any).must_change_password),
        isSystemOwner: Boolean((profile as any).is_system_owner),
        isAvencisStaff: Boolean((profile as any).is_avencis_staff) || profile.role === 'super_admin',
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'authService.resolveUserContext'));
    }
  },

  /**
   * Sets the active mock persona by email (Development mock mode only).
   */
  async devSetPersonaByEmail(email: string): Promise<ServiceResponse<ResolvedUserContext>> {
    if (!isDevPersonaAllowed()) {
      return errorResponse(createPermissionError('Developer persona switcher is prohibited in production builds or live authentication mode.'));
    }
    const u = store.getUserByEmail(email);
    if (!u) {
      return errorResponse(createNotFoundError('Developer Persona', email));
    }
    activeDevPersonaEmail = u.email;
    return this.resolveUserContext();
  },

  /**
   * Switches development persona by role and optional client ID (Development mock mode only).
   */
  async devSwitchPersona(role: UserProfileRow['role'], clientId?: string): Promise<ServiceResponse<ResolvedUserContext>> {
    if (!isDevPersonaAllowed()) {
      return errorResponse(createPermissionError('Developer persona switcher is prohibited in production builds or live authentication mode.'));
    }
    const users = store.getUsers();
    let target = users.find(u => u.role === role && (!clientId || u.clientId === clientId));
    if (!target) {
      target = users.find(u => u.role === role) || users[0];
    }
    activeDevPersonaEmail = target.email;
    return this.resolveUserContext();
  },

  /**
   * Exposes development personas exclusively when in development preview mode.
   */
  getDevPersonas() {
    if (!isDevPersonaAllowed()) {
      return [];
    }
    return store.getUsers();
  },

  /**
   * Super Admin Exclusive: Permanently wipes an entire user account, linked employee profile,
   * auth credentials, and all associated historical data (attendance, regularisations, leaves,
   * salary structures, banking, payroll items, payslips, and audit references).
   *
   * Requires exact full-name confirmation (`confirmationName`) to prevent accidental deletion.
   */
  async purgeUserCompletely(
    params: {
      userId?: string | null;
      employeeId?: string | null;
      confirmationName: string;
    },
    callerScope?: CallerScope
  ): Promise<
    ServiceResponse<{
      purgedUserId: string | null;
      purgedEmployeeId: string | null;
      deletedCounts: Record<string, number>;
    }>
  > {
    if (callerScope?.role !== 'super_admin') {
      return errorResponse(
        createPermissionError('Permission Denied: Only a Master Super Admin can permanently wipe users and history.')
      );
    }

    if (!params.userId && !params.employeeId) {
      return errorResponse(createValidationError('Either userId or employeeId is required for permanent purge.'));
    }

    const trimmedConfirm = (params.confirmationName || '').trim();
    if (!trimmedConfirm) {
      return errorResponse(
        createValidationError('Exact name confirmation is required to permanently wipe this user.', 'confirmationName')
      );
    }

    if (callerScope.employeeId && params.employeeId && callerScope.employeeId === params.employeeId) {
      return errorResponse(
        createPermissionError('Safety Guard: You cannot permanently wipe your own linked employee profile.')
      );
    }

    if (isMockMode()) {
      try {
        const res = store.purgeUserCompletely({
          userId: params.userId,
          employeeId: params.employeeId,
          confirmationName: trimmedConfirm,
        });
        return successResponse({
          purgedUserId: res.purgedUserId,
          purgedEmployeeId: res.purgedEmployeeId,
          deletedCounts: res.deletedCounts,
        });
      } catch (err: any) {
        return errorResponse(createValidationError(err?.message || 'Failed to purge user in mock store.'));
      }
    }

    try {
      const { data, error } = await (supabase.rpc as any)('superadmin_purge_user_completely', {
        p_user_id: params.userId || null,
        p_employee_id: params.employeeId || null,
        p_confirmation_name: trimmedConfirm,
      });

      if (error) {
        return errorResponse(handleSupabaseError(error, 'authService.purgeUserCompletely'));
      }

      const payload = (data || {}) as any;
      return successResponse({
        purgedUserId: payload.purged_user_id || null,
        purgedEmployeeId: payload.purged_employee_id || null,
        deletedCounts: payload.deleted_counts || {},
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'authService.purgeUserCompletely'));
    }
  },

  /**
   * Helper: Validates user role against an array of permitted roles.
   */
  verifyRole(user: UserProfileRow | ResolvedUserContext, allowedRoles: UserProfileRow['role'][]): boolean {
    return allowedRoles.includes(user.role);
  },
};
