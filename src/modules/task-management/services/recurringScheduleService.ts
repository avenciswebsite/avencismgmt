/**
 * Avencis Workforce Management (WFM)
 * Module 02 — Permanent Recurring Schedules & Occurrences Service
 *
 * Bridges Supabase atomic RPCs (reconcile, complete, reopen, skip, pause, resume,
 * discontinue, archive, soft-delete, edit) with deterministic local/offline
 * fallback parity using `recurrenceEngine.ts`.
 */

import { supabase } from '../../../lib/supabase';
import { isMockMode } from '../../../services/serviceConfig';
import {
  CallerScope,
  ServiceResponse,
  errorResponse,
  successResponse,
} from '../../../services/serviceTypes';
import {
  createNotFoundError,
  createPermissionError,
  createValidationError,
  handleSupabaseError,
} from '../../../services/serviceErrors';
import {
  AssignmentScope,
  RecurringComplianceMetrics,
  RecurrenceFrequency,
  RecurrenceMissedPolicy,
  RecurrenceMonthlyRule,
  RecurrenceScheduleMode,
  RecurrenceScheduleStatus,
  TaskOccurrence,
  TaskPriority,
  TaskRecurrenceRule,
  TaskRecord,
  TaskVisibility,
} from '../types';
import { taskStore } from '../stores/taskStore';
import {
  WorkingCalendarOptions,
  addDaysIso,
  calculateOccurrenceWindow,
  formatCompletionFeedback,
  formatRecurrenceSummary,
  todayInTimezone,
} from '../utils/recurrenceEngine';
import { taskService } from './taskService';

function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

export interface CreateRecurringSchedulePayload {
  clientId: string;
  contextType?: 'personal' | 'avencis' | 'client';
  assigneeUserId?: string | null;
  title: string;
  description?: string;
  assignmentScope: AssignmentScope;
  primaryAssigneeId?: string | null;
  departmentId?: string | null;
  projectId?: string | null;
  priority: TaskPriority;
  visibility?: TaskVisibility;
  labelIds?: string[];
  requiresApproval?: boolean;
  frequency: RecurrenceFrequency;
  intervalValue?: number;
  weekdays?: number[];
  monthDay?: number | null;
  monthWeekdayOrdinal?: 1 | 2 | 3 | 4 | -1 | null;
  monthWeekday?: number | null;
  monthlyRule?: RecurrenceMonthlyRule;
  monthEndPolicy?: 'clamp_to_last_day' | 'skip_month';
  useWorkingDaysOnly?: boolean;
  scheduleMode?: RecurrenceScheduleMode;
  weekStartDay?: number;
  startDate: string;
  endType?: 'never' | 'on_date' | 'after_occurrences';
  endDate?: string | null;
  maxOccurrences?: number | null;
  scheduledTime?: string | null;
  deadlineTime?: string | null;
  deadlineOffsetHours?: number | null;
  missedPolicy?: RecurrenceMissedPolicy;
  reminderMinutesBefore?: number | null;
  reminderTime?: string | null;
  timezone?: string;
}

export function mapRecurrenceRuleRow(r: any): TaskRecurrenceRule {
  return {
    id: r.id,
    clientId: r.client_id,
    contextType: r.context_type || (r.visibility === 'private_personal' ? 'personal' : 'client'),
    assigneeUserId: r.assignee_user_id || null,
    sourceTaskId: r.source_task_id || null,
    title: r.title || 'Recurring Responsibility',
    description: r.description || '',
    assignmentScope: (r.assignment_scope || 'individual') as AssignmentScope,
    primaryAssigneeId: r.primary_assignee_id || null,
    departmentId: r.department_id || null,
    projectId: r.project_id || null,
    priority: (r.priority || 'p3') as TaskPriority,
    visibility: (r.visibility || 'company') as TaskVisibility,
    labelIds: Array.isArray(r.label_ids) ? r.label_ids : [],
    requiresApproval: Boolean(r.requires_approval),
    frequency: r.frequency as RecurrenceFrequency,
    intervalValue: Number(r.interval_value || 1),
    weekdays: Array.isArray(r.weekdays) ? r.weekdays : undefined,
    monthDay: r.month_day ?? null,
    monthWeekdayOrdinal: r.month_weekday_ordinal ?? null,
    monthWeekday: r.month_weekday ?? null,
    monthlyRule: (r.monthly_rule || 'specific_date') as RecurrenceMonthlyRule,
    monthEndPolicy: r.month_end_policy || 'clamp_to_last_day',
    useWorkingDaysOnly: Boolean(r.use_working_days_only),
    scheduleMode: (r.schedule_mode || 'fixed') as RecurrenceScheduleMode,
    weekStartDay: r.week_start_day ?? 1,
    startDate: r.start_date || new Date().toISOString().slice(0, 10),
    endType: (r.end_type || 'never') as 'never' | 'on_date' | 'after_occurrences',
    endDate: r.end_date || null,
    maxOccurrences: r.max_occurrences ?? null,
    occurrencesGenerated: Number(r.occurrences_generated || 0),
    scheduledTime: r.scheduled_time || null,
    deadlineTime: r.deadline_time || null,
    deadlineOffsetHours: r.deadline_offset_hours ?? null,
    missedPolicy: (r.missed_policy || 'record_as_missed') as RecurrenceMissedPolicy,
    scheduleStatus: (r.schedule_status || (r.is_active ? 'active' : 'discontinued')) as RecurrenceScheduleStatus,
    pausedAt: r.paused_at || null,
    pausedUntil: r.paused_until || null,
    pausedPeriodsRemaining: r.paused_periods_remaining ?? null,
    discontinuedAt: r.discontinued_at || null,
    discontinuedBy: r.discontinued_by || null,
    archivedAt: r.archived_at || null,
    deletedAt: r.deleted_at || null,
    nextOccurrenceDate: r.next_occurrence_date || null,
    lastReconciledAt: r.last_reconciled_at || null,
    lastGenerationError: r.last_generation_error || null,
    reminderMinutesBefore: r.reminder_minutes_before ?? null,
    reminderTime: r.reminder_time || null,
    timezone: r.timezone || 'Asia/Kolkata',
    ruleSummary: r.rule_summary || null,
    isActive: Boolean(r.is_active),
    version: Number(r.version || 1),
    createdBy: r.created_by || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function mapOccurrenceRow(r: any): TaskOccurrence {
  return {
    id: r.id,
    clientId: r.client_id,
    recurrenceRuleId: r.recurrence_rule_id,
    seriesId: r.series_id,
    taskId: r.task_id || null,
    occurrenceIndex: Number(r.occurrence_index || 1),
    occurrenceDate: r.occurrence_date,
    occurrenceKey: r.occurrence_key || r.occurrence_date,
    periodStart: r.period_start || r.occurrence_date,
    periodEnd: r.period_end || r.occurrence_date,
    scheduledTime: r.scheduled_time || null,
    dueAt: r.due_at || null,
    status: r.status,
    assigneeId: r.assignee_id || null,
    assigneeNameSnapshot: r.assignee_name_snapshot || null,
    rescheduledTo: r.rescheduled_to || null,
    completedAt: r.completed_at || null,
    completedBy: r.completed_by || null,
    completedByName: r.completed_by_name || null,
    isLate: Boolean(r.is_late),
    reopenedAt: r.reopened_at || null,
    reopenedBy: r.reopened_by || null,
    skippedBy: r.skipped_by || null,
    skippedAt: r.skipped_at || null,
    skippedReason: r.skipped_reason || null,
    missedAt: r.missed_at || null,
    approvalStatus: r.approval_status || 'not_required',
    isEditedSingle: Boolean(r.is_edited_single),
    notes: r.notes || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export const recurringScheduleService = {
  async getRecurringSchedules(
    clientId?: string | 'ALL',
    callerScope?: CallerScope
  ): Promise<ServiceResponse<TaskRecurrenceRule[]>> {
    if (isMockMode() || !isOnline()) {
      let rules = taskStore.getState().recurrenceRules.filter(r => !r.deletedAt);
      if (callerScope?.role && callerScope.role !== 'super_admin' && callerScope.clientId) {
        rules = rules.filter(r => r.clientId === callerScope.clientId);
      } else if (clientId && clientId !== 'ALL') {
        rules = rules.filter(r => r.clientId === clientId);
      }
      return successResponse(rules);
    }

    try {
      let query = (supabase as any)
        .from('task_recurrence_rules')
        .select('*')
        .is('deleted_at', null)
        .order('created_at', { ascending: false });

      if (callerScope?.role && callerScope.role !== 'super_admin' && callerScope.clientId) {
        query = query.eq('client_id', callerScope.clientId);
      } else if (clientId && clientId !== 'ALL') {
        query = query.eq('client_id', clientId);
      }

      const { data, error } = await query;
      if (error) return errorResponse(handleSupabaseError(error, 'recurringScheduleService.getRecurringSchedules'));
      return successResponse((data || []).map(mapRecurrenceRuleRow));
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'recurringScheduleService.getRecurringSchedules'));
    }
  },

  async getOccurrences(
    params: { clientId?: string | 'ALL'; ruleId?: string } = {},
    callerScope?: CallerScope
  ): Promise<ServiceResponse<TaskOccurrence[]>> {
    if (isMockMode() || !isOnline()) {
      let list = [...taskStore.getState().occurrences];
      if (callerScope?.role && callerScope.role !== 'super_admin' && callerScope.clientId) {
        list = list.filter(o => o.clientId === callerScope.clientId);
      } else if (params.clientId && params.clientId !== 'ALL') {
        list = list.filter(o => o.clientId === params.clientId);
      }
      if (params.ruleId) list = list.filter(o => o.recurrenceRuleId === params.ruleId);
      return successResponse(list.sort((a, b) => b.occurrenceDate.localeCompare(a.occurrenceDate)));
    }

    try {
      let query = (supabase as any)
        .from('task_occurrences')
        .select('*')
        .order('occurrence_date', { ascending: false })
        .limit(500);

      if (callerScope?.role && callerScope.role !== 'super_admin' && callerScope.clientId) {
        query = query.eq('client_id', callerScope.clientId);
      } else if (params.clientId && params.clientId !== 'ALL') {
        query = query.eq('client_id', params.clientId);
      }
      if (params.ruleId) {
        query = query.eq('recurrence_rule_id', params.ruleId);
      }

      const { data, error } = await query;
      if (error) return errorResponse(handleSupabaseError(error, 'recurringScheduleService.getOccurrences'));
      return successResponse((data || []).map(mapOccurrenceRow));
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'recurringScheduleService.getOccurrences'));
    }
  },

  async reconcileSchedules(
    clientId?: string | 'ALL' | null,
    asOfDateIso?: string,
    optionsByClient: Record<string, WorkingCalendarOptions> = {}
  ): Promise<ServiceResponse<{ generated: number; missedMarked: number; autoResumed: number }>> {
    if (isMockMode() || !isOnline()) {
      return this.reconcileSchedulesInStore(clientId || 'ALL', asOfDateIso, optionsByClient);
    }

    try {
      const targetClient = !clientId || clientId === 'ALL' ? null : clientId;
      const { data, error } = await (supabase as any).rpc('reconcile_recurring_schedules', {
        p_client_id: targetClient,
        p_as_of_date: asOfDateIso || null,
      });
      if (error) return errorResponse(handleSupabaseError(error, 'recurringScheduleService.reconcileSchedules'));
      return successResponse({
        generated: Number(data?.generated || 0),
        missedMarked: Number(data?.missed_marked || 0),
        autoResumed: Number(data?.auto_resumed || 0),
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'recurringScheduleService.reconcileSchedules'));
    }
  },

  /**
   * Local/Mock/Offline deterministic parity reconciler (used when offline or inside unit tests).
   */
  reconcileSchedulesInStore(
    clientId: string | 'ALL' = 'ALL',
    asOfDateIso?: string,
    optionsByClient: Record<string, WorkingCalendarOptions> = {}
  ): ServiceResponse<{ generated: number; missedMarked: number; autoResumed: number }> {
    const state = taskStore.getState();
    let generated = 0;
    let missedMarked = 0;
    let autoResumed = 0;

    for (const rule of state.recurrenceRules) {
      if (rule.deletedAt) continue;
      if (clientId !== 'ALL' && rule.clientId !== clientId) continue;

      const today = asOfDateIso || todayInTimezone(rule.timezone || 'Asia/Kolkata');
      const calOpts = optionsByClient[rule.clientId] || {};
      let wasAutoResumed = false;

      if (rule.scheduleStatus === 'paused' && rule.pausedUntil && rule.pausedUntil <= today) {
        rule.scheduleStatus = 'active';
        rule.isActive = true;
        rule.pausedAt = null;
        rule.pausedUntil = null;
        rule.pausedPeriodsRemaining = null;
        autoResumed++;
        wasAutoResumed = true;
      }

      if (rule.scheduleStatus !== 'active') continue;

      // Mark expired open occurrences
      const ruleOccs = state.occurrences.filter(o => o.recurrenceRuleId === rule.id);
      for (const occ of ruleOccs) {
        if (
          ['scheduled', 'pending', 'in_progress'].includes(occ.status) &&
          (occ.periodEnd || occ.occurrenceDate) < today
        ) {
          if (rule.missedPolicy === 'record_as_missed') {
            occ.status = 'missed';
            occ.missedAt = new Date().toISOString();
            const linkedTask = state.tasks.find(t => t.id === occ.taskId);
            if (linkedTask && linkedTask.statusKey !== 'completed') {
              linkedTask.statusKey = 'cancelled';
            }
            missedMarked++;
          } else {
            occ.status = 'overdue';
            occ.missedAt = occ.missedAt || new Date().toISOString();
          }
        }
      }

      if (
        rule.missedPolicy === 'require_completion' &&
        ruleOccs.some(o => ['scheduled', 'pending', 'in_progress', 'overdue', 'in_review'].includes(o.status))
      ) {
        continue;
      }

      const sortedDates = ruleOccs.map(o => o.occurrenceDate).sort();
      let lastDate = sortedDates.length > 0 ? sortedDates[sortedDates.length - 1] : null;
      if (wasAutoResumed) {
        lastDate = null;
      }

      for (let i = 0; i < 90; i++) {
        const anchor = wasAutoResumed && i === 0
          ? today
          : lastDate
          ? lastDate
          : (rule.startDate > addDaysIso(today, -90) ? rule.startDate : addDaysIso(today, -90));
        const win = calculateOccurrenceWindow(rule, anchor, (wasAutoResumed && i === 0) || !lastDate, calOpts);
        if (!win) break;

        if (win.periodStart <= today) {
          const exists = state.occurrences.some(
            o => o.recurrenceRuleId === rule.id && o.occurrenceKey === win.occurrenceKey
          );
          if (!exists) {
            if (
              rule.endType === 'after_occurrences' &&
              rule.maxOccurrences &&
              state.occurrences.filter(o => o.recurrenceRuleId === rule.id).length >= rule.maxOccurrences
            ) {
              break;
            }
            const occId = `occ-${rule.id}-${win.occurrenceKey}`;
            const taskId = `tsk-${rule.id}-${win.occurrenceKey}`;
            const idx = state.occurrences.filter(o => o.recurrenceRuleId === rule.id).length + 1;

            const occ: TaskOccurrence = {
              id: occId,
              clientId: rule.clientId,
              recurrenceRuleId: rule.id,
              seriesId: rule.id,
              taskId,
              occurrenceIndex: idx,
              occurrenceDate: win.occurrenceDate,
              occurrenceKey: win.occurrenceKey,
              periodStart: win.periodStart,
              periodEnd: win.periodEnd,
              scheduledTime: rule.scheduledTime || null,
              dueAt: rule.deadlineTime ? `${win.periodEnd}T${rule.deadlineTime}` : `${win.periodEnd}T23:59:59`,
              status: win.periodEnd < today ? (rule.missedPolicy === 'record_as_missed' ? 'missed' : 'overdue') : 'pending',
              assigneeId: rule.primaryAssigneeId || null,
              assigneeNameSnapshot: rule.primaryAssigneeName || null,
              approvalStatus: rule.requiresApproval ? 'pending' : 'not_required',
              missedAt: win.periodEnd < today ? new Date().toISOString() : null,
            };
            const t: TaskRecord = {
              id: taskId,
              clientId: rule.clientId,
              taskRef: `REC-${idx}`,
              title: rule.title,
              description: rule.description || '',
              taskType: 'operational',
              assignmentScope: rule.assignmentScope,
              primaryAssigneeId: rule.primaryAssigneeId || null,
              primaryAssigneeName: rule.primaryAssigneeName,
              creatorUserId: rule.createdBy || '',
              departmentId: rule.departmentId || null,
              projectId: rule.projectId || null,
              nestingDepth: 0,
              statusKey: occ.status === 'missed' ? 'cancelled' : 'todo',
              priority: rule.priority,
              startDate: win.periodStart,
              scheduledDate: win.occurrenceDate,
              scheduledTime: rule.scheduledTime || null,
              hardDeadline: occ.dueAt || null,
              timezone: rule.timezone || 'Asia/Kolkata',
              completionPercent: 0,
              recurrenceRuleId: rule.id,
              recurrenceSeriesId: rule.id,
              occurrenceId: occId,
              requiresApproval: rule.requiresApproval,
              approvalStatus: 'not_required',
              visibility: rule.visibility,
              sortPosition: 1000,
              isArchived: false,
              isDeleted: false,
              version: 1,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              labelIds: rule.labelIds || [],
            };
            state.occurrences.push(occ);
            state.tasks.unshift(t);
            rule.occurrencesGenerated = idx;
            generated++;
            if (occ.status === 'missed') missedMarked++;
          }
          lastDate = win.occurrenceDate;
        } else {
          rule.nextOccurrenceDate = win.occurrenceDate;
          break;
        }
      }

      const nextWin = calculateOccurrenceWindow(
        rule,
        lastDate && lastDate > today ? lastDate : today,
        !lastDate,
        calOpts
      );
      if (nextWin) {
        rule.nextOccurrenceDate = nextWin.occurrenceDate;
      }
    }

    taskStore.saveCache();
    return successResponse({ generated, missedMarked, autoResumed });
  },

  async createRecurringSchedule(
    payload: CreateRecurringSchedulePayload,
    actor: { userId: string; name: string; role?: string },
    callerScope?: CallerScope,
    asOfDateIso?: string,
    calendarOptions: WorkingCalendarOptions = {}
  ): Promise<ServiceResponse<{ rule: TaskRecurrenceRule; message: string }>> {
    if (!payload.clientId) return errorResponse(createValidationError('Destination company is required.'));
    if (!payload.title.trim()) return errorResponse(createValidationError('Task title is required.'));

    if (callerScope?.role === 'employee' && payload.assignmentScope !== 'personal') {
      return errorResponse(createPermissionError('Employees can only create personal recurring routines.'));
    }

    const ruleSummary = formatRecurrenceSummary({
      frequency: payload.frequency,
      intervalValue: payload.intervalValue ?? 1,
      weekdays: payload.weekdays,
      monthDay: payload.monthDay ?? null,
      monthWeekdayOrdinal: payload.monthWeekdayOrdinal ?? null,
      monthWeekday: payload.monthWeekday ?? null,
      monthlyRule: payload.monthlyRule,
      monthEndPolicy: payload.monthEndPolicy,
      useWorkingDaysOnly: Boolean(payload.useWorkingDaysOnly),
      scheduleMode: payload.scheduleMode || 'fixed',
      startDate: payload.startDate,
      scheduledTime: payload.scheduledTime,
      deadlineTime: payload.deadlineTime,
      endType: payload.endType || 'never',
      endDate: payload.endDate,
      maxOccurrences: payload.maxOccurrences,
    });

    const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `rec-${Date.now()}`;
    const newRule: TaskRecurrenceRule = {
      id,
      clientId: payload.clientId,
      contextType: payload.contextType || (payload.assignmentScope === 'personal' ? 'personal' : 'client'),
      assigneeUserId: payload.assigneeUserId || null,
      title: payload.title.trim(),
      description: payload.description || '',
      assignmentScope: payload.assignmentScope,
      primaryAssigneeId: payload.primaryAssigneeId || null,
      departmentId: payload.departmentId || null,
      projectId: payload.projectId || null,
      priority: payload.priority || 'p3',
      visibility: payload.visibility || (payload.assignmentScope === 'personal' ? 'private_personal' : 'company'),
      labelIds: payload.labelIds || [],
      requiresApproval: Boolean(payload.requiresApproval),
      frequency: payload.frequency,
      intervalValue: Math.max(1, payload.intervalValue || 1),
      weekdays: payload.weekdays,
      monthDay: payload.monthDay ?? null,
      monthWeekdayOrdinal: payload.monthWeekdayOrdinal ?? null,
      monthWeekday: payload.monthWeekday ?? null,
      monthlyRule: payload.monthlyRule || 'specific_date',
      monthEndPolicy: payload.monthEndPolicy || 'clamp_to_last_day',
      useWorkingDaysOnly: Boolean(payload.useWorkingDaysOnly || payload.frequency === 'working_days'),
      scheduleMode: payload.scheduleMode || 'fixed',
      weekStartDay: payload.weekStartDay ?? 1,
      startDate: payload.startDate,
      endType: payload.endType || 'never',
      endDate: payload.endDate || null,
      maxOccurrences: payload.maxOccurrences ?? null,
      occurrencesGenerated: 0,
      scheduledTime: payload.scheduledTime || null,
      deadlineTime: payload.deadlineTime || null,
      deadlineOffsetHours: payload.deadlineOffsetHours ?? null,
      missedPolicy: payload.missedPolicy || 'record_as_missed',
      scheduleStatus: 'active',
      timezone: payload.timezone || 'Asia/Kolkata',
      ruleSummary,
      isActive: true,
      version: 1,
      createdBy: actor.userId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (isMockMode() || !isOnline()) {
      taskStore.getState().recurrenceRules.unshift(newRule);
      this.reconcileSchedulesInStore(payload.clientId, asOfDateIso, {
        [payload.clientId]: calendarOptions,
      });
      return successResponse({
        rule: newRule,
        message: `Recurring responsibility scheduled: ${ruleSummary}`,
      });
    }

    try {
      const { data, error } = await (supabase as any)
        .from('task_recurrence_rules')
        .insert({
          id,
          client_id: newRule.clientId,
          context_type: newRule.contextType || 'client',
          assignee_user_id: newRule.assigneeUserId || null,
          title: newRule.title,
          description: newRule.description || null,
          assignment_scope: newRule.assignmentScope,
          primary_assignee_id: newRule.primaryAssigneeId,
          department_id: newRule.departmentId,
          project_id: newRule.projectId,
          priority: newRule.priority,
          visibility: newRule.visibility,
          label_ids: newRule.labelIds,
          requires_approval: newRule.requiresApproval,
          frequency: newRule.frequency,
          interval_value: newRule.intervalValue,
          weekdays: newRule.weekdays || null,
          month_day: newRule.monthDay,
          month_weekday_ordinal: newRule.monthWeekdayOrdinal,
          month_weekday: newRule.monthWeekday,
          monthly_rule: newRule.monthlyRule,
          month_end_policy: newRule.monthEndPolicy,
          use_working_days_only: newRule.useWorkingDaysOnly,
          schedule_mode: newRule.scheduleMode,
          week_start_day: newRule.weekStartDay,
          start_date: newRule.startDate,
          end_type: newRule.endType,
          end_date: newRule.endDate,
          max_occurrences: newRule.maxOccurrences,
          scheduled_time: newRule.scheduledTime,
          deadline_time: newRule.deadlineTime,
          deadline_offset_hours: newRule.deadlineOffsetHours,
          missed_policy: newRule.missedPolicy,
          reminder_minutes_before: payload.reminderMinutesBefore ?? null,
          reminder_time: payload.reminderTime || null,
          timezone: newRule.timezone,
          rule_summary: ruleSummary,
          schedule_status: 'active',
          is_active: true,
          created_by: actor.userId,
        })
        .select('*')
        .single();

      if (error) return errorResponse(handleSupabaseError(error, 'recurringScheduleService.createRecurringSchedule'));

      await (supabase as any).from('task_activity_logs').insert({
        client_id: newRule.clientId,
        entity_type: 'recurrence_rule',
        entity_id: data.id,
        action: 'schedule_created',
        actor_user_id: actor.userId,
        actor_name: actor.name || 'User',
        new_values: { rule_id: data.id, title: newRule.title, summary: ruleSummary },
        reason: 'Created permanent recurring responsibility',
      });

      if (newRule.primaryAssigneeId) {
        const { data: profile } = await (supabase as any)
          .from('user_profiles')
          .select('id')
          .eq('employee_id', newRule.primaryAssigneeId)
          .eq('is_active', true)
          .maybeSingle();
        if (profile?.id && profile.id !== actor.userId) {
          await (supabase as any).from('task_notifications').upsert(
            {
              client_id: newRule.clientId,
              recipient_user_id: profile.id,
              event_type: 'recurring_assigned',
              title: `New Recurring Responsibility: ${newRule.title}`,
              message: `${ruleSummary} (assigned by ${actor.name})`,
              entity_type: 'recurrence_rule',
              entity_id: data.id,
              deep_link: '/tasks/recurring',
              idempotency_key: `rec_assigned:${data.id}:${profile.id}`,
            },
            { onConflict: 'idempotency_key', ignoreDuplicates: true }
          );
        }
      }

      await this.reconcileSchedules(newRule.clientId, asOfDateIso);

      const { data: refreshed } = await (supabase as any)
        .from('task_recurrence_rules')
        .select('*')
        .eq('id', data.id)
        .single();

      return successResponse({
        rule: refreshed ? mapRecurrenceRuleRow(refreshed) : mapRecurrenceRuleRow(data),
        message: `Recurring responsibility scheduled: ${ruleSummary}`,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'recurringScheduleService.createRecurringSchedule'));
    }
  },

  async completeOccurrence(params: {
    taskId?: string | null;
    occurrenceId?: string | null;
    actorUserId: string;
    actorName?: string;
    notes?: string;
    asOfDateIso?: string;
    calendarOptions?: WorkingCalendarOptions;
  }): Promise<ServiceResponse<{ nextOccurrenceDate: string | null; feedbackMessage: string; submittedForApproval: boolean }>> {
    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const occ = state.occurrences.find(
        o => (params.occurrenceId && o.id === params.occurrenceId) || (params.taskId && o.taskId === params.taskId)
      );
      if (!occ) return errorResponse(createNotFoundError('Occurrence', params.occurrenceId || params.taskId || ''));
      const rule = state.recurrenceRules.find(r => r.id === occ.recurrenceRuleId);
      const today = params.asOfDateIso || todayInTimezone(rule?.timezone || 'Asia/Kolkata');

      if (occ.status === 'completed') {
        return successResponse({
          nextOccurrenceDate: rule?.nextOccurrenceDate || null,
          feedbackMessage: formatCompletionFeedback(rule, rule?.nextOccurrenceDate, false),
          submittedForApproval: false,
        });
      }

      if (rule?.requiresApproval && occ.taskId) {
        const t = state.tasks.find(x => x.id === occ.taskId);
        if (t && t.approvalStatus !== 'approved') {
          t.statusKey = 'in_review';
          t.approvalStatus = 'pending';
          occ.status = 'in_review';
          occ.approvalStatus = 'pending';
          taskStore.saveCache();
          return successResponse({
            nextOccurrenceDate: rule.nextOccurrenceDate || null,
            feedbackMessage: formatCompletionFeedback(rule, rule.nextOccurrenceDate, true),
            submittedForApproval: true,
          });
        }
      }

      occ.status = 'completed';
      occ.completedAt = new Date().toISOString();
      occ.completedBy = params.actorUserId;
      occ.completedByName = params.actorName || 'User';
      occ.isLate = today > (occ.periodEnd || occ.occurrenceDate);
      if (params.notes) occ.notes = params.notes;

      const t = state.tasks.find(x => x.id === occ.taskId);
      if (t) {
        t.statusKey = 'completed';
        t.completedAt = occ.completedAt;
        t.completedByUserId = params.actorUserId;
        t.completionPercent = 100;
      }

      let nextDate: string | null = rule?.nextOccurrenceDate || null;
      if (rule && rule.scheduleStatus === 'active') {
        const anchor = rule.scheduleMode === 'from_completion' ? today : (occ.periodEnd || occ.occurrenceDate);
        const win = calculateOccurrenceWindow(rule, anchor, false, params.calendarOptions || {});
        if (win && win.occurrenceKey !== occ.occurrenceKey) {
          nextDate = win.occurrenceDate;
          rule.nextOccurrenceDate = nextDate;
          if (win.periodStart <= today) {
            this.reconcileSchedulesInStore(rule.clientId, today, {
              [rule.clientId]: params.calendarOptions || {},
            });
          }
        }
      }

      taskStore.saveCache();
      return successResponse({
        nextOccurrenceDate: nextDate,
        feedbackMessage: formatCompletionFeedback(rule, nextDate, false),
        submittedForApproval: false,
      });
    }

    try {
      const { data, error } = await (supabase as any).rpc('complete_task_occurrence_atomic', {
        p_task_id: params.taskId || null,
        p_occurrence_id: params.occurrenceId || null,
        p_notes: params.notes || null,
        p_as_of_date: params.asOfDateIso || null,
      });
      if (error) return errorResponse(handleSupabaseError(error, 'recurringScheduleService.completeOccurrence'));

      const nextDate = data?.next_occurrence_date || null;
      const submittedForApproval = Boolean(data?.submitted_for_approval);
      const feedbackMessage = formatCompletionFeedback(
        {
          frequency: data?.frequency,
          scheduleMode: data?.scheduling_mode,
        },
        nextDate,
        submittedForApproval
      );
      return successResponse({
        nextOccurrenceDate: nextDate,
        feedbackMessage,
        submittedForApproval,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'recurringScheduleService.completeOccurrence'));
    }
  },

  async reopenOccurrence(params: {
    taskId?: string | null;
    occurrenceId?: string | null;
  }): Promise<ServiceResponse<boolean>> {
    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const occ = state.occurrences.find(
        o => (params.occurrenceId && o.id === params.occurrenceId) || (params.taskId && o.taskId === params.taskId)
      );
      if (!occ) return errorResponse(createNotFoundError('Occurrence', params.occurrenceId || params.taskId || ''));
      occ.status = 'pending';
      occ.completedAt = null;
      occ.completedBy = null;
      occ.completedByName = null;
      occ.isLate = false;
      const t = state.tasks.find(x => x.id === occ.taskId);
      if (t) {
        t.statusKey = 'todo';
        t.completedAt = null;
        t.completedByUserId = null;
        t.completionPercent = 0;
      }
      taskStore.saveCache();
      return successResponse(true);
    }

    try {
      const { error } = await (supabase as any).rpc('reopen_task_occurrence_atomic', {
        p_task_id: params.taskId || null,
        p_occurrence_id: params.occurrenceId || null,
      });
      if (error) return errorResponse(handleSupabaseError(error, 'recurringScheduleService.reopenOccurrence'));
      return successResponse(true);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'recurringScheduleService.reopenOccurrence'));
    }
  },

  async skipOccurrence(params: {
    taskId?: string | null;
    occurrenceId?: string | null;
    reason?: string;
    asOfDateIso?: string;
  }): Promise<ServiceResponse<{ nextOccurrenceDate: string | null }>> {
    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const occ = state.occurrences.find(
        o => (params.occurrenceId && o.id === params.occurrenceId) || (params.taskId && o.taskId === params.taskId)
      );
      if (!occ) return errorResponse(createNotFoundError('Occurrence', params.occurrenceId || params.taskId || ''));
      occ.status = 'skipped';
      occ.skippedAt = new Date().toISOString();
      occ.skippedReason = params.reason || null;
      const t = state.tasks.find(x => x.id === occ.taskId);
      if (t) t.statusKey = 'cancelled';
      const rule = state.recurrenceRules.find(r => r.id === occ.recurrenceRuleId);
      const nextWin = rule
        ? calculateOccurrenceWindow(rule, occ.periodEnd || occ.occurrenceDate, false)
        : null;
      if (rule && nextWin) rule.nextOccurrenceDate = nextWin.occurrenceDate;
      taskStore.saveCache();
      return successResponse({ nextOccurrenceDate: nextWin?.occurrenceDate || null });
    }

    try {
      const { data, error } = await (supabase as any).rpc('skip_task_occurrence_atomic', {
        p_task_id: params.taskId || null,
        p_occurrence_id: params.occurrenceId || null,
        p_reason: params.reason || null,
        p_as_of_date: params.asOfDateIso || null,
      });
      if (error) return errorResponse(handleSupabaseError(error, 'recurringScheduleService.skipOccurrence'));
      return successResponse({ nextOccurrenceDate: data?.next_occurrence_date || null });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'recurringScheduleService.skipOccurrence'));
    }
  },

  async manageScheduleAction(
    ruleId: string,
    action: 'pause' | 'resume' | 'discontinue' | 'archive' | 'soft_delete' | 'edit_schedule',
    payload: Record<string, any> = {}
  ): Promise<ServiceResponse<boolean>> {
    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const rule = state.recurrenceRules.find(r => r.id === ruleId);
      if (!rule) return errorResponse(createNotFoundError('Recurring Schedule', ruleId));
      const today = todayInTimezone(rule.timezone || 'Asia/Kolkata');

      if (action === 'pause') {
        rule.scheduleStatus = 'paused';
        rule.isActive = false;
        rule.pausedAt = new Date().toISOString();
        rule.pausedUntil = payload.paused_until || null;
        rule.pausedPeriodsRemaining = payload.paused_periods || null;
      } else if (action === 'resume') {
        rule.scheduleStatus = 'active';
        rule.isActive = true;
        rule.pausedAt = null;
        rule.pausedUntil = null;
        rule.pausedPeriodsRemaining = null;
        const win = calculateOccurrenceWindow(rule, today, true);
        if (win) rule.nextOccurrenceDate = win.occurrenceDate;
        this.reconcileSchedulesInStore(rule.clientId, today);
      } else if (action === 'discontinue') {
        rule.scheduleStatus = 'discontinued';
        rule.isActive = false;
        rule.discontinuedAt = new Date().toISOString();
        state.occurrences
          .filter(o => o.recurrenceRuleId === ruleId && ['scheduled', 'pending'].includes(o.status) && (o.periodStart || o.occurrenceDate) > today)
          .forEach(o => {
            o.status = 'cancelled';
          });
      } else if (action === 'archive') {
        rule.scheduleStatus = 'archived';
        rule.isActive = false;
        rule.archivedAt = new Date().toISOString();
      } else if (action === 'soft_delete') {
        rule.scheduleStatus = 'deleted';
        rule.isActive = false;
        rule.deletedAt = new Date().toISOString();
      } else if (action === 'edit_schedule') {
        if (payload.title) rule.title = payload.title;
        if (payload.description !== undefined) rule.description = payload.description;
        if (payload.assignment_scope) rule.assignmentScope = payload.assignment_scope;
        if (payload.primary_assignee_id !== undefined) rule.primaryAssigneeId = payload.primary_assignee_id;
        if (payload.department_id !== undefined) rule.departmentId = payload.department_id;
        if (payload.project_id !== undefined) rule.projectId = payload.project_id;
        if (payload.priority) rule.priority = payload.priority;
        if (payload.frequency) rule.frequency = payload.frequency;
        if (payload.interval_value) rule.intervalValue = payload.interval_value;
        if (payload.schedule_mode) rule.scheduleMode = payload.schedule_mode;
        if (payload.monthly_rule) rule.monthlyRule = payload.monthly_rule;
        if (payload.month_day !== undefined) rule.monthDay = payload.month_day;
        if (payload.weekdays !== undefined) rule.weekdays = payload.weekdays;
        if (payload.use_working_days_only !== undefined) rule.useWorkingDaysOnly = payload.use_working_days_only;
        if (payload.missed_policy) rule.missedPolicy = payload.missed_policy;
        if (payload.scheduled_time !== undefined) rule.scheduledTime = payload.scheduled_time;
        if (payload.deadline_time !== undefined) rule.deadlineTime = payload.deadline_time;
        if (payload.rule_summary) rule.ruleSummary = payload.rule_summary;
        rule.version += 1;
        state.occurrences
          .filter(o => o.recurrenceRuleId === ruleId && ['scheduled', 'pending'].includes(o.status) && !o.isEditedSingle)
          .forEach(o => {
            o.assigneeId = rule.primaryAssigneeId;
            const t = state.tasks.find(x => x.id === o.taskId);
            if (t) {
              t.title = rule.title;
              t.priority = rule.priority;
              t.primaryAssigneeId = rule.primaryAssigneeId;
              t.scheduledTime = rule.scheduledTime;
            }
          });
      }
      taskStore.saveCache();
      return successResponse(true);
    }

    try {
      const { error } = await (supabase as any).rpc('manage_recurrence_schedule_atomic', {
        p_rule_id: ruleId,
        p_action: action,
        p_payload: payload,
      });
      if (error) return errorResponse(handleSupabaseError(error, `recurringScheduleService.${action}`));
      return successResponse(true);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, `recurringScheduleService.${action}`));
    }
  },

  async editSingleOccurrence(
    taskId: string,
    occurrenceId: string | null | undefined,
    patch: {
      title?: string;
      description?: string;
      primaryAssigneeId?: string | null;
      scheduledDate?: string | null;
      scheduledTime?: string | null;
      priority?: TaskPriority;
      notes?: string;
    },
    callerScope?: CallerScope
  ): Promise<ServiceResponse<boolean>> {
    const taskRes = await taskService.updateTask(
      taskId,
      {
        title: patch.title,
        description: patch.description,
        primaryAssigneeId: patch.primaryAssigneeId,
        scheduledDate: patch.scheduledDate,
        scheduledTime: patch.scheduledTime,
        priority: patch.priority,
      },
      callerScope
    );
    if (!taskRes.success) return errorResponse(taskRes.error!);

    if (isMockMode() || !isOnline()) {
      if (occurrenceId) {
        const occ = taskStore.getState().occurrences.find(o => o.id === occurrenceId);
        if (occ) {
          occ.isEditedSingle = true;
          if (patch.primaryAssigneeId !== undefined) occ.assigneeId = patch.primaryAssigneeId;
          if (patch.scheduledTime !== undefined) occ.scheduledTime = patch.scheduledTime;
          if (patch.notes !== undefined) occ.notes = patch.notes;
          taskStore.saveCache();
        }
      }
      return successResponse(true);
    }

    if (occurrenceId) {
      await (supabase as any)
        .from('task_occurrences')
        .update({
          is_edited_single: true,
          assignee_id: patch.primaryAssigneeId !== undefined ? patch.primaryAssigneeId : undefined,
          scheduled_time: patch.scheduledTime !== undefined ? patch.scheduledTime : undefined,
          notes: patch.notes !== undefined ? patch.notes : undefined,
        })
        .eq('id', occurrenceId);
    }
    return successResponse(true);
  },

  /**
   * Computes recurring task compliance metrics strictly from historical/active occurrence records.
   * Excludes future occurrences, paused schedules, and intentional skips from completion rate denominator.
   * Never connects missed occurrences to payroll deductions.
   */
  computeRecurringCompliance(
    rules: TaskRecurrenceRule[],
    occurrences: TaskOccurrence[],
    filter: {
      clientId?: string | 'ALL';
      departmentId?: string | 'ALL';
      employeeId?: string | 'ALL';
      frequency?: string | 'ALL';
      dateFrom?: string;
      dateTo?: string;
    } = {}
  ): RecurringComplianceMetrics {
    const filteredRules = rules.filter(r => {
      if (r.deletedAt) return false;
      if (filter.clientId && filter.clientId !== 'ALL' && r.clientId !== filter.clientId) return false;
      if (filter.departmentId && filter.departmentId !== 'ALL' && r.departmentId !== filter.departmentId) return false;
      if (filter.employeeId && filter.employeeId !== 'ALL' && r.primaryAssigneeId !== filter.employeeId) return false;
      if (filter.frequency && filter.frequency !== 'ALL') {
        if (filter.frequency === 'daily' && !['daily', 'working_days', 'every_n_days'].includes(r.frequency)) return false;
        if (filter.frequency === 'weekly' && !['weekly', 'every_n_weeks'].includes(r.frequency)) return false;
        if (filter.frequency === 'monthly' && r.frequency !== 'monthly') return false;
      }
      return true;
    });

    const ruleIds = new Set(filteredRules.map(r => r.id));
    const filteredOccs = occurrences.filter(o => {
      if (!ruleIds.has(o.recurrenceRuleId)) return false;
      if (filter.employeeId && filter.employeeId !== 'ALL' && o.assigneeId !== filter.employeeId) return false;
      if (filter.dateFrom && o.occurrenceDate < filter.dateFrom) return false;
      if (filter.dateTo && o.occurrenceDate > filter.dateTo) return false;
      return true;
    });

    const activeRules = filteredRules.filter(r => r.scheduleStatus === 'active');
    const dailySchedules = activeRules.filter(r => ['daily', 'working_days', 'every_n_days'].includes(r.frequency)).length;
    const weeklySchedules = activeRules.filter(r => ['weekly', 'every_n_weeks'].includes(r.frequency)).length;
    const monthlySchedules = activeRules.filter(r => r.frequency === 'monthly').length;
    const pausedSchedules = filteredRules.filter(r => r.scheduleStatus === 'paused').length;

    const completed = filteredOccs.filter(o => o.status === 'completed');
    const onTimeCompletedCount = completed.filter(o => !o.isLate).length;
    const lateCompletedCount = completed.filter(o => o.isLate).length;
    const pendingOccurrences = filteredOccs.filter(o => ['scheduled', 'pending', 'in_progress', 'in_review'].includes(o.status)).length;
    const missedOccurrences = filteredOccs.filter(o => o.status === 'missed').length;
    const overdueOccurrences = filteredOccs.filter(o => o.status === 'overdue').length;
    const skippedOccurrences = filteredOccs.filter(o => o.status === 'skipped').length;

    // Exclude skips & future scheduled items from finished denominator
    const applicableFinishedPeriods = completed.length + missedOccurrences + overdueOccurrences;
    const completionRatePercent = applicableFinishedPeriods > 0
      ? Math.round((completed.length / applicableFinishedPeriods) * 100)
      : 100;
    const onTimeRatePercent = applicableFinishedPeriods > 0
      ? Math.round((onTimeCompletedCount / applicableFinishedPeriods) * 100)
      : 100;

    return {
      totalActiveSchedules: activeRules.length,
      dailySchedules,
      weeklySchedules,
      monthlySchedules,
      pausedSchedules,
      completedOccurrences: completed.length,
      onTimeCompletedCount,
      lateCompletedCount,
      pendingOccurrences,
      missedOccurrences,
      overdueOccurrences,
      skippedOccurrences,
      applicableFinishedPeriods,
      completionRatePercent,
      onTimeRatePercent,
    };
  },
};
