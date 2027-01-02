/**
 * Avencis Workforce Management (WFM)
 * Attendance Telemetry, Geofence Validation & Regularisation Service
 *
 * Enforces GPS geofence distance calculation, append-only raw punch immutability,
 * daily muster roll aggregation, state-transition validation, and managerial regularisation workflow.
 */

import { supabase } from '../lib/supabase';
import { isMockMode } from './serviceConfig';
import { enrichRowsWithEmployeeInfo } from './employeeLookupHelper';
import {
  ServiceResponse,
  AttendanceEventRow,
  DailyAttendanceRow,
  AttendanceCorrectionRow,
  RecordPunchPayload,
  RegularisationRequestPayload,
  AttendanceFilter,
  GeofenceEvaluation,
  CallerScope,
  calculateHaversineDistanceMeters,
  successResponse,
  errorResponse,
} from './serviceTypes';
import {
  handleSupabaseError,
  createValidationError,
  createNotFoundError,
  createPermissionError,
} from './serviceErrors';
import { store } from '../data/store';

// Roles authorized to review and approve/reject regularisation requests
const REGULARISATION_REVIEW_ROLES = ['super_admin', 'client_admin', 'hr_admin', 'client_manager', 'location_manager'];

/**
 * Calculates working hours between two 12-hour AM/PM time strings.
 */
function calculateWorkingHours(inTime: string, outTime: string): number {
  const parseMin = (str: string): number | null => {
    const match = str.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    if (!match) return null;
    let h = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    const ampm = match[3]?.toUpperCase();
    if (ampm === 'PM' && h < 12) h += 12;
    if (ampm === 'AM' && h === 12) h = 0;
    return h * 60 + m;
  };

  const inM = parseMin(inTime);
  const outM = parseMin(outTime);
  if (inM === null || outM === null || outM <= inM) return 8.5; // fallback standard
  return Math.round(((outM - inM) / 60) * 100) / 100;
}

export const attendanceService = {
  /**
   * Evaluates whether a pair of GPS coordinates falls within the geofence radius of a work location.
   */
  evaluateGeofence(
    punchCoords: { latitude: number; longitude: number },
    targetLocation: { latitude: number; longitude: number; radius_meters: number }
  ): GeofenceEvaluation {
    const distanceMeters = calculateHaversineDistanceMeters(
      punchCoords.latitude,
      punchCoords.longitude,
      targetLocation.latitude,
      targetLocation.longitude
    );

    const isWithinGeofence = distanceMeters <= targetLocation.radius_meters;

    return {
      isWithinGeofence,
      distanceMeters: Math.round(distanceMeters * 10) / 10,
      thresholdRadiusMeters: targetLocation.radius_meters,
      geofenceStatus: isWithinGeofence ? 'WITHIN_GEOFENCE' : 'OUT_OF_BOUNDS',
    };
  },

  /**
   * Records a raw punch event and updates/creates the daily attendance muster record.
   * Enforces raw telemetry immutability (append-only in attendance_events) and validates state transitions.
   */
  async recordPunch(
    payload: RecordPunchPayload,
    callerScope?: CallerScope
  ): Promise<ServiceResponse<{ event: AttendanceEventRow; muster: DailyAttendanceRow }>> {
    // 1. Validate Caller Permissions & Tenancy
    if (callerScope?.role) {
      if (callerScope.role === 'employee' && callerScope.employeeId && callerScope.employeeId !== payload.employeeId) {
        return errorResponse(
          createPermissionError('Access Denied: Employees may only record attendance for their own profile.')
        );
      }
      if (callerScope.role !== 'super_admin' && callerScope.clientId && callerScope.clientId !== payload.clientId) {
        return errorResponse(
          createPermissionError('Cross-tenant access forbidden: Cannot record attendance outside your organization.')
        );
      }
    }

    // 2. Validate GPS Coordinates
    if (typeof payload.coords.latitude !== 'number' || payload.coords.latitude < -90 || payload.coords.latitude > 90) {
      return errorResponse(createValidationError('Latitude must be a valid number between -90 and 90 degrees.', 'latitude'));
    }
    if (typeof payload.coords.longitude !== 'number' || payload.coords.longitude < -180 || payload.coords.longitude > 180) {
      return errorResponse(createValidationError('Longitude must be a valid number between -180 and 180 degrees.', 'longitude'));
    }

    const todayStr = new Date().toISOString().split('T')[0];
    const timeStr = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

    if (isMockMode()) {
      const emp = store.getEmployee(payload.employeeId);
      if (!emp) {
        return errorResponse(createNotFoundError('Employee', payload.employeeId));
      }

      // Check current today attendance in store for duplicate/state validation
      const existingMuster = store.getAttendanceRecords(payload.clientId, todayStr).find(r => r.employeeId === payload.employeeId);

      // State Transition Guard: Duplicate Check-In Prevention
      if (payload.eventType === 'CHECK_IN' && existingMuster && existingMuster.checkInTime && !existingMuster.checkOutTime) {
        return errorResponse(
          createValidationError('Already checked in today. Please check out before recording a new check-in.', 'eventType')
        );
      }

      // State Transition Guard: Invalid Check-Out without Prior Check-In
      if (payload.eventType === 'CHECK_OUT' && (!existingMuster || !existingMuster.checkInTime)) {
        return errorResponse(
          createValidationError('Cannot check out without an active check-in session for today.', 'eventType')
        );
      }

      const loc = store.getLocations(payload.clientId).find(l => l.id === emp.workLocationId) || store.getLocations(payload.clientId)[0];
      if (!loc) {
        return errorResponse(createValidationError('No work location assigned to employee. Contact HR.', 'workLocationId'));
      }

      const radius = loc.radiusMeters || 150;
      const targetCoords = { latitude: loc.latitude, longitude: loc.longitude, radius_meters: radius };
      const geofence = this.evaluateGeofence(payload.coords, targetCoords);

      const isSuspicious = !geofence.isWithinGeofence || (payload.coords.accuracyMeters !== undefined && payload.coords.accuracyMeters > 100);

      // Hard Blocking Guard: Enforce strict geofencing against mock store
      const mockPolicy = store.getClientPolicy(payload.clientId);
      const isStrict = mockPolicy?.enforceStrictGeofence ?? true;
      if (isStrict && !geofence.isWithinGeofence && !payload.bypassGeofence) {
        store.recordPunch(
          payload.clientId,
          payload.employeeId,
          payload.eventType,
          { lat: payload.coords.latitude, lng: payload.coords.longitude },
          payload.deviceInfo || 'Responsive Web App'
        );
        const distKm = (geofence.distanceMeters / 1000).toFixed(1);
        const distDisplay = geofence.distanceMeters >= 1000 ? `${distKm} km` : `${geofence.distanceMeters}m`;
        return errorResponse(
          createValidationError(
            `Punch Blocked: You are ${distDisplay} outside the authorized perimeter for ${loc.name} (${radius}m radius). Under strict company policy, on-site check-ins outside the geofence are blocked. Please submit a Work From Home (WFH) request for today to your Client Head Manager.`,
            'coords'
          )
        );
      }

      // Record in local store
      const { record: storeRec, event: storeEvt } = store.recordPunch(
        payload.clientId,
        payload.employeeId,
        payload.eventType,
        { lat: payload.coords.latitude, lng: payload.coords.longitude },
        payload.deviceInfo || 'Responsive Web App'
      );

      const mockEvent: AttendanceEventRow = {
        id: storeEvt.id,
        client_id: payload.clientId,
        employee_id: payload.employeeId,
        event_type: payload.eventType,
        timestamp: storeEvt.timestamp,
        latitude: payload.coords.latitude,
        longitude: payload.coords.longitude,
        accuracy_meters: payload.coords.accuracyMeters || 10,
        geofence_status: geofence.geofenceStatus,
        ip_address: payload.ipAddress || '127.0.0.1',
        device_info: payload.deviceInfo || 'Browser/Mobile Viewport',
        selfie_url: payload.selfieUrl || null,
        is_suspicious: isSuspicious,
      };

      const mockMuster: DailyAttendanceRow = {
        id: storeRec.id,
        client_id: payload.clientId,
        employee_id: payload.employeeId,
        date: todayStr,
        check_in_time: storeRec.checkInTime || timeStr,
        check_out_time: storeRec.checkOutTime || null,
        total_hours: storeRec.totalHours || (payload.eventType === 'CHECK_OUT' ? calculateWorkingHours(storeRec.checkInTime || timeStr, timeStr) : 0),
        status: (storeRec.status || 'PRESENT') as DailyAttendanceRow['status'],
        location_name: loc.name,
        is_regularised: storeRec.isRegularised || false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      return successResponse({ event: mockEvent, muster: mockMuster });
    }

    try {
      // Fetch Employee Work Location to evaluate Geofence
      const { data: employee, error: empErr } = await supabase
        .from('employees')
        .select('id, client_id, work_location_id')
        .eq('id', payload.employeeId)
        .single();

      if (empErr || !employee) {
        return errorResponse(createNotFoundError('Employee', payload.employeeId));
      }

      if (!employee.work_location_id) {
        return errorResponse(createValidationError('No work location assigned to employee. Contact HR.', 'workLocationId'));
      }

      const { data: assignedLoc, error: locErr } = await supabase
        .from('work_locations')
        .select('*')
        .eq('id', employee.work_location_id)
        .single();

      if (locErr || !assignedLoc) {
        return errorResponse(createNotFoundError('Work Location', employee.work_location_id));
      }

      const geofence = this.evaluateGeofence(payload.coords, {
        latitude: assignedLoc.latitude,
        longitude: assignedLoc.longitude,
        radius_meters: assignedLoc.radius_meters,
      });

      const isSuspicious = !geofence.isWithinGeofence || (payload.coords.accuracyMeters !== undefined && payload.coords.accuracyMeters > 100);

      // Fetch existing daily attendance record for today
      const { data: existingMuster } = await supabase
        .from('daily_attendance_records')
        .select('*')
        .eq('employee_id', payload.employeeId)
        .eq('date', todayStr)
        .maybeSingle();

      // State Transition Guard: Duplicate Check-In Prevention
      if (payload.eventType === 'CHECK_IN' && existingMuster && existingMuster.check_in_time && !existingMuster.check_out_time) {
        return errorResponse(
          createValidationError('Already checked in today. Please check out before recording a new check-in.', 'eventType')
        );
      }

      // State Transition Guard: Invalid Check-Out without Prior Check-In
      if (payload.eventType === 'CHECK_OUT' && (!existingMuster || !existingMuster.check_in_time)) {
        return errorResponse(
          createValidationError('Cannot check out without an active check-in session for today.', 'eventType')
        );
      }

      // 1. Insert Raw Punch Event into attendance_events (Append-only)
      const { data: eventData, error: eventErr } = await supabase
        .from('attendance_events')
        .insert({
          client_id: payload.clientId,
          employee_id: payload.employeeId,
          event_type: payload.eventType,
          timestamp: new Date().toISOString(),
          latitude: payload.coords.latitude,
          longitude: payload.coords.longitude,
          accuracy_meters: payload.coords.accuracyMeters || null,
          geofence_status: geofence.geofenceStatus,
          ip_address: payload.ipAddress || '127.0.0.1',
          device_info: payload.deviceInfo || 'Avencis Web Client',
          selfie_url: payload.selfieUrl || null,
          is_suspicious: isSuspicious,
        })
        .select()
        .single();

      if (eventErr || !eventData) {
        return errorResponse(handleSupabaseError(eventErr, 'attendanceService.recordPunch.events'));
      }

      // Hard Blocking Guard: Enforce strict geofencing against database policy
      const { data: clientPolicy } = await supabase
        .from('client_policies')
        .select('enforce_strict_geofence')
        .eq('client_id', payload.clientId)
        .maybeSingle();

      const isStrict = clientPolicy?.enforce_strict_geofence ?? true;
      if (isStrict && !geofence.isWithinGeofence && !payload.bypassGeofence) {
        const distKm = (geofence.distanceMeters / 1000).toFixed(1);
        const distDisplay = geofence.distanceMeters >= 1000 ? `${distKm} km` : `${geofence.distanceMeters}m`;
        return errorResponse(
          createValidationError(
            `Punch Blocked: You are ${distDisplay} outside the authorized perimeter for ${assignedLoc.name} (${assignedLoc.radius_meters}m radius). Under strict company policy, on-site check-ins outside the geofence are blocked. Please submit a Work From Home (WFH) request for today to your Client Head Manager.`,
            'coords'
          )
        );
      }

      // 2. Update or Insert Daily Attendance Record for today
      let musterData: DailyAttendanceRow;

      if (!existingMuster) {
        // First punch of the day (Check-in)
        const { data: createdMuster, error: createErr } = await supabase
          .from('daily_attendance_records')
          .insert({
            client_id: payload.clientId,
            employee_id: payload.employeeId,
            date: todayStr,
            check_in_time: payload.eventType === 'CHECK_IN' ? timeStr : null,
            check_out_time: payload.eventType === 'CHECK_OUT' ? timeStr : null,
            total_hours: 0,
            status: 'PRESENT',
            location_name: assignedLoc.name,
            is_regularised: false,
          })
          .select()
          .single();

        if (createErr || !createdMuster) {
          return errorResponse(handleSupabaseError(createErr, 'attendanceService.recordPunch.muster'));
        }
        musterData = createdMuster;
      } else {
        // Subsequent punch of the day
        const updates: Partial<DailyAttendanceRow> = {
          updated_at: new Date().toISOString(),
        };

        if (payload.eventType === 'CHECK_IN' && !existingMuster.check_in_time) {
          updates.check_in_time = timeStr;
        } else if (payload.eventType === 'CHECK_OUT') {
          updates.check_out_time = timeStr;
          if (existingMuster.check_in_time) {
            updates.total_hours = calculateWorkingHours(existingMuster.check_in_time, timeStr);
          }
        }

        const { data: updatedMuster, error: updateErr } = await supabase
          .from('daily_attendance_records')
          .update(updates)
          .eq('id', existingMuster.id)
          .select()
          .single();

        if (updateErr || !updatedMuster) {
          return errorResponse(handleSupabaseError(updateErr, 'attendanceService.recordPunch.musterUpdate'));
        }
        musterData = updatedMuster;
      }

      return successResponse({ event: eventData, muster: musterData });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'attendanceService.recordPunch'));
    }
  },

  /**
   * Retrieves today's current punch status and aggregate record for an employee.
   */
  async getTodayAttendance(
    clientId: string,
    employeeId: string,
    date?: string,
    callerScope?: CallerScope
  ): Promise<ServiceResponse<{ muster: DailyAttendanceRow | null; latestEvent: AttendanceEventRow | null }>> {
    if (!clientId || !employeeId) {
      return errorResponse(createValidationError('Both Client ID and Employee ID are required.'));
    }

    if (callerScope?.role === 'employee' && callerScope.employeeId && callerScope.employeeId !== employeeId) {
      return errorResponse(createPermissionError('Access Denied: You may only view your own attendance.'));
    }

    const targetDate = date || new Date().toISOString().split('T')[0];

    if (isMockMode()) {
      const records = store.getAttendanceRecords(clientId, targetDate);
      const muster = records.find(r => r.employeeId === employeeId);
      const mockMuster: DailyAttendanceRow | null = muster
        ? {
            id: muster.id,
            client_id: clientId,
            employee_id: employeeId,
            date: targetDate,
            check_in_time: muster.checkInTime || null,
            check_out_time: muster.checkOutTime || null,
            total_hours: muster.totalHours || 0,
            status: (muster.status || 'PRESENT') as DailyAttendanceRow['status'],
            location_name: muster.locationName || 'Work Location',
            is_regularised: muster.isRegularised || false,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }
        : null;

      return successResponse({ muster: mockMuster, latestEvent: null });
    }

    try {
      const { data: muster } = await supabase
        .from('daily_attendance_records')
        .select('*')
        .eq('client_id', clientId)
        .eq('employee_id', employeeId)
        .eq('date', targetDate)
        .maybeSingle();

      const { data: latestEvent } = await supabase
        .from('attendance_events')
        .select('*')
        .eq('client_id', clientId)
        .eq('employee_id', employeeId)
        .order('timestamp', { ascending: false })
        .limit(1)
        .maybeSingle();

      return successResponse({ muster: muster || null, latestEvent: latestEvent || null });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'attendanceService.getTodayAttendance'));
    }
  },

  /**
   * Retrieves aggregated daily attendance muster records matching filter criteria.
   */
  async getDailyAttendance(
    filter: AttendanceFilter,
    callerScope?: CallerScope
  ): Promise<ServiceResponse<DailyAttendanceRow[]>> {
    if (!filter.clientId) {
      return errorResponse(createValidationError('Client ID is required.', 'clientId'));
    }

    // Role boundaries
    if (callerScope?.role) {
      if (callerScope.role === 'employee') {
        if (!callerScope.employeeId) return successResponse([]);
        filter = { ...filter, employeeId: callerScope.employeeId };
      }
      if (callerScope.role !== 'super_admin' && callerScope.clientId && callerScope.clientId !== filter.clientId) {
        return errorResponse(createPermissionError('Cross-tenant access forbidden.'));
      }
    }

    if (isMockMode()) {
      let records = store.getAttendanceRecords();
      if (filter.clientId) {
        records = records.filter(r => r.clientId === filter.clientId);
      }
      if (filter.employeeId) {
        records = records.filter(r => r.employeeId === filter.employeeId);
      }
      if (filter.date) {
        records = records.filter(r => r.date === filter.date);
      }
      if (filter.status) {
        records = records.filter(r => r.status === filter.status);
      }

      const mockRows: DailyAttendanceRow[] = records.map(r => ({
        id: r.id,
        client_id: r.clientId || filter.clientId,
        employee_id: r.employeeId,
        date: r.date,
        check_in_time: r.checkInTime || null,
        check_out_time: r.checkOutTime || null,
        total_hours: r.totalHours || 0,
        status: (r.status || 'PRESENT') as DailyAttendanceRow['status'],
        location_name: r.locationName || 'Main Office',
        is_regularised: r.isRegularised || false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }));
      return successResponse(mockRows);
    }

    try {
      let query = supabase
        .from('daily_attendance_records')
        .select('*')
        .eq('client_id', filter.clientId)
        .order('date', { ascending: false });

      if (filter.employeeId) {
        query = query.eq('employee_id', filter.employeeId);
      }
      if (filter.date) {
        query = query.eq('date', filter.date);
      }
      if (filter.startDate) {
        query = query.gte('date', filter.startDate);
      }
      if (filter.endDate) {
        query = query.lte('date', filter.endDate);
      }
      if (filter.status) {
        query = query.eq('status', filter.status);
      }

      const { data, error } = await query;
      if (error) {
        return errorResponse(handleSupabaseError(error, 'attendanceService.getDailyAttendance'));
      }

      return successResponse(data || []);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'attendanceService.getDailyAttendance'));
    }
  },

  /**
   * Retrieves raw immutable attendance events (telemetry audit log).
   */
  async getAttendanceEvents(
    filter: { clientId: string; employeeId?: string; date?: string; limit?: number },
    callerScope?: CallerScope
  ): Promise<ServiceResponse<AttendanceEventRow[]>> {
    if (!filter.clientId) {
      return errorResponse(createValidationError('Client ID is required.', 'clientId'));
    }

    if (callerScope?.role) {
      if (callerScope.role === 'employee') {
        if (!callerScope.employeeId) return successResponse([]);
        filter = { ...filter, employeeId: callerScope.employeeId };
      }
      if (callerScope.role !== 'super_admin' && callerScope.clientId && callerScope.clientId !== filter.clientId) {
        return errorResponse(createPermissionError('Cross-tenant access forbidden.'));
      }
    }

    if (isMockMode()) {
      let events = store.getAttendanceEvents();
      if (filter.clientId) events = events.filter((e: any) => e.clientId === filter.clientId);
      if (filter.employeeId) events = events.filter((e: any) => e.employeeId === filter.employeeId);

      const mockRows: AttendanceEventRow[] = events.map((e: any) => ({
        id: e.id,
        client_id: e.clientId,
        employee_id: e.employeeId,
        event_type: e.eventType,
        timestamp: e.timestamp,
        latitude: e.latitude ?? e.coords?.lat ?? 18.5204,
        longitude: e.longitude ?? e.coords?.lng ?? 73.8567,
        accuracy_meters: e.accuracyMeters ?? 10,
        geofence_status: e.geofenceStatus,
        ip_address: e.ipAddress || '127.0.0.1',
        device_info: e.deviceInfo,
        selfie_url: null,
        is_suspicious: e.isSuspicious ?? false,
      }));

      return successResponse(mockRows.slice(0, filter.limit || 50));
    }

    try {
      let query = supabase
        .from('attendance_events')
        .select('*')
        .eq('client_id', filter.clientId)
        .order('timestamp', { ascending: false });

      if (filter.employeeId) {
        query = query.eq('employee_id', filter.employeeId);
      }
      if (filter.limit) {
        query = query.limit(filter.limit);
      }

      const { data, error } = await query;
      if (error) {
        return errorResponse(handleSupabaseError(error, 'attendanceService.getAttendanceEvents'));
      }

      return successResponse(data || []);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'attendanceService.getAttendanceEvents'));
    }
  },

  /**
   * Submits an attendance regularisation request.
   */
  async submitRegularisation(
    payload: RegularisationRequestPayload,
    callerScope?: CallerScope
  ): Promise<ServiceResponse<AttendanceCorrectionRow>> {
    if (!payload.clientId || !payload.employeeId) {
      return errorResponse(createValidationError('Client ID and Employee ID are required.'));
    }
    if (!payload.date) {
      return errorResponse(createValidationError('Date is required.', 'date'));
    }
    if (!payload.requestedCheckIn || !payload.requestedCheckOut) {
      return errorResponse(createValidationError('Requested check-in and check-out times are required.'));
    }
    if (!payload.reason || payload.reason.trim().length < 5) {
      return errorResponse(createValidationError('A substantive reason (at least 5 characters) is required.', 'reason'));
    }

    if (callerScope?.role === 'employee' && callerScope.employeeId && callerScope.employeeId !== payload.employeeId) {
      return errorResponse(createPermissionError('Access Denied: You may only apply for your own regularisations.'));
    }

    if (isMockMode()) {
      const emp = store.getEmployee(payload.employeeId);
      const createdCorr = store.submitCorrection({
        clientId: payload.clientId,
        employeeId: payload.employeeId,
        employeeName: emp ? `${emp.firstName} ${emp.lastName}` : 'Employee',
        date: payload.date,
        requestedCheckIn: payload.requestedCheckIn,
        requestedCheckOut: payload.requestedCheckOut,
        reason: payload.reason,
      });

      const mockCorrection: AttendanceCorrectionRow = {
        id: createdCorr.id,
        client_id: payload.clientId,
        employee_id: payload.employeeId,
        date: payload.date,
        original_check_in: payload.originalCheckIn || null,
        original_check_out: payload.originalCheckOut || null,
        requested_check_in: payload.requestedCheckIn,
        requested_check_out: payload.requestedCheckOut,
        reason: payload.reason,
        manager_remarks: null,
        status: 'PENDING',
        reviewed_by: null,
        reviewed_at: null,
        created_at: new Date().toISOString(),
      };
      return successResponse(mockCorrection);
    }

    try {
      const { data, error } = await supabase
        .from('attendance_corrections')
        .insert({
          client_id: payload.clientId,
          employee_id: payload.employeeId,
          date: payload.date,
          original_check_in: payload.originalCheckIn || null,
          original_check_out: payload.originalCheckOut || null,
          requested_check_in: payload.requestedCheckIn,
          requested_check_out: payload.requestedCheckOut,
          reason: payload.reason,
          status: 'PENDING',
        })
        .select()
        .single();

      if (error) {
        return errorResponse(handleSupabaseError(error, 'attendanceService.submitRegularisation'));
      }

      return successResponse(data);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'attendanceService.submitRegularisation'));
    }
  },

  /**
   * Alias for submitRegularisation
   */
  submitAttendanceCorrection(payload: RegularisationRequestPayload, callerScope?: CallerScope) {
    return this.submitRegularisation(payload, callerScope);
  },

  /**
   * Retrieves attendance regularisation requests.
   */
  async getRegularisationRequests(
    filter: {
      clientId: string;
      status?: 'PENDING' | 'APPROVED' | 'REJECTED';
      employeeId?: string;
    },
    callerScope?: CallerScope
  ): Promise<ServiceResponse<AttendanceCorrectionRow[]>> {
    if (!filter.clientId) {
      return errorResponse(createValidationError('Client ID is required.', 'clientId'));
    }

    if (callerScope?.role) {
      if (callerScope.role === 'employee') {
        if (!callerScope.employeeId) return successResponse([]);
        filter = { ...filter, employeeId: callerScope.employeeId };
      }
      if (callerScope.role !== 'super_admin' && callerScope.clientId && callerScope.clientId !== filter.clientId) {
        return errorResponse(createPermissionError('Cross-tenant access forbidden.'));
      }
    }

    if (isMockMode()) {
      let corrs = store.getCorrections();
      if (filter.clientId) {
        corrs = corrs.filter(c => c.clientId === filter.clientId);
      }
      if (filter.employeeId) {
        corrs = corrs.filter(c => c.employeeId === filter.employeeId);
      }
      if (filter.status) {
        corrs = corrs.filter(c => c.status === filter.status);
      }

      const mockRows: AttendanceCorrectionRow[] = corrs.map(c => ({
        id: c.id,
        client_id: c.clientId || filter.clientId,
        employee_id: c.employeeId,
        date: c.date,
        original_check_in: null,
        original_check_out: null,
        requested_check_in: c.requestedCheckIn,
        requested_check_out: c.requestedCheckOut,
        reason: c.reason,
        manager_remarks: c.managerRemarks || null,
        status: c.status as AttendanceCorrectionRow['status'],
        reviewed_by: null,
        reviewed_at: null,
        created_at: new Date().toISOString(),
      }));
      return successResponse(mockRows);
    }

    try {
      let query = supabase
        .from('attendance_corrections')
        .select('*')
        .eq('client_id', filter.clientId)
        .order('created_at', { ascending: false });

      if (filter.status) {
        query = query.eq('status', filter.status);
      }
      if (filter.employeeId) {
        query = query.eq('employee_id', filter.employeeId);
      }

      const { data, error } = await query;
      if (error) {
        return errorResponse(handleSupabaseError(error, 'attendanceService.getRegularisationRequests'));
      }

      const enriched = await enrichRowsWithEmployeeInfo(data || [], callerScope);
      return successResponse(enriched as any);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'attendanceService.getRegularisationRequests'));
    }
  },

  /**
   * Approves or rejects a regularisation request (Managerial Action).
   * Enforces Corporate Governance Anti-Self-Approval Rule.
   */
  async reviewRegularisation(
    id: string,
    decision: {
      status: 'APPROVED' | 'REJECTED';
      reviewerId: string;
      reviewerEmployeeId?: string;
      remarks?: string;
    },
    callerScope?: CallerScope
  ): Promise<ServiceResponse<AttendanceCorrectionRow>> {
    if (!id) return errorResponse(createValidationError('Correction ID is required.', 'id'));
    if (!decision.reviewerId) return errorResponse(createValidationError('Reviewer ID is required.', 'reviewerId'));

    // 1. Role Authorization Check
    if (callerScope?.role && !REGULARISATION_REVIEW_ROLES.includes(callerScope.role)) {
      return errorResponse(createPermissionError('Access Denied: Only managers and administrators may review attendance regularisations.'));
    }

    const reviewerEmpId = decision.reviewerEmployeeId || callerScope?.employeeId;

    if (isMockMode()) {
      const correction = store.getCorrections().find(c => c.id === id);
      if (!correction) return errorResponse(createNotFoundError('Regularisation Request', id));

      // 2. Anti-Self-Approval Enforcement Check
      if (correction.employeeId === decision.reviewerId || (reviewerEmpId && correction.employeeId === reviewerEmpId)) {
        return errorResponse(
          createPermissionError('Corporate Governance Violation: Employees cannot approve their own regularisation requests.')
        );
      }

      store.reviewCorrection(id, decision.status, decision.remarks || 'Approved by Manager');
      const updated = store.getCorrections().find(c => c.id === id);
      if (!updated) return errorResponse(createNotFoundError('Regularisation Request', id));

      return successResponse<AttendanceCorrectionRow>({
        id: updated.id,
        client_id: updated.clientId || '',
        employee_id: updated.employeeId,
        date: updated.date,
        original_check_in: null,
        original_check_out: null,
        requested_check_in: updated.requestedCheckIn,
        requested_check_out: updated.requestedCheckOut,
        reason: updated.reason,
        manager_remarks: decision.remarks || null,
        status: decision.status,
        reviewed_by: decision.reviewerId,
        reviewed_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
      });
    }

    try {
      // Fetch existing correction for anti-self-approval validation
      const { data: existingCorr, error: fetchErr } = await supabase
        .from('attendance_corrections')
        .select('*')
        .eq('id', id)
        .single();

      if (fetchErr || !existingCorr) {
        return errorResponse(createNotFoundError('Regularisation Request', id));
      }

      // Anti-Self-Approval Enforcement Check
      if (existingCorr.employee_id === decision.reviewerId || (reviewerEmpId && existingCorr.employee_id === reviewerEmpId)) {
        return errorResponse(
          createPermissionError('Corporate Governance Violation: Employees cannot approve their own regularisation requests.')
        );
      }

      const { data, error } = await supabase
        .from('attendance_corrections')
        .update({
          status: decision.status,
          reviewed_by: decision.reviewerId,
          reviewed_at: new Date().toISOString(),
          manager_remarks: decision.remarks || null,
        })
        .eq('id', id)
        .select()
        .single();

      if (error) {
        return errorResponse(handleSupabaseError(error, 'attendanceService.reviewRegularisation'));
      }

      // If approved, update daily_attendance_records to reflect adjusted check-in and check-out
      if (decision.status === 'APPROVED' && data) {
        const isWfh = data.reason?.includes('[WORK_FROM_HOME]') || data.reason?.includes('[WFH]');
        const locationName = isWfh ? 'Work From Home' : 'Regularised Attendance';

        const { data: existingRec } = await supabase
          .from('daily_attendance_records')
          .select('id')
          .eq('employee_id', data.employee_id)
          .eq('date', data.date)
          .maybeSingle();

        if (existingRec) {
          await supabase
            .from('daily_attendance_records')
            .update({
              check_in_time: data.requested_check_in,
              check_out_time: data.requested_check_out,
              is_regularised: true,
              location_name: locationName,
              status: 'PRESENT',
              updated_at: new Date().toISOString(),
            })
            .eq('id', existingRec.id);
        } else {
          // If employee was hard-blocked from on-site punch, create the daily attendance record now
          await supabase
            .from('daily_attendance_records')
            .insert({
              client_id: data.client_id,
              employee_id: data.employee_id,
              date: data.date,
              check_in_time: data.requested_check_in,
              check_out_time: data.requested_check_out,
              total_hours: 8.5,
              is_regularised: true,
              location_name: locationName,
              status: 'PRESENT',
            });
        }
      }

      return successResponse(data);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'attendanceService.reviewRegularisation'));
    }
  },

  /**
   * Submits a Work From Home (WFH) request for an employee on a given date.
   * Reviewed and approved by the Client Head Manager / Tenant Admin.
   */
  async submitWfhRequest(
    payload: {
      clientId: string;
      employeeId: string;
      date: string;
      reason: string;
      requestedCheckIn?: string;
      requestedCheckOut?: string;
    },
    callerScope?: CallerScope
  ): Promise<ServiceResponse<AttendanceCorrectionRow>> {
    if (!payload.clientId || !payload.employeeId) {
      return errorResponse(createValidationError('Client ID and Employee ID are required.'));
    }
    if (!payload.date) {
      return errorResponse(createValidationError('Date is required.', 'date'));
    }
    if (!payload.reason || payload.reason.trim().length < 5) {
      return errorResponse(createValidationError('Please enter a substantive reason for working from home (at least 5 characters).', 'reason'));
    }

    const wfhReason = `[WORK_FROM_HOME] ${payload.reason.trim()}`;
    return this.submitRegularisation({
      clientId: payload.clientId,
      employeeId: payload.employeeId,
      date: payload.date,
      requestedCheckIn: payload.requestedCheckIn || '09:00 AM',
      requestedCheckOut: payload.requestedCheckOut || '06:00 PM',
      reason: wfhReason,
    }, callerScope);
  },

  /**
   * Batch loads the Monthly Attendance Master Panel matrix (Employees × Days of Month)
   * with zero per-cell queries.
   */
  async getMonthlyAttendanceMatrix(
    clientId: string,
    year: number,
    month: number, // 1..12
    callerScope?: CallerScope
  ): Promise<ServiceResponse<MonthlyAttendanceMatrixResult>> {
    if (!clientId) {
      return errorResponse(createValidationError('Client ID is required.', 'clientId'));
    }
    if (month < 1 || month > 12 || year < 2000) {
      return errorResponse(createValidationError('Valid year and month are required.'));
    }
    if (callerScope?.role && callerScope.role !== 'super_admin' && callerScope.clientId !== clientId) {
      return errorResponse(createPermissionError('Cross-tenant attendance matrix access denied.'));
    }

    const daysInMonth = new Date(year, month, 0).getDate();
    const mm = String(month).padStart(2, '0');
    const startStr = `${year}-${mm}-01`;
    const endStr = `${year}-${mm}-${String(daysInMonth).padStart(2, '0')}`;
    const istToday = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

    try {
      let emps: any[] = [];
      let records: any[] = [];
      let leaves: any[] = [];
      let corrections: any[] = [];
      let holidays: any[] = [];
      let depts: any[] = [];
      let weeklyOffDays: string[] = ['SUN'];
      let payrollLocked = false;
      let payrollRunStatus: string | null = null;

      if (isMockMode()) {
        emps = store.getEmployees(clientId).map(e => ({
          id: e.id,
          client_id: e.clientId,
          employee_code: e.employeeCode,
          first_name: e.firstName,
          last_name: e.lastName,
          designation: e.designation,
          department_id: e.departmentId,
          employment_arrangement: e.employmentType === 'CONTRACT' ? 'DIRECT_CONTRACT' : 'DIRECT_PERMANENT',
          joining_date: e.joiningDate,
          last_working_day: (e as any).lastWorkingDay || null,
          status: e.status || 'ACTIVE',
        }));
        records = store.getAttendanceRecords(clientId).filter(r => r.date >= startStr && r.date <= endStr).map(r => ({
          id: r.id,
          employee_id: r.employeeId,
          date: r.date,
          check_in_time: r.checkInTime,
          check_out_time: r.checkOutTime,
          total_hours: r.totalHours,
          status: r.status,
          location_name: r.locationName,
          is_regularised: r.isRegularised,
          updated_at: null,
        }));
        depts = store.getDepartments(clientId).map(d => ({ id: d.id, name: d.name }));
        const pol = store.getClientPolicy(clientId);
        if (pol?.weeklyOffDays?.length) weeklyOffDays = pol.weeklyOffDays.map(d => d.toUpperCase());
      } else {
        const [empRes, recRes, leaveRes, corrRes, holRes, polRes, deptRes, payRes] = await Promise.all([
          supabase
            .from('employees')
            .select('id, client_id, employee_code, first_name, last_name, designation, department_id, employment_arrangement, joining_date, last_working_day, status')
            .eq('client_id', clientId)
            .order('employee_code', { ascending: true }),
          supabase
            .from('daily_attendance_records')
            .select('*')
            .eq('client_id', clientId)
            .gte('date', startStr)
            .lte('date', endStr),
          supabase
            .from('leave_requests')
            .select('id, employee_id, leave_type, start_date, end_date, status')
            .eq('client_id', clientId)
            .in('status', ['APPROVED', 'PENDING'])
            .lte('start_date', endStr)
            .gte('end_date', startStr),
          supabase
            .from('attendance_corrections')
            .select('id, employee_id, date, status, reason, correction_source, previous_status, new_status, requested_check_in, requested_check_out')
            .eq('client_id', clientId)
            .gte('date', startStr)
            .lte('date', endStr)
            .order('created_at', { ascending: false }),
          supabase
            .from('statutory_holidays')
            .select('id, date, name')
            .eq('client_id', clientId)
            .gte('date', startStr)
            .lte('date', endStr),
          supabase
            .from('client_policies')
            .select('weekly_off_days, standard_working_hours')
            .eq('client_id', clientId)
            .maybeSingle(),
          supabase
            .from('departments')
            .select('id, name')
            .eq('client_id', clientId),
          supabase
            .from('payroll_runs')
            .select('id, status')
            .eq('client_id', clientId)
            .eq('period_month', month)
            .eq('period_year', year),
        ]);

        if (empRes.error) return errorResponse(handleSupabaseError(empRes.error, 'attendanceService.getMonthlyAttendanceMatrix'));
        if (recRes.error) return errorResponse(handleSupabaseError(recRes.error, 'attendanceService.getMonthlyAttendanceMatrix'));

        emps = empRes.data || [];
        records = recRes.data || [];
        leaves = leaveRes.data || [];
        corrections = corrRes.data || [];
        holidays = holRes.data || [];
        depts = deptRes.data || [];
        if (polRes.data?.weekly_off_days?.length) {
          weeklyOffDays = polRes.data.weekly_off_days.map((d: string) => String(d).toUpperCase());
        }
        const runs = payRes.data || [];
        payrollLocked = runs.some((r: any) => r.status === 'locked');
        payrollRunStatus = runs[0]?.status || null;
      }

      const deptMap = new Map<string, string>(depts.map((d: any) => [d.id, d.name]));
      const holidayMap = new Map<string, string>(holidays.map((h: any) => [h.date, h.name]));

      const recMap = new Map<string, any>();
      for (const r of records) {
        recMap.set(`${r.employee_id}:${r.date}`, r);
      }

      const corrMap = new Map<string, any[]>();
      for (const c of corrections) {
        const key = `${c.employee_id}:${c.date}`;
        if (!corrMap.has(key)) corrMap.set(key, []);
        corrMap.get(key)!.push(c);
      }

      const DAY_NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
      const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const isWeeklyOffDay = (dayCode: string, dowIdx: number) =>
        weeklyOffDays.some(w => {
          const norm = w.slice(0, 3).toUpperCase();
          return norm === dayCode || w === String(dowIdx);
        });

      const days: MatrixDayHeader[] = [];
      for (let d = 1; d <= daysInMonth; d++) {
        const dd = String(d).padStart(2, '0');
        const dateStr = `${year}-${mm}-${dd}`;
        const dt = new Date(year, month - 1, d);
        const dow = dt.getDay();
        const code = DAY_NAMES[dow];
        days.push({
          day: d,
          date: dateStr,
          weekdayShort: DAY_SHORT[dow],
          isWeeklyOff: isWeeklyOffDay(code, dow),
          holidayName: holidayMap.get(dateStr) || null,
          isToday: dateStr === istToday,
          isFuture: dateStr > istToday,
        });
      }

      const rows: MatrixEmployeeRow[] = emps.map((emp: any) => {
        const empLeaves = leaves.filter((l: any) => l.employee_id === emp.id);
        const cells: Record<string, MatrixCell> = {};
        let present = 0;
        let absent = 0;
        let wfh = 0;
        let halfDay = 0;
        let leaveDays = 0;
        let weeklyOffs = 0;
        let holidaysCount = 0;
        let missingPunchCount = 0;
        let pendingRegCount = 0;
        let applicableWorkingDays = 0;
        let earnedWorkUnits = 0;

        for (const day of days) {
          const key = `${emp.id}:${day.date}`;
          const rec = recMap.get(key);
          const dayCorrs = corrMap.get(key) || [];
          const pendingCorr = dayCorrs.find((c: any) => c.status === 'PENDING');
          const latestApprovedCorr = dayCorrs.find((c: any) => c.status === 'APPROVED');
          const approvedLeave = empLeaves.find(
            (l: any) => l.status === 'APPROVED' && l.start_date <= day.date && l.end_date >= day.date
          );

          const isBeforeJoining = Boolean(emp.joining_date && day.date < emp.joining_date);
          const isAfterExit = Boolean(
            (emp.last_working_day && day.date > emp.last_working_day) ||
            (emp.status === 'TERMINATED' && !emp.last_working_day && day.date > istToday)
          );
          let status: MatrixCellStatus = 'UNMARKED';
          let missingPunch = false;

          if (isBeforeJoining) {
            status = 'BEFORE_JOINING';
          } else if (isAfterExit) {
            status = 'AFTER_EXIT';
          } else if (rec) {
            if (rec.status === 'WORK_FROM_HOME' || (rec.status === 'PRESENT' && rec.location_name === 'Work From Home')) {
              status = 'WORK_FROM_HOME';
            } else {
              status = rec.status as MatrixCellStatus;
            }
            if (!day.isFuture && day.date < istToday && rec.check_in_time && !rec.check_out_time && ['PRESENT', 'LATE'].includes(rec.status)) {
              missingPunch = true;
              missingPunchCount++;
            }
          } else if (approvedLeave) {
            status = approvedLeave.leave_type === 'LWP' ? 'UNPAID_LEAVE' : 'PAID_LEAVE';
          } else if (pendingCorr) {
            status = 'PENDING_REGULARISATION';
          } else if (day.holidayName) {
            status = 'HOLIDAY';
          } else if (day.isWeeklyOff) {
            status = 'WEEKLY_OFF';
          } else if (day.isFuture) {
            status = 'FUTURE';
          } else {
            status = 'UNMARKED';
          }

          if (pendingCorr) {
            pendingRegCount++;
          }

          if (status === 'PRESENT' || status === 'LATE' || status === 'ON_DUTY') {
            present++;
            applicableWorkingDays++;
            earnedWorkUnits += 1;
          } else if (status === 'WORK_FROM_HOME') {
            wfh++;
            applicableWorkingDays++;
            earnedWorkUnits += 1;
          } else if (status === 'HALF_DAY') {
            halfDay++;
            applicableWorkingDays++;
            earnedWorkUnits += 0.5;
          } else if (status === 'ABSENT' || status === 'UNPAID_LEAVE') {
            absent++;
            applicableWorkingDays++;
          } else if (status === 'PAID_LEAVE') {
            leaveDays++;
          } else if (status === 'WEEKLY_OFF') {
            weeklyOffs++;
          } else if (status === 'HOLIDAY') {
            holidaysCount++;
          } else if (status === 'UNMARKED' || status === 'PENDING_REGULARISATION') {
            applicableWorkingDays++;
          }

          cells[day.date] = {
            date: day.date,
            status,
            rawStatus: rec?.status || null,
            checkInTime: rec?.check_in_time || null,
            checkOutTime: rec?.check_out_time || null,
            totalHours: rec?.total_hours != null ? Number(rec.total_hours) : null,
            locationName: rec?.location_name || null,
            isRegularised: Boolean(rec?.is_regularised),
            correctionSource: rec?.correction_source || latestApprovedCorr?.correction_source || null,
            correctionReason: rec?.correction_reason || latestApprovedCorr?.reason || null,
            missingPunch,
            hasPendingRegularisation: Boolean(pendingCorr),
            holidayName: day.holidayName,
            updatedAt: rec?.updated_at || null,
          };
        }

        const attendancePercent =
          applicableWorkingDays > 0
            ? Math.round((earnedWorkUnits / applicableWorkingDays) * 1000) / 10
            : null;

        return {
          employeeId: emp.id,
          employeeCode: emp.employee_code,
          fullName: `${emp.first_name} ${emp.last_name}`.trim(),
          designation: emp.designation,
          departmentId: emp.department_id || null,
          departmentName: (emp.department_id && deptMap.get(emp.department_id)) || 'General',
          employmentArrangement: emp.employment_arrangement || 'DIRECT_PERMANENT',
          employeeStatus: emp.status,
          joiningDate: emp.joining_date,
          cells,
          summary: {
            present,
            absent,
            wfh,
            halfDay,
            leaveDays,
            weeklyOffs,
            holidays: holidaysCount,
            missingPunch: missingPunchCount,
            pendingRegularisation: pendingRegCount,
            applicableWorkingDays,
            attendancePercent,
          },
        };
      });

      return successResponse({
        clientId,
        year,
        month,
        daysInMonth,
        payrollLocked,
        payrollRunStatus,
        days,
        rows,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'attendanceService.getMonthlyAttendanceMatrix'));
    }
  },

  /**
   * Executes an audited Super Admin cell attendance correction from the Monthly Master Panel.
   * Respects locked payroll runs, never fabricates punch timestamps, and requires a reason.
   */
  async superadminCorrectAttendance(
    payload: {
      employeeId: string;
      date: string;
      newStatus: MatrixCorrectionTargetStatus;
      reason: string;
      expectedUpdatedAt?: string | null;
    },
    callerScope?: CallerScope
  ): Promise<ServiceResponse<{
    recordId: string;
    correctionId: string;
    previousStatus: string;
    newStatus: string;
    updatedAt: string;
  }>> {
    if (
      callerScope?.role &&
      !['super_admin', 'client_admin', 'hr_admin', 'client_manager', 'location_manager'].includes(callerScope.role)
    ) {
      return errorResponse(
        createPermissionError('Only authorized Managers or Avencis Super Admins can edit attendance on the Master Panel.')
      );
    }
    if (!payload.employeeId || !payload.date) {
      return errorResponse(createValidationError('Employee ID and date are required.'));
    }
    if (!payload.reason || payload.reason.trim().length < 3) {
      return errorResponse(createValidationError('Please enter a valid correction reason (minimum 3 characters).', 'reason'));
    }

    if (isMockMode()) {
      return successResponse({
        recordId: `mock-att-${Date.now()}`,
        correctionId: `mock-corr-${Date.now()}`,
        previousStatus: 'UNMARKED',
        newStatus: payload.newStatus,
        updatedAt: new Date().toISOString(),
      });
    }

    try {
      const { data, error } = await (supabase as any).rpc('superadmin_correct_attendance_atomic', {
        p_employee_id: payload.employeeId,
        p_date: payload.date,
        p_new_status: payload.newStatus,
        p_reason: payload.reason.trim(),
        p_expected_updated_at: payload.expectedUpdatedAt || null,
      });
      if (error) {
        return errorResponse(handleSupabaseError(error, 'attendanceService.superadminCorrectAttendance'));
      }
      return successResponse({
        recordId: data?.record_id,
        correctionId: data?.correction_id,
        previousStatus: data?.previous_status,
        newStatus: data?.new_status,
        updatedAt: data?.updated_at,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'attendanceService.superadminCorrectAttendance'));
    }
  },
};

export type MatrixCorrectionTargetStatus =
  | 'PRESENT'
  | 'ABSENT'
  | 'WORK_FROM_HOME'
  | 'HALF_DAY'
  | 'LATE'
  | 'ON_DUTY'
  | 'PAID_LEAVE'
  | 'UNPAID_LEAVE'
  | 'WEEKLY_OFF'
  | 'HOLIDAY';

export type MatrixCellStatus =
  | MatrixCorrectionTargetStatus
  | 'PENDING_REGULARISATION'
  | 'MISSING_PUNCH'
  | 'UNMARKED'
  | 'BEFORE_JOINING'
  | 'AFTER_EXIT'
  | 'FUTURE';

export interface MatrixDayHeader {
  day: number;
  date: string;
  weekdayShort: string;
  isWeeklyOff: boolean;
  holidayName: string | null;
  isToday: boolean;
  isFuture: boolean;
}

export interface MatrixCell {
  date: string;
  status: MatrixCellStatus;
  rawStatus: string | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  totalHours: number | null;
  locationName: string | null;
  isRegularised: boolean;
  correctionSource: string | null;
  correctionReason: string | null;
  missingPunch: boolean;
  hasPendingRegularisation: boolean;
  holidayName: string | null;
  updatedAt: string | null;
}

export interface MatrixEmployeeRow {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  designation: string;
  departmentId: string | null;
  departmentName: string;
  employmentArrangement: string;
  employeeStatus: string;
  joiningDate: string;
  cells: Record<string, MatrixCell>;
  summary: {
    present: number;
    absent: number;
    wfh: number;
    halfDay: number;
    leaveDays: number;
    weeklyOffs: number;
    holidays: number;
    missingPunch: number;
    pendingRegularisation: number;
    applicableWorkingDays: number;
    attendancePercent: number | null;
  };
}

export interface MonthlyAttendanceMatrixResult {
  clientId: string;
  year: number;
  month: number;
  daysInMonth: number;
  payrollLocked: boolean;
  payrollRunStatus: string | null;
  days: MatrixDayHeader[];
  rows: MatrixEmployeeRow[];
}
