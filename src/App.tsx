import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { WorkspaceProvider } from './context/WorkspaceContext';
import { ModuleProvider, useModule } from './context/ModuleContext';
import { TaskDataProvider } from './modules/task-management/context/TaskDataContext';
import { AppShell } from './components/layout/AppShell';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ConfigurableModuleId } from './types';

// Auth
import { LoginView } from './app/auth/LoginView';

// Admin Views
import { MasterDashboard } from './app/admin/MasterDashboard';
import { ClientDirectoryView } from './app/admin/ClientDirectoryView';
import { ClientOnboardWizard } from './app/admin/ClientOnboardWizard';
import { LegalEntitiesView } from './app/admin/LegalEntitiesView';
import { UsersRolesView } from './app/admin/UsersRolesView';
import { PermissionMatrixView } from './app/admin/PermissionMatrixView';
import { SecurityAuditView } from './app/admin/SecurityAuditView';
import { ReportsAnalyticsView } from './app/admin/ReportsAnalyticsView';
import { OrganizationProfileView } from './app/admin/OrganizationProfileView';
import { WorkLocationsView } from './app/admin/WorkLocationsView';

// Workspace Views
import { ClientOverview } from './app/workspace/ClientOverview';
import { EmployeeDirectory } from './app/workspace/EmployeeDirectory';
import { AddEmployeeWizard } from './app/workspace/AddEmployeeWizard';
import { EmployeeProfileView } from './app/workspace/EmployeeProfileView';
import { AttendanceCommandCenter } from './app/workspace/AttendanceCommandCenter';
import { AttendanceRegularisations } from './app/workspace/AttendanceRegularisations';
import { RequestsQueriesView } from './app/workspace/RequestsQueriesView';
import { LeaveManagement } from './app/workspace/LeaveManagement';
import { PayrollDashboard } from './app/workspace/PayrollDashboard';
import { PayrollGuidedWizard } from './app/workspace/PayrollGuidedWizard';
import { PayslipManagement } from './app/workspace/PayslipManagement';
import { OfficialPayslipView } from './app/workspace/OfficialPayslipView';
import { ClientPolicySettings } from './app/workspace/ClientPolicySettings';

// Employee Portal
import { EmployeePortal } from './app/portal/EmployeePortal';
import { MobilePunchCard } from './app/portal/MobilePunchCard';

// Module 03 — Minutes of Meeting (Lazy Loaded)
const MomPage = lazy(() =>
  import('./app/mom/MomPage').then(m => ({ default: m.MomPage }))
);

// Module 02 — Task & Performance Management (Lazy Loaded)
const TaskOverviewPage = lazy(() =>
  import('./modules/task-management/pages/TaskOverviewPage').then(m => ({ default: m.TaskOverviewPage }))
);
const TaskCollectionPage = lazy(() =>
  import('./modules/task-management/pages/TaskCollectionPage').then(m => ({ default: m.TaskCollectionPage }))
);
const ProjectsDirectoryPage = lazy(() =>
  import('./modules/task-management/pages/ProjectsDirectoryPage').then(m => ({ default: m.ProjectsDirectoryPage }))
);
const ObjectivesKpisPage = lazy(() =>
  import('./modules/task-management/pages/ObjectivesKpisPage').then(m => ({ default: m.ObjectivesKpisPage }))
);
const ApprovalsEscalationsPage = lazy(() =>
  import('./modules/task-management/pages/ApprovalsEscalationsPage').then(m => ({ default: m.ApprovalsEscalationsPage }))
);
const PerformanceWorkloadPage = lazy(() =>
  import('./modules/task-management/pages/PerformanceWorkloadPage').then(m => ({ default: m.PerformanceWorkloadPage }))
);
const FiltersLabelsTemplatesPage = lazy(() =>
  import('./modules/task-management/pages/FiltersLabelsTemplatesPage').then(m => ({ default: m.FiltersLabelsTemplatesPage }))
);
const TaskSettingsPage = lazy(() =>
  import('./modules/task-management/pages/TaskSettingsPage').then(m => ({ default: m.TaskSettingsPage }))
);
const RecurringTodosPage = lazy(() =>
  import('./modules/task-management/pages/RecurringTodosPage').then(m => ({ default: m.RecurringTodosPage }))
);

// Route-level Module Availability & Role Guard
const ModuleGuard: React.FC<{
  moduleId: ConfigurableModuleId;
  allowSuperAdminBypass?: boolean;
  children: React.ReactNode;
}> = ({ moduleId, allowSuperAdminBypass = false, children }) => {
  const { user } = useAuth();
  const { clientId: routeClientId } = useParams<{ clientId?: string }>();
  const { isConfigurableModuleEnabled } = useModule();
  if (!user) return <Navigate to="/login" replace />;
  const isSuperAdmin = user.role === 'super_admin' || Boolean(user.isAvencisStaff);
  if (isSuperAdmin && allowSuperAdminBypass) return <>{children}</>;
  const targetClientId = routeClientId || user.clientId;
  if (!isSuperAdmin && targetClientId && !isConfigurableModuleEnabled(targetClientId, moduleId)) {
    return (
      <div className="max-w-lg mx-auto mt-12 p-8 bg-surface-container-lowest rounded-xl border border-outline-variant/40 text-center space-y-2">
        <h2 className="font-serif text-xl text-primary font-normal">Module Not Enabled</h2>
        <p className="text-xs text-on-surface-variant">
          This module is currently disabled for your organization. Please contact your Avencis administrator.
        </p>
      </div>
    );
  }
  return <>{children}</>;
};

// Root Router Redirector
const RootRedirect: React.FC = () => {
  const { user } = useAuth();
  const { isConfigurableModuleEnabled } = useModule();
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'super_admin' || user.isAvencisStaff) return <Navigate to="/admin/dashboard" replace />;
  if (['client_admin', 'hr_admin', 'payroll_admin', 'client_manager', 'location_manager'].includes(user.role)) {
    if (user.clientId && !isConfigurableModuleEnabled(user.clientId, 'attendance_workforce')) {
      if (isConfigurableModuleEnabled(user.clientId, 'mom')) return <Navigate to="/mom" replace />;
      if (isConfigurableModuleEnabled(user.clientId, 'task_management')) return <Navigate to="/tasks/overview" replace />;
    }
    return <Navigate to="/workspace/overview" replace />;
  }
  if (user.clientId && !isConfigurableModuleEnabled(user.clientId, 'attendance_workforce')) {
    if (isConfigurableModuleEnabled(user.clientId, 'task_management')) return <Navigate to="/tasks/my-tasks" replace />;
  }
  return <Navigate to="/portal" replace />;
};

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <AuthProvider>
        <WorkspaceProvider>
          <ModuleProvider>
            <TaskDataProvider>
              <ErrorBoundary>
                <Suspense
                  fallback={
                    <div className="flex h-screen w-screen items-center justify-center bg-surface text-xs font-mono text-primary">
                      Loading Module...
                    </div>
                  }
                >
                  <Routes>
                    {/* Public Login */}
                    <Route path="/login" element={<LoginView />} />

                    {/* Authenticated Application Shell */}
                    <Route element={<AppShell />}>
                      <Route path="/" element={<RootRedirect />} />

                {/* Admin Routes */}
                <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
                <Route path="/admin/dashboard" element={<MasterDashboard />} />
                <Route path="/admin/clients" element={<ClientDirectoryView />} />
                <Route path="/admin/clients/onboard" element={<ClientOnboardWizard />} />
                <Route path="/admin/clients/new" element={<ClientOnboardWizard />} />
                <Route path="/admin/onboard" element={<ClientOnboardWizard />} />
                <Route path="/clients" element={<Navigate to="/admin/clients" replace />} />
                <Route path="/clients/onboard" element={<Navigate to="/admin/onboard" replace />} />
                <Route path="/admin/entities" element={<LegalEntitiesView />} />
                <Route path="/admin/users" element={<UsersRolesView />} />
                <Route path="/admin/permissions" element={<PermissionMatrixView />} />
                <Route path="/admin/audit" element={<SecurityAuditView />} />
                <Route path="/admin/reports" element={<ReportsAnalyticsView />} />
                <Route path="/admin/organization" element={<OrganizationProfileView />} />
                <Route path="/admin/locations" element={<WorkLocationsView />} />
                <Route path="/organization" element={<Navigate to="/workspace/organization" replace />} />

                {/* Workspace Routes */}
                <Route path="/workspace" element={<Navigate to="/workspace/overview" replace />} />
                <Route path="/workspace/overview" element={<ClientOverview />} />
                <Route path="/workspace/organization" element={<OrganizationProfileView />} />
                <Route path="/workspace/locations" element={<WorkLocationsView />} />
                <Route path="/workspace/:clientId" element={<ClientOverview />} />
                <Route path="/workspace/:clientId/overview" element={<ClientOverview />} />
                <Route path="/workspace/:clientId/organization" element={<OrganizationProfileView />} />
                <Route path="/workspace/:clientId/locations" element={<WorkLocationsView />} />
                <Route path="/workspace/:clientId/employees" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><EmployeeDirectory /></ModuleGuard>} />
                <Route path="/workspace/:clientId/employees/new" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><AddEmployeeWizard /></ModuleGuard>} />
                <Route path="/workspace/:clientId/employees/:employeeId" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><EmployeeProfileView /></ModuleGuard>} />
                <Route path="/workspace/:clientId/attendance" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><AttendanceCommandCenter /></ModuleGuard>} />
                <Route path="/workspace/:clientId/attendance/regularisations" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><AttendanceRegularisations /></ModuleGuard>} />
                <Route path="/workspace/:clientId/requests" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><RequestsQueriesView /></ModuleGuard>} />
                <Route path="/workspace/:clientId/settings" element={<ClientPolicySettings />} />
                <Route path="/workspace/:clientId/policies" element={<ClientPolicySettings />} />
                <Route path="/workspace/:clientId/payroll" element={<ModuleGuard moduleId="payroll" allowSuperAdminBypass><PayrollDashboard /></ModuleGuard>} />
                <Route path="/workspace/:clientId/payroll/wizard" element={<ModuleGuard moduleId="payroll" allowSuperAdminBypass><PayrollGuidedWizard /></ModuleGuard>} />
                <Route path="/workspace/:clientId/payroll/payslips" element={<ModuleGuard moduleId="payroll" allowSuperAdminBypass><PayslipManagement /></ModuleGuard>} />
                <Route path="/workspace/:clientId/leaves" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><LeaveManagement /></ModuleGuard>} />
                <Route path="/workspace/:clientId/leave" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><LeaveManagement /></ModuleGuard>} />
                <Route path="/workspace/:clientId/reports" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><ReportsAnalyticsView /></ModuleGuard>} />
                <Route path="/workspace/employees" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><EmployeeDirectory /></ModuleGuard>} />
                <Route path="/workspace/employees/add" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><AddEmployeeWizard /></ModuleGuard>} />
                <Route path="/workspace/employees/:employeeId" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><EmployeeProfileView /></ModuleGuard>} />
                <Route path="/workspace/attendance" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><AttendanceCommandCenter /></ModuleGuard>} />
                <Route path="/workspace/regularisations" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><AttendanceRegularisations /></ModuleGuard>} />
                <Route path="/workspace/requests" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><RequestsQueriesView /></ModuleGuard>} />
                <Route path="/workspace/leaves" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><LeaveManagement /></ModuleGuard>} />
                <Route path="/workspace/leave" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><LeaveManagement /></ModuleGuard>} />
                <Route path="/workspace/payroll" element={<ModuleGuard moduleId="payroll" allowSuperAdminBypass><PayrollDashboard /></ModuleGuard>} />
                <Route path="/workspace/payroll/run" element={<ModuleGuard moduleId="payroll" allowSuperAdminBypass><PayrollGuidedWizard /></ModuleGuard>} />
                <Route path="/workspace/payslips" element={<ModuleGuard moduleId="payroll" allowSuperAdminBypass><PayslipManagement /></ModuleGuard>} />
                <Route path="/workspace/payroll/payslips" element={<ModuleGuard moduleId="payroll" allowSuperAdminBypass><PayslipManagement /></ModuleGuard>} />
                <Route path="/workspace/payslips/view/:employeeId" element={<ModuleGuard moduleId="payroll" allowSuperAdminBypass><OfficialPayslipView /></ModuleGuard>} />
                <Route path="/workspace/policies" element={<ClientPolicySettings />} />
                <Route path="/workspace/reports" element={<ModuleGuard moduleId="attendance_workforce" allowSuperAdminBypass><ReportsAnalyticsView /></ModuleGuard>} />

                {/* Employee Portal Routes */}
                <Route path="/portal" element={<ModuleGuard moduleId="attendance_workforce"><EmployeePortal defaultTab="punch" /></ModuleGuard>} />
                <Route path="/portal/employee" element={<ModuleGuard moduleId="attendance_workforce"><EmployeePortal defaultTab="punch" /></ModuleGuard>} />
                <Route path="/portal/punch" element={<ModuleGuard moduleId="attendance_workforce"><EmployeePortal defaultTab="punch" /></ModuleGuard>} />
                <Route path="/portal/check-in" element={<ModuleGuard moduleId="attendance_workforce"><EmployeePortal defaultTab="punch" /></ModuleGuard>} />
                <Route path="/portal/leave" element={<ModuleGuard moduleId="attendance_workforce"><EmployeePortal defaultTab="leaves" /></ModuleGuard>} />
                <Route path="/portal/leaves" element={<ModuleGuard moduleId="attendance_workforce"><EmployeePortal defaultTab="leaves" /></ModuleGuard>} />
                <Route path="/portal/regularisations" element={<ModuleGuard moduleId="attendance_workforce"><EmployeePortal defaultTab="regularisations" /></ModuleGuard>} />
                <Route path="/portal/requests" element={<ModuleGuard moduleId="attendance_workforce"><EmployeePortal defaultTab="requests" /></ModuleGuard>} />
                <Route path="/portal/payslips" element={<ModuleGuard moduleId="payroll"><EmployeePortal defaultTab="payslips" /></ModuleGuard>} />
                <Route path="/portal/policies" element={<ModuleGuard moduleId="attendance_workforce"><EmployeePortal defaultTab="policies" /></ModuleGuard>} />

                {/* Module 03 — Minutes of Meeting (MOM) */}
                <Route path="/mom" element={<ModuleGuard moduleId="mom" allowSuperAdminBypass><MomPage /></ModuleGuard>} />

                {/* Module 02 — Task, Project, Objective & Performance Management Routes */}
                <Route path="/tasks" element={<Navigate to="/tasks/overview" replace />} />
                <Route path="/tasks/overview" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><TaskOverviewPage /></ModuleGuard>} />
                <Route path="/tasks/inbox" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><TaskCollectionPage collection="inbox" /></ModuleGuard>} />
                <Route path="/tasks/today" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><TaskCollectionPage collection="today" /></ModuleGuard>} />
                <Route path="/tasks/upcoming" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><TaskCollectionPage collection="upcoming" /></ModuleGuard>} />
                <Route path="/tasks/overdue" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><TaskCollectionPage collection="overdue" /></ModuleGuard>} />
                <Route path="/tasks/my-tasks" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><TaskCollectionPage collection="my_tasks" /></ModuleGuard>} />
                <Route path="/tasks/assigned-to-me" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><TaskCollectionPage collection="assigned_to_me" /></ModuleGuard>} />
                <Route path="/tasks/assigned-by-me" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><TaskCollectionPage collection="assigned_by_me" /></ModuleGuard>} />
                <Route path="/tasks/all" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><TaskCollectionPage collection="all" /></ModuleGuard>} />
                <Route path="/tasks/unassigned" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><TaskCollectionPage collection="unassigned" /></ModuleGuard>} />
                <Route path="/tasks/high-priority" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><TaskCollectionPage collection="high_priority" /></ModuleGuard>} />
                <Route path="/tasks/waiting" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><TaskCollectionPage collection="waiting" /></ModuleGuard>} />
                <Route path="/tasks/blocked" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><TaskCollectionPage collection="blocked" /></ModuleGuard>} />
                <Route path="/tasks/in-review" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><TaskCollectionPage collection="in_review" /></ModuleGuard>} />
                <Route path="/tasks/completed" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><TaskCollectionPage collection="completed" /></ModuleGuard>} />
                <Route path="/tasks/recurring" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><RecurringTodosPage /></ModuleGuard>} />
                <Route path="/tasks/archived" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><TaskCollectionPage collection="archived" /></ModuleGuard>} />
                <Route path="/tasks/projects" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><ProjectsDirectoryPage /></ModuleGuard>} />
                <Route path="/tasks/projects/:projectId" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><ProjectsDirectoryPage /></ModuleGuard>} />
                <Route path="/tasks/objectives" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><ObjectivesKpisPage initialTab="objectives" /></ModuleGuard>} />
                <Route path="/tasks/kpis" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><ObjectivesKpisPage initialTab="kpis" /></ModuleGuard>} />
                <Route path="/tasks/approvals" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><ApprovalsEscalationsPage initialTab="approvals" /></ModuleGuard>} />
                <Route path="/tasks/escalations" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><ApprovalsEscalationsPage initialTab="escalations" /></ModuleGuard>} />
                <Route path="/tasks/workload" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><PerformanceWorkloadPage initialTab="workload" /></ModuleGuard>} />
                <Route path="/tasks/performance" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><PerformanceWorkloadPage initialTab="performance" /></ModuleGuard>} />
                <Route path="/tasks/reports" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><PerformanceWorkloadPage initialTab="reports" /></ModuleGuard>} />
                <Route path="/tasks/activity" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><PerformanceWorkloadPage initialTab="activity" /></ModuleGuard>} />
                <Route path="/tasks/filters" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><FiltersLabelsTemplatesPage initialTab="filters" /></ModuleGuard>} />
                <Route path="/tasks/labels" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><FiltersLabelsTemplatesPage initialTab="labels" /></ModuleGuard>} />
                <Route path="/tasks/templates" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><FiltersLabelsTemplatesPage initialTab="templates" /></ModuleGuard>} />
                <Route path="/tasks/import" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><FiltersLabelsTemplatesPage initialTab="import" /></ModuleGuard>} />
                <Route path="/tasks/settings" element={<ModuleGuard moduleId="task_management" allowSuperAdminBypass><TaskSettingsPage /></ModuleGuard>} />
              </Route>

              {/* Fallback */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
                </Suspense>
              </ErrorBoundary>
            </TaskDataProvider>
          </ModuleProvider>
        </WorkspaceProvider>
      </AuthProvider>
    </BrowserRouter>
  );
};

export default App;
