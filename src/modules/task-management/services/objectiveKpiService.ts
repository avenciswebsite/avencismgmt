/**
 * Avencis Workforce Management (WFM)
 * Module 02 — Company Objectives & Measurable KPI Service
 *
 * Distinct separation between Task Completion, Project Progress,
 * Objective Progress, and actual KPI Business Target Achievement.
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
  CompanyKPI,
  CompanyKPIMeasurement,
  CompanyObjective,
  CompanyObjectiveReview,
  TaskPriority,
} from '../types';
import { taskStore } from '../stores/taskStore';

function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

export function evaluateKpiAchievement(kpi: Pick<CompanyKPI, 'kpiType' | 'baselineValue' | 'currentValue' | 'targetValue' | 'thresholdMin' | 'thresholdMax'>): {
  percent: number;
  reviewStatus: CompanyKPI['reviewStatus'];
  formulaText: string;
} {
  if (kpi.kpiType === 'increasing') {
    const denom = kpi.targetValue - kpi.baselineValue;
    const pct = denom === 0
      ? (kpi.currentValue >= kpi.targetValue ? 100 : 0)
      : Math.max(0, Math.min(100, ((kpi.currentValue - kpi.baselineValue) / denom) * 100));
    const status: CompanyKPI['reviewStatus'] =
      kpi.currentValue >= kpi.targetValue
        ? 'achieved'
        : pct >= 70
        ? 'on_target'
        : pct >= 40
        ? 'at_risk'
        : 'below_target';
    return {
      percent: Math.round(pct * 10) / 10,
      reviewStatus: status,
      formulaText: `(${kpi.currentValue} - ${kpi.baselineValue}) / (${kpi.targetValue} - ${kpi.baselineValue}) × 100`,
    };
  }

  if (kpi.kpiType === 'decreasing') {
    const denom = kpi.baselineValue - kpi.targetValue;
    const pct = denom === 0
      ? (kpi.currentValue <= kpi.targetValue ? 100 : 0)
      : Math.max(0, Math.min(100, ((kpi.baselineValue - kpi.currentValue) / denom) * 100));
    const status: CompanyKPI['reviewStatus'] =
      kpi.currentValue <= kpi.targetValue
        ? 'achieved'
        : pct >= 70
        ? 'on_target'
        : pct >= 40
        ? 'at_risk'
        : 'below_target';
    return {
      percent: Math.round(pct * 10) / 10,
      reviewStatus: status,
      formulaText: `(${kpi.baselineValue} - ${kpi.currentValue}) / (${kpi.baselineValue} - ${kpi.targetValue}) × 100`,
    };
  }

  if (kpi.kpiType === 'threshold') {
    const min = kpi.thresholdMin ?? kpi.targetValue;
    const max = kpi.thresholdMax ?? kpi.targetValue;
    const inBand = kpi.currentValue >= min && kpi.currentValue <= max;
    return {
      percent: inBand ? 100 : 35,
      reviewStatus: inBand ? 'on_target' : 'below_target',
      formulaText: `Within [${min}, ${max}] band`,
    };
  }

  // Milestone KPI
  const pct = kpi.targetValue > 0 ? Math.max(0, Math.min(100, (kpi.currentValue / kpi.targetValue) * 100)) : 0;
  return {
    percent: Math.round(pct * 10) / 10,
    reviewStatus: kpi.currentValue >= kpi.targetValue ? 'achieved' : pct >= 50 ? 'on_target' : 'below_target',
    formulaText: `${kpi.currentValue} / ${kpi.targetValue} milestones`,
  };
}

function mapObjective(r: any): CompanyObjective {
  return {
    id: r.id,
    clientId: r.client_id,
    departmentId: r.department_id,
    ownerEmployeeId: r.owner_employee_id,
    title: r.title,
    description: r.description || '',
    strategicCategory: r.strategic_category || 'Operational Excellence',
    priority: (r.priority || 'p2') as TaskPriority,
    status: r.status || 'active',
    reviewFrequency: r.review_frequency || 'monthly',
    startDate: r.start_date,
    targetDate: r.target_date,
    progressPercent: Number(r.progress_percent || 0),
    progressFormula: r.progress_formula || 'WEIGHTED_KPI_AND_MANUAL',
    supportingEvidenceNotes: r.supporting_evidence_notes,
    createdBy: r.created_by,
    version: Number(r.version || 1),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapKpi(r: any): CompanyKPI {
  return {
    id: r.id,
    clientId: r.client_id,
    objectiveId: r.objective_id,
    departmentId: r.department_id,
    responsibleEmployeeId: r.responsible_employee_id,
    name: r.name,
    description: r.description || '',
    unit: r.unit || '%',
    kpiType: r.kpi_type || 'increasing',
    baselineValue: Number(r.baseline_value || 0),
    currentValue: Number(r.current_value || 0),
    targetValue: Number(r.target_value || 0),
    thresholdMin: r.threshold_min !== null && r.threshold_min !== undefined ? Number(r.threshold_min) : null,
    thresholdMax: r.threshold_max !== null && r.threshold_max !== undefined ? Number(r.threshold_max) : null,
    weight: Number(r.weight || 1),
    reportingFrequency: r.reporting_frequency || 'monthly',
    measurementPeriod: r.measurement_period,
    dataSource: r.data_source,
    targetDate: r.target_date,
    nextReviewDate: r.next_review_date,
    reviewStatus: r.review_status || 'pending_review',
    requiresEvidence: Boolean(r.requires_evidence),
    status: r.status || 'active',
    version: Number(r.version || 1),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export const objectiveKpiService = {
  async getObjectives(
    clientId?: string | 'ALL',
    callerScope?: CallerScope
  ): Promise<ServiceResponse<CompanyObjective[]>> {
    let scoped = clientId;
    if (callerScope?.role && callerScope.role !== 'super_admin') {
      if (!callerScope.clientId) return errorResponse(createPermissionError('No tenant assigned.'));
      if (scoped && scoped !== 'ALL' && scoped !== callerScope.clientId) {
        return errorResponse(createPermissionError('Cross-tenant objective access blocked.'));
      }
      scoped = callerScope.clientId;
    }

    if (isMockMode() || !isOnline()) {
      let list = [...taskStore.getState().objectives];
      if (scoped && scoped !== 'ALL') list = list.filter(o => o.clientId === scoped);
      return successResponse(list);
    }

    try {
      let query = (supabase as any).from('company_objectives').select('*').order('created_at', { ascending: false });
      if (scoped && scoped !== 'ALL') query = query.eq('client_id', scoped);
      const { data, error } = await query;
      if (error) return errorResponse(handleSupabaseError(error, 'objectiveKpiService.getObjectives'));
      return successResponse((data || []).map(mapObjective));
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'objectiveKpiService.getObjectives'));
    }
  },

  async createObjective(
    payload: {
      clientId: string;
      title: string;
      description?: string;
      departmentId?: string | null;
      ownerEmployeeId?: string | null;
      strategicCategory?: string;
      priority?: TaskPriority;
      reviewFrequency?: CompanyObjective['reviewFrequency'];
      startDate?: string | null;
      targetDate?: string | null;
      createdBy?: string;
    },
    callerScope?: CallerScope
  ): Promise<ServiceResponse<CompanyObjective>> {
    if (!payload.title?.trim()) return errorResponse(createValidationError('Objective title is required.'));
    if (!payload.clientId || payload.clientId === 'ALL') {
      return errorResponse(createValidationError('Please select a specific company for the objective.'));
    }
    if (callerScope?.role && callerScope.role !== 'super_admin' && callerScope.clientId !== payload.clientId) {
      return errorResponse(createPermissionError('Cross-tenant objective creation denied.'));
    }

    const now = new Date().toISOString();
    if (isMockMode() || !isOnline()) {
      const obj: CompanyObjective = {
        id: crypto.randomUUID ? crypto.randomUUID() : `obj-${Date.now()}`,
        clientId: payload.clientId,
        departmentId: payload.departmentId || null,
        ownerEmployeeId: payload.ownerEmployeeId || null,
        title: payload.title.trim(),
        description: payload.description?.trim() || '',
        strategicCategory: payload.strategicCategory || 'Operational Excellence',
        priority: payload.priority || 'p2',
        status: 'active',
        reviewFrequency: payload.reviewFrequency || 'monthly',
        startDate: payload.startDate || null,
        targetDate: payload.targetDate || null,
        progressPercent: 0,
        progressFormula: 'WEIGHTED_KPI_AND_MANUAL',
        createdBy: payload.createdBy || null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      taskStore.getState().objectives.unshift(obj);
      taskStore.saveCache();
      return successResponse(obj);
    }

    try {
      const { data, error } = await (supabase as any)
        .from('company_objectives')
        .insert({
          client_id: payload.clientId,
          department_id: payload.departmentId || null,
          owner_employee_id: payload.ownerEmployeeId || null,
          title: payload.title.trim(),
          description: payload.description?.trim() || null,
          strategic_category: payload.strategicCategory || 'Operational Excellence',
          priority: payload.priority || 'p2',
          review_frequency: payload.reviewFrequency || 'monthly',
          start_date: payload.startDate || null,
          target_date: payload.targetDate || null,
          created_by: payload.createdBy || null,
        })
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'objectiveKpiService.createObjective'));
      return successResponse(mapObjective(data));
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'objectiveKpiService.createObjective'));
    }
  },

  async updateObjective(objectiveId: string, updates: Partial<CompanyObjective>): Promise<ServiceResponse<CompanyObjective>> {
    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const idx = state.objectives.findIndex(o => o.id === objectiveId);
      if (idx === -1) return errorResponse(createNotFoundError('Objective', objectiveId));
      const updated = {
        ...state.objectives[idx],
        ...updates,
        clientId: state.objectives[idx].clientId,
        version: state.objectives[idx].version + 1,
        updatedAt: new Date().toISOString(),
      };
      state.objectives[idx] = updated;
      taskStore.saveCache();
      return successResponse(updated);
    }
    try {
      const patch: Record<string, any> = {};
      if (updates.title !== undefined) patch.title = updates.title;
      if (updates.description !== undefined) patch.description = updates.description;
      if (updates.status !== undefined) patch.status = updates.status;
      if (updates.priority !== undefined) patch.priority = updates.priority;
      if (updates.targetDate !== undefined) patch.target_date = updates.targetDate;
      if (updates.progressPercent !== undefined) patch.progress_percent = updates.progressPercent;
      if (updates.supportingEvidenceNotes !== undefined) patch.supporting_evidence_notes = updates.supportingEvidenceNotes;

      const { data, error } = await (supabase as any)
        .from('company_objectives')
        .update(patch)
        .eq('id', objectiveId)
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'objectiveKpiService.updateObjective'));
      return successResponse(mapObjective(data));
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'objectiveKpiService.updateObjective'));
    }
  },

  async getKPIs(clientId?: string | 'ALL', callerScope?: CallerScope): Promise<ServiceResponse<CompanyKPI[]>> {
    let scoped = clientId;
    if (callerScope?.role && callerScope.role !== 'super_admin') {
      if (!callerScope.clientId) return errorResponse(createPermissionError('No tenant assigned.'));
      if (scoped && scoped !== 'ALL' && scoped !== callerScope.clientId) {
        return errorResponse(createPermissionError('Cross-tenant KPI access blocked.'));
      }
      scoped = callerScope.clientId;
    }

    if (isMockMode() || !isOnline()) {
      let list = [...taskStore.getState().kpis];
      if (scoped && scoped !== 'ALL') list = list.filter(k => k.clientId === scoped);
      return successResponse(list);
    }

    try {
      let query = (supabase as any).from('company_kpis').select('*').order('created_at', { ascending: false });
      if (scoped && scoped !== 'ALL') query = query.eq('client_id', scoped);
      const { data, error } = await query;
      if (error) return errorResponse(handleSupabaseError(error, 'objectiveKpiService.getKPIs'));
      return successResponse((data || []).map(mapKpi));
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'objectiveKpiService.getKPIs'));
    }
  },

  async createKPI(
    payload: {
      clientId: string;
      name: string;
      description?: string;
      objectiveId?: string | null;
      departmentId?: string | null;
      responsibleEmployeeId?: string | null;
      unit: string;
      kpiType: CompanyKPI['kpiType'];
      baselineValue: number;
      currentValue?: number;
      targetValue: number;
      thresholdMin?: number | null;
      thresholdMax?: number | null;
      reportingFrequency?: CompanyKPI['reportingFrequency'];
      dataSource?: string;
      targetDate?: string | null;
      nextReviewDate?: string | null;
      requiresEvidence?: boolean;
      createdBy?: string;
    },
    callerScope?: CallerScope
  ): Promise<ServiceResponse<CompanyKPI>> {
    if (!payload.name?.trim()) return errorResponse(createValidationError('KPI name is required.'));
    if (!payload.clientId || payload.clientId === 'ALL') {
      return errorResponse(createValidationError('A specific company must be selected for a KPI.'));
    }
    if (callerScope?.role && callerScope.role !== 'super_admin' && callerScope.clientId !== payload.clientId) {
      return errorResponse(createPermissionError('Cross-tenant KPI creation denied.'));
    }

    const currentVal = payload.currentValue ?? payload.baselineValue;
    const evalRes = evaluateKpiAchievement({
      kpiType: payload.kpiType,
      baselineValue: payload.baselineValue,
      currentValue: currentVal,
      targetValue: payload.targetValue,
      thresholdMin: payload.thresholdMin,
      thresholdMax: payload.thresholdMax,
    });

    const now = new Date().toISOString();
    if (isMockMode() || !isOnline()) {
      const kpi: CompanyKPI = {
        id: crypto.randomUUID ? crypto.randomUUID() : `kpi-${Date.now()}`,
        clientId: payload.clientId,
        objectiveId: payload.objectiveId || null,
        departmentId: payload.departmentId || null,
        responsibleEmployeeId: payload.responsibleEmployeeId || null,
        name: payload.name.trim(),
        description: payload.description?.trim() || '',
        unit: payload.unit || '%',
        kpiType: payload.kpiType,
        baselineValue: payload.baselineValue,
        currentValue: currentVal,
        targetValue: payload.targetValue,
        thresholdMin: payload.thresholdMin ?? null,
        thresholdMax: payload.thresholdMax ?? null,
        weight: 1,
        reportingFrequency: payload.reportingFrequency || 'monthly',
        dataSource: payload.dataSource || 'Manual Review & Operational Evidence',
        targetDate: payload.targetDate || null,
        nextReviewDate: payload.nextReviewDate || null,
        reviewStatus: evalRes.reviewStatus,
        requiresEvidence: Boolean(payload.requiresEvidence),
        status: 'active',
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      taskStore.getState().kpis.unshift(kpi);
      taskStore.saveCache();
      return successResponse(kpi);
    }

    try {
      const { data, error } = await (supabase as any)
        .from('company_kpis')
        .insert({
          client_id: payload.clientId,
          objective_id: payload.objectiveId || null,
          department_id: payload.departmentId || null,
          responsible_employee_id: payload.responsibleEmployeeId || null,
          name: payload.name.trim(),
          description: payload.description?.trim() || null,
          unit: payload.unit || '%',
          kpi_type: payload.kpiType,
          baseline_value: payload.baselineValue,
          current_value: currentVal,
          target_value: payload.targetValue,
          threshold_min: payload.thresholdMin ?? null,
          threshold_max: payload.thresholdMax ?? null,
          reporting_frequency: payload.reportingFrequency || 'monthly',
          data_source: payload.dataSource || null,
          target_date: payload.targetDate || null,
          next_review_date: payload.nextReviewDate || null,
          review_status: evalRes.reviewStatus,
          requires_evidence: Boolean(payload.requiresEvidence),
          created_by: payload.createdBy || null,
        })
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'objectiveKpiService.createKPI'));
      return successResponse(mapKpi(data));
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'objectiveKpiService.createKPI'));
    }
  },

  async getKPIMeasurements(kpiId: string): Promise<ServiceResponse<CompanyKPIMeasurement[]>> {
    if (isMockMode() || !isOnline()) {
      return successResponse(
        taskStore
          .getState()
          .kpiMeasurements.filter(m => m.kpiId === kpiId)
          .sort((a, b) => b.measurementDate.localeCompare(a.measurementDate))
      );
    }
    try {
      const { data, error } = await (supabase as any)
        .from('company_kpi_measurements')
        .select('*')
        .eq('kpi_id', kpiId)
        .order('measurement_date', { ascending: false });
      if (error) return errorResponse(handleSupabaseError(error, 'objectiveKpiService.getKPIMeasurements'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          kpiId: r.kpi_id,
          measuredValue: Number(r.measured_value),
          measurementDate: r.measurement_date,
          notes: r.notes,
          evidenceUrl: r.evidence_url,
          submittedByUserId: r.submitted_by_user_id,
          reviewStatus: r.review_status,
          reviewedByUserId: r.reviewed_by_user_id,
          reviewedAt: r.reviewed_at,
          createdAt: r.created_at,
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'objectiveKpiService.getKPIMeasurements'));
    }
  },

  async recordKPIMeasurement(
    params: {
      kpiId: string;
      measuredValue: number;
      measurementDate: string;
      notes?: string;
      evidenceUrl?: string;
      submittedByUserId: string;
      submittedByName?: string;
    },
    callerScope?: CallerScope
  ): Promise<ServiceResponse<CompanyKPIMeasurement>> {
    if (callerScope?.role === 'employee') {
      return errorResponse(createPermissionError('Employees cannot modify organizational KPI measurements.'));
    }

    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const kpi = state.kpis.find(k => k.id === params.kpiId);
      if (!kpi) return errorResponse(createNotFoundError('KPI', params.kpiId));
      if (callerScope?.role && callerScope.role !== 'super_admin' && kpi.clientId !== callerScope.clientId) {
        return errorResponse(createPermissionError('Cross-tenant KPI measurement blocked.'));
      }
      if (kpi.requiresEvidence && !params.evidenceUrl && !params.notes) {
        return errorResponse(createValidationError('Supporting evidence or justification notes are required for this KPI.'));
      }

      const meas: CompanyKPIMeasurement = {
        id: `meas-${Date.now()}`,
        clientId: kpi.clientId,
        kpiId: kpi.id,
        measuredValue: params.measuredValue,
        measurementDate: params.measurementDate,
        notes: params.notes,
        evidenceUrl: params.evidenceUrl,
        submittedByUserId: params.submittedByUserId,
        submittedByName: params.submittedByName,
        reviewStatus: 'submitted',
        createdAt: new Date().toISOString(),
      };
      state.kpiMeasurements.unshift(meas);
      kpi.currentValue = params.measuredValue;
      const evalRes = evaluateKpiAchievement(kpi);
      kpi.reviewStatus = evalRes.reviewStatus;
      kpi.updatedAt = new Date().toISOString();

      // Recompute objective progress strictly from linked KPI achievements (not raw task counts)
      if (kpi.objectiveId) {
        const linked = state.kpis.filter(k => k.objectiveId === kpi.objectiveId && k.status === 'active');
        const avg =
          linked.length > 0
            ? linked.reduce((acc, item) => acc + evaluateKpiAchievement(item).percent, 0) / linked.length
            : 0;
        const obj = state.objectives.find(o => o.id === kpi.objectiveId);
        if (obj) {
          obj.progressPercent = Math.round(avg * 10) / 10;
          if (obj.progressPercent >= 100) obj.status = 'achieved';
        }
      }

      taskStore.saveCache();
      return successResponse(meas);
    }

    try {
      const { data, error } = await (supabase as any).rpc('record_kpi_measurement_atomic', {
        p_kpi_id: params.kpiId,
        p_measured_value: params.measuredValue,
        p_measurement_date: params.measurementDate,
        p_notes: params.notes || null,
        p_evidence_url: params.evidenceUrl || null,
      });
      if (error) return errorResponse(handleSupabaseError(error, 'objectiveKpiService.recordKPIMeasurement'));
      return successResponse({
        id: data.measurement_id,
        clientId: '',
        kpiId: params.kpiId,
        measuredValue: params.measuredValue,
        measurementDate: params.measurementDate,
        notes: params.notes,
        evidenceUrl: params.evidenceUrl,
        submittedByUserId: params.submittedByUserId,
        reviewStatus: 'submitted',
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'objectiveKpiService.recordKPIMeasurement'));
    }
  },

  async getObjectiveReviews(objectiveId: string): Promise<ServiceResponse<CompanyObjectiveReview[]>> {
    if (isMockMode() || !isOnline()) {
      return successResponse(
        taskStore
          .getState()
          .objectiveReviews.filter(r => r.objectiveId === objectiveId)
          .sort((a, b) => b.reviewDate.localeCompare(a.reviewDate))
      );
    }
    try {
      const { data, error } = await (supabase as any)
        .from('company_objective_reviews')
        .select('*')
        .eq('objective_id', objectiveId)
        .order('review_date', { ascending: false });
      if (error) return errorResponse(handleSupabaseError(error, 'objectiveKpiService.getObjectiveReviews'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          objectiveId: r.objective_id,
          reviewerUserId: r.reviewer_user_id,
          reviewDate: r.review_date,
          statusSnapshot: r.status_snapshot,
          progressSnapshot: Number(r.progress_snapshot),
          summary: r.summary,
          correctiveActions: r.corrective_actions,
          nextReviewDate: r.next_review_date,
          createdAt: r.created_at,
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'objectiveKpiService.getObjectiveReviews'));
    }
  },

  async createObjectiveReview(params: {
    clientId: string;
    objectiveId: string;
    reviewerUserId: string;
    reviewerName?: string;
    statusSnapshot: string;
    progressSnapshot: number;
    summary: string;
    correctiveActions?: string;
    nextReviewDate?: string;
  }): Promise<ServiceResponse<CompanyObjectiveReview>> {
    if (!params.summary.trim()) return errorResponse(createValidationError('Review summary is required.'));
    const today = new Date().toISOString().slice(0, 10);
    if (isMockMode() || !isOnline()) {
      const rev: CompanyObjectiveReview = {
        id: `rev-${Date.now()}`,
        clientId: params.clientId,
        objectiveId: params.objectiveId,
        reviewerUserId: params.reviewerUserId,
        reviewerName: params.reviewerName,
        reviewDate: today,
        statusSnapshot: params.statusSnapshot,
        progressSnapshot: params.progressSnapshot,
        summary: params.summary.trim(),
        correctiveActions: params.correctiveActions,
        nextReviewDate: params.nextReviewDate,
        createdAt: new Date().toISOString(),
      };
      taskStore.getState().objectiveReviews.unshift(rev);
      taskStore.saveCache();
      return successResponse(rev);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('company_objective_reviews')
        .insert({
          client_id: params.clientId,
          objective_id: params.objectiveId,
          reviewer_user_id: params.reviewerUserId,
          review_date: today,
          status_snapshot: params.statusSnapshot,
          progress_snapshot: params.progressSnapshot,
          summary: params.summary.trim(),
          corrective_actions: params.correctiveActions || null,
          next_review_date: params.nextReviewDate || null,
        })
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'objectiveKpiService.createObjectiveReview'));
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        objectiveId: data.objective_id,
        reviewerUserId: data.reviewer_user_id,
        reviewDate: data.review_date,
        statusSnapshot: data.status_snapshot,
        progressSnapshot: Number(data.progress_snapshot),
        summary: data.summary,
        correctiveActions: data.corrective_actions,
        nextReviewDate: data.next_review_date,
        createdAt: data.created_at,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'objectiveKpiService.createObjectiveReview'));
    }
  },
};
