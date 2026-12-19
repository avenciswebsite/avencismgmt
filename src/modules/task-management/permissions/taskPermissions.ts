/**
 * Avencis Workforce Management (WFM)
 * Task & Performance Module RBAC & Granular Permission Evaluator
 *
 * Mirrors database RLS policies and task_role_permissions rules.
 * Frontend checks never replace PostgreSQL RLS; they provide UX gating.
 */

import { User } from '../../../types';
import {
  ExtendedTaskRole,
  TaskModuleSettings,
  TaskRecord,
  TaskRolePermission,
} from '../types';

export type TaskCapability =
  | 'view_all_clients'
  | 'view_company_tasks'
  | 'create_tasks'
  | 'assign_tasks'
  | 'assign_company_wide'
  | 'approve_tasks'
  | 'manage_projects'
  | 'manage_objectives'
  | 'manage_kpis'
  | 'record_kpi_measurements'
  | 'manage_templates'
  | 'manage_workflows'
  | 'manage_escalations'
  | 'manage_module_settings'
  | 'view_reports'
  | 'export_data';

const DEFAULT_ROLE_MATRIX: Record<ExtendedTaskRole, Record<TaskCapability, boolean>> = {
  super_admin: {
    view_all_clients: true,
    view_company_tasks: true,
    create_tasks: true,
    assign_tasks: true,
    assign_company_wide: true,
    approve_tasks: true,
    manage_projects: true,
    manage_objectives: true,
    manage_kpis: true,
    record_kpi_measurements: true,
    manage_templates: true,
    manage_workflows: true,
    manage_escalations: true,
    manage_module_settings: true,
    view_reports: true,
    export_data: true,
  },
  client_admin: {
    view_all_clients: false,
    view_company_tasks: true,
    create_tasks: true,
    assign_tasks: true,
    assign_company_wide: true,
    approve_tasks: true,
    manage_projects: true,
    manage_objectives: true,
    manage_kpis: true,
    record_kpi_measurements: true,
    manage_templates: true,
    manage_workflows: true,
    manage_escalations: true,
    manage_module_settings: true,
    view_reports: true,
    export_data: true,
  },
  hr_admin: {
    view_all_clients: false,
    view_company_tasks: true,
    create_tasks: true,
    assign_tasks: true,
    assign_company_wide: false,
    approve_tasks: true,
    manage_projects: true,
    manage_objectives: false,
    manage_kpis: false,
    record_kpi_measurements: true,
    manage_templates: true,
    manage_workflows: false,
    manage_escalations: false,
    manage_module_settings: false,
    view_reports: true,
    export_data: true,
  },
  payroll_admin: {
    view_all_clients: false,
    view_company_tasks: false,
    create_tasks: true,
    assign_tasks: false,
    assign_company_wide: false,
    approve_tasks: false,
    manage_projects: false,
    manage_objectives: false,
    manage_kpis: false,
    record_kpi_measurements: false,
    manage_templates: false,
    manage_workflows: false,
    manage_escalations: false,
    manage_module_settings: false,
    view_reports: true,
    export_data: true,
  },
  client_manager: {
    view_all_clients: false,
    view_company_tasks: false,
    create_tasks: true,
    assign_tasks: true,
    assign_company_wide: false,
    approve_tasks: true,
    manage_projects: true,
    manage_objectives: true,
    manage_kpis: false,
    record_kpi_measurements: true,
    manage_templates: true,
    manage_workflows: false,
    manage_escalations: false,
    manage_module_settings: false,
    view_reports: true,
    export_data: true,
  },
  location_manager: {
    view_all_clients: false,
    view_company_tasks: false,
    create_tasks: true,
    assign_tasks: true,
    assign_company_wide: false,
    approve_tasks: true,
    manage_projects: true,
    manage_objectives: false,
    manage_kpis: false,
    record_kpi_measurements: true,
    manage_templates: false,
    manage_workflows: false,
    manage_escalations: false,
    manage_module_settings: false,
    view_reports: true,
    export_data: false,
  },
  employee: {
    view_all_clients: false,
    view_company_tasks: false,
    create_tasks: true,
    assign_tasks: false,
    assign_company_wide: false,
    approve_tasks: false,
    manage_projects: false,
    manage_objectives: false,
    manage_kpis: false,
    record_kpi_measurements: false,
    manage_templates: false,
    manage_workflows: false,
    manage_escalations: false,
    manage_module_settings: false,
    view_reports: false,
    export_data: false,
  },
  project_manager: {
    view_all_clients: false,
    view_company_tasks: false,
    create_tasks: true,
    assign_tasks: true,
    assign_company_wide: false,
    approve_tasks: true,
    manage_projects: true,
    manage_objectives: false,
    manage_kpis: false,
    record_kpi_measurements: false,
    manage_templates: true,
    manage_workflows: false,
    manage_escalations: false,
    manage_module_settings: false,
    view_reports: true,
    export_data: true,
  },
  reviewer: {
    view_all_clients: false,
    view_company_tasks: false,
    create_tasks: false,
    assign_tasks: false,
    assign_company_wide: false,
    approve_tasks: true,
    manage_projects: false,
    manage_objectives: false,
    manage_kpis: false,
    record_kpi_measurements: false,
    manage_templates: false,
    manage_workflows: false,
    manage_escalations: false,
    manage_module_settings: false,
    view_reports: true,
    export_data: false,
  },
  external_guest: {
    view_all_clients: false,
    view_company_tasks: false,
    create_tasks: false,
    assign_tasks: false,
    assign_company_wide: false,
    approve_tasks: false,
    manage_projects: false,
    manage_objectives: false,
    manage_kpis: false,
    record_kpi_measurements: false,
    manage_templates: false,
    manage_workflows: false,
    manage_escalations: false,
    manage_module_settings: false,
    view_reports: false,
    export_data: false,
  },
  auditor: {
    view_all_clients: false,
    view_company_tasks: true,
    create_tasks: false,
    assign_tasks: false,
    assign_company_wide: false,
    approve_tasks: false,
    manage_projects: false,
    manage_objectives: false,
    manage_kpis: false,
    record_kpi_measurements: false,
    manage_templates: false,
    manage_workflows: false,
    manage_escalations: false,
    manage_module_settings: false,
    view_reports: true,
    export_data: true,
  },
  department_coordinator: {
    view_all_clients: false,
    view_company_tasks: false,
    create_tasks: true,
    assign_tasks: true,
    assign_company_wide: false,
    approve_tasks: false,
    manage_projects: true,
    manage_objectives: false,
    manage_kpis: false,
    record_kpi_measurements: true,
    manage_templates: false,
    manage_workflows: false,
    manage_escalations: false,
    manage_module_settings: false,
    view_reports: true,
    export_data: false,
  },
  objective_owner: {
    view_all_clients: false,
    view_company_tasks: false,
    create_tasks: true,
    assign_tasks: true,
    assign_company_wide: false,
    approve_tasks: true,
    manage_projects: true,
    manage_objectives: true,
    manage_kpis: true,
    record_kpi_measurements: true,
    manage_templates: false,
    manage_workflows: false,
    manage_escalations: false,
    manage_module_settings: false,
    view_reports: true,
    export_data: true,
  },
};

export function hasTaskCapability(
  user: User | null | undefined,
  capability: TaskCapability,
  override?: TaskRolePermission | null,
  settings?: TaskModuleSettings | null
): boolean {
  if (!user) return false;
  if (user.role === 'super_admin') return true;

  // Apply company settings constraints first
  if (capability === 'create_tasks' && user.role === 'employee' && settings && !settings.allowEmployeeTaskCreation) {
    return false;
  }

  if (override) {
    const map: Partial<Record<TaskCapability, boolean>> = {
      view_company_tasks: override.canViewCompanyTasks,
      create_tasks: override.canCreateTasks,
      assign_tasks: override.canAssignTasks,
      assign_company_wide: override.canAssignCompanyWide,
      approve_tasks: override.canApproveTasks,
      manage_projects: override.canManageProjects,
      manage_objectives: override.canManageObjectives,
      manage_kpis: override.canManageKpis,
      record_kpi_measurements: override.canRecordKpiMeasurements,
      manage_templates: override.canManageTemplates,
      manage_workflows: override.canManageWorkflows,
      view_reports: override.canViewReports,
      export_data: override.canExportData,
    };
    if (capability in map && typeof map[capability] === 'boolean') {
      return Boolean(map[capability]);
    }
  }

  const row = DEFAULT_ROLE_MATRIX[user.role] || DEFAULT_ROLE_MATRIX.employee;
  return Boolean(row[capability]);
}

export function canUserEditTask(
  user: User | null | undefined,
  task: TaskRecord,
  settings?: TaskModuleSettings | null
): boolean {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  if (user.clientId && task.clientId !== user.clientId) return false;
  if (['client_admin', 'hr_admin', 'client_manager', 'location_manager'].includes(user.role)) {
    return true;
  }
  // Employees can edit their own created tasks or tasks assigned to them
  if (task.creatorUserId === user.id) return true;
  if (user.employeeId && task.primaryAssigneeId === user.employeeId) return true;
  if (task.collaborators?.some(c => c.userId === user.id && c.role !== 'follower')) return true;
  return Boolean(settings?.allowEmployeeReassignment && task.assignmentScope === 'company');
}

export function canUserReassignTask(
  user: User | null | undefined,
  task: TaskRecord,
  settings?: TaskModuleSettings | null
): boolean {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  if (user.clientId && task.clientId !== user.clientId) return false;
  if (['client_admin', 'hr_admin', 'client_manager', 'location_manager'].includes(user.role)) return true;
  if (task.assignmentScope === 'personal') return false;
  return Boolean(settings?.allowEmployeeReassignment && task.creatorUserId === user.id);
}

export function canUserApproveTask(
  user: User | null | undefined,
  submittedByUserId: string,
  taskClientId: string,
  settings?: TaskModuleSettings | null
): boolean {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  if (user.clientId && taskClientId !== user.clientId) return false;
  if (!['client_admin', 'hr_admin', 'client_manager', 'location_manager'].includes(user.role)) {
    return false;
  }
  if (submittedByUserId === user.id && !settings?.allowSelfApproval) {
    return false;
  }
  return true;
}

export function toLocalIsoDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isTaskOverdue(task: Pick<TaskRecord, 'statusKey' | 'scheduledDate' | 'hardDeadline'>): boolean {
  if (task.statusKey === 'completed' || task.statusKey === 'cancelled') return false;
  const now = new Date();
  if (task.hardDeadline) {
    const dl = new Date(task.hardDeadline);
    if (!Number.isNaN(dl.getTime()) && dl.getTime() < now.getTime()) {
      return true;
    }
  }
  if (task.scheduledDate) {
    const todayStr = toLocalIsoDate(now);
    if (task.scheduledDate < todayStr) {
      return true;
    }
  }
  return false;
}

export function canUserManageRecurringSchedule(
  user: User | null | undefined,
  rule?: { clientId: string; createdBy?: string | null; assignmentScope?: string } | null
): boolean {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  if (rule && user.clientId && rule.clientId !== user.clientId) return false;
  if (['client_admin', 'hr_admin', 'client_manager', 'location_manager'].includes(user.role)) {
    return true;
  }
  if (!rule) return false;
  return rule.createdBy === user.id && rule.assignmentScope === 'personal';
}
