/**
 * Avencis Workforce Management (WFM)
 * Scalable ERP Module Registry
 *
 * Registers native platform modules sharing authentication, organizational
 * tenants, design tokens, audit logging, and notification infrastructure.
 */

import { ConfigurableModuleId, UserRole } from '../types';

export type ModuleId = 'attendance_payroll' | 'task_performance' | 'mom';

export interface ConfigurableModuleMeta {
  id: ConfigurableModuleId;
  code: string;
  name: string;
  description: string;
  dependsOn?: ConfigurableModuleId[];
}

export const CONFIGURABLE_MODULES: ConfigurableModuleMeta[] = [
  {
    id: 'attendance_workforce',
    code: 'MOD-01A',
    name: 'Attendance & Workforce Management',
    description: 'Employee directory, GPS/biometric punches, regularisations, leave management, and the Monthly Attendance Master Panel.',
  },
  {
    id: 'payroll',
    code: 'MOD-01B',
    name: 'Payroll & Statutory Compliance',
    description: 'Monthly salary proration, PF/ESIC/PT/TDS compliance, payroll locking, and Form XIX payslips.',
    dependsOn: ['attendance_workforce'],
  },
  {
    id: 'task_management',
    code: 'MOD-02',
    name: 'Client-Facing Task Management',
    description: 'Client employee task boards, Kanban/List/Calendar views, projects, objectives, KPIs, and recurring to-dos.',
  },
  {
    id: 'mom',
    code: 'MOD-03',
    name: 'Minutes of Meeting (MOM)',
    description: 'Centralized repository for meeting notes & discussion logs (Avencis Super Admins and Client Managers only).',
  },
];

export interface ErpModuleDefinition {
  id: ModuleId;
  code: string;
  name: string;
  shortName: string;
  description: string;
  basePath: string;
  routePrefixes: string[];
  allowedRoles: UserRole[];
  isCore: boolean;
  order: number;
}

export const ERP_MODULES: ErpModuleDefinition[] = [
  {
    id: 'attendance_payroll',
    code: 'MOD-01',
    name: 'Workforce & Payroll',
    shortName: 'Workforce & Payroll',
    description: 'Attendance muster, Monthly Master Panel, leave governance, and statutory payroll',
    basePath: '/workspace/overview',
    routePrefixes: ['/admin', '/workspace', '/portal', '/clients', '/organization'],
    allowedRoles: [
      'super_admin',
      'client_admin',
      'hr_admin',
      'payroll_admin',
      'client_manager',
      'location_manager',
      'employee',
    ],
    isCore: false,
    order: 1,
  },
  {
    id: 'task_performance',
    code: 'MOD-02',
    name: 'Task & Performance',
    shortName: 'Tasks & KPIs',
    description: 'Cross-client task management, My Tasks, projects, objectives, KPIs, and recurring schedules',
    basePath: '/tasks/overview',
    routePrefixes: ['/tasks'],
    allowedRoles: [
      'super_admin',
      'client_admin',
      'hr_admin',
      'payroll_admin',
      'client_manager',
      'location_manager',
      'employee',
    ],
    isCore: false,
    order: 2,
  },
  {
    id: 'mom',
    code: 'MOD-03',
    name: 'Minutes of Meeting',
    shortName: 'MOM',
    description: 'Centralized internal and client-visible meeting notes repository',
    basePath: '/mom',
    routePrefixes: ['/mom'],
    allowedRoles: [
      'super_admin',
      'client_admin',
      'hr_admin',
      'client_manager',
      'location_manager',
    ],
    isCore: false,
    order: 3,
  },
];

export function resolveModuleFromPath(pathname: string): ModuleId {
  const lower = pathname.toLowerCase();
  if (lower.startsWith('/tasks')) {
    return 'task_performance';
  }
  if (lower.startsWith('/mom')) {
    return 'mom';
  }
  return 'attendance_payroll';
}

export function getModuleDefaultPath(moduleId: ModuleId, role?: UserRole): string {
  if (moduleId === 'task_performance') {
    if (role === 'employee') return '/tasks/today';
    return '/tasks/overview';
  }
  if (moduleId === 'mom') {
    return '/mom';
  }
  if (role === 'super_admin') return '/admin/dashboard';
  if (role === 'employee') return '/portal';
  return '/workspace/overview';
}
