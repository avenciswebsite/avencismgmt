/**
 * Avencis Workforce Management (WFM)
 * Module 02 — Labels, Saved Filters, Templates, User Preferences & Recurrence Service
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
  createValidationError,
  handleSupabaseError,
} from '../../../services/serviceErrors';
import {
  FilterGroup,
  TaskLabel,
  TaskLayout,
  TaskOccurrence,
  TaskRecurrenceRule,
  TaskSavedFilter,
  TaskTemplate,
  TaskUserPreferences,
} from '../types';
import { taskStore } from '../stores/taskStore';
import { computeNextOccurrenceDate, generateBoundedOccurrences } from '../utils/recurrenceEngine';
import { taskService } from './taskService';

function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

export const taskFilterLabelService = {
  // --- Labels ---
  async getLabels(clientId?: string | 'ALL'): Promise<ServiceResponse<TaskLabel[]>> {
    if (isMockMode() || !isOnline()) {
      let list = [...taskStore.getState().labels];
      if (clientId && clientId !== 'ALL') list = list.filter(l => l.clientId === clientId);
      return successResponse(list);
    }
    try {
      let query = (supabase as any).from('task_labels').select('*').order('name');
      if (clientId && clientId !== 'ALL') query = query.eq('client_id', clientId);
      const { data, error } = await query;
      if (error) return errorResponse(handleSupabaseError(error, 'taskFilterLabelService.getLabels'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          name: r.name,
          color: r.color,
          description: r.description,
          scope: r.scope,
          ownerUserId: r.owner_user_id,
          isFavorite: Boolean(r.is_favorite),
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskFilterLabelService.getLabels'));
    }
  },

  async createLabel(params: {
    clientId: string;
    name: string;
    color?: string;
    description?: string;
    scope: TaskLabel['scope'];
    ownerUserId?: string;
  }): Promise<ServiceResponse<TaskLabel>> {
    if (!params.name.trim()) return errorResponse(createValidationError('Label name is required.'));
    if (isMockMode() || !isOnline()) {
      const label: TaskLabel = {
        id: `lbl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        clientId: params.clientId,
        name: params.name.trim(),
        color: params.color || '#515c88',
        description: params.description,
        scope: params.scope,
        ownerUserId: params.ownerUserId,
        isFavorite: false,
      };
      taskStore.getState().labels.push(label);
      taskStore.saveCache();
      return successResponse(label);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_labels')
        .insert({
          client_id: params.clientId,
          name: params.name.trim(),
          color: params.color || '#515c88',
          description: params.description || null,
          scope: params.scope,
          owner_user_id: params.ownerUserId || null,
        })
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'taskFilterLabelService.createLabel'));
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        name: data.name,
        color: data.color,
        description: data.description,
        scope: data.scope,
        ownerUserId: data.owner_user_id,
        isFavorite: data.is_favorite,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskFilterLabelService.createLabel'));
    }
  },

  // --- Saved Filters ---
  async getSavedFilters(clientId?: string | 'ALL'): Promise<ServiceResponse<TaskSavedFilter[]>> {
    if (isMockMode() || !isOnline()) {
      let list = [...taskStore.getState().savedFilters];
      if (clientId && clientId !== 'ALL') {
        list = list.filter(f => !f.clientId || f.clientId === clientId || f.scope === 'platform_shared');
      }
      return successResponse(list);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_saved_filters')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) return errorResponse(handleSupabaseError(error, 'taskFilterLabelService.getSavedFilters'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          ownerUserId: r.owner_user_id,
          name: r.name,
          description: r.description,
          queryExpression: r.query_expression,
          filterAst: r.filter_ast,
          preferredLayout: r.preferred_layout,
          scope: r.scope,
          isFavorite: Boolean(r.is_favorite),
          createdAt: r.created_at,
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskFilterLabelService.getSavedFilters'));
    }
  },

  async createSavedFilter(params: {
    clientId?: string | null;
    ownerUserId: string;
    name: string;
    description?: string;
    queryExpression?: string;
    filterAst: FilterGroup;
    preferredLayout: TaskLayout;
    scope: TaskSavedFilter['scope'];
  }): Promise<ServiceResponse<TaskSavedFilter>> {
    if (!params.name.trim()) return errorResponse(createValidationError('Filter name is required.'));
    if (isMockMode() || !isOnline()) {
      const f: TaskSavedFilter = {
        id: `flt-${Date.now()}`,
        clientId: params.clientId || null,
        ownerUserId: params.ownerUserId,
        name: params.name.trim(),
        description: params.description,
        queryExpression: params.queryExpression,
        filterAst: params.filterAst,
        preferredLayout: params.preferredLayout,
        scope: params.scope,
        isFavorite: false,
        createdAt: new Date().toISOString(),
      };
      taskStore.getState().savedFilters.unshift(f);
      taskStore.saveCache();
      return successResponse(f);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_saved_filters')
        .insert({
          client_id: params.clientId || null,
          owner_user_id: params.ownerUserId,
          name: params.name.trim(),
          description: params.description || null,
          query_expression: params.queryExpression || null,
          filter_ast: params.filterAst,
          preferred_layout: params.preferredLayout,
          scope: params.scope,
        })
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'taskFilterLabelService.createSavedFilter'));
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        ownerUserId: data.owner_user_id,
        name: data.name,
        description: data.description,
        queryExpression: data.query_expression,
        filterAst: data.filter_ast,
        preferredLayout: data.preferred_layout,
        scope: data.scope,
        isFavorite: data.is_favorite,
        createdAt: data.created_at,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskFilterLabelService.createSavedFilter'));
    }
  },

  // --- Templates ---
  async getTemplates(clientId?: string | 'ALL'): Promise<ServiceResponse<TaskTemplate[]>> {
    if (isMockMode() || !isOnline()) {
      let list = [...taskStore.getState().templates];
      if (clientId && clientId !== 'ALL') {
        list = list.filter(t => !t.clientId || t.clientId === clientId || t.scope === 'platform');
      }
      return successResponse(list);
    }
    try {
      const { data, error } = await (supabase as any).from('task_templates').select('*').order('name');
      if (error) return errorResponse(handleSupabaseError(error, 'taskFilterLabelService.getTemplates'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          templateType: r.template_type,
          name: r.name,
          description: r.description,
          scope: r.scope,
          payload: r.payload || {},
          createdAt: r.created_at,
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskFilterLabelService.getTemplates'));
    }
  },

  async createTemplate(params: {
    clientId?: string | null;
    templateType: TaskTemplate['templateType'];
    name: string;
    description?: string;
    scope: TaskTemplate['scope'];
    payload: Record<string, any>;
    createdBy: string;
  }): Promise<ServiceResponse<TaskTemplate>> {
    if (!params.name.trim()) return errorResponse(createValidationError('Template name is required.'));
    if (isMockMode() || !isOnline()) {
      const tpl: TaskTemplate = {
        id: `tpl-${Date.now()}`,
        clientId: params.clientId || null,
        templateType: params.templateType,
        name: params.name.trim(),
        description: params.description,
        scope: params.scope,
        payload: params.payload,
        createdAt: new Date().toISOString(),
      };
      taskStore.getState().templates.unshift(tpl);
      taskStore.saveCache();
      return successResponse(tpl);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_templates')
        .insert({
          client_id: params.clientId || null,
          template_type: params.templateType,
          name: params.name.trim(),
          description: params.description || null,
          scope: params.scope,
          payload: params.payload,
          created_by: params.createdBy,
        })
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'taskFilterLabelService.createTemplate'));
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        templateType: data.template_type,
        name: data.name,
        description: data.description,
        scope: data.scope,
        payload: data.payload,
        createdAt: data.created_at,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskFilterLabelService.createTemplate'));
    }
  },

  async instantiateTaskTemplate(
    template: TaskTemplate,
    targetClientId: string,
    actor: { userId: string; name: string; employeeId?: string | null },
    callerScope?: CallerScope
  ) {
    const p = template.payload || {};
    const offsetDays = Number(p.dueOffsetDays || 0);
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const scheduledDate = d.toISOString().slice(0, 10);

    const taskRes = await taskService.createTask(
      {
        clientId: targetClientId,
        title: p.title || template.name,
        description: p.description || template.description,
        priority: p.priority || 'p3',
        scheduledDate,
        estimatedMinutes: p.estimatedMinutes || 60,
        requiresApproval: Boolean(p.requiresApproval),
        assignmentScope: p.assignmentScope || 'company',
        creatorUserId: actor.userId,
        creatorName: actor.name,
        creatorEmployeeId: actor.employeeId,
      },
      callerScope
    );

    if (taskRes.success && taskRes.data && Array.isArray(p.subtasks)) {
      for (const subTitle of p.subtasks) {
        await taskService.createTask(
          {
            clientId: targetClientId,
            title: String(subTitle),
            parentTaskId: taskRes.data.id,
            priority: p.priority || 'p3',
            scheduledDate,
            creatorUserId: actor.userId,
            creatorName: actor.name,
          },
          callerScope
        );
      }
    }
    return taskRes;
  },

  // --- User Preferences & Personal Productivity ---
  async getUserPreferences(userId: string): Promise<ServiceResponse<TaskUserPreferences>> {
    const defaultPref: TaskUserPreferences = {
      userId,
      dailyGoal: 5,
      weeklyGoal: 25,
      currentStreak: 0,
      longestStreak: 0,
      vacationMode: false,
      defaultLayout: 'list',
      favoriteItems: [],
      recentSearches: [],
      tableColumnConfigs: {},
      keyboardShortcutsEnabled: true,
    };

    if (isMockMode() || !isOnline()) {
      const existing = taskStore.getState().userPrefs[userId];
      return successResponse(existing || defaultPref);
    }

    try {
      const { data, error } = await (supabase as any)
        .from('task_user_preferences')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) return errorResponse(handleSupabaseError(error, 'taskFilterLabelService.getUserPreferences'));
      if (!data) return successResponse(defaultPref);
      return successResponse({
        userId: data.user_id,
        dailyGoal: data.daily_goal,
        weeklyGoal: data.weekly_goal,
        currentStreak: data.current_streak,
        longestStreak: data.longest_streak,
        vacationMode: Boolean(data.vacation_mode),
        defaultLayout: data.default_layout,
        favoriteItems: data.favorite_items || [],
        recentSearches: data.recent_searches || [],
        tableColumnConfigs: data.table_column_configs || {},
        keyboardShortcutsEnabled: Boolean(data.keyboard_shortcuts_enabled),
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskFilterLabelService.getUserPreferences'));
    }
  },

  async saveUserPreferences(prefs: TaskUserPreferences): Promise<ServiceResponse<TaskUserPreferences>> {
    if (isMockMode() || !isOnline()) {
      taskStore.getState().userPrefs[prefs.userId] = prefs;
      taskStore.saveCache();
      return successResponse(prefs);
    }
    try {
      const { error } = await (supabase as any).from('task_user_preferences').upsert({
        user_id: prefs.userId,
        daily_goal: prefs.dailyGoal,
        weekly_goal: prefs.weeklyGoal,
        current_streak: prefs.currentStreak,
        longest_streak: prefs.longestStreak,
        vacation_mode: prefs.vacationMode,
        default_layout: prefs.defaultLayout,
        favorite_items: prefs.favoriteItems,
        recent_searches: prefs.recentSearches,
        table_column_configs: prefs.tableColumnConfigs,
        keyboard_shortcuts_enabled: prefs.keyboardShortcutsEnabled,
        updated_at: new Date().toISOString(),
      });
      if (error) return errorResponse(handleSupabaseError(error, 'taskFilterLabelService.saveUserPreferences'));
      return successResponse(prefs);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskFilterLabelService.saveUserPreferences'));
    }
  },

  // --- Recurrence Rules & Bounded Occurrence History ---
  async createRecurrenceRule(
    rule: Omit<TaskRecurrenceRule, 'id' | 'occurrencesGenerated'> & { startDate: string },
    weeklyOffDays: string[] = ['SUNDAY'],
    holidayDates: string[] = []
  ): Promise<ServiceResponse<{ rule: TaskRecurrenceRule; occurrences: TaskOccurrence[] }>> {
    const id = crypto.randomUUID ? crypto.randomUUID() : `rec-${Date.now()}`;
    const seriesId = crypto.randomUUID ? crypto.randomUUID() : `ser-${Date.now()}`;
    const fullRule: TaskRecurrenceRule = {
      ...rule,
      id,
      occurrencesGenerated: 0,
    };

    const dates = generateBoundedOccurrences(fullRule, rule.startDate, 12, {
      weeklyOffDays,
      holidayDates,
    });
    fullRule.occurrencesGenerated = dates.length;

    const occurrences: TaskOccurrence[] = dates.map((dt, idx) => ({
      id: `occ-${Date.now()}-${idx}`,
      clientId: rule.clientId,
      recurrenceRuleId: id,
      seriesId,
      occurrenceIndex: idx + 1,
      occurrenceDate: dt,
      status: 'scheduled',
    }));

    if (isMockMode() || !isOnline()) {
      taskStore.getState().recurrenceRules.push(fullRule);
      taskStore.getState().occurrences.push(...occurrences);
      taskStore.saveCache();
      return successResponse({ rule: fullRule, occurrences });
    }

    try {
      const { data: rData, error: rErr } = await (supabase as any)
        .from('task_recurrence_rules')
        .insert({
          id,
          client_id: rule.clientId,
          frequency: rule.frequency,
          interval_value: rule.intervalValue,
          weekdays: rule.weekdays || null,
          month_day: rule.monthDay || null,
          month_weekday_ordinal: rule.monthWeekdayOrdinal ?? null,
          month_weekday: rule.monthWeekday ?? null,
          use_working_days_only: rule.useWorkingDaysOnly,
          schedule_mode: rule.scheduleMode,
          end_type: rule.endType,
          end_date: rule.endDate || null,
          max_occurrences: rule.maxOccurrences || null,
          occurrences_generated: dates.length,
          timezone: rule.timezone,
          rule_summary: rule.ruleSummary || null,
          is_active: rule.isActive,
        })
        .select('*')
        .single();
      if (rErr) return errorResponse(handleSupabaseError(rErr, 'taskFilterLabelService.createRecurrenceRule'));

      if (occurrences.length > 0) {
        await (supabase as any)
          .from('task_occurrences')
          .upsert(
            occurrences.map(o => ({
              client_id: o.clientId,
              recurrence_rule_id: rData.id,
              series_id: seriesId,
              occurrence_index: o.occurrenceIndex,
              occurrence_date: o.occurrenceDate,
              status: 'scheduled',
            })),
            { onConflict: 'recurrence_rule_id,occurrence_date', ignoreDuplicates: true }
          );
      }

      return successResponse({ rule: fullRule, occurrences });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskFilterLabelService.createRecurrenceRule'));
    }
  },

  async getOccurrences(ruleId: string): Promise<ServiceResponse<TaskOccurrence[]>> {
    if (isMockMode() || !isOnline()) {
      return successResponse(
        taskStore.getState().occurrences.filter(o => o.recurrenceRuleId === ruleId).sort((a, b) => a.occurrenceDate.localeCompare(b.occurrenceDate))
      );
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_occurrences')
        .select('*')
        .eq('recurrence_rule_id', ruleId)
        .order('occurrence_date');
      if (error) return errorResponse(handleSupabaseError(error, 'taskFilterLabelService.getOccurrences'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          recurrenceRuleId: r.recurrence_rule_id,
          seriesId: r.series_id,
          taskId: r.task_id,
          occurrenceIndex: r.occurrence_index,
          occurrenceDate: r.occurrence_date,
          status: r.status,
          rescheduledTo: r.rescheduled_to,
          completedAt: r.completed_at,
          completedBy: r.completed_by,
          notes: r.notes,
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskFilterLabelService.getOccurrences'));
    }
  },

  async completeRecurringTaskAndAdvance(
    taskId: string,
    actorUserId: string,
    weeklyOffDays: string[] = ['SUNDAY'],
    holidayDates: string[] = []
  ): Promise<ServiceResponse<{ nextScheduledDate: string | null }>> {
    const state = taskStore.getState();
    const task = state.tasks.find(t => t.id === taskId);
    if (!task) return errorResponse(createNotFoundError('Task', taskId));

    const rule = state.recurrenceRules.find(r => r.id === task.recurrenceRuleId);
    const todayIso = new Date().toISOString().slice(0, 10);

    // Record completion in occurrence history rather than overwriting past history
    if (rule) {
      const matchingOcc = state.occurrences.find(
        o => o.recurrenceRuleId === rule.id && o.status === 'scheduled'
      );
      if (matchingOcc) {
        matchingOcc.status = 'completed';
        matchingOcc.completedAt = new Date().toISOString();
        matchingOcc.completedBy = actorUserId;
      }

      const anchor =
        rule.scheduleMode === 'from_completion'
          ? todayIso
          : matchingOcc?.occurrenceDate || task.scheduledDate || todayIso;

      const nextDate = computeNextOccurrenceDate(rule, anchor, { weeklyOffDays, holidayDates });
      if (nextDate) {
        await taskService.updateTask(taskId, {
          statusKey: 'todo',
          scheduledDate: nextDate,
        });
        // Ensure next occurrence row exists idempotently
        if (!state.occurrences.some(o => o.recurrenceRuleId === rule.id && o.occurrenceDate === nextDate)) {
          state.occurrences.push({
            id: `occ-${Date.now()}`,
            clientId: task.clientId,
            recurrenceRuleId: rule.id,
            seriesId: matchingOcc?.seriesId || rule.id,
            taskId: task.id,
            occurrenceIndex: state.occurrences.filter(o => o.recurrenceRuleId === rule.id).length + 1,
            occurrenceDate: nextDate,
            status: 'scheduled',
          });
        }
        taskStore.saveCache();
        return successResponse({ nextScheduledDate: nextDate });
      }
    }

    await taskService.updateTask(taskId, { statusKey: 'completed' });
    return successResponse({ nextScheduledDate: null });
  },
};
