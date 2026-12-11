import React, { useState, useEffect, useMemo } from 'react';
import {
  Users,
  Download,
  Printer,
  AlertTriangle,
  Calendar,
  History,
  BarChart3,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useModule } from '../../../context/ModuleContext';
import { useTaskData } from '../context/TaskDataContext';
import {
  EmployeeWorkloadSummary,
  taskCollaborationService,
  taskNotificationAnalyticsService,
} from '../services';
import { TaskActivityLog } from '../types';
import { downloadCsvFile, generateIcsFromTasks } from '../utils/sanitize';

export const PerformanceWorkloadPage: React.FC<{
  initialTab?: 'workload' | 'performance' | 'reports' | 'activity';
}> = ({ initialTab = 'workload' }) => {
  const { currentUser } = useAuth();
  const { taskCompanyScope, resolvedCompanyName } = useModule();
  const { tasks, departments, openTaskDetail } = useTaskData();

  const [tab, setTab] = useState<'workload' | 'performance' | 'reports' | 'activity'>(initialTab);
  const [workload, setWorkload] = useState<EmployeeWorkloadSummary[]>([]);
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [activityLogs, setActivityLogs] = useState<TaskActivityLog[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!currentUser) return;
    const scope = currentUser.role === 'super_admin' ? taskCompanyScope : currentUser.clientId || '';
    const callerScope = {
      role: currentUser.role,
      clientId: currentUser.clientId || null,
      employeeId: currentUser.employeeId || null,
    };

    setIsLoading(true);
    Promise.all([
      taskNotificationAnalyticsService.computeWorkloadWithLeave(tasks, scope, callerScope),
      taskCollaborationService.getActivityLogs({ clientId: scope, limit: 100 }),
    ])
      .then(([wRes, aRes]) => {
        if (wRes.success && wRes.data) setWorkload(wRes.data);
        if (aRes.success && aRes.data) setActivityLogs(aRes.data);
      })
      .finally(() => setIsLoading(false));
  }, [tasks, taskCompanyScope, currentUser]);

  const filteredWorkload = useMemo(
    () => (deptFilter === 'ALL' ? workload : workload.filter(w => w.departmentId === deptFilter)),
    [workload, deptFilter]
  );

  const deptSummary = useMemo(() => {
    return departments.map(d => {
      const members = workload.filter(w => w.departmentId === d.id);
      return {
        id: d.id,
        name: d.name,
        headcount: members.length,
        active: members.reduce((s, m) => s + m.activeCount, 0),
        overdue: members.reduce((s, m) => s + m.overdueCount, 0),
        blocked: members.reduce((s, m) => s + m.blockedCount, 0),
        estHours: Math.round((members.reduce((s, m) => s + m.estimatedMinutes, 0) / 60) * 10) / 10,
      };
    });
  }, [departments, workload]);

  const handleExportReport = () => {
    downloadCsvFile(
      `avencis_workload_performance_${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Employee Code',
        'Name',
        'Designation',
        'Active Tasks',
        'Upcoming',
        'Overdue',
        'Blocked',
        'Urgent P1',
        'Est. Hours',
        'Approved Leave Days (14d)',
        'Completed On-Time',
        'Total Completed',
      ],
      filteredWorkload.map(w => [
        w.employeeCode,
        w.employeeName,
        w.designation,
        w.activeCount,
        w.upcomingCount,
        w.overdueCount,
        w.blockedCount,
        w.urgentP1Count,
        (w.estimatedMinutes / 60).toFixed(1),
        w.approvedLeaveDaysUpcoming,
        w.onTimeCompletedCount,
        w.totalCompletedCount,
      ])
    );
  };

  const handleExportIcs = () => {
    const ics = generateIcsFromTasks(tasks.filter(t => !t.isDeleted && t.statusKey !== 'completed'));
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `avencis_tasks_calendar_${new Date().toISOString().slice(0, 10)}.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-surface-container-high">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-accent">{resolvedCompanyName}</span>
          <h1 className="font-serif text-2xl sm:text-3xl text-primary font-bold">
            Workload, Performance & Operational Reports
          </h1>
          <p className="text-xs text-on-surface-variant">
            Operational capacity integrated with approved leave records. Distinguishes employee delays from blocked external dependencies.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportIcs}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-surface-container-low border border-surface-container-high text-xs font-semibold text-primary"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Export .ICS</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-surface-container-low border border-surface-container-high text-xs font-semibold text-primary"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Report</span>
          </button>
          <button
            type="button"
            onClick={handleExportReport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-white text-xs font-bold"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-surface-container-high pb-2 text-xs font-bold">
        {(
          [
            { id: 'workload', label: 'Employee Workload', Icon: Users },
            { id: 'performance', label: 'Company & Dept Performance', Icon: BarChart3 },
            { id: 'reports', label: 'Reports & Exports', Icon: Download },
            { id: 'activity', label: 'Activity Feed', Icon: History },
          ] as const
        ).map(t => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg ${
              tab === t.id ? 'bg-primary text-white' : 'bg-surface-container-low text-on-surface-variant'
            }`}
          >
            <t.Icon className="w-3.5 h-3.5" />
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {(tab === 'workload' || tab === 'performance') && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <select
              value={deptFilter}
              onChange={e => setDeptFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-surface-container-high bg-white text-xs font-semibold"
            >
              <option value="ALL">All Departments</option>
              {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <span className="text-[11px] text-on-surface-variant">
              Note: Attendance punches do not automatically alter task capacity or payroll.
            </span>
          </div>

          {tab === 'performance' && deptSummary.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {deptSummary.map(ds => (
                <div key={ds.id} className="bg-surface-container-lowest p-4 rounded-xl border border-surface-container-high space-y-1.5 text-xs">
                  <div className="font-serif text-base font-bold text-primary">{ds.name}</div>
                  <div className="flex justify-between text-on-surface-variant">
                    <span>Staff: {ds.headcount}</span>
                    <span>Active: {ds.active}</span>
                    <span className={ds.overdue > 0 ? 'text-error font-bold' : ''}>Overdue: {ds.overdue}</span>
                    <span>Blocked: {ds.blocked}</span>
                  </div>
                  <div className="text-[11px] text-secondary font-semibold">Est. Commitment: {ds.estHours}h</div>
                </div>
              ))}
            </div>
          )}

          <div className="bg-surface-container-lowest rounded-xl border border-surface-container-high overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-surface-container-low border-b border-surface-container-high text-[10px] uppercase font-bold text-on-surface-variant">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-3 py-3">Active</th>
                  <th className="px-3 py-3">Overdue</th>
                  <th className="px-3 py-3">Urgent P1</th>
                  <th className="px-3 py-3">Blocked</th>
                  <th className="px-3 py-3">Est. Hours</th>
                  <th className="px-3 py-3">Approved Leave (14d)</th>
                  <th className="px-3 py-3">On-Time / Completed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container-high">
                {filteredWorkload.map(w => (
                  <tr key={w.employeeId} className="hover:bg-surface-container-low/60">
                    <td className="px-4 py-2.5">
                      <div className="font-bold text-primary">{w.employeeName}</div>
                      <div className="text-[10px] text-on-surface-variant">{w.employeeCode} • {w.designation}</div>
                    </td>
                    <td className="px-3 py-2.5 font-bold">{w.activeCount}</td>
                    <td className={`px-3 py-2.5 font-bold ${w.overdueCount > 0 ? 'text-error' : ''}`}>{w.overdueCount}</td>
                    <td className="px-3 py-2.5 font-bold text-accent">{w.urgentP1Count}</td>
                    <td className="px-3 py-2.5">{w.blockedCount}</td>
                    <td className="px-3 py-2.5">{(w.estimatedMinutes / 60).toFixed(1)}h</td>
                    <td className="px-3 py-2.5">
                      {w.approvedLeaveDaysUpcoming > 0 ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 font-bold text-[10px]">
                          {w.hasLeaveConflict && <AlertTriangle className="w-3 h-3" />}
                          {w.approvedLeaveDaysUpcoming}d leave {w.hasLeaveConflict ? '(Conflict)' : ''}
                        </span>
                      ) : (
                        '0d'
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-success">
                      {w.onTimeCompletedCount} / {w.totalCompletedCount}
                    </td>
                  </tr>
                ))}
                {filteredWorkload.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-on-surface-variant">
                      {isLoading ? 'Loading workload...' : 'No active employees found in selected scope.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'reports' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            { title: 'Company Task Registry Export (.csv)', desc: 'All authorized tasks with status, priority, dates, and assignee.', action: () => downloadCsvFile('company_tasks.csv', ['Ref', 'Title', 'Company', 'Status', 'Priority', 'Scheduled', 'Deadline'], tasks.map(t => [t.taskRef, t.title, t.clientName || t.clientId, t.statusKey, t.priority, t.scheduledDate || '', t.hardDeadline || ''])) },
            { title: 'Overdue & Escalation Report (.csv)', desc: 'Tasks past scheduled work date or hard deadline.', action: () => handleExportReport() },
            { title: 'Calendar Feed Export (.ics)', desc: 'Subscribe or import scheduled tasks into Google/Outlook Calendar.', action: () => handleExportIcs() },
            { title: 'Print Executive Operational Summary', desc: 'Print-friendly layout using browser print engine.', action: () => window.print() },
          ].map(rep => (
            <div key={rep.title} className="bg-surface-container-lowest p-5 rounded-xl border border-surface-container-high flex flex-col justify-between gap-3">
              <div>
                <h3 className="font-serif text-lg text-primary font-bold">{rep.title}</h3>
                <p className="text-xs text-on-surface-variant mt-1">{rep.desc}</p>
              </div>
              <button type="button" onClick={rep.action} className="self-start px-4 py-2 rounded-lg bg-primary text-white text-xs font-bold">
                Generate & Download
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'activity' && (
        <div className="bg-surface-container-lowest rounded-xl border border-surface-container-high divide-y">
          {activityLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-on-surface-variant">No recorded activity events yet.</div>
          ) : (
            activityLogs.map(a => (
              <div key={a.id} className="p-3.5 flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold text-primary">{a.action}</span>
                  <span className="ml-2 text-on-surface-variant">by {a.actorName} ({a.entityType})</span>
                </div>
                <span className="text-[11px] font-mono text-on-surface-variant">{new Date(a.createdAt).toLocaleString()}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
