/**
 * Avencis Workforce Management (WFM)
 * Module 02 — Notifications, Reminders, Workload, Performance Analytics,
 *               Module Settings & Integration Service
 */

import { supabase } from '../../../lib/supabase';
import { isMockMode } from '../../../services/serviceConfig';
import {
  CallerScope,
  ServiceResponse,
  errorResponse,
  successResponse,
} from '../../../services/serviceTypes';
import { createPermissionError, handleSupabaseError } from '../../../services/serviceErrors';
import { employeeService } from '../../../services/employeeService';
import { leaveService } from '../../../services/leaveService';
import { policyService } from '../../../services/policyService';
import {
  TaskExternalIntegration,
  TaskModuleSettings,
  TaskNotification,
  TaskNotificationPreferences,
  TaskRecord,
  TaskReminder,
  TaskRolePermission,
} from '../types';
import { taskStore } from '../stores/taskStore';
import { isTaskOverdue, toLocalIsoDate } from '../permissions/taskPermissions';

function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

export interface EmployeeWorkloadSummary {
  employeeId: string;
  clientId: string;
  employeeName: string;
  employeeCode: string;
  departmentId: string | null;
  designation: string;
  activeCount: number;
  upcomingCount: number;
  overdueCount: number;
  urgentP1Count: number;
  blockedCount: number;
  estimatedMinutes: number;
  approvedLeaveDaysUpcoming: number;
  hasLeaveConflict: boolean;
  onTimeCompletedCount: number;
  totalCompletedCount: number;
  reopenedCount: number;
}

export interface ExecutiveSummaryMetrics {
  totalActive: number;
  dueToday: number;
  upcoming: number;
  overdue: number;
  completed: number;
  blocked: number;
  awaitingApproval: number;
  unassigned: number;
  activeProjects: number;
  activeObjectives: number;
  kpisAtRisk: number;
}

export const taskNotificationAnalyticsService = {
  // --- Notifications ---
  async getNotifications(userId: string): Promise<ServiceResponse<TaskNotification[]>> {
    if (isMockMode() || !isOnline()) {
      return successResponse(
        taskStore
          .getState()
          .notifications.filter(n => n.recipientUserId === userId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      );
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_notifications')
        .select('*')
        .eq('recipient_user_id', userId)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) return errorResponse(handleSupabaseError(error, 'taskNotificationService.getNotifications'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          recipientUserId: r.recipient_user_id,
          eventType: r.event_type,
          title: r.title,
          message: r.message,
          entityType: r.entity_type,
          entityId: r.entity_id,
          deepLink: r.deep_link,
          isRead: Boolean(r.is_read),
          readAt: r.read_at,
          createdAt: r.created_at,
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskNotificationService.getNotifications'));
    }
  },

  async markNotificationRead(notificationId: string): Promise<ServiceResponse<boolean>> {
    if (isMockMode() || !isOnline()) {
      const n = taskStore.getState().notifications.find(x => x.id === notificationId);
      if (n) {
        n.isRead = true;
        n.readAt = new Date().toISOString();
        taskStore.saveCache();
      }
      return successResponse(true);
    }
    try {
      const { error } = await (supabase as any)
        .from('task_notifications')
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq('id', notificationId);
      if (error) return errorResponse(handleSupabaseError(error, 'taskNotificationService.markNotificationRead'));
      return successResponse(true);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskNotificationService.markNotificationRead'));
    }
  },

  async createNotification(params: {
    clientId: string;
    recipientUserId: string;
    eventType: string;
    title: string;
    message: string;
    entityType: string;
    entityId: string;
    deepLink: string;
    idempotencyKey?: string;
  }): Promise<ServiceResponse<TaskNotification>> {
    const now = new Date().toISOString();
    if (isMockMode() || !isOnline()) {
      const existing = params.idempotencyKey
        ? taskStore.getState().notifications.find(n => (n as any).idempotencyKey === params.idempotencyKey)
        : undefined;
      if (existing) return successResponse(existing);
      const item: TaskNotification = {
        id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        clientId: params.clientId,
        recipientUserId: params.recipientUserId,
        eventType: params.eventType,
        title: params.title,
        message: params.message,
        entityType: params.entityType,
        entityId: params.entityId,
        deepLink: params.deepLink,
        isRead: false,
        createdAt: now,
      };
      taskStore.getState().notifications.unshift(item);
      taskStore.saveCache();
      return successResponse(item);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_notifications')
        .upsert(
          {
            client_id: params.clientId,
            recipient_user_id: params.recipientUserId,
            event_type: params.eventType,
            title: params.title,
            message: params.message,
            entity_type: params.entityType,
            entity_id: params.entityId,
            deep_link: params.deepLink,
            idempotency_key: params.idempotencyKey || null,
          },
          { onConflict: 'idempotency_key', ignoreDuplicates: true }
        )
        .select('*')
        .maybeSingle();
      if (error) return errorResponse(handleSupabaseError(error, 'taskNotificationService.createNotification'));
      return successResponse({
        id: data?.id || `notif-${Date.now()}`,
        clientId: params.clientId,
        recipientUserId: params.recipientUserId,
        eventType: params.eventType,
        title: params.title,
        message: params.message,
        entityType: params.entityType,
        entityId: params.entityId,
        deepLink: params.deepLink,
        isRead: false,
        createdAt: data?.created_at || now,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskNotificationService.createNotification'));
    }
  },

  // --- Reminders ---
  async getRemindersForTask(taskId: string): Promise<ServiceResponse<TaskReminder[]>> {
    if (isMockMode() || !isOnline()) {
      return successResponse(taskStore.getState().reminders.filter(r => r.taskId === taskId));
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_reminders')
        .select('*')
        .eq('task_id', taskId)
        .order('remind_at');
      if (error) return errorResponse(handleSupabaseError(error, 'taskNotificationService.getRemindersForTask'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          taskId: r.task_id,
          userId: r.user_id,
          reminderType: r.reminder_type,
          remindAt: r.remind_at,
          relativeMinutesBefore: r.relative_minutes_before,
          isUrgent: Boolean(r.is_urgent),
          channel: r.channel,
          deliveryStatus: r.delivery_status,
          retryCount: r.retry_count,
          lastError: r.last_error,
          sentAt: r.sent_at,
          createdAt: r.created_at,
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskNotificationService.getRemindersForTask'));
    }
  },

  async createReminder(params: {
    clientId: string;
    taskId: string;
    userId: string;
    reminderType: TaskReminder['reminderType'];
    remindAt?: string | null;
    relativeMinutesBefore?: number | null;
    isUrgent?: boolean;
    channel?: TaskReminder['channel'];
  }): Promise<ServiceResponse<TaskReminder>> {
    const channel = params.channel || 'in_app';
    // External email/push cannot be faked when provider credentials are unconfigured
    const deliveryStatus: TaskReminder['deliveryStatus'] =
      channel === 'in_app' ? 'pending' : 'deferred';
    const lastError =
      channel !== 'in_app'
        ? `External ${channel} delivery provider is not configured; reminder recorded as deferred.`
        : null;

    if (isMockMode() || !isOnline()) {
      const rem: TaskReminder = {
        id: `rem-${Date.now()}`,
        clientId: params.clientId,
        taskId: params.taskId,
        userId: params.userId,
        reminderType: params.reminderType,
        remindAt: params.remindAt || null,
        relativeMinutesBefore: params.relativeMinutesBefore ?? null,
        isUrgent: Boolean(params.isUrgent),
        channel,
        deliveryStatus,
        retryCount: 0,
        lastError,
        createdAt: new Date().toISOString(),
      };
      taskStore.getState().reminders.push(rem);
      taskStore.saveCache();
      return successResponse(rem);
    }

    try {
      const { data, error } = await (supabase as any)
        .from('task_reminders')
        .insert({
          client_id: params.clientId,
          task_id: params.taskId,
          user_id: params.userId,
          reminder_type: params.reminderType,
          remind_at: params.remindAt || null,
          relative_minutes_before: params.relativeMinutesBefore ?? null,
          is_urgent: Boolean(params.isUrgent),
          channel,
          delivery_status: deliveryStatus,
          last_error: lastError,
          idempotency_key: `rem:${params.taskId}:${params.userId}:${params.remindAt || Date.now()}`,
        })
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'taskNotificationService.createReminder'));
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        taskId: data.task_id,
        userId: data.user_id,
        reminderType: data.reminder_type,
        remindAt: data.remind_at,
        relativeMinutesBefore: data.relative_minutes_before,
        isUrgent: Boolean(data.is_urgent),
        channel: data.channel,
        deliveryStatus: data.delivery_status,
        retryCount: data.retry_count,
        lastError: data.last_error,
        createdAt: data.created_at,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskNotificationService.createReminder'));
    }
  },

  async getNotificationPreferences(userId: string): Promise<ServiceResponse<TaskNotificationPreferences>> {
    const fallback: TaskNotificationPreferences = {
      userId,
      inAppEnabled: true,
      emailEnabled: false,
      pushEnabled: false,
      eventsConfig: {
        assigned: true,
        reassigned: true,
        deadline_upcoming: true,
        overdue: true,
        comment: true,
        mention: true,
        status_change: true,
        approval_request: true,
        approval_decision: true,
        dependency_resolved: true,
        kpi_review_due: true,
        kpi_target_missed: true,
        objective_update: true,
      },
    };
    if (isMockMode() || !isOnline()) {
      return successResponse(taskStore.getState().notificationPrefs[userId] || fallback);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_notification_preferences')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();
      if (error || !data) return successResponse(fallback);
      return successResponse({
        userId: data.user_id,
        inAppEnabled: Boolean(data.in_app_enabled),
        emailEnabled: Boolean(data.email_enabled),
        pushEnabled: Boolean(data.push_enabled),
        quietHoursStart: data.quiet_hours_start,
        quietHoursEnd: data.quiet_hours_end,
        eventsConfig: data.events_config || fallback.eventsConfig,
      });
    } catch {
      return successResponse(fallback);
    }
  },

  async saveNotificationPreferences(prefs: TaskNotificationPreferences): Promise<ServiceResponse<TaskNotificationPreferences>> {
    if (isMockMode() || !isOnline()) {
      taskStore.getState().notificationPrefs[prefs.userId] = prefs;
      taskStore.saveCache();
      return successResponse(prefs);
    }
    try {
      const { error } = await (supabase as any).from('task_notification_preferences').upsert({
        user_id: prefs.userId,
        in_app_enabled: prefs.inAppEnabled,
        email_enabled: prefs.emailEnabled,
        push_enabled: prefs.pushEnabled,
        quiet_hours_start: prefs.quietHoursStart || null,
        quiet_hours_end: prefs.quietHoursEnd || null,
        events_config: prefs.eventsConfig,
        updated_at: new Date().toISOString(),
      });
      if (error) return errorResponse(handleSupabaseError(error, 'taskNotificationService.saveNotificationPreferences'));
      return successResponse(prefs);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskNotificationService.saveNotificationPreferences'));
    }
  },

  // --- Executive & Workload Analytics (Reuses Employee + Approved Leave Data) ---
  computeExecutiveSummary(
    tasks: TaskRecord[],
    projectsCount: number,
    objectivesCount: number,
    kpisAtRiskCount: number
  ): ExecutiveSummaryMetrics {
    const todayIso = toLocalIsoDate();
    const active = tasks.filter(t => !t.isDeleted && !t.isArchived && t.statusKey !== 'completed' && t.statusKey !== 'cancelled');
    const completed = tasks.filter(t => !t.isDeleted && t.statusKey === 'completed');
    return {
      totalActive: active.length,
      dueToday: active.filter(t => t.scheduledDate === todayIso).length,
      upcoming: active.filter(t => Boolean(t.scheduledDate && t.scheduledDate > todayIso)).length,
      overdue: active.filter(t => isTaskOverdue(t)).length,
      completed: completed.length,
      blocked: active.filter(t => t.statusKey === 'blocked').length,
      awaitingApproval: active.filter(t => t.statusKey === 'in_review' || t.approvalStatus === 'pending').length,
      unassigned: active.filter(t => !t.primaryAssigneeId).length,
      activeProjects: projectsCount,
      activeObjectives: objectivesCount,
      kpisAtRisk: kpisAtRiskCount,
    };
  },

  async computeWorkloadWithLeave(
    tasks: TaskRecord[],
    clientId: string | 'ALL',
    callerScope?: CallerScope
  ): Promise<ServiceResponse<EmployeeWorkloadSummary[]>> {
    if (callerScope?.role === 'employee') {
      return errorResponse(createPermissionError('Workload reports require managerial privileges.'));
    }

    const empRes = await employeeService.getEmployees(
      clientId !== 'ALL' ? { clientId } : undefined,
      callerScope
    );
    if (!empRes.success || !empRes.data) {
      return errorResponse(empRes.error || createPermissionError('Unable to load employees.'));
    }

    const employees = empRes.data.filter(e => e.status === 'ACTIVE');
    const todayIso = new Date().toISOString().slice(0, 10);
    const next14 = new Date();
    next14.setDate(next14.getDate() + 14);
    const next14Iso = next14.toISOString().slice(0, 10);

    // Fetch approved leave requests per distinct client to surface leave conflicts accurately
    const distinctClients = Array.from(new Set(employees.map(e => e.client_id)));
    const leavesByEmp: Record<string, { start: string; end: string; days: number }[]> = {};
    for (const cid of distinctClients) {
      const lRes = await leaveService.getLeaveRequests({ clientId: cid, status: 'APPROVED' }, callerScope);
      if (lRes.success && lRes.data) {
        for (const lr of lRes.data) {
          if (lr.end_date >= todayIso && lr.start_date <= next14Iso) {
            if (!leavesByEmp[lr.employee_id]) leavesByEmp[lr.employee_id] = [];
            leavesByEmp[lr.employee_id].push({
              start: lr.start_date,
              end: lr.end_date,
              days: Number(lr.total_days || 1),
            });
          }
        }
      }
    }

    const summaries: EmployeeWorkloadSummary[] = employees.map(emp => {
      const empTasks = tasks.filter(t => !t.isDeleted && !t.isArchived && t.primaryAssigneeId === emp.id);
      const active = empTasks.filter(t => t.statusKey !== 'completed' && t.statusKey !== 'cancelled');
      const completed = empTasks.filter(t => t.statusKey === 'completed');
      const empLeaves = leavesByEmp[emp.id] || [];
      const approvedLeaveDaysUpcoming = empLeaves.reduce((s, l) => s + l.days, 0);
      const hasLeaveConflict = active.some(t =>
        t.scheduledDate ? empLeaves.some(l => t.scheduledDate! >= l.start && t.scheduledDate! <= l.end) : false
      );

      return {
        employeeId: emp.id,
        clientId: emp.client_id,
        employeeName: `${emp.first_name} ${emp.last_name}`,
        employeeCode: emp.employee_code,
        departmentId: emp.department_id,
        designation: emp.designation,
        activeCount: active.length,
        upcomingCount: active.filter(t => Boolean(t.scheduledDate && t.scheduledDate >= todayIso)).length,
        overdueCount: active.filter(t => isTaskOverdue(t)).length,
        urgentP1Count: active.filter(t => t.priority === 'p1').length,
        blockedCount: active.filter(t => t.statusKey === 'blocked').length,
        estimatedMinutes: active.reduce((s, t) => s + (t.estimatedMinutes || 0), 0),
        approvedLeaveDaysUpcoming,
        hasLeaveConflict,
        onTimeCompletedCount: completed.filter(t => {
          if (!t.hardDeadline || !t.completedAt) return true;
          return t.completedAt <= t.hardDeadline;
        }).length,
        totalCompletedCount: completed.length,
        reopenedCount: 0,
      };
    });

    return successResponse(summaries);
  },

  // --- Company Settings, Role Permissions & Integrations ---
  async getModuleSettings(clientId: string): Promise<ServiceResponse<TaskModuleSettings>> {
    const defaultSettings: TaskModuleSettings = {
      id: `tset-${clientId}`,
      clientId,
      defaultPriority: 'p3',
      requireApprovalByDefault: false,
      allowSelfApproval: false,
      defaultReviewerRole: 'client_manager',
      workingDays: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'],
      maxSubtaskDepth: 5,
      maxAttachmentSizeMb: 10,
      allowEmployeeTaskCreation: true,
      allowEmployeeReassignment: false,
      allowGuestAccess: false,
      personalTaskVisibilityPolicy: 'PRIVATE_TO_CREATOR',
      defaultKpiReviewFrequency: 'monthly',
      escalationThrottlingMinutes: 720,
      enabledFeatures: {
        kanban: true,
        calendar: true,
        table: true,
        objectives: true,
        kpis: true,
        approvals: true,
        escalations: true,
        recurrence: true,
        attachments: true,
        voice_notes: true,
        personal_goals: true,
      },
    };

    if (!clientId || clientId === 'ALL') return successResponse(defaultSettings);

    // Reuse weeklyOffDays from existing clientPolicy when creating default
    const polRes = await policyService.getClientPolicy(clientId);
    if (polRes.success && polRes.data?.weekly_off_days) {
      const offs = new Set(polRes.data.weekly_off_days.map(d => d.toUpperCase()));
      defaultSettings.workingDays = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'].filter(
        d => !offs.has(d)
      );
    }

    if (isMockMode() || !isOnline()) {
      return successResponse(taskStore.getState().settingsByClient[clientId] || defaultSettings);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_module_settings')
        .select('*')
        .eq('client_id', clientId)
        .maybeSingle();
      if (error || !data) return successResponse(defaultSettings);
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        defaultPriority: data.default_priority,
        requireApprovalByDefault: Boolean(data.require_approval_by_default),
        allowSelfApproval: Boolean(data.allow_self_approval),
        defaultReviewerRole: data.default_reviewer_role,
        workingDays: data.working_days || defaultSettings.workingDays,
        maxSubtaskDepth: data.max_subtask_depth,
        maxAttachmentSizeMb: data.max_attachment_size_mb,
        allowEmployeeTaskCreation: Boolean(data.allow_employee_task_creation),
        allowEmployeeReassignment: Boolean(data.allow_employee_reassignment),
        allowGuestAccess: Boolean(data.allow_guest_access),
        personalTaskVisibilityPolicy: data.personal_task_visibility_policy,
        defaultKpiReviewFrequency: data.default_kpi_review_frequency,
        escalationThrottlingMinutes: data.escalation_throttling_minutes,
        enabledFeatures: data.enabled_features || defaultSettings.enabledFeatures,
      });
    } catch {
      return successResponse(defaultSettings);
    }
  },

  async saveModuleSettings(settings: TaskModuleSettings): Promise<ServiceResponse<TaskModuleSettings>> {
    if (isMockMode() || !isOnline()) {
      taskStore.getState().settingsByClient[settings.clientId] = settings;
      taskStore.saveCache();
      return successResponse(settings);
    }
    try {
      const { error } = await (supabase as any).from('task_module_settings').upsert(
        {
          client_id: settings.clientId,
          default_priority: settings.defaultPriority,
          require_approval_by_default: settings.requireApprovalByDefault,
          allow_self_approval: settings.allowSelfApproval,
          default_reviewer_role: settings.defaultReviewerRole,
          working_days: settings.workingDays,
          max_subtask_depth: settings.maxSubtaskDepth,
          max_attachment_size_mb: settings.maxAttachmentSizeMb,
          allow_employee_task_creation: settings.allowEmployeeTaskCreation,
          allow_employee_reassignment: settings.allowEmployeeReassignment,
          allow_guest_access: settings.allowGuestAccess,
          personal_task_visibility_policy: settings.personalTaskVisibilityPolicy,
          default_kpi_review_frequency: settings.defaultKpiReviewFrequency,
          escalation_throttling_minutes: settings.escalationThrottlingMinutes,
          enabled_features: settings.enabledFeatures,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'client_id' }
      );
      if (error) return errorResponse(handleSupabaseError(error, 'taskNotificationService.saveModuleSettings'));
      return successResponse(settings);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskNotificationService.saveModuleSettings'));
    }
  },

  async getRolePermissions(clientId: string): Promise<ServiceResponse<TaskRolePermission[]>> {
    if (isMockMode() || !isOnline()) {
      return successResponse(taskStore.getState().rolePermissions.filter(r => r.clientId === clientId));
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_role_permissions')
        .select('*')
        .eq('client_id', clientId);
      if (error) return errorResponse(handleSupabaseError(error, 'taskNotificationService.getRolePermissions'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          roleName: r.role_name,
          canViewCompanyTasks: Boolean(r.can_view_company_tasks),
          canCreateTasks: Boolean(r.can_create_tasks),
          canAssignTasks: Boolean(r.can_assign_tasks),
          canAssignCompanyWide: Boolean(r.can_assign_company_wide),
          canApproveTasks: Boolean(r.can_approve_tasks),
          canManageProjects: Boolean(r.can_manage_projects),
          canManageObjectives: Boolean(r.can_manage_objectives),
          canManageKpis: Boolean(r.can_manage_kpis),
          canRecordKpiMeasurements: Boolean(r.can_record_kpi_measurements),
          canManageTemplates: Boolean(r.can_manage_templates),
          canManageWorkflows: Boolean(r.can_manage_workflows),
          canViewReports: Boolean(r.can_view_reports),
          canExportData: Boolean(r.can_export_data),
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskNotificationService.getRolePermissions'));
    }
  },

  async getIntegrations(clientId: string): Promise<ServiceResponse<TaskExternalIntegration[]>> {
    if (isMockMode() || !isOnline()) {
      return successResponse(taskStore.getState().integrations.filter(i => i.clientId === clientId));
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_external_integrations')
        .select('*')
        .eq('client_id', clientId);
      if (error) return errorResponse(handleSupabaseError(error, 'taskNotificationService.getIntegrations'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          provider: r.provider,
          displayName: r.display_name,
          status: r.status,
          configMetadata: r.config_metadata || {},
          updatedAt: r.updated_at,
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskNotificationService.getIntegrations'));
    }
  },

  async saveIntegration(item: Omit<TaskExternalIntegration, 'id' | 'updatedAt'>): Promise<ServiceResponse<TaskExternalIntegration>> {
    const now = new Date().toISOString();
    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const idx = state.integrations.findIndex(i => i.clientId === item.clientId && i.provider === item.provider);
      const record: TaskExternalIntegration = {
        ...item,
        id: idx >= 0 ? state.integrations[idx].id : `int-${Date.now()}`,
        updatedAt: now,
      };
      if (idx >= 0) state.integrations[idx] = record;
      else state.integrations.push(record);
      taskStore.saveCache();
      return successResponse(record);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_external_integrations')
        .upsert(
          {
            client_id: item.clientId,
            provider: item.provider,
            display_name: item.displayName,
            status: item.status,
            config_metadata: item.configMetadata,
            updated_at: now,
          },
          { onConflict: 'client_id,provider' }
        )
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'taskNotificationService.saveIntegration'));
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        provider: data.provider,
        displayName: data.display_name,
        status: data.status,
        configMetadata: data.config_metadata || {},
        updatedAt: data.updated_at,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskNotificationService.saveIntegration'));
    }
  },
};
