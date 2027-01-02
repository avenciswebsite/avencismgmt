import { supabase } from '../lib/supabase';
import {
  ServiceResponse,
  CallerScope,
  EmployeeRequestRow,
  SubmitEmployeeRequestPayload,
  successResponse,
  errorResponse,
} from './serviceTypes';
import { handleSupabaseError, createPermissionError, createValidationError } from './serviceErrors';

export const EMPLOYEE_REQUEST_CATEGORIES: { value: EmployeeRequestRow['category']; label: string }[] = [
  { value: 'ATTENDANCE_CORRECTION', label: 'Attendance Correction' },
  { value: 'WFH_EXCEPTION', label: 'WFH Exception' },
  { value: 'WEEKLY_OFF_WORK', label: 'Sunday / Off-Day Work' },
  { value: 'PAYROLL_QUESTION', label: 'Payroll Question' },
  { value: 'OTHER', label: 'Other' },
];

export const requestService = {
  async getEmployeeRequests(
    clientId: string,
    employeeId?: string,
    callerScope?: CallerScope
  ): Promise<ServiceResponse<EmployeeRequestRow[]>> {
    try {
      if (!clientId) {
        return errorResponse(createValidationError('Client identifier is required.'));
      }
      if (callerScope?.role && callerScope.role !== 'super_admin' && callerScope.clientId !== clientId) {
        return errorResponse(createPermissionError('Cross-tenant request access is prohibited.'));
      }

      let query = (supabase as any)
        .from('employee_requests')
        .select('*, employee:employees(first_name, last_name, employee_code)')
        .eq('client_id', clientId)
        .order('created_at', { ascending: false });

      if (employeeId) {
        query = query.eq('employee_id', employeeId);
      } else if (callerScope?.role === 'employee' && callerScope.employeeId) {
        query = query.eq('employee_id', callerScope.employeeId);
      }

      const { data, error } = await query;
      if (error) return errorResponse(handleSupabaseError(error, 'requestService.getEmployeeRequests'));

      const rows: EmployeeRequestRow[] = (data || []).map((row: any) => {
        const emp = Array.isArray(row.employee) ? row.employee[0] : row.employee;
        const fullName = emp ? `${emp.first_name || ''} ${emp.last_name || ''}`.trim() : '';
        return {
          ...row,
          employee_name: fullName || undefined,
          employee_code: emp?.employee_code || undefined,
        };
      });

      return successResponse(rows);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'requestService.getEmployeeRequests'));
    }
  },

  async submitEmployeeRequest(
    payload: SubmitEmployeeRequestPayload,
    callerScope?: CallerScope
  ): Promise<ServiceResponse<EmployeeRequestRow>> {
    try {
      if (!payload.clientId || !payload.employeeId) {
        return errorResponse(createValidationError('Client and employee identifiers are required.'));
      }
      if (!payload.targetDate || !payload.subject.trim() || !payload.message.trim()) {
        return errorResponse(createValidationError('Date, subject, and explanation are mandatory.'));
      }
      if (callerScope?.role && callerScope.role !== 'super_admin' && callerScope.clientId !== payload.clientId) {
        return errorResponse(createPermissionError('Cannot submit requests for another organization.'));
      }

      const { data, error } = await (supabase as any)
        .from('employee_requests')
        .insert({
          client_id: payload.clientId,
          employee_id: payload.employeeId,
          category: payload.category,
          target_date: payload.targetDate,
          subject: payload.subject.trim(),
          message: payload.message.trim(),
          status: 'PENDING',
        })
        .select('*, employee:employees(first_name, last_name, employee_code)')
        .single();

      if (error) return errorResponse(handleSupabaseError(error, 'requestService.submitEmployeeRequest'));

      const emp = Array.isArray((data as any).employee) ? (data as any).employee[0] : (data as any).employee;
      return successResponse({
        ...(data as any),
        employee_name: emp ? `${emp.first_name || ''} ${emp.last_name || ''}`.trim() : undefined,
        employee_code: emp?.employee_code || undefined,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'requestService.submitEmployeeRequest'));
    }
  },

  async resolveEmployeeRequest(
    requestId: string,
    decision: 'RESOLVED' | 'REJECTED',
    reply?: string,
    callerScope?: CallerScope
  ): Promise<ServiceResponse<{ id: string; status: 'RESOLVED' | 'REJECTED'; decided_by_name?: string; decided_at?: string; manager_reply?: string | null }>> {
    try {
      if (
        callerScope?.role &&
        !['super_admin', 'client_admin', 'hr_admin', 'client_manager', 'location_manager'].includes(callerScope.role)
      ) {
        return errorResponse(createPermissionError('Only authorized managers or admins can resolve employee requests.'));
      }

      const { data, error } = await (supabase as any).rpc('resolve_employee_request_atomic', {
        p_request_id: requestId,
        p_decision: decision,
        p_reply: reply?.trim() || null,
      });

      if (error) return errorResponse(handleSupabaseError(error, 'requestService.resolveEmployeeRequest'));
      return successResponse(data as any);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'requestService.resolveEmployeeRequest'));
    }
  },
};
