import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckSquare,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Ban,
  ShieldCheck,
  FolderKanban,
  Target,
  BarChart2,
  Plus,
  RefreshCw,
  WifiOff,
  Flame,
  Database,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useWorkspace } from '../../../context/WorkspaceContext';
import { useModule } from '../../../context/ModuleContext';
import { useTaskData } from '../context/TaskDataContext';
import { taskNotificationAnalyticsService } from '../services';
import { isTaskOverdue, toLocalIsoDate } from '../permissions/taskPermissions';
import { PriorityBadge } from '../components/PriorityBadge';

export const TaskOverviewPage: React.FC = () => {
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const { availableClients } = useWorkspace();
  const { resolvedCompanyName, openQuickAdd, isAllCompaniesMode } = useModule();
  const {
    tasks,
    projects,
    objectives,
    kpis,
    userPrefs,
    isLoading,
    schemaError,
    isOffline,
    outboxCount,
    syncOfflineChanges,
    refreshAll,
    openTaskDetail,
  } = useTaskData();

  const kpisAtRisk = useMemo(
    () => kpis.filter(k => k.status === 'active' && (k.reviewStatus === 'below_target' || k.reviewStatus === 'at_risk')),
    [kpis]
  );

  const metrics = useMemo(
    () =>
      taskNotificationAnalyticsService.computeExecutiveSummary(
        tasks,
        projects.filter(p => !p.isArchived && p.status === 'active').length,
        objectives.filter(o => o.status === 'active' || o.status === 'at_risk').length,
        kpisAtRisk.length
      ),
    [tasks, projects, objectives, kpisAtRisk]
  );

  const statusDistribution = useMemo(() => {
    const active = tasks.filter(t => !t.isDeleted && !t.isArchived);
    const total = Math.max(1, active.length);
    const stages = [
      { key: 'inbox', label: 'Inbox', color: '#757683' },
      { key: 'todo', label: 'To Do', color: '#515c88' },
      { key: 'in_progress', label: 'In Progress', color: '#0284c7' },
      { key: 'waiting', label: 'Waiting', color: '#d97706' },
      { key: 'blocked', label: 'Blocked', color: '#ba1a1a' },
      { key: 'in_review', label: 'In Review', color: '#e4692d' },
      { key: 'completed', label: 'Completed', color: '#1e7e34' },
    ];
    return stages.map(s => {
      const count = active.filter(t => t.statusKey === s.key).length;
      return { ...s, count, pct: Math.round((count / total) * 100) };
    });
  }, [tasks]);

  const companyBreakdown = useMemo(() => {
    if (!isAllCompaniesMode) return [];
    return availableClients.map(c => {
      const cTasks = tasks.filter(t => t.clientId === c.id && !t.isDeleted && !t.isArchived);
      return {
        id: c.id,
        name: c.name,
        code: c.code,
        active: cTasks.filter(t => t.statusKey !== 'completed' && t.statusKey !== 'cancelled').length,
        overdue: cTasks.filter(t => isTaskOverdue(t)).length,
        completed: cTasks.filter(t => t.statusKey === 'completed').length,
      };
    });
  }, [isAllCompaniesMode, availableClients, tasks]);

  const upcomingDeadlines = useMemo(
    () =>
      tasks
        .filter(t => !t.isDeleted && t.statusKey !== 'completed' && t.statusKey !== 'cancelled' && t.hardDeadline)
        .sort((a, b) => (a.hardDeadline || '').localeCompare(b.hardDeadline || ''))
        .slice(0, 6),
    [tasks]
  );

  const todayIso = toLocalIsoDate();
  const completedTodayByMe = useMemo(
    () =>
      tasks.filter(
        t =>
          t.statusKey === 'completed' &&
          t.completedAt &&
          t.completedAt.slice(0, 10) === todayIso &&
          (t.completedByUserId === currentUser?.id || t.primaryAssigneeId === currentUser?.employeeId)
      ).length,
    [tasks, todayIso, currentUser]
  );

  const statCards = [
    { label: 'Active Tasks', value: metrics.totalActive, route: '/tasks/all', icon: CheckSquare, tone: 'text-primary' },
    { label: 'Due Today', value: metrics.dueToday, route: '/tasks/today', icon: Clock, tone: 'text-info' },
    { label: 'Overdue', value: metrics.overdue, route: '/tasks/overdue', icon: AlertTriangle, tone: 'text-error' },
    { label: 'Blocked', value: metrics.blocked, route: '/tasks/blocked', icon: Ban, tone: 'text-error' },
    { label: 'Awaiting Approval', value: metrics.awaitingApproval, route: '/tasks/approvals', icon: ShieldCheck, tone: 'text-accent' },
    { label: 'Unassigned', value: metrics.unassigned, route: '/tasks/unassigned', icon: CheckSquare, tone: 'text-warning' },
    { label: 'Active Projects', value: metrics.activeProjects, route: '/tasks/projects', icon: FolderKanban, tone: 'text-primary' },
    { label: 'KPIs At Risk', value: metrics.kpisAtRisk, route: '/tasks/kpis', icon: BarChart2, tone: 'text-error' },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-surface-container-high">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
            Module 02 • Task, Project, Objective & Performance
          </span>
          <h1 className="font-serif text-2xl sm:text-3xl text-primary font-bold tracking-tight">
            {resolvedCompanyName} — Operations Overview
          </h1>
          <p className="text-xs text-on-surface-variant mt-0.5">
            Unified operational command across tasks, approvals, projects, strategic objectives, and measurable KPIs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => refreshAll()}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-surface-container-low hover:bg-surface-container border border-surface-container-high text-xs font-semibold text-primary"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>
          <button
            type="button"
            onClick={() => openQuickAdd()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Quick Add Task</span>
          </button>
        </div>
      </div>

      {/* Offline / Pending Migrations Banners */}
      {isOffline && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-3 text-xs text-amber-900">
          <div className="flex items-center gap-2 font-semibold">
            <WifiOff className="w-4 h-4 text-amber-700" />
            <span>
              Offline Mode Active — Showing authorized cached tasks. {outboxCount} queued change(s) will sync automatically upon reconnection.
            </span>
          </div>
        </div>
      )}

      {!isOffline && outboxCount > 0 && (
        <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 flex items-center justify-between gap-3 text-xs text-sky-900">
          <span className="font-semibold">{outboxCount} offline mutation(s) waiting to synchronize.</span>
          <button
            type="button"
            onClick={syncOfflineChanges}
            className="px-3 py-1 rounded-lg bg-primary text-white font-bold"
          >
            Sync Now
          </button>
        </div>
      )}

      {schemaError && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 flex items-start gap-3 text-xs text-amber-950">
          <Database className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">Database Migration Pending Execution</div>
            <p className="mt-1">{schemaError}</p>
            <p className="mt-1 text-amber-800">
              See <code>docs/task-management/11_DATABASE_MIGRATION_EXECUTION_GUIDE.md</code> to execute Migrations 26–29 in your target environment.
            </p>
          </div>
        </div>
      )}

      {/* Clickable Operational Metric Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        {statCards.map(card => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => navigate(card.route)}
              className="text-left bg-surface-container-lowest p-4 rounded-xl border border-surface-container-high shadow-card hover:border-primary/40 transition-all group"
            >
              <div className="flex items-center justify-between text-on-surface-variant">
                <span className="text-[11px] font-bold uppercase tracking-wider">{card.label}</span>
                <Icon className={`w-4 h-4 ${card.tone}`} />
              </div>
              <div className="font-serif text-2xl sm:text-3xl font-bold text-primary mt-1.5 group-hover:text-accent transition-colors">
                {card.value}
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Analytics Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Workflow Distribution */}
        <div className="lg:col-span-2 bg-surface-container-lowest p-5 rounded-xl border border-surface-container-high shadow-card space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg text-primary font-bold">Workflow Status Distribution</h2>
            <button
              type="button"
              onClick={() => navigate('/tasks/all')}
              className="text-xs font-bold text-accent hover:text-accent-hover"
            >
              Open All Tasks →
            </button>
          </div>
          <div className="space-y-2.5">
            {statusDistribution.map(st => (
              <div key={st.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-on-surface">{st.label}</span>
                  <span className="font-mono text-on-surface-variant">
                    {st.count} ({st.pct}%)
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-surface-container overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${st.pct}%`, backgroundColor: st.color }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Personal Productivity Goal Card (Clearly Separate from HR Evaluation) */}
        <div className="bg-surface-container-lowest p-5 rounded-xl border border-surface-container-high shadow-card space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg text-primary font-bold">My Daily Focus</h2>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent/10 text-accent text-xs font-bold">
              <Flame className="w-3.5 h-3.5" />
              <span>{userPrefs?.currentStreak || 0}d streak</span>
            </span>
          </div>
          <div className="p-3.5 rounded-xl bg-surface-container-low border border-surface-container-high space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span>Daily Completion Goal</span>
              <span className="font-bold text-primary">
                {completedTodayByMe} / {userPrefs?.dailyGoal || 5}
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-surface-container overflow-hidden">
              <div
                className="h-full bg-success rounded-full transition-all"
                style={{
                  width: `${Math.min(100, Math.round((completedTodayByMe / (userPrefs?.dailyGoal || 5)) * 100))}%`,
                }}
              />
            </div>
            <p className="text-[11px] text-on-surface-variant">
              Personal goals & streaks are strictly for individual planning and are never used for payroll or formal ranking.
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-on-surface-variant">
              Upcoming Hard Deadlines
            </h3>
            {upcomingDeadlines.length === 0 ? (
              <p className="text-xs text-on-surface-variant">No pending hard deadlines.</p>
            ) : (
              upcomingDeadlines.map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => openTaskDetail(t.id)}
                  className="w-full flex items-center justify-between p-2 rounded-lg bg-surface-container-low hover:bg-surface-container text-left text-xs"
                >
                  <span className="truncate font-semibold text-primary pr-2">{t.title}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] font-mono text-on-surface-variant">
                      {t.hardDeadline?.slice(0, 10)}
                    </span>
                    <PriorityBadge priority={t.priority} compact />
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Multi-Company Operational Matrix (All Companies Mode) */}
      {isAllCompaniesMode && companyBreakdown.length > 0 && (
        <div className="bg-surface-container-lowest p-5 rounded-xl border border-surface-container-high shadow-card space-y-3">
          <h2 className="font-serif text-lg text-primary font-bold">Cross-Company Task Distribution</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {companyBreakdown.map(c => (
              <div
                key={c.id}
                className="p-3.5 rounded-xl bg-surface-container-low border border-surface-container-high flex items-center justify-between"
              >
                <div>
                  <div className="text-xs font-bold text-primary">{c.name}</div>
                  <div className="text-[10px] font-mono text-on-surface-variant">{c.code}</div>
                </div>
                <div className="flex items-center gap-3 text-xs font-bold">
                  <span className="text-primary">{c.active} active</span>
                  <span className={c.overdue > 0 ? 'text-error' : 'text-on-surface-variant'}>
                    {c.overdue} overdue
                  </span>
                  <span className="text-success">{c.completed} done</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
