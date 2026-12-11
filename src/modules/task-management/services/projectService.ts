/**
 * Avencis Workforce Management (WFM)
 * Module 02 — Project, Folder, Section, Milestone & Member Service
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
  TaskLayout,
  TaskProject,
  TaskProjectFolder,
  TaskProjectMember,
  TaskProjectMilestone,
  TaskSection,
} from '../types';
import { taskStore } from '../stores/taskStore';
import { taskService } from './taskService';

function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

function mapProject(row: any): TaskProject {
  return {
    id: row.id,
    clientId: row.client_id,
    folderId: row.folder_id,
    parentProjectId: row.parent_project_id,
    departmentId: row.department_id,
    objectiveId: row.objective_id,
    kpiId: row.kpi_id,
    workflowId: row.workflow_id,
    name: row.name,
    description: row.description || '',
    icon: row.icon || 'folder',
    color: row.color || '#000a3f',
    ownerEmployeeId: row.owner_employee_id,
    createdBy: row.created_by,
    visibility: row.visibility || 'company_public',
    status: row.status || 'active',
    defaultLayout: (row.default_layout || 'list') as TaskLayout,
    startDate: row.start_date,
    targetDate: row.target_date,
    progressPercent: Number(row.progress_percent || 0),
    isTemplate: Boolean(row.is_template),
    isArchived: Boolean(row.is_archived),
    sortOrder: Number(row.sort_order || 0),
    version: Number(row.version || 1),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const projectService = {
  async getProjects(
    clientId?: string | 'ALL',
    callerScope?: CallerScope
  ): Promise<ServiceResponse<TaskProject[]>> {
    let scopedClient = clientId;
    if (callerScope?.role && callerScope.role !== 'super_admin') {
      if (!callerScope.clientId) return errorResponse(createPermissionError('No client assigned.'));
      if (scopedClient && scopedClient !== 'ALL' && scopedClient !== callerScope.clientId) {
        return errorResponse(createPermissionError('Cross-tenant project query blocked.'));
      }
      scopedClient = callerScope.clientId;
    }

    if (isMockMode() || !isOnline()) {
      let list = [...taskStore.getState().projects];
      if (scopedClient && scopedClient !== 'ALL') {
        list = list.filter(p => p.clientId === scopedClient);
      }
      return successResponse(list);
    }

    try {
      let query = (supabase as any).from('task_projects').select('*').order('sort_order').order('name');
      if (scopedClient && scopedClient !== 'ALL') {
        query = query.eq('client_id', scopedClient);
      }
      const { data, error } = await query;
      if (error) return errorResponse(handleSupabaseError(error, 'projectService.getProjects'));
      const mapped = (data || []).map(mapProject);
      taskStore.setProjectsCache(mapped);
      return successResponse(mapped);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'projectService.getProjects'));
    }
  },

  async createProject(
    payload: {
      clientId: string;
      name: string;
      description?: string;
      color?: string;
      icon?: string;
      folderId?: string | null;
      parentProjectId?: string | null;
      departmentId?: string | null;
      objectiveId?: string | null;
      kpiId?: string | null;
      ownerEmployeeId?: string | null;
      visibility?: TaskProject['visibility'];
      defaultLayout?: TaskLayout;
      startDate?: string | null;
      targetDate?: string | null;
      createdBy?: string;
      initialSections?: string[];
    },
    callerScope?: CallerScope
  ): Promise<ServiceResponse<TaskProject>> {
    if (!payload.name?.trim()) return errorResponse(createValidationError('Project name is required.', 'name'));
    if (!payload.clientId || payload.clientId === 'ALL') {
      return errorResponse(createValidationError('Please select a specific company for the project.', 'clientId'));
    }
    if (callerScope?.role && callerScope.role !== 'super_admin' && callerScope.clientId !== payload.clientId) {
      return errorResponse(createPermissionError('Cannot create a project in another company.'));
    }

    const now = new Date().toISOString();
    const defaultSections = payload.initialSections?.length
      ? payload.initialSections
      : ['Backlog', 'In Progress', 'Review'];

    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const id = crypto.randomUUID ? crypto.randomUUID() : `proj-${Date.now()}`;
      const project: TaskProject = {
        id,
        clientId: payload.clientId,
        folderId: payload.folderId || null,
        parentProjectId: payload.parentProjectId || null,
        departmentId: payload.departmentId || null,
        objectiveId: payload.objectiveId || null,
        kpiId: payload.kpiId || null,
        name: payload.name.trim(),
        description: payload.description?.trim() || '',
        icon: payload.icon || 'folder',
        color: payload.color || '#000a3f',
        ownerEmployeeId: payload.ownerEmployeeId || null,
        createdBy: payload.createdBy || null,
        visibility: payload.visibility || 'company_public',
        status: 'active',
        defaultLayout: payload.defaultLayout || 'list',
        startDate: payload.startDate || null,
        targetDate: payload.targetDate || null,
        progressPercent: 0,
        isTemplate: false,
        isArchived: false,
        sortOrder: state.projects.length + 1,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      state.projects.push(project);
      defaultSections.forEach((secName, idx) => {
        state.sections.push({
          id: `sec-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
          clientId: payload.clientId,
          projectId: id,
          name: secName,
          sortOrder: idx + 1,
          isCollapsed: false,
        });
      });
      taskStore.saveCache();
      return successResponse(project);
    }

    try {
      const { data, error } = await (supabase as any)
        .from('task_projects')
        .insert({
          client_id: payload.clientId,
          folder_id: payload.folderId || null,
          parent_project_id: payload.parentProjectId || null,
          department_id: payload.departmentId || null,
          objective_id: payload.objectiveId || null,
          kpi_id: payload.kpiId || null,
          name: payload.name.trim(),
          description: payload.description?.trim() || null,
          icon: payload.icon || 'folder',
          color: payload.color || '#000a3f',
          owner_employee_id: payload.ownerEmployeeId || null,
          created_by: payload.createdBy || null,
          visibility: payload.visibility || 'company_public',
          default_layout: payload.defaultLayout || 'list',
          start_date: payload.startDate || null,
          target_date: payload.targetDate || null,
        })
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'projectService.createProject'));

      if (defaultSections.length > 0) {
        await (supabase as any).from('task_sections').insert(
          defaultSections.map((s, idx) => ({
            client_id: payload.clientId,
            project_id: data.id,
            name: s,
            sort_order: idx + 1,
          }))
        );
      }

      const mapped = mapProject(data);
      taskStore.getState().projects.push(mapped);
      taskStore.saveCache();
      return successResponse(mapped);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'projectService.createProject'));
    }
  },

  async updateProject(
    projectId: string,
    updates: Partial<TaskProject>,
    callerScope?: CallerScope
  ): Promise<ServiceResponse<TaskProject>> {
    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const idx = state.projects.findIndex(p => p.id === projectId);
      if (idx === -1) return errorResponse(createNotFoundError('Project', projectId));
      const existing = state.projects[idx];
      if (callerScope?.role && callerScope.role !== 'super_admin' && existing.clientId !== callerScope.clientId) {
        return errorResponse(createPermissionError('Cross-tenant project update denied.'));
      }
      const next = { ...existing, ...updates, clientId: existing.clientId, version: existing.version + 1, updatedAt: new Date().toISOString() };
      state.projects[idx] = next;
      taskStore.saveCache();
      return successResponse(next);
    }

    try {
      const patch: Record<string, any> = {};
      if (updates.name !== undefined) patch.name = updates.name.trim();
      if (updates.description !== undefined) patch.description = updates.description;
      if (updates.color !== undefined) patch.color = updates.color;
      if (updates.visibility !== undefined) patch.visibility = updates.visibility;
      if (updates.status !== undefined) patch.status = updates.status;
      if (updates.defaultLayout !== undefined) patch.default_layout = updates.defaultLayout;
      if (updates.startDate !== undefined) patch.start_date = updates.startDate;
      if (updates.targetDate !== undefined) patch.target_date = updates.targetDate;
      if (updates.isArchived !== undefined) patch.is_archived = updates.isArchived;
      if (updates.objectiveId !== undefined) patch.objective_id = updates.objectiveId;
      if (updates.kpiId !== undefined) patch.kpi_id = updates.kpiId;

      const { data, error } = await (supabase as any)
        .from('task_projects')
        .update(patch)
        .eq('id', projectId)
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'projectService.updateProject'));
      return successResponse(mapProject(data));
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'projectService.updateProject'));
    }
  },

  async duplicateProject(
    sourceProjectId: string,
    options: { newName: string; includeTasks: boolean; includeDates: boolean; includeMembers: boolean },
    actor: { userId: string; name: string },
    callerScope?: CallerScope
  ): Promise<ServiceResponse<TaskProject>> {
    const projsRes = await this.getProjects('ALL', callerScope);
    if (!projsRes.success || !projsRes.data) return errorResponse(projsRes.error!);
    const source = projsRes.data.find(p => p.id === sourceProjectId);
    if (!source) return errorResponse(createNotFoundError('Project', sourceProjectId));

    const secRes = await this.getSections(sourceProjectId);
    const sectionNames = secRes.success && secRes.data?.length ? secRes.data.map(s => s.name) : ['To Do', 'In Progress'];

    const createdRes = await this.createProject(
      {
        clientId: source.clientId,
        name: options.newName.trim() || `${source.name} (Copy)`,
        description: source.description,
        color: source.color,
        icon: source.icon,
        departmentId: source.departmentId,
        objectiveId: source.objectiveId,
        kpiId: source.kpiId,
        visibility: source.visibility,
        defaultLayout: source.defaultLayout,
        startDate: options.includeDates ? source.startDate : null,
        targetDate: options.includeDates ? source.targetDate : null,
        createdBy: actor.userId,
        initialSections: sectionNames,
      },
      callerScope
    );

    if (!createdRes.success || !createdRes.data) return createdRes;
    const newProject = createdRes.data;

    if (options.includeTasks) {
      const tasksRes = await taskService.getTasks({ clientId: source.clientId, projectId: sourceProjectId }, callerScope);
      if (tasksRes.success && tasksRes.data) {
        const newSectionsRes = await this.getSections(newProject.id);
        const oldSections = secRes.data || [];
        const newSections = newSectionsRes.data || [];
        for (const t of tasksRes.data.filter(x => !x.parentTaskId)) {
          const oldSecIdx = oldSections.findIndex(s => s.id === t.sectionId);
          const mappedSectionId = oldSecIdx >= 0 ? newSections[oldSecIdx]?.id : newSections[0]?.id;
          await taskService.createTask(
            {
              clientId: newProject.clientId,
              title: t.title,
              description: t.description,
              taskType: t.taskType,
              assignmentScope: t.assignmentScope,
              primaryAssigneeId: options.includeMembers ? t.primaryAssigneeId : null,
              departmentId: t.departmentId,
              projectId: newProject.id,
              sectionId: mappedSectionId || null,
              priority: t.priority,
              scheduledDate: options.includeDates ? t.scheduledDate : null,
              hardDeadline: options.includeDates ? t.hardDeadline : null,
              estimatedMinutes: t.estimatedMinutes,
              requiresApproval: t.requiresApproval,
              visibility: t.visibility,
              creatorUserId: actor.userId,
              creatorName: actor.name,
            },
            callerScope
          );
        }
      }
    }

    return successResponse(newProject);
  },

  async getSections(projectId: string): Promise<ServiceResponse<TaskSection[]>> {
    if (isMockMode() || !isOnline()) {
      return successResponse(
        taskStore.getState().sections.filter(s => s.projectId === projectId).sort((a, b) => a.sortOrder - b.sortOrder)
      );
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_sections')
        .select('*')
        .eq('project_id', projectId)
        .order('sort_order');
      if (error) return errorResponse(handleSupabaseError(error, 'projectService.getSections'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          projectId: r.project_id,
          name: r.name,
          sortOrder: r.sort_order,
          wipLimit: r.wip_limit,
          isCollapsed: Boolean(r.is_collapsed),
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'projectService.getSections'));
    }
  },

  async createSection(clientId: string, projectId: string, name: string, wipLimit?: number | null): Promise<ServiceResponse<TaskSection>> {
    if (!name.trim()) return errorResponse(createValidationError('Section name is required.'));
    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const sec: TaskSection = {
        id: `sec-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        clientId,
        projectId,
        name: name.trim(),
        sortOrder: state.sections.filter(s => s.projectId === projectId).length + 1,
        wipLimit: wipLimit ?? null,
        isCollapsed: false,
      };
      state.sections.push(sec);
      taskStore.saveCache();
      return successResponse(sec);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_sections')
        .insert({ client_id: clientId, project_id: projectId, name: name.trim(), wip_limit: wipLimit ?? null })
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'projectService.createSection'));
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        projectId: data.project_id,
        name: data.name,
        sortOrder: data.sort_order,
        wipLimit: data.wip_limit,
        isCollapsed: data.is_collapsed,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'projectService.createSection'));
    }
  },

  async getFolders(clientId?: string | 'ALL'): Promise<ServiceResponse<TaskProjectFolder[]>> {
    if (isMockMode() || !isOnline()) {
      let list = [...taskStore.getState().folders];
      if (clientId && clientId !== 'ALL') list = list.filter(f => f.clientId === clientId);
      return successResponse(list);
    }
    try {
      let query = (supabase as any).from('task_project_folders').select('*').order('sort_order');
      if (clientId && clientId !== 'ALL') query = query.eq('client_id', clientId);
      const { data, error } = await query;
      if (error) return errorResponse(handleSupabaseError(error, 'projectService.getFolders'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          name: r.name,
          color: r.color || '#000a3f',
          sortOrder: r.sort_order,
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'projectService.getFolders'));
    }
  },

  async getProjectMembers(projectId: string): Promise<ServiceResponse<TaskProjectMember[]>> {
    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      const proj = state.projects.find(p => p.id === projectId);
      return successResponse(proj?.members || []);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_project_members')
        .select('*')
        .eq('project_id', projectId);
      if (error) return errorResponse(handleSupabaseError(error, 'projectService.getProjectMembers'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          projectId: r.project_id,
          userId: r.user_id,
          employeeId: r.employee_id,
          projectRole: r.project_role,
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'projectService.getProjectMembers'));
    }
  },

  async addProjectMember(params: {
    clientId: string;
    projectId: string;
    userId: string;
    employeeId?: string | null;
    fullName?: string;
    projectRole: TaskProjectMember['projectRole'];
  }): Promise<ServiceResponse<TaskProjectMember>> {
    if (isMockMode() || !isOnline()) {
      const proj = taskStore.getState().projects.find(p => p.id === params.projectId);
      if (!proj) return errorResponse(createNotFoundError('Project', params.projectId));
      const member: TaskProjectMember = {
        id: `pm-${Date.now()}`,
        clientId: params.clientId,
        projectId: params.projectId,
        userId: params.userId,
        employeeId: params.employeeId,
        fullName: params.fullName,
        projectRole: params.projectRole,
      };
      proj.members = [...(proj.members || []).filter(m => m.userId !== params.userId), member];
      taskStore.saveCache();
      return successResponse(member);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_project_members')
        .upsert(
          {
            client_id: params.clientId,
            project_id: params.projectId,
            user_id: params.userId,
            employee_id: params.employeeId || null,
            project_role: params.projectRole,
          },
          { onConflict: 'project_id,user_id' }
        )
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'projectService.addProjectMember'));
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        projectId: data.project_id,
        userId: data.user_id,
        employeeId: data.employee_id,
        projectRole: data.project_role,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'projectService.addProjectMember'));
    }
  },

  async getMilestones(projectId: string): Promise<ServiceResponse<TaskProjectMilestone[]>> {
    if (isMockMode() || !isOnline()) {
      return successResponse(taskStore.getState().milestones.filter(m => m.projectId === projectId));
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_project_milestones')
        .select('*')
        .eq('project_id', projectId)
        .order('target_date');
      if (error) return errorResponse(handleSupabaseError(error, 'projectService.getMilestones'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          projectId: r.project_id,
          title: r.title,
          description: r.description,
          targetDate: r.target_date,
          status: r.status,
          completedAt: r.completed_at,
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'projectService.getMilestones'));
    }
  },

  async createMilestone(params: {
    clientId: string;
    projectId: string;
    title: string;
    targetDate: string;
    description?: string;
  }): Promise<ServiceResponse<TaskProjectMilestone>> {
    if (!params.title.trim()) return errorResponse(createValidationError('Milestone title is required.'));
    if (isMockMode() || !isOnline()) {
      const ms: TaskProjectMilestone = {
        id: `ms-${Date.now()}`,
        clientId: params.clientId,
        projectId: params.projectId,
        title: params.title.trim(),
        description: params.description,
        targetDate: params.targetDate,
        status: 'upcoming',
      };
      taskStore.getState().milestones.push(ms);
      taskStore.saveCache();
      return successResponse(ms);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_project_milestones')
        .insert({
          client_id: params.clientId,
          project_id: params.projectId,
          title: params.title.trim(),
          description: params.description || null,
          target_date: params.targetDate,
        })
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'projectService.createMilestone'));
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        projectId: data.project_id,
        title: data.title,
        description: data.description,
        targetDate: data.target_date,
        status: data.status,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'projectService.createMilestone'));
    }
  },
};
