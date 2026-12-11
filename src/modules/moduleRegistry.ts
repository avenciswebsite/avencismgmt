/**
 * Avencis Workforce Management (WFM)
 * Scalable ERP Module Registry
 *
 * Registers native platform modules sharing authentication, organizational
 * tenants, design tokens, audit logging, and notification infrastructure.
 */

import { UserRole } from '../types';

export type ModuleId = 'attendance_payroll' | 'task_performance';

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
    name: 'Attendance & Payroll',
    shortName: 'Attendance & Payroll',
    description: 'Attendance muster, geofencing, leave governance, and statutory payroll',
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
    isCore: true,
    order: 1,
  },
  {
    id: 'task_performance',
    code: 'MOD-02',
    name: 'Task & Performance',
    shortName: 'Tasks & KPIs',
    description: 'Enterprise task management, projects, strategic objectives, KPIs, and workload',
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
];

export function resolveModuleFromPath(pathname: string): ModuleId {
  const lower = pathname.toLowerCase();
  if (lower.startsWith('/tasks')) {
    return 'task_performance';
  }
  return 'attendance_payroll';
}

export function getModuleDefaultPath(moduleId: ModuleId, role?: UserRole): string {
  if (moduleId === 'task_performance') {
    if (role === 'employee') return '/tasks/today';
    return '/tasks/overview';
  }
  if (role === 'super_admin') return '/admin/dashboard';
  if (role === 'employee') return '/portal';
  return '/workspace/overview';
}
