import React, { useState, useMemo } from 'react';
import {
  Repeat,
  Plus,
  CheckCircle2,
  Circle,
  PauseCircle,
  PlayCircle,
  StopCircle,
  Archive,
  Trash2,
  Edit3,
  History,
  SkipForward,
  Search,
  RefreshCw,
  Building2,
  Users,
  Calendar,
  AlertTriangle,
  MoreVertical,
  X,
  Clock,
  Check,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useModule } from '../../../context/ModuleContext';
import { useTaskData } from '../context/TaskDataContext';
import { TaskOccurrence, TaskRecurrenceRule, TaskRecord } from '../types';
import { canUserManageRecurringSchedule } from '../permissions/taskPermissions';
import { formatRecurrenceSummary } from '../utils/recurrenceEngine';
import { PriorityBadge } from '../components/PriorityBadge';
import { RecurringScheduleModal } from '../components/RecurringScheduleModal';

type RecurringTab = 'all' | 'daily' | 'weekly' | 'monthly' | 'paused' | 'archived';

const TAB_DEFS: { id: RecurringTab; label: string }[] = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'all', label: 'All Active' },
  { id: 'paused', label: 'Paused' },
  { id: 'archived', label: 'Archived / Stopped' },
];

export const RecurringTodosPage: React.FC = () => {
  const { currentUser } = useAuth();
  const { resolvedCompanyName, isAllCompaniesMode } = useModule();
  const {
    recurringSchedules,
    occurrences,
    tasks,
    employees,
    departments,
    isLoading,
    actionFeedback,
    dismissActionFeedback,
    reconcileRecurringNow,
    toggleCompleteTask,
    skipOccurrence,
    manageScheduleAction,
    openTaskDetail,
  } = useTaskData();

  const [activeTab, setActiveTab] = useState<RecurringTab>('daily');
  const [searchTerm, setSearchTerm] = useState('');
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [assigneeFilter, setAssigneeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'pending' | 'completed' | 'missed'>('ALL');
  const [isSyncing, setIsSyncing] = useState(false);

  // Modal & contextual drawers
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<TaskRecurrenceRule | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [historyRule, setHistoryRule] = useState<TaskRecurrenceRule | null>(null);
  const [pauseRule, setPauseRule] = useState<TaskRecurrenceRule | null>(null);
  const [pauseMode, setPauseMode] = useState<'indefinite' | 'until_date' | 'periods'>('indefinite');
  const [pauseDate, setPauseDate] = useState('');
  const [pausePeriods, setPausePeriods] = useState(1);
  const [skipTarget, setSkipTarget] = useState<{ rule: TaskRecurrenceRule; occ: TaskOccurrence } | null>(null);
  const [skipReason, setSkipReason] = useState('');
  const [confirmStopRule, setConfirmStopRule] = useState<TaskRecurrenceRule | null>(null);

  // Map latest occurrence & current open occurrence for each schedule
  const occurrenceStatsByRule = useMemo(() => {
    const map = new Map<
      string,
      {
        all: TaskOccurrence[];
        currentOpen: TaskOccurrence | null;
        latest: TaskOccurrence | null;
        currentTask: TaskRecord | null;
      }
    >();

    for (const rule of recurringSchedules) {
      const ruleOccs = occurrences
        .filter(o => o.recurrenceRuleId === rule.id)
        .sort((a, b) => b.occurrenceDate.localeCompare(a.occurrenceDate) || b.occurrenceIndex - a.occurrenceIndex);

      const currentOpen =
        ruleOccs.find(o => ['pending', 'scheduled', 'in_progress', 'in_review', 'overdue'].includes(o.status)) || null;
      const latest = ruleOccs[0] || null;
      const targetOcc = currentOpen || latest;
      const currentTask = targetOcc?.taskId ? tasks.find(t => t.id === targetOcc.taskId) || null : null;

      map.set(rule.id, { all: ruleOccs, currentOpen, latest, currentTask });
    }
    return map;
  }, [recurringSchedules, occurrences, tasks]);

  const tabCounts = useMemo(() => {
    const active = recurringSchedules.filter(r => r.scheduleStatus === 'active' && !r.deletedAt);
    return {
      daily: active.filter(r => ['daily', 'working_days', 'every_n_days'].includes(r.frequency)).length,
      weekly: active.filter(r => ['weekly', 'every_n_weeks'].includes(r.frequency)).length,
      monthly: active.filter(r => r.frequency === 'monthly').length,
      all: active.length,
      paused: recurringSchedules.filter(r => r.scheduleStatus === 'paused' && !r.deletedAt).length,
      archived: recurringSchedules.filter(
        r => (r.scheduleStatus === 'archived' || r.scheduleStatus === 'discontinued') && !r.deletedAt
      ).length,
    };
  }, [recurringSchedules]);

  const filteredRules = useMemo(() => {
    return recurringSchedules.filter(r => {
      if (r.deletedAt || r.scheduleStatus === 'deleted') return false;

      if (activeTab === 'daily') {
        if (r.scheduleStatus !== 'active' || !['daily', 'working_days', 'every_n_days'].includes(r.frequency)) return false;
      } else if (activeTab === 'weekly') {
        if (r.scheduleStatus !== 'active' || !['weekly', 'every_n_weeks'].includes(r.frequency)) return false;
      } else if (activeTab === 'monthly') {
        if (r.scheduleStatus !== 'active' || r.frequency !== 'monthly') return false;
      } else if (activeTab === 'all') {
        if (r.scheduleStatus !== 'active') return false;
      } else if (activeTab === 'paused') {
        if (r.scheduleStatus !== 'paused') return false;
      } else if (activeTab === 'archived') {
        if (r.scheduleStatus !== 'archived' && r.scheduleStatus !== 'discontinued') return false;
      }

      if (deptFilter !== 'ALL' && r.departmentId !== deptFilter) return false;
      if (assigneeFilter !== 'ALL' && r.primaryAssigneeId !== assigneeFilter) return false;

      const stats = occurrenceStatsByRule.get(r.id);
      const dispOcc = stats?.currentOpen || stats?.latest;
      if (statusFilter === 'pending') {
        if (!dispOcc || !['pending', 'scheduled', 'in_progress', 'in_review'].includes(dispOcc.status)) return false;
      } else if (statusFilter === 'completed') {
        if (!dispOcc || dispOcc.status !== 'completed') return false;
      } else if (statusFilter === 'missed') {
        if (!dispOcc || !['missed', 'overdue'].includes(dispOcc.status)) return false;
      }

      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        if (
          !r.title.toLowerCase().includes(q) &&
          !(r.description || '').toLowerCase().includes(q) &&
          !(r.primaryAssigneeName || '').toLowerCase().includes(q) &&
          !(r.clientName || '').toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [recurringSchedules, activeTab, deptFilter, assigneeFilter, statusFilter, searchTerm, occurrenceStatsByRule]);

  const handleSync = async () => {
    setIsSyncing(true);
    await reconcileRecurringNow();
    setIsSyncing(false);
  };

  const handleToggleOccurrence = async (rule: TaskRecurrenceRule) => {
    const stats = occurrenceStatsByRule.get(rule.id);
    const targetOcc = stats?.currentOpen || stats?.latest;
    if (!targetOcc) return;
    if (stats?.currentTask) {
      await toggleCompleteTask(stats.currentTask);
    } else if (targetOcc.taskId) {
      await toggleCompleteTask({
        id: targetOcc.taskId,
        clientId: rule.clientId,
        taskRef: 'REC',
        title: rule.title,
        taskType: 'operational',
        assignmentScope: rule.assignmentScope,
        creatorUserId: rule.createdBy || '',
        nestingDepth: 0,
        statusKey: targetOcc.status === 'completed' ? 'completed' : 'todo',
        priority: rule.priority,
        timezone: rule.timezone,
        completionPercent: targetOcc.status === 'completed' ? 100 : 0,
        recurrenceRuleId: rule.id,
        occurrenceId: targetOcc.id,
        requiresApproval: rule.requiresApproval,
        approvalStatus: targetOcc.approvalStatus || 'not_required',
        visibility: rule.visibility,
        sortPosition: 1000,
        isArchived: false,
        isDeleted: false,
        version: 1,
        createdAt: '',
        updatedAt: '',
        labelIds: [],
      });
    }
  };

  const handleConfirmPause = async () => {
    if (!pauseRule) return;
    const payload: Record<string, any> = {};
    if (pauseMode === 'until_date' && pauseDate) payload.paused_until = pauseDate;
    if (pauseMode === 'periods') payload.paused_periods = Math.max(1, pausePeriods);
    await manageScheduleAction(pauseRule.id, 'pause', payload);
    setPauseRule(null);
  };

  const handleConfirmSkip = async () => {
    if (!skipTarget) return;
    await skipOccurrence(skipTarget.occ.taskId || '', skipTarget.occ.id, skipReason);
    setSkipTarget(null);
    setSkipReason('');
  };

  const getStatusChip = (rule: TaskRecurrenceRule, occ: TaskOccurrence | null) => {
    if (rule.scheduleStatus === 'paused') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
          <PauseCircle className="w-3 h-3" />
          {rule.pausedUntil ? `Paused until ${rule.pausedUntil}` : 'Paused'}
        </span>
      );
    }
    if (rule.scheduleStatus === 'discontinued') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
          Stopped
        </span>
      );
    }
    if (rule.scheduleStatus === 'archived') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
          Archived
        </span>
      );
    }
    if (!occ) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-surface-container text-on-surface-variant">
          Scheduled
        </span>
      );
    }
    const map: Record<string, string> = {
      completed: 'bg-emerald-100 text-emerald-800',
      pending: 'bg-sky-100 text-sky-800',
      scheduled: 'bg-sky-100 text-sky-800',
      in_progress: 'bg-indigo-100 text-indigo-800',
      in_review: 'bg-purple-100 text-purple-800',
      missed: 'bg-red-100 text-red-800',
      overdue: 'bg-orange-100 text-orange-800',
      skipped: 'bg-slate-100 text-slate-700',
      cancelled: 'bg-slate-100 text-slate-600',
    };
    const labelMap: Record<string, string> = {
      completed: occ.isLate ? 'Completed (Late)' : 'Completed',
      pending: 'Pending',
      scheduled: 'Scheduled',
      in_progress: 'In Progress',
      in_review: 'In Review',
      missed: 'Missed',
      overdue: 'Overdue',
      skipped: 'Skipped',
      cancelled: 'Stopped',
    };
    return (
      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${map[occ.status] || 'bg-slate-100 text-slate-700'}`}>
        {labelMap[occ.status] || occ.status}
      </span>
    );
  };

  const defaultModalFreq: 'daily' | 'weekly' | 'monthly' =
    activeTab === 'weekly' ? 'weekly' : activeTab === 'monthly' ? 'monthly' : 'daily';

  const historyOccurrences = useMemo(() => {
    if (!historyRule) return [];
    return occurrences
      .filter(o => o.recurrenceRuleId === historyRule.id)
      .sort((a, b) => b.occurrenceDate.localeCompare(a.occurrenceDate) || b.occurrenceIndex - a.occurrenceIndex);
  }, [historyRule, occurrences]);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Repeat className="w-5 h-5 text-accent" />
            <h1 className="text-xl sm:text-2xl font-serif font-bold text-primary">Recurring To-Dos</h1>
          </div>
          <p className="text-xs text-on-surface-variant mt-0.5">
            Permanent Daily, Weekly & Monthly responsibilities in <span className="font-semibold text-primary">{resolvedCompanyName}</span>. Completing an occurrence leaves the schedule active.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSync}
            disabled={isSyncing || isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-outline-variant/60 bg-white text-xs font-semibold text-on-surface hover:bg-surface-container-low disabled:opacity-60"
            title="Reconcile due & missed occurrences"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Reconcile</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingRule(null);
              setIsCreateOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Add Recurring To-Do</span>
          </button>
        </div>
      </div>

      {/* Action Feedback Toast */}
      {actionFeedback && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{actionFeedback}</span>
          </div>
          <button
            type="button"
            onClick={dismissActionFeedback}
            className="p-1 rounded hover:bg-emerald-100 text-emerald-700"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Prominent Daily / Weekly / Monthly Tabs + Filters */}
      <div className="bg-white rounded-xl border border-surface-container-high p-3 space-y-3 shadow-xs">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {TAB_DEFS.map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                activeTab === tab.id
                  ? 'bg-primary text-white shadow-xs'
                  : 'bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low hover:text-primary'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                  activeTab === tab.id ? 'bg-white/20 text-white' : 'bg-surface-container-high text-primary'
                }`}
              >
                {tabCounts[tab.id]}
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Search recurring routines..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-outline-variant/50 text-xs focus:outline-none focus:ring-2 focus:ring-accent/30"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowMoreFilters(prev => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
              showMoreFilters || deptFilter !== 'ALL' || assigneeFilter !== 'ALL' || statusFilter !== 'ALL'
                ? 'border-accent/40 bg-accent/10 text-accent'
                : 'border-outline-variant/50 bg-surface-container-lowest text-on-surface-variant hover:text-primary'
            }`}
          >
            <span>More Filters</span>
          </button>
        </div>

        {showMoreFilters && (
          <div className="pt-2 border-t border-surface-container-high grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select
              value={deptFilter}
              onChange={e => setDeptFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-outline-variant/50 text-xs bg-white"
            >
              <option value="ALL">All Departments</option>
              {departments.map(d => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>

            <select
              value={assigneeFilter}
              onChange={e => setAssigneeFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-outline-variant/50 text-xs bg-white"
            >
              <option value="ALL">All Employees</option>
              {employees
                .filter(e => e.status === 'ACTIVE')
                .map(e => (
                  <option key={e.id} value={e.id}>
                    {e.first_name} {e.last_name}
                  </option>
                ))}
            </select>

            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as any)}
              className="px-2.5 py-1.5 rounded-lg border border-outline-variant/50 text-xs bg-white"
            >
              <option value="ALL">All Period Statuses</option>
              <option value="pending">Pending Current Occurrence</option>
              <option value="completed">Completed Current Period</option>
              <option value="missed">Missed / Overdue</option>
            </select>
          </div>
        )}
      </div>

      {/* Empty State */}
      {filteredRules.length === 0 ? (
        <div className="bg-white rounded-xl border border-surface-container-high p-10 text-center space-y-2">
          <Repeat className="w-8 h-8 text-outline mx-auto" />
          <p className="text-sm font-serif font-bold text-primary">No recurring responsibilities in this tab</p>
          <p className="text-xs text-on-surface-variant max-w-md mx-auto">
            Create permanent daily, weekly, or monthly routines so teams never have to recreate repeating tasks manually.
          </p>
          {(activeTab === 'daily' || activeTab === 'weekly' || activeTab === 'monthly' || activeTab === 'all') && (
            <button
              type="button"
              onClick={() => {
                setEditingRule(null);
                setIsCreateOpen(true);
              }}
              className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add {activeTab === 'all' ? '' : activeTab} Recurring To-Do</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop Structured List/Table */}
          <div className="hidden lg:block bg-white rounded-xl border border-surface-container-high overflow-visible">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-surface-container-high bg-surface-container-lowest text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
                  <th className="py-2.5 px-3 w-12 text-center">Done</th>
                  <th className="py-2.5 px-3">Recurring Responsibility</th>
                  <th className="py-2.5 px-3">Schedule</th>
                  {isAllCompaniesMode && <th className="py-2.5 px-3">Company</th>}
                  <th className="py-2.5 px-3">Assigned To</th>
                  <th className="py-2.5 px-3">Current Status</th>
                  <th className="py-2.5 px-3">Next Occurrence</th>
                  <th className="py-2.5 px-3">Priority</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container-high text-xs">
                {filteredRules.map(rule => {
                  const stats = occurrenceStatsByRule.get(rule.id);
                  const dispOcc = stats?.currentOpen || stats?.latest || null;
                  const isDone = dispOcc?.status === 'completed';
                  const canManage = canUserManageRecurringSchedule(currentUser, rule);

                  return (
                    <tr key={rule.id} className="hover:bg-surface-container-lowest/70 transition-colors">
                      <td className="py-3 px-3 text-center">
                        {rule.scheduleStatus === 'active' && dispOcc ? (
                          <button
                            type="button"
                            onClick={() => handleToggleOccurrence(rule)}
                            title={isDone ? 'Reopen current occurrence' : 'Complete current occurrence only'}
                            className={`p-1 rounded-full transition-colors ${
                              isDone ? 'text-emerald-600 hover:text-emerald-700' : 'text-outline hover:text-accent'
                            }`}
                          >
                            {isDone ? <CheckCircle2 className="w-5 h-5" /> : <Circle className="w-5 h-5" />}
                          </button>
                        ) : (
                          <span className="text-outline-variant">—</span>
                        )}
                      </td>

                      <td className="py-3 px-3">
                        <button
                          type="button"
                          onClick={() => {
                            if (stats?.currentTask) openTaskDetail(stats.currentTask.id);
                            else setHistoryRule(rule);
                          }}
                          className="text-left group"
                        >
                          <div className="font-semibold text-primary group-hover:text-accent transition-colors">
                            {rule.title}
                          </div>
                          {rule.description && (
                            <div className="text-[11px] text-on-surface-variant line-clamp-1">{rule.description}</div>
                          )}
                        </button>
                      </td>

                      <td className="py-3 px-3">
                        <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-secondary/10 text-secondary text-[11px] font-semibold">
                          <Repeat className="w-3 h-3" />
                          <span className="capitalize">{rule.frequency.replace('_', ' ')}</span>
                          {rule.scheduleMode === 'flexible_period' && <span>(Flexible)</span>}
                        </div>
                        <div className="text-[11px] text-on-surface-variant mt-0.5">
                          {rule.ruleSummary || formatRecurrenceSummary(rule)}
                        </div>
                      </td>

                      {isAllCompaniesMode && (
                        <td className="py-3 px-3">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary">
                            <Building2 className="w-3 h-3 text-on-surface-variant" />
                            {rule.clientName || 'Company'}
                          </span>
                        </td>
                      )}

                      <td className="py-3 px-3">
                        {rule.assignmentScope === 'company' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary bg-primary/5 px-2 py-0.5 rounded">
                            <Building2 className="w-3 h-3" /> Company Responsibility
                          </span>
                        ) : rule.assignmentScope === 'department' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-secondary bg-secondary/10 px-2 py-0.5 rounded">
                            <Users className="w-3 h-3" /> {rule.departmentName || 'Department'}
                          </span>
                        ) : (
                          <span className="font-medium text-on-surface">
                            {rule.primaryAssigneeName || (rule.assignmentScope === 'personal' ? 'Personal Routine' : 'Unassigned')}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3">{getStatusChip(rule, dispOcc)}</td>

                      <td className="py-3 px-3 text-[11px] font-mono text-on-surface">
                        {rule.scheduleStatus === 'active'
                          ? rule.nextOccurrenceDate || dispOcc?.occurrenceDate || '—'
                          : 'Suspended'}
                      </td>

                      <td className="py-3 px-3">
                        <PriorityBadge priority={rule.priority} />
                      </td>

                      <td className="py-3 px-3 text-right relative">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setHistoryRule(rule)}
                            className="p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-primary"
                            title="View Occurrence History"
                          >
                            <History className="w-4 h-4" />
                          </button>

                          {rule.scheduleStatus === 'active' && dispOcc && ['pending', 'scheduled', 'overdue'].includes(dispOcc.status) && (
                            <button
                              type="button"
                              onClick={() => setSkipTarget({ rule, occ: dispOcc })}
                              className="p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-amber-700"
                              title="Skip this occurrence"
                            >
                              <SkipForward className="w-4 h-4" />
                            </button>
                          )}

                          {canManage && (
                            <div className="relative">
                              <button
                                type="button"
                                onClick={() => setOpenMenuId(openMenuId === rule.id ? null : rule.id)}
                                className="p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container-high"
                                title="Manage Recurring Schedule"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </button>

                              {openMenuId === rule.id && (
                                <div className="absolute right-0 mt-1 w-52 bg-white rounded-xl shadow-elevated border border-surface-container-high py-1.5 z-40 text-left">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      setEditingRule(rule);
                                      setIsCreateOpen(true);
                                    }}
                                    className="w-full px-3 py-1.5 text-xs hover:bg-surface-container-low flex items-center gap-2 text-on-surface"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" /> Edit Recurring Schedule
                                  </button>

                                  {rule.scheduleStatus === 'active' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        setPauseRule(rule);
                                      }}
                                      className="w-full px-3 py-1.5 text-xs hover:bg-surface-container-low flex items-center gap-2 text-amber-700"
                                    >
                                      <PauseCircle className="w-3.5 h-3.5" /> Pause Schedule...
                                    </button>
                                  )}

                                  {rule.scheduleStatus === 'paused' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        manageScheduleAction(rule.id, 'resume');
                                      }}
                                      className="w-full px-3 py-1.5 text-xs hover:bg-surface-container-low flex items-center gap-2 text-emerald-700"
                                    >
                                      <PlayCircle className="w-3.5 h-3.5" /> Resume Schedule
                                    </button>
                                  )}

                                  {rule.scheduleStatus !== 'discontinued' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        setConfirmStopRule(rule);
                                      }}
                                      className="w-full px-3 py-1.5 text-xs hover:bg-surface-container-low flex items-center gap-2 text-orange-700"
                                    >
                                      <StopCircle className="w-3.5 h-3.5" /> Stop Repeating
                                    </button>
                                  )}

                                  {rule.scheduleStatus !== 'archived' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        manageScheduleAction(rule.id, 'archive');
                                      }}
                                      className="w-full px-3 py-1.5 text-xs hover:bg-surface-container-low flex items-center gap-2 text-on-surface-variant"
                                    >
                                      <Archive className="w-3.5 h-3.5" /> Archive Schedule
                                    </button>
                                  )}

                                  <div className="my-1 border-t border-surface-container-high" />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      manageScheduleAction(rule.id, 'soft_delete');
                                    }}
                                    className="w-full px-3 py-1.5 text-xs hover:bg-red-50 flex items-center gap-2 text-red-700"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" /> Delete Schedule (Preserve History)
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile & Tablet Friendly Cards */}
          <div className="lg:hidden space-y-2.5">
            {filteredRules.map(rule => {
              const stats = occurrenceStatsByRule.get(rule.id);
              const dispOcc = stats?.currentOpen || stats?.latest || null;
              const isDone = dispOcc?.status === 'completed';
              const canManage = canUserManageRecurringSchedule(currentUser, rule);

              return (
                <div
                  key={rule.id}
                  className="bg-white rounded-xl border border-surface-container-high p-3.5 space-y-2.5 shadow-xs"
                >
                  <div className="flex items-start gap-3">
                    {rule.scheduleStatus === 'active' && dispOcc && (
                      <button
                        type="button"
                        onClick={() => handleToggleOccurrence(rule)}
                        className={`mt-0.5 p-1 rounded-full shrink-0 ${
                          isDone ? 'text-emerald-600' : 'text-outline hover:text-accent'
                        }`}
                        aria-label="Complete current occurrence"
                      >
                        {isDone ? <CheckCircle2 className="w-6 h-6" /> : <Circle className="w-6 h-6" />}
                      </button>
                    )}

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (stats?.currentTask) openTaskDetail(stats.currentTask.id);
                            else setHistoryRule(rule);
                          }}
                          className="text-left text-sm font-bold text-primary truncate"
                        >
                          {rule.title}
                        </button>
                        <PriorityBadge priority={rule.priority} />
                      </div>

                      <div className="text-[11px] text-on-surface-variant mt-0.5">
                        {rule.ruleSummary || formatRecurrenceSummary(rule)}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        {getStatusChip(rule, dispOcc)}
                        {isAllCompaniesMode && rule.clientName && (
                          <span className="text-[10px] font-semibold bg-surface-container px-2 py-0.5 rounded text-primary">
                            {rule.clientName}
                          </span>
                        )}
                        <span className="text-[10px] text-on-surface-variant flex items-center gap-1">
                          <Calendar className="w-3 h-3" /> Next: {rule.nextOccurrenceDate || '—'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-surface-container-high text-[11px]">
                    <span className="text-on-surface-variant">
                      {rule.primaryAssigneeName ||
                        (rule.assignmentScope === 'company' ? 'Company Responsibility' : rule.departmentName || 'Personal')}
                    </span>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setHistoryRule(rule)}
                        className="px-2.5 py-1 rounded-lg bg-surface-container-low text-primary font-semibold"
                      >
                        History
                      </button>
                      {rule.scheduleStatus === 'active' && dispOcc && ['pending', 'scheduled', 'overdue'].includes(dispOcc.status) && (
                        <button
                          type="button"
                          onClick={() => setSkipTarget({ rule, occ: dispOcc })}
                          className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 font-semibold"
                        >
                          Skip
                        </button>
                      )}
                      {canManage && rule.scheduleStatus === 'active' && (
                        <button
                          type="button"
                          onClick={() => setPauseRule(rule)}
                          className="px-2.5 py-1 rounded-lg bg-surface-container-low text-on-surface font-semibold"
                        >
                          Pause
                        </button>
                      )}
                      {canManage && rule.scheduleStatus === 'paused' && (
                        <button
                          type="button"
                          onClick={() => manageScheduleAction(rule.id, 'resume')}
                          className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-semibold"
                        >
                          Resume
                        </button>
                      )}
                      {canManage && rule.scheduleStatus !== 'discontinued' && (
                        <button
                          type="button"
                          onClick={() => setConfirmStopRule(rule)}
                          className="px-2.5 py-1 rounded-lg bg-orange-50 text-orange-800 font-semibold"
                        >
                          Stop
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Create / Edit Modal */}
      <RecurringScheduleModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        editingRule={editingRule}
        defaultFrequency={defaultModalFreq}
      />

      {/* Pause Schedule Dialog */}
      {pauseRule && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-elevated p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-serif font-bold text-primary">Pause Recurring Schedule</h3>
              <button type="button" onClick={() => setPauseRule(null)} className="p-1 rounded hover:bg-surface-container-low">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-on-surface-variant">
              Suspends future occurrences for <strong>{pauseRule.title}</strong> without erasing completion history. Resuming does not create a backlog during the pause.
            </p>
            <div className="space-y-2 text-xs">
              <label className="flex items-center gap-2 p-2.5 rounded-lg border border-outline-variant/50 cursor-pointer">
                <input
                  type="radio"
                  checked={pauseMode === 'indefinite'}
                  onChange={() => setPauseMode('indefinite')}
                />
                <span>Pause indefinitely until manually resumed</span>
              </label>
              <label className="flex flex-col gap-2 p-2.5 rounded-lg border border-outline-variant/50 cursor-pointer">
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    checked={pauseMode === 'until_date'}
                    onChange={() => setPauseMode('until_date')}
                  />
                  <span>Pause until specific date</span>
                </div>
                {pauseMode === 'until_date' && (
                  <input
                    type="date"
                    value={pauseDate}
                    onChange={e => setPauseDate(e.target.value)}
                    className="px-2.5 py-1.5 rounded border border-outline-variant/60 text-xs"
                  />
                )}
              </label>
              <label className="flex flex-col gap-2 p-2.5 rounded-lg border border-outline-variant/50 cursor-pointer">
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    checked={pauseMode === 'periods'}
                    onChange={() => setPauseMode('periods')}
                  />
                  <span>Pause for selected number of recurrence periods</span>
                </div>
                {pauseMode === 'periods' && (
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={pausePeriods}
                      onChange={e => setPausePeriods(Math.max(1, Number(e.target.value)))}
                      className="w-20 px-2.5 py-1 rounded border border-outline-variant/60 text-xs"
                    />
                    <span>period(s)</span>
                  </div>
                )}
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPauseRule(null)}
                className="px-3.5 py-1.5 rounded-lg border border-outline-variant/60 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmPause}
                className="px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold"
              >
                Pause Schedule
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Skip Occurrence Dialog */}
      {skipTarget && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-elevated p-5 space-y-3">
            <h3 className="text-sm font-serif font-bold text-primary">Skip This Occurrence</h3>
            <p className="text-xs text-on-surface-variant">
              Only the occurrence for <strong>{skipTarget.occ.occurrenceDate}</strong> will be marked skipped. The permanent recurring schedule for <strong>{skipTarget.rule.title}</strong> continues normally.
            </p>
            <textarea
              rows={2}
              value={skipReason}
              onChange={e => setSkipReason(e.target.value)}
              placeholder="Optional reason for audit history (e.g. client office closed)..."
              className="w-full px-3 py-2 rounded-lg border border-outline-variant/60 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSkipTarget(null)}
                className="px-3.5 py-1.5 rounded-lg border border-outline-variant/60 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmSkip}
                className="px-4 py-1.5 rounded-lg bg-primary text-white text-xs font-bold"
              >
                Skip Occurrence
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Discontinue ("Stop Repeating") Explicit Confirmation */}
      {confirmStopRule && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-elevated p-5 space-y-3">
            <div className="flex items-center gap-2 text-orange-700">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="text-sm font-serif font-bold">End Recurring Task?</h3>
            </div>
            <p className="text-xs text-on-surface-variant">
              Stopping <strong>{confirmStopRule.title}</strong> permanently discontinues future occurrences. Past completed and missed records remain preserved in history.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmStopRule(null)}
                className="px-3.5 py-1.5 rounded-lg border border-outline-variant/60 text-xs font-semibold"
              >
                Keep Active
              </button>
              <button
                type="button"
                onClick={async () => {
                  await manageScheduleAction(confirmStopRule.id, 'discontinue');
                  setConfirmStopRule(null);
                }}
                className="px-4 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold"
              >
                Stop Repeating
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Occurrence Compliance History Drawer/Modal */}
      {historyRule && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl shadow-elevated max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-surface-container-high flex items-center justify-between">
              <div>
                <h3 className="text-sm font-serif font-bold text-primary">{historyRule.title}</h3>
                <p className="text-[11px] text-on-surface-variant">
                  {historyRule.ruleSummary || formatRecurrenceSummary(historyRule)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryRule(null)}
                className="p-1.5 rounded-lg hover:bg-surface-container-low"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2">
              {historyOccurrences.length === 0 ? (
                <p className="text-xs text-on-surface-variant text-center py-6">
                  No occurrences generated yet for this schedule.
                </p>
              ) : (
                historyOccurrences.map(occ => (
                  <div
                    key={occ.id}
                    className="p-3 rounded-xl border border-surface-container-high bg-surface-container-lowest flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-bold text-primary flex items-center gap-2">
                        <span>{occ.occurrenceDate}</span>
                        {occ.periodEnd && occ.periodEnd !== occ.occurrenceDate && (
                          <span className="text-[10px] font-normal text-on-surface-variant">
                            (Period {occ.periodStart} to {occ.periodEnd})
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-on-surface-variant">
                        Owner: {occ.assigneeNameSnapshot || historyRule.primaryAssigneeName || 'Company / Dept'}
                        {occ.completedAt && ` • Completed at ${new Date(occ.completedAt).toLocaleString()}`}
                        {occ.completedByName && ` by ${occ.completedByName}`}
                        {occ.skippedReason && ` • Reason: ${occ.skippedReason}`}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {getStatusChip(historyRule, occ)}
                      {occ.taskId && (
                        <button
                          type="button"
                          onClick={() => {
                            const tid = occ.taskId!;
                            setHistoryRule(null);
                            openTaskDetail(tid);
                          }}
                          className="text-[11px] font-semibold text-accent hover:underline"
                        >
                          Open
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
