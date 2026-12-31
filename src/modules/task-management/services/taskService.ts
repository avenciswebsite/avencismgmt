/**
 * Avencis Workforce Management (WFM)
 * Module 02 — Core Task, Subtask, Checklist, Dependency & Extension Service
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
  TaskChecklistItem,
  TaskContextType,
  TaskDependency,
  TaskExtensionRequest,
  TaskFilterParams,
  TaskPriority,
  TaskRecord,
  TaskStatusKey,
  TaskType,
  TaskVisibility,
} from '../types';
import { taskStore } from '../stores/taskStore';
import { isTaskOverdue } from '../permissions/taskPermissions';
import { store as coreStore } from '../../../data/store';

export interface CreateTaskPayload {
  clientId: string;
  clientCode?: string;
  contextType?: TaskContextType;
  title: string;
  description?: string;
  taskType?: TaskType;
  assignmentScope?: AssignmentScope;
  primaryAssigneeId?: string | null;
  assigneeUserId?: string | null;
  departmentId?: string | null;
  projectId?: string | null;
  sectionId?: string | null;
  parentTaskId?: string | null;
  objectiveId?: string | null;
  kpiId?: string | null;
  statusKey?: TaskStatusKey;
  priority?: TaskPriority;
  startDate?: string | null;
  scheduledDate?: string | null;
  scheduledTime?: string | null;
  hardDeadline?: string | null;
  timezone?: string;
  estimatedMinutes?: number | null;
  requiresApproval?: boolean;
  reviewerUserId?: string | null;
  visibility?: TaskVisibility;
  labelIds?: string[];
  recurrenceRuleId?: string | null;
  creatorUserId: string;
  creatorEmployeeId?: string | null;
  creatorName?: string;
}

export interface UpdateTaskPayload {
  title?: string;
  description?: string;
  contextType?: TaskContextType;
  taskType?: TaskType;
  assignmentScope?: AssignmentScope;
  primaryAssigneeId?: string | null;
  assigneeUserId?: string | null;
  departmentId?: string | null;
  projectId?: string | null;
  sectionId?: string | null;
  objectiveId?: string | null;
  kpiId?: string | null;
  statusKey?: TaskStatusKey;
  priority?: TaskPriority;
  startDate?: string | null;
  scheduledDate?: string | null;
  scheduledTime?: string | null;
  hardDeadline?: string | null;
  estimatedMinutes?: number | null;
  actualMinutes?: number | null;
  completionPercent?: number;
  requiresApproval?: boolean;
  reviewerUserId?: string | null;
  visibility?: TaskVisibility;
  sortPosition?: number;
  isArchived?: boolean;
  labelIds?: string[];
  expectedVersion?: number;
}

function mapTaskRow(row: any): TaskRecord {
  const labels = Array.isArray(row.task_label_assignments)
    ? row.task_label_assignments.map((a: any) => a.label_id).filter(Boolean)
    : Array.isArray(row.labelIds)
    ? row.labelIds
    : [];

  return {
    id: row.id,
    clientId: row.client_id,
    clientName: row.clients?.name || row.clientName,
    contextType: (row.context_type || (row.visibility === 'private_personal' ? 'personal' : 'client')) as TaskContextType,
    taskRef: row.task_ref,
    title: row.title,
    description: row.description || '',
    taskType: row.task_type,
    assignmentScope: row.assignment_scope,
    primaryAssigneeId: row.primary_assignee_id,
    assigneeUserId: row.assignee_user_id || null,
    primaryAssigneeName: row.primaryAssigneeName,
    creatorUserId: row.creator_user_id,
    creatorName: row.creatorName,
    creatorEmployeeId: row.creator_employee_id,
    departmentId: row.department_id,
    departmentName: row.departmentName,
    projectId: row.project_id,
    projectName: row.projectName,
    sectionId: row.section_id,
    sectionName: row.sectionName,
    parentTaskId: row.parent_task_id,
    rootTaskId: row.root_task_id,
    nestingDepth: row.nesting_depth || 0,
    objectiveId: row.objective_id,
    kpiId: row.kpi_id,
    workflowStatusId: row.workflow_status_id,
    statusKey: row.status_key,
    priority: row.priority,
    startDate: row.start_date,
    scheduledDate: row.scheduled_date,
    scheduledTime: row.scheduled_time,
    hardDeadline: row.hard_deadline,
    timezone: row.timezone || 'Asia/Kolkata',
    estimatedMinutes: row.estimated_minutes,
    actualMinutes: row.actual_minutes,
    completionPercent: Number(row.completion_percent || 0),
    recurrenceRuleId: row.recurrence_rule_id,
    recurrenceSeriesId: row.recurrence_series_id,
    occurrenceId: row.occurrence_id || null,
    requiresApproval: Boolean(row.requires_approval),
    reviewerUserId: row.reviewer_user_id,
    approvalStatus: row.approval_status || 'not_required',
    visibility: row.visibility || 'company',
    sortPosition: Number(row.sort_position || 1000),
    isArchived: Boolean(row.is_archived),
    isDeleted: Boolean(row.is_deleted),
    completedAt: row.completed_at,
    completedByUserId: row.completed_by_user_id,
    version: Number(row.version || 1),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    labelIds: labels,
  };
}

function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

function formatSchemaError(err: any, context: string) {
  const msg = String(err?.message || '');
  const code = String(err?.code || '');
  if (code === 'PGRST205' || code === '42P01' || msg.includes('Could not find the table')) {
    return handleSupabaseError(
      {
        code: 'P0001',
        message:
          'Task & Performance database tables (Migrations 26-29) are not yet applied to the connected Supabase database.',
      },
      context
    );
  }
  return handleSupabaseError(err, context);
}

export const taskService = {
  async getTasks(
    filter: TaskFilterParams = {},
    callerScope?: CallerScope
  ): Promise<ServiceResponse<TaskRecord[]>> {
    // Enforce client boundary at service level in addition to RLS
    let scopedClientId = filter.clientId;
    if (callerScope?.role && callerScope.role !== 'super_admin') {
      if (!callerScope.clientId) {
        return errorResponse(createPermissionError('User account has no assigned client tenant.'));
      }
      if (scopedClientId && scopedClientId !== 'ALL' && scopedClientId !== callerScope.clientId) {
        return errorResponse(createPermissionError('Cross-tenant task query blocked.'));
      }
      scopedClientId = callerScope.clientId;
    }

    const applyClientFilters = (list: TaskRecord[]): TaskRecord[] => {
      return list.filter(t => {
        if (t.isDeleted) return false;
        if (!filter.includeArchived && t.isArchived) return false;
        if (!filter.includeCompleted && (t.statusKey === 'completed' || t.statusKey === 'cancelled')) return false;
        if (scopedClientId && scopedClientId !== 'ALL' && scopedClientId !== 'PERSONAL' && t.clientId !== scopedClientId) return false;
        if (filter.contextType && t.contextType !== filter.contextType) return false;
        if (filter.departmentId && t.departmentId !== filter.departmentId) return false;
        if (filter.primaryAssigneeId && t.primaryAssigneeId !== filter.primaryAssigneeId) return false;
        if (filter.assigneeUserId && t.assigneeUserId !== filter.assigneeUserId) return false;
        if (filter.creatorUserId && t.creatorUserId !== filter.creatorUserId) return false;
        if (filter.projectId && t.projectId !== filter.projectId) return false;
        if (filter.objectiveId && t.objectiveId !== filter.objectiveId) return false;
        if (filter.kpiId && t.kpiId !== filter.kpiId) return false;
        if (filter.statusKeys && filter.statusKeys.length > 0 && !filter.statusKeys.includes(t.statusKey)) return false;
        if (filter.priorities && filter.priorities.length > 0 && !filter.priorities.includes(t.priority)) return false;
        if (filter.labelIds && filter.labelIds.length > 0 && !filter.labelIds.some(lid => t.labelIds.includes(lid))) return false;
        if (filter.scheduledFrom && (!t.scheduledDate || t.scheduledDate < filter.scheduledFrom)) return false;
        if (filter.scheduledTo && (!t.scheduledDate || t.scheduledDate > filter.scheduledTo)) return false;
        if (filter.onlyRecurring && !t.recurrenceRuleId) return false;
        if (filter.onlyOverdue && !isTaskOverdue(t)) return false;
        if (filter.onlyUnassigned && t.primaryAssigneeId) return false;
        if (filter.keyword) {
          const q = filter.keyword.toLowerCase();
          if (
            !t.title.toLowerCase().includes(q) &&
            !(t.description || '').toLowerCase().includes(q) &&
            !t.taskRef.toLowerCase().includes(q)
          ) {
            return false;
          }
        }
        return true;
      });
    };

    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      let list = [...state.tasks];
      if (callerScope?.role === 'employee' && callerScope.clientId) {
        list = list.filter(t => {
          if (t.clientId !== callerScope.clientId) return false;
          if (t.visibility === 'private_personal') {
            return t.creatorUserId === (callerScope as any).userId || t.primaryAssigneeId === callerScope.employeeId;
          }
          return true;
        });
      }
      return successResponse(applyClientFilters(list));
    }

    try {
      let query = (supabase as any)
        .from('tasks')
        .select('*, task_label_assignments(label_id)')
        .eq('is_deleted', false)
        .order('sort_position', { ascending: true })
        .order('created_at', { ascending: false })
        .limit(500);

      if (scopedClientId && scopedClientId !== 'ALL' && scopedClientId !== 'PERSONAL') {
        query = query.eq('client_id', scopedClientId);
      }
      if (filter.contextType) {
        query = query.eq('context_type', filter.contextType);
      }
      if (!filter.includeArchived) {
        query = query.eq('is_archived', false);
      }
      if (filter.projectId) query = query.eq('project_id', filter.projectId);
      if (filter.departmentId) query = query.eq('department_id', filter.departmentId);
      if (filter.primaryAssigneeId) query = query.eq('primary_assignee_id', filter.primaryAssigneeId);
      if (filter.objectiveId) query = query.eq('objective_id', filter.objectiveId);
      if (filter.kpiId) query = query.eq('kpi_id', filter.kpiId);
      if (filter.onlyUnassigned) query = query.is('primary_assignee_id', null);

      const { data, error } = await query;
      if (error) {
        return errorResponse(formatSchemaError(error, 'taskService.getTasks'));
      }

      const mapped = (data || []).map(mapTaskRow);
      taskStore.setTasksCache(mapped);
      return successResponse(applyClientFilters(mapped));
    } catch (err) {
      return errorResponse(formatSchemaError(err, 'taskService.getTasks'));
    }
  },

  async createTask(
    payload: CreateTaskPayload,
    callerScope?: CallerScope
  ): Promise<ServiceResponse<TaskRecord>> {
    if (!payload.title || !payload.title.trim()) {
      return errorResponse(createValidationError('Task title is required.', 'title'));
    }
    if (!payload.clientId || payload.clientId === 'ALL') {
      return errorResponse(
        createValidationError('A destination company must be explicitly selected before creating a task.', 'clientId')
      );
    }

    if (callerScope?.role && callerScope.role !== 'super_admin' && callerScope.clientId !== payload.clientId) {
      return errorResponse(createPermissionError('Cannot create tasks in an external client organization.'));
    }

    const now = new Date().toISOString();
    const resolvedContext: TaskContextType =
      payload.contextType || (payload.assignmentScope === 'personal' || payload.visibility === 'private_personal' ? 'personal' : 'client');
    const scope: AssignmentScope =
      resolvedContext === 'personal' ? 'personal' : payload.assignmentScope || (payload.primaryAssigneeId || payload.assigneeUserId ? 'individual' : 'personal');

    // Cross-tenant assignee validation in mock mode (allow Avencis internal employees across any client)
    if (isMockMode() && payload.primaryAssigneeId) {
      const emp = coreStore.getEmployees().find(e => e.id === payload.primaryAssigneeId);
      const empClient = emp ? coreStore.getClient(emp.clientId) : undefined;
      const isAvencisEmp = Boolean((empClient as any)?.isInternal || empClient?.code === 'AVENCIS');
      if (emp && !isAvencisEmp && emp.clientId !== payload.clientId) {
        return errorResponse(
          createPermissionError('Cross-tenant assignment rejected: employee does not belong to the destination company.')
        );
      }
    }

    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      let nestingDepth = 0;
      let rootTaskId: string | undefined;
      if (payload.parentTaskId) {
        const parent = state.tasks.find(t => t.id === payload.parentTaskId);
        if (!parent || parent.clientId !== payload.clientId) {
          return errorResponse(createValidationError('Parent task must belong to the same company.'));
        }
        nestingDepth = (parent.nestingDepth || 0) + 1;
        if (nestingDepth > 5) {
          return errorResponse(createValidationError('Maximum subtask depth (5) exceeded.'));
        }
        rootTaskId = parent.rootTaskId || parent.id;
      }

      const id = crypto.randomUUID ? crypto.randomUUID() : `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const record: TaskRecord = {
        id,
        clientId: payload.clientId,
        contextType: resolvedContext,
        taskRef: taskStore.nextTaskRef(payload.clientId, payload.clientCode || 'TSK'),
        title: payload.title.trim(),
        description: payload.description?.trim() || '',
        taskType: payload.taskType || (scope === 'personal' ? 'personal' : 'operational'),
        assignmentScope: scope,
        primaryAssigneeId: payload.primaryAssigneeId || null,
        assigneeUserId: payload.assigneeUserId || null,
        creatorUserId: payload.creatorUserId,
        creatorName: payload.creatorName || 'User',
        creatorEmployeeId: payload.creatorEmployeeId || null,
        departmentId: payload.departmentId || null,
        projectId: payload.projectId || null,
        sectionId: payload.sectionId || null,
        parentTaskId: payload.parentTaskId || null,
        rootTaskId: rootTaskId || id,
        nestingDepth,
        objectiveId: payload.objectiveId || null,
        kpiId: payload.kpiId || null,
        statusKey: payload.statusKey || (payload.projectId ? 'todo' : 'inbox'),
        priority: payload.priority || 'p3',
        startDate: payload.startDate || null,
        scheduledDate: payload.scheduledDate || null,
        scheduledTime: payload.scheduledTime || null,
        hardDeadline: payload.hardDeadline || null,
        timezone: payload.timezone || 'Asia/Kolkata',
        estimatedMinutes: payload.estimatedMinutes ?? null,
        actualMinutes: null,
        completionPercent: 0,
        recurrenceRuleId: payload.recurrenceRuleId || null,
        requiresApproval: Boolean(payload.requiresApproval),
        reviewerUserId: payload.reviewerUserId || null,
        approvalStatus: payload.requiresApproval ? 'pending' : 'not_required',
        visibility: payload.visibility || (scope === 'personal' ? 'private_personal' : 'company'),
        sortPosition: (state.tasks.length + 1) * 100,
        isArchived: false,
        isDeleted: false,
        version: 1,
        createdAt: now,
        updatedAt: now,
        labelIds: payload.labelIds || [],
      };

      state.tasks.unshift(record);
      state.activityLogs.unshift({
        id: `act-${Date.now()}`,
        clientId: record.clientId,
        entityType: 'task',
        entityId: record.id,
        action: 'TASK_CREATED',
        actorUserId: payload.creatorUserId,
        actorName: payload.creatorName || 'User',
        newValues: { title: record.title, priority: record.priority, assignmentScope: record.assignmentScope },
        createdAt: now,
      });

      if (!isOnline() && !isMockMode()) {
        taskStore.queueOfflineMutation({
          entityType: 'task',
          operation: 'create',
          entityId: record.id,
          clientId: record.clientId,
          payload: record as any,
        });
      }
      taskStore.saveCache();
      return successResponse(record);
    }

    try {
      const insertRow: Record<string, any> = {
        client_id: payload.clientId,
        context_type: resolvedContext,
        task_ref: '', // Trigger generates unique per-client ref
        title: payload.title.trim(),
        description: payload.description?.trim() || null,
        task_type: payload.taskType || (scope === 'personal' ? 'personal' : 'operational'),
        assignment_scope: scope,
        primary_assignee_id: payload.primaryAssigneeId || null,
        assignee_user_id: payload.assigneeUserId || null,
        creator_user_id: payload.creatorUserId,
        creator_employee_id: payload.creatorEmployeeId || null,
        department_id: payload.departmentId || null,
        project_id: payload.projectId || null,
        section_id: payload.sectionId || null,
        parent_task_id: payload.parentTaskId || null,
        objective_id: payload.objectiveId || null,
        kpi_id: payload.kpiId || null,
        status_key: payload.statusKey || (payload.projectId ? 'todo' : 'inbox'),
        priority: payload.priority || 'p3',
        start_date: payload.startDate || null,
        scheduled_date: payload.scheduledDate || null,
        scheduled_time: payload.scheduledTime || null,
        hard_deadline: payload.hardDeadline || null,
        timezone: payload.timezone || 'Asia/Kolkata',
        estimated_minutes: payload.estimatedMinutes ?? null,
        requires_approval: Boolean(payload.requiresApproval),
        reviewer_user_id: payload.reviewerUserId || null,
        approval_status: payload.requiresApproval ? 'pending' : 'not_required',
        visibility: payload.visibility || (scope === 'personal' ? 'private_personal' : 'company'),
        recurrence_rule_id: payload.recurrenceRuleId || null,
      };

      const { data, error } = await (supabase as any)
        .from('tasks')
        .insert(insertRow)
        .select('*')
        .single();

      if (error) {
        return errorResponse(formatSchemaError(error, 'taskService.createTask'));
      }

      // Attach labels if provided
      if (payload.labelIds && payload.labelIds.length > 0) {
        const labelRows = payload.labelIds.map(labelId => ({
          client_id: payload.clientId,
          task_id: data.id,
          label_id: labelId,
        }));
        await (supabase as any).from('task_label_assignments').insert(labelRows);
      }

      // Log activity
      await (supabase as any).from('task_activity_logs').insert({
        client_id: payload.clientId,
        entity_type: 'task',
        entity_id: data.id,
        action: 'TASK_CREATED',
        actor_user_id: payload.creatorUserId,
        actor_name: payload.creatorName || 'User',
        new_values: { title: data.title, task_ref: data.task_ref, priority: data.priority },
      });

      const mapped = mapTaskRow({ ...data, labelIds: payload.labelIds || [] });
      taskStore.getState().tasks.unshift(mapped);
      taskStore.saveCache();
      return successResponse(mapped);
    } catch (err) {
      return errorResponse(formatSchemaError(err, 'taskService.createTask'));
    }
  },

  async updateTask(
    taskId: string,
    updates: UpdateTaskPayload,
    callerScope?: CallerScope
  ): Promise<ServiceResponse<TaskRecord>> {
    if (!taskId) return errorResponse(createValidationError('Task ID is required.', 'taskId'));

    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const idx = state.tasks.findIndex(t => t.id === taskId);
      if (idx === -1) return errorResponse(createNotFoundError('Task', taskId));

      const existing = state.tasks[idx];
      if (callerScope?.role && callerScope.role !== 'super_admin' && existing.clientId !== callerScope.clientId) {
        return errorResponse(createPermissionError('Cross-tenant task modification denied.'));
      }
      if (updates.expectedVersion !== undefined && existing.version !== updates.expectedVersion) {
        return errorResponse(
          createValidationError('Concurrency conflict: task was modified elsewhere. Reload and retry.')
        );
      }
      if (updates.primaryAssigneeId) {
        const emp = coreStore.getEmployees().find(e => e.id === updates.primaryAssigneeId);
        if (emp && emp.clientId !== existing.clientId) {
          return errorResponse(createPermissionError('Cross-tenant assignee rejected.'));
        }
      }

      // If task requires approval, moving directly to 'completed' without approval submits for review instead
      let nextStatus = updates.statusKey ?? existing.statusKey;
      let nextApprovalStatus = existing.approvalStatus;
      if (existing.requiresApproval && nextStatus === 'completed' && existing.approvalStatus !== 'approved') {
        nextStatus = 'in_review';
        nextApprovalStatus = 'pending';
      }

      const updated: TaskRecord = {
        ...existing,
        ...updates,
        statusKey: nextStatus,
        approvalStatus: nextApprovalStatus,
        completedAt: nextStatus === 'completed' ? existing.completedAt || new Date().toISOString() : null,
        completionPercent: nextStatus === 'completed' ? 100 : (updates.completionPercent ?? existing.completionPercent),
        version: existing.version + 1,
        updatedAt: new Date().toISOString(),
      };
      state.tasks[idx] = updated;

      if (!isOnline() && !isMockMode()) {
        taskStore.queueOfflineMutation({
          entityType: 'task',
          operation: 'update',
          entityId: taskId,
          clientId: existing.clientId,
          expectedVersion: existing.version,
          payload: updates as any,
        });
      }
      taskStore.saveCache();
      return successResponse(updated);
    }

    try {
      const { data: current, error: fetchErr } = await (supabase as any)
        .from('tasks')
        .select('*')
        .eq('id', taskId)
        .single();

      if (fetchErr || !current) {
        return errorResponse(formatSchemaError(fetchErr || { code: 'PGRST116' }, 'taskService.updateTask'));
      }
      if (updates.expectedVersion !== undefined && current.version !== updates.expectedVersion) {
        return errorResponse(
          createValidationError('Concurrency conflict: task version changed on server.')
        );
      }

      let nextStatus = updates.statusKey ?? current.status_key;
      let nextApprovalStatus = current.approval_status;
      if (current.requires_approval && nextStatus === 'completed' && current.approval_status !== 'approved') {
        nextStatus = 'in_review';
        nextApprovalStatus = 'pending';
      }

      const patch: Record<string, any> = {};
      if (updates.title !== undefined) patch.title = updates.title.trim();
      if (updates.description !== undefined) patch.description = updates.description;
      if (updates.taskType !== undefined) patch.task_type = updates.taskType;
      if (updates.assignmentScope !== undefined) patch.assignment_scope = updates.assignmentScope;
      if (updates.primaryAssigneeId !== undefined) patch.primary_assignee_id = updates.primaryAssigneeId;
      if (updates.departmentId !== undefined) patch.department_id = updates.departmentId;
      if (updates.projectId !== undefined) patch.project_id = updates.projectId;
      if (updates.sectionId !== undefined) patch.section_id = updates.sectionId;
      if (updates.objectiveId !== undefined) patch.objective_id = updates.objectiveId;
      if (updates.kpiId !== undefined) patch.kpi_id = updates.kpiId;
      if (updates.statusKey !== undefined) {
        patch.status_key = nextStatus;
        patch.approval_status = nextApprovalStatus;
      }
      if (updates.priority !== undefined) patch.priority = updates.priority;
      if (updates.startDate !== undefined) patch.start_date = updates.startDate;
      if (updates.scheduledDate !== undefined) patch.scheduled_date = updates.scheduledDate;
      if (updates.scheduledTime !== undefined) patch.scheduled_time = updates.scheduledTime;
      if (updates.hardDeadline !== undefined) patch.hard_deadline = updates.hardDeadline;
      if (updates.estimatedMinutes !== undefined) patch.estimated_minutes = updates.estimatedMinutes;
      if (updates.actualMinutes !== undefined) patch.actual_minutes = updates.actualMinutes;
      if (updates.completionPercent !== undefined) patch.completion_percent = updates.completionPercent;
      if (updates.requiresApproval !== undefined) patch.requires_approval = updates.requiresApproval;
      if (updates.reviewerUserId !== undefined) patch.reviewer_user_id = updates.reviewerUserId;
      if (updates.visibility !== undefined) patch.visibility = updates.visibility;
      if (updates.sortPosition !== undefined) patch.sort_position = updates.sortPosition;
      if (updates.isArchived !== undefined) patch.is_archived = updates.isArchived;

      const { data, error } = await (supabase as any)
        .from('tasks')
        .update(patch)
        .eq('id', taskId)
        .select('*, task_label_assignments(label_id)')
        .single();

      if (error) {
        return errorResponse(formatSchemaError(error, 'taskService.updateTask'));
      }

      if (updates.labelIds !== undefined) {
        await (supabase as any).from('task_label_assignments').delete().eq('task_id', taskId);
        if (updates.labelIds.length > 0) {
          await (supabase as any).from('task_label_assignments').insert(
            updates.labelIds.map(labelId => ({
              client_id: current.client_id,
              task_id: taskId,
              label_id: labelId,
            }))
          );
        }
      }

      const mapped = mapTaskRow({
        ...data,
        labelIds: updates.labelIds !== undefined ? updates.labelIds : undefined,
      });

      const state = taskStore.getState();
      const idx = state.tasks.findIndex(t => t.id === taskId);
      if (idx >= 0) state.tasks[idx] = mapped;
      taskStore.saveCache();
      return successResponse(mapped);
    } catch (err) {
      return errorResponse(formatSchemaError(err, 'taskService.updateTask'));
    }
  },

  async bulkUpdateTasks(
    taskIds: string[],
    updates: UpdateTaskPayload,
    callerScope?: CallerScope
  ): Promise<ServiceResponse<{ succeeded: string[]; failed: { id: string; reason: string }[] }>> {
    const succeeded: string[] = [];
    const failed: { id: string; reason: string }[] = [];

    for (const id of taskIds) {
      const res = await this.updateTask(id, updates, callerScope);
      if (res.success) {
        succeeded.push(id);
      } else {
        failed.push({ id, reason: res.error?.message || 'Update failed' });
      }
    }

    return successResponse({ succeeded, failed });
  },

  async duplicateTask(
    taskId: string,
    actor: { userId: string; name: string },
    callerScope?: CallerScope
  ): Promise<ServiceResponse<TaskRecord>> {
    const state = taskStore.getState();
    let source = state.tasks.find(t => t.id === taskId);

    if (!source && !isMockMode() && isOnline()) {
      const { data } = await (supabase as any).from('tasks').select('*').eq('id', taskId).single();
      if (data) source = mapTaskRow(data);
    }
    if (!source) return errorResponse(createNotFoundError('Task', taskId));

    return this.createTask(
      {
        clientId: source.clientId,
        title: `${source.title} (Copy)`,
        description: source.description,
        taskType: source.taskType,
        assignmentScope: source.assignmentScope,
        primaryAssigneeId: source.primaryAssigneeId,
        departmentId: source.departmentId,
        projectId: source.projectId,
        sectionId: source.sectionId,
        objectiveId: source.objectiveId,
        kpiId: source.kpiId,
        statusKey: 'todo',
        priority: source.priority,
        scheduledDate: source.scheduledDate,
        scheduledTime: source.scheduledTime,
        hardDeadline: source.hardDeadline,
        estimatedMinutes: source.estimatedMinutes,
        requiresApproval: source.requiresApproval,
        visibility: source.visibility,
        labelIds: source.labelIds,
        creatorUserId: actor.userId,
        creatorName: actor.name,
      },
      callerScope
    );
  },

  async softDeleteTask(taskId: string, callerScope?: CallerScope): Promise<ServiceResponse<boolean>> {
    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const t = state.tasks.find(x => x.id === taskId);
      if (!t) return errorResponse(createNotFoundError('Task', taskId));
      if (callerScope?.role && callerScope.role !== 'super_admin' && t.clientId !== callerScope.clientId) {
        return errorResponse(createPermissionError('Cross-tenant deletion blocked.'));
      }
      t.isDeleted = true;
      taskStore.saveCache();
      return successResponse(true);
    }
    try {
      const { error } = await (supabase as any)
        .from('tasks')
        .update({ is_deleted: true, deleted_at: new Date().toISOString() })
        .eq('id', taskId);
      if (error) return errorResponse(formatSchemaError(error, 'taskService.softDeleteTask'));
      return successResponse(true);
    } catch (err) {
      return errorResponse(formatSchemaError(err, 'taskService.softDeleteTask'));
    }
  },

  // --- Checklists ---
  async getChecklistItems(taskId: string): Promise<ServiceResponse<TaskChecklistItem[]>> {
    if (isMockMode() || !isOnline()) {
      return successResponse(
        taskStore.getState().checklists.filter(c => c.taskId === taskId).sort((a, b) => a.sortOrder - b.sortOrder)
      );
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_checklist_items')
        .select('*')
        .eq('task_id', taskId)
        .order('sort_order');
      if (error) return errorResponse(formatSchemaError(error, 'taskService.getChecklistItems'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          taskId: r.task_id,
          title: r.title,
          isCompleted: r.is_completed,
          completedBy: r.completed_by,
          completedAt: r.completed_at,
          sortOrder: r.sort_order,
        }))
      );
    } catch (err) {
      return errorResponse(formatSchemaError(err, 'taskService.getChecklistItems'));
    }
  },

  async addChecklistItem(clientId: string, taskId: string, title: string): Promise<ServiceResponse<TaskChecklistItem>> {
    if (!title.trim()) return errorResponse(createValidationError('Checklist item title is required.'));
    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const item: TaskChecklistItem = {
        id: `cli-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        clientId,
        taskId,
        title: title.trim(),
        isCompleted: false,
        sortOrder: state.checklists.filter(c => c.taskId === taskId).length + 1,
      };
      state.checklists.push(item);
      taskStore.saveCache();
      return successResponse(item);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_checklist_items')
        .insert({ client_id: clientId, task_id: taskId, title: title.trim() })
        .select('*')
        .single();
      if (error) return errorResponse(formatSchemaError(error, 'taskService.addChecklistItem'));
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        taskId: data.task_id,
        title: data.title,
        isCompleted: data.is_completed,
        sortOrder: data.sort_order,
      });
    } catch (err) {
      return errorResponse(formatSchemaError(err, 'taskService.addChecklistItem'));
    }
  },

  async toggleChecklistItem(itemId: string, isCompleted: boolean, userId: string): Promise<ServiceResponse<TaskChecklistItem>> {
    if (isMockMode() || !isOnline()) {
      const item = taskStore.getState().checklists.find(c => c.id === itemId);
      if (!item) return errorResponse(createNotFoundError('ChecklistItem', itemId));
      item.isCompleted = isCompleted;
      item.completedBy = isCompleted ? userId : undefined;
      item.completedAt = isCompleted ? new Date().toISOString() : undefined;
      taskStore.saveCache();
      return successResponse(item);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_checklist_items')
        .update({
          is_completed: isCompleted,
          completed_by: isCompleted ? userId : null,
          completed_at: isCompleted ? new Date().toISOString() : null,
        })
        .eq('id', itemId)
        .select('*')
        .single();
      if (error) return errorResponse(formatSchemaError(error, 'taskService.toggleChecklistItem'));
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        taskId: data.task_id,
        title: data.title,
        isCompleted: data.is_completed,
        completedBy: data.completed_by,
        completedAt: data.completed_at,
        sortOrder: data.sort_order,
      });
    } catch (err) {
      return errorResponse(formatSchemaError(err, 'taskService.toggleChecklistItem'));
    }
  },

  // --- Dependencies (Cycle-Checked) ---
  async getDependencies(taskId: string): Promise<ServiceResponse<TaskDependency[]>> {
    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const deps = state.dependencies
        .filter(d => d.sourceTaskId === taskId || d.targetTaskId === taskId)
        .map(d => {
          const otherId = d.sourceTaskId === taskId ? d.targetTaskId : d.sourceTaskId;
          const other = state.tasks.find(t => t.id === otherId);
          return {
            ...d,
            targetTaskTitle: other?.title,
            targetTaskRef: other?.taskRef,
            targetTaskStatus: other?.statusKey,
          };
        });
      return successResponse(deps);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_dependencies')
        .select('*')
        .or(`source_task_id.eq.${taskId},target_task_id.eq.${taskId}`);
      if (error) return errorResponse(formatSchemaError(error, 'taskService.getDependencies'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          sourceTaskId: r.source_task_id,
          targetTaskId: r.target_task_id,
          dependencyType: r.dependency_type,
          overrideAllowed: r.override_allowed,
          overrideReason: r.override_reason,
          overriddenBy: r.overridden_by,
          overriddenAt: r.overridden_at,
        }))
      );
    } catch (err) {
      return errorResponse(formatSchemaError(err, 'taskService.getDependencies'));
    }
  },

  async addDependency(params: {
    clientId: string;
    sourceTaskId: string;
    targetTaskId: string;
    dependencyType: TaskDependency['dependencyType'];
  }): Promise<ServiceResponse<TaskDependency>> {
    if (params.sourceTaskId === params.targetTaskId) {
      return errorResponse(createValidationError('A task cannot depend on itself.'));
    }

    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const src = state.tasks.find(t => t.id === params.sourceTaskId);
      const tgt = state.tasks.find(t => t.id === params.targetTaskId);
      if (!src || !tgt || src.clientId !== tgt.clientId) {
        return errorResponse(createPermissionError('Cross-tenant task dependencies are prohibited.'));
      }
      // BFS cycle check
      if (params.dependencyType === 'blocks' || params.dependencyType === 'blocked_by') {
        const visited = new Set<string>();
        const queue = [params.targetTaskId];
        while (queue.length > 0) {
          const cur = queue.shift()!;
          if (cur === params.sourceTaskId) {
            return errorResponse(createValidationError('Circular task dependency detected.'));
          }
          if (visited.has(cur)) continue;
          visited.add(cur);
          state.dependencies
            .filter(d => d.sourceTaskId === cur && d.dependencyType === params.dependencyType)
            .forEach(d => queue.push(d.targetTaskId));
        }
      }
      const dep: TaskDependency = {
        id: `dep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        clientId: params.clientId,
        sourceTaskId: params.sourceTaskId,
        targetTaskId: params.targetTaskId,
        dependencyType: params.dependencyType,
        overrideAllowed: false,
        targetTaskTitle: tgt.title,
        targetTaskRef: tgt.taskRef,
        targetTaskStatus: tgt.statusKey,
      };
      state.dependencies.push(dep);
      taskStore.saveCache();
      return successResponse(dep);
    }

    try {
      const { data, error } = await (supabase as any)
        .from('task_dependencies')
        .insert({
          client_id: params.clientId,
          source_task_id: params.sourceTaskId,
          target_task_id: params.targetTaskId,
          dependency_type: params.dependencyType,
        })
        .select('*')
        .single();
      if (error) return errorResponse(formatSchemaError(error, 'taskService.addDependency'));
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        sourceTaskId: data.source_task_id,
        targetTaskId: data.target_task_id,
        dependencyType: data.dependency_type,
        overrideAllowed: data.override_allowed,
      });
    } catch (err) {
      return errorResponse(formatSchemaError(err, 'taskService.addDependency'));
    }
  },

  async requestDeadlineExtension(params: {
    clientId: string;
    taskId: string;
    requestedByUserId: string;
    requestedByName?: string;
    currentDeadline?: string | null;
    requestedDeadline: string;
    reason: string;
  }): Promise<ServiceResponse<TaskExtensionRequest>> {
    if (!params.reason.trim()) {
      return errorResponse(createValidationError('Reason is required for deadline extension requests.'));
    }
    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const item: TaskExtensionRequest = {
        id: `ext-${Date.now()}`,
        clientId: params.clientId,
        taskId: params.taskId,
        requestedByUserId: params.requestedByUserId,
        requestedByName: params.requestedByName,
        currentDeadline: params.currentDeadline,
        requestedDeadline: params.requestedDeadline,
        reason: params.reason.trim(),
        status: 'pending',
        createdAt: new Date().toISOString(),
      };
      state.extensions.unshift(item);
      taskStore.saveCache();
      return successResponse(item);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_extension_requests')
        .insert({
          client_id: params.clientId,
          task_id: params.taskId,
          requested_by_user_id: params.requestedByUserId,
          current_deadline: params.currentDeadline || null,
          requested_deadline: params.requestedDeadline,
          reason: params.reason.trim(),
        })
        .select('*')
        .single();
      if (error) return errorResponse(formatSchemaError(error, 'taskService.requestDeadlineExtension'));
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        taskId: data.task_id,
        requestedByUserId: data.requested_by_user_id,
        currentDeadline: data.current_deadline,
        requestedDeadline: data.requested_deadline,
        reason: data.reason,
        status: data.status,
        createdAt: data.created_at,
      });
    } catch (err) {
      return errorResponse(formatSchemaError(err, 'taskService.requestDeadlineExtension'));
    }
  },

  async syncOfflineOutbox(): Promise<ServiceResponse<{ synced: number; conflicts: number }>> {
    const outbox = [...taskStore.getOutbox()];
    if (outbox.length === 0 || !isOnline() || isMockMode()) {
      return successResponse({ synced: 0, conflicts: 0 });
    }
    let synced = 0;
    let conflicts = 0;
    for (const mut of outbox) {
      if (mut.entityType === 'task' && mut.operation === 'create') {
        const p = mut.payload;
        const res = await this.createTask({
          clientId: mut.clientId,
          title: p.title,
          description: p.description,
          taskType: p.taskType,
          assignmentScope: p.assignmentScope,
          primaryAssigneeId: p.primaryAssigneeId,
          departmentId: p.departmentId,
          projectId: p.projectId,
          priority: p.priority,
          scheduledDate: p.scheduledDate,
          hardDeadline: p.hardDeadline,
          creatorUserId: p.creatorUserId,
        });
        if (res.success) {
          taskStore.removeOutboxItem(mut.id);
          synced++;
        } else {
          taskStore.updateOutboxItem(mut.id, { status: 'failed', errorMessage: res.error?.message });
        }
      } else if (mut.entityType === 'task' && mut.operation === 'update') {
        const res = await this.updateTask(mut.entityId, {
          ...mut.payload,
          expectedVersion: mut.expectedVersion,
        });
        if (res.success) {
          taskStore.removeOutboxItem(mut.id);
          synced++;
        } else if (res.error?.message?.toLowerCase().includes('conflict')) {
          taskStore.updateOutboxItem(mut.id, { status: 'conflict', errorMessage: res.error.message });
          conflicts++;
        } else {
          taskStore.updateOutboxItem(mut.id, { status: 'failed', errorMessage: res.error?.message });
        }
      }
    }
    return successResponse({ synced, conflicts });
  },
};
