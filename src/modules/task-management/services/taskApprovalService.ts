/**
 * Avencis Workforce Management (WFM)
 * Module 02 — Task Approval, Review Queue & Escalation Service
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
import { TaskApproval, TaskEscalationLog, TaskEscalationRule } from '../types';
import { taskStore } from '../stores/taskStore';

function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

export const taskApprovalService = {
  async getApprovals(
    clientId?: string | 'ALL',
    callerScope?: CallerScope
  ): Promise<ServiceResponse<TaskApproval[]>> {
    let scoped = clientId;
    if (callerScope?.role && callerScope.role !== 'super_admin') {
      if (!callerScope.clientId) return errorResponse(createPermissionError('No tenant assigned.'));
      if (scoped && scoped !== 'ALL' && scoped !== callerScope.clientId) {
        return errorResponse(createPermissionError('Cross-tenant approval queue blocked.'));
      }
      scoped = callerScope.clientId;
    }

    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      let list = [...state.approvals];
      if (scoped && scoped !== 'ALL') list = list.filter(a => a.clientId === scoped);
      return successResponse(
        list.map(a => {
          const t = state.tasks.find(x => x.id === a.taskId);
          return { ...a, taskRef: t?.taskRef, taskTitle: t?.title };
        })
      );
    }

    try {
      let query = (supabase as any)
        .from('task_approvals')
        .select('*, tasks(task_ref, title)')
        .order('submitted_at', { ascending: false });
      if (scoped && scoped !== 'ALL') query = query.eq('client_id', scoped);
      const { data, error } = await query;
      if (error) return errorResponse(handleSupabaseError(error, 'taskApprovalService.getApprovals'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          taskId: r.task_id,
          taskRef: r.tasks?.task_ref,
          taskTitle: r.tasks?.title,
          submittedByUserId: r.submitted_by_user_id,
          submittedAt: r.submitted_at,
          submissionNotes: r.submission_notes,
          evidenceAttachmentId: r.evidence_attachment_id,
          reviewerUserId: r.reviewer_user_id,
          decision: r.decision,
          decisionNotes: r.decision_notes,
          decidedAt: r.decided_at,
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskApprovalService.getApprovals'));
    }
  },

  async submitForApproval(params: {
    clientId: string;
    taskId: string;
    submittedByUserId: string;
    submittedByName?: string;
    submissionNotes?: string;
    evidenceAttachmentId?: string | null;
    reviewerUserId?: string | null;
  }): Promise<ServiceResponse<TaskApproval>> {
    const now = new Date().toISOString();
    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const task = state.tasks.find(t => t.id === params.taskId);
      if (!task) return errorResponse(createNotFoundError('Task', params.taskId));
      const approval: TaskApproval = {
        id: `app-${Date.now()}`,
        clientId: params.clientId,
        taskId: params.taskId,
        taskRef: task.taskRef,
        taskTitle: task.title,
        submittedByUserId: params.submittedByUserId,
        submittedByName: params.submittedByName,
        submittedAt: now,
        submissionNotes: params.submissionNotes,
        evidenceAttachmentId: params.evidenceAttachmentId || null,
        reviewerUserId: params.reviewerUserId || task.reviewerUserId || null,
        decision: 'pending',
      };
      state.approvals.unshift(approval);
      task.statusKey = 'in_review';
      task.approvalStatus = 'pending';
      task.requiresApproval = true;
      task.version += 1;
      taskStore.saveCache();
      return successResponse(approval);
    }

    try {
      const { data, error } = await (supabase as any)
        .from('task_approvals')
        .insert({
          client_id: params.clientId,
          task_id: params.taskId,
          submitted_by_user_id: params.submittedByUserId,
          submission_notes: params.submissionNotes || null,
          evidence_attachment_id: params.evidenceAttachmentId || null,
          reviewer_user_id: params.reviewerUserId || null,
        })
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'taskApprovalService.submitForApproval'));

      await (supabase as any)
        .from('tasks')
        .update({ status_key: 'in_review', approval_status: 'pending', requires_approval: true })
        .eq('id', params.taskId);

      return successResponse({
        id: data.id,
        clientId: data.client_id,
        taskId: data.task_id,
        submittedByUserId: data.submitted_by_user_id,
        submittedAt: data.submitted_at,
        submissionNotes: data.submission_notes,
        evidenceAttachmentId: data.evidence_attachment_id,
        reviewerUserId: data.reviewer_user_id,
        decision: data.decision,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskApprovalService.submitForApproval'));
    }
  },

  async decideApproval(
    params: {
      approvalId: string;
      decision: 'approved' | 'rejected' | 'changes_requested';
      notes?: string;
      reviewerUserId: string;
      reviewerName?: string;
    },
    callerScope?: CallerScope
  ): Promise<ServiceResponse<TaskApproval>> {
    if (params.decision === 'rejected' && !params.notes?.trim()) {
      return errorResponse(createValidationError('Rejection reason is required when rejecting submitted work.'));
    }

    if (callerScope?.role === 'employee') {
      return errorResponse(createPermissionError('Employees cannot approve or reject task submissions.'));
    }

    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const app = state.approvals.find(a => a.id === params.approvalId);
      if (!app) return errorResponse(createNotFoundError('Approval', params.approvalId));
      if (callerScope?.role && callerScope.role !== 'super_admin' && app.clientId !== callerScope.clientId) {
        return errorResponse(createPermissionError('Cross-tenant approval decision blocked.'));
      }
      const settings = state.settingsByClient[app.clientId];
      if (app.submittedByUserId === params.reviewerUserId && !settings?.allowSelfApproval && callerScope?.role !== 'super_admin') {
        return errorResponse(createPermissionError('Self-approval is prohibited by organizational policy.'));
      }

      app.decision = params.decision;
      app.decisionNotes = params.notes;
      app.reviewerUserId = params.reviewerUserId;
      app.reviewerName = params.reviewerName;
      app.decidedAt = new Date().toISOString();

      const task = state.tasks.find(t => t.id === app.taskId);
      if (task) {
        task.approvalStatus = params.decision;
        task.statusKey = params.decision === 'approved' ? 'completed' : params.decision === 'rejected' ? 'todo' : 'in_progress';
        if (params.decision === 'approved') {
          task.completedAt = new Date().toISOString();
          task.completionPercent = 100;
        }
        task.version += 1;
      }
      taskStore.saveCache();
      return successResponse(app);
    }

    try {
      const { error } = await (supabase as any).rpc('review_task_approval_atomic', {
        p_approval_id: params.approvalId,
        p_decision: params.decision,
        p_notes: params.notes || null,
      });
      if (error) return errorResponse(handleSupabaseError(error, 'taskApprovalService.decideApproval'));
      return successResponse({
        id: params.approvalId,
        clientId: '',
        taskId: '',
        submittedByUserId: '',
        submittedAt: '',
        decision: params.decision,
        decisionNotes: params.notes,
        reviewerUserId: params.reviewerUserId,
        decidedAt: new Date().toISOString(),
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskApprovalService.decideApproval'));
    }
  },

  // --- Escalation Rules & Logs ---
  async getEscalationRules(clientId?: string | 'ALL'): Promise<ServiceResponse<TaskEscalationRule[]>> {
    if (isMockMode() || !isOnline()) {
      let list = [...taskStore.getState().escalationRules];
      if (clientId && clientId !== 'ALL') list = list.filter(r => r.clientId === clientId);
      return successResponse(list);
    }
    try {
      let query = (supabase as any).from('task_escalation_rules').select('*').order('created_at', { ascending: false });
      if (clientId && clientId !== 'ALL') query = query.eq('client_id', clientId);
      const { data, error } = await query;
      if (error) return errorResponse(handleSupabaseError(error, 'taskApprovalService.getEscalationRules'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          name: r.name,
          triggerCondition: r.trigger_condition,
          thresholdValue: r.threshold_value,
          notifyRole: r.notify_role,
          throttleHours: r.throttle_hours,
          isActive: r.is_active,
          createdAt: r.created_at,
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskApprovalService.getEscalationRules'));
    }
  },

  async createEscalationRule(payload: {
    clientId: string;
    name: string;
    triggerCondition: TaskEscalationRule['triggerCondition'];
    thresholdValue: number;
    notifyRole: TaskEscalationRule['notifyRole'];
    throttleHours?: number;
  }): Promise<ServiceResponse<TaskEscalationRule>> {
    if (!payload.name.trim()) return errorResponse(createValidationError('Rule name is required.'));
    if (isMockMode() || !isOnline()) {
      const rule: TaskEscalationRule = {
        id: `esc-${Date.now()}`,
        clientId: payload.clientId,
        name: payload.name.trim(),
        triggerCondition: payload.triggerCondition,
        thresholdValue: payload.thresholdValue,
        notifyRole: payload.notifyRole,
        throttleHours: payload.throttleHours || 24,
        isActive: true,
        createdAt: new Date().toISOString(),
      };
      taskStore.getState().escalationRules.unshift(rule);
      taskStore.saveCache();
      return successResponse(rule);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_escalation_rules')
        .insert({
          client_id: payload.clientId,
          name: payload.name.trim(),
          trigger_condition: payload.triggerCondition,
          threshold_value: payload.thresholdValue,
          notify_role: payload.notifyRole,
          throttle_hours: payload.throttleHours || 24,
        })
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'taskApprovalService.createEscalationRule'));
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        name: data.name,
        triggerCondition: data.trigger_condition,
        thresholdValue: data.threshold_value,
        notifyRole: data.notify_role,
        throttleHours: data.throttle_hours,
        isActive: data.is_active,
        createdAt: data.created_at,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskApprovalService.createEscalationRule'));
    }
  },

  async getEscalationLogs(clientId?: string | 'ALL'): Promise<ServiceResponse<TaskEscalationLog[]>> {
    if (isMockMode() || !isOnline()) {
      let list = [...taskStore.getState().escalationLogs];
      if (clientId && clientId !== 'ALL') list = list.filter(l => l.clientId === clientId);
      return successResponse(list);
    }
    try {
      let query = (supabase as any).from('task_escalation_logs').select('*').order('triggered_at', { ascending: false }).limit(100);
      if (clientId && clientId !== 'ALL') query = query.eq('client_id', clientId);
      const { data, error } = await query;
      if (error) return errorResponse(handleSupabaseError(error, 'taskApprovalService.getEscalationLogs'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          ruleId: r.rule_id,
          entityType: r.entity_type,
          entityId: r.entity_id,
          notifiedUserId: r.notified_user_id,
          message: r.message,
          triggeredAt: r.triggered_at,
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskApprovalService.getEscalationLogs'));
    }
  },
};
