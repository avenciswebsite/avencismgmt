import React, { useState, useMemo, useEffect } from 'react';
import {
  LayoutList,
  Kanban,
  Calendar,
  Table,
  Plus,
  Search,
  Eye,
  EyeOff,
  RotateCcw,
  Keyboard,
  Filter,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useWorkspace } from '../../../context/WorkspaceContext';
import { useModule } from '../../../context/ModuleContext';
import { useTaskData } from '../context/TaskDataContext';
import { TaskLayout, TaskPriority, TaskStatusKey } from '../types';
import { isTaskOverdue, toLocalIsoDate } from '../permissions/taskPermissions';
import { projectFutureOccurrences } from '../utils/recurrenceEngine';
import { Repeat, X, Check } from 'lucide-react';
import { TaskListLayout } from '../layouts/TaskListLayout';
import { TaskKanbanLayout, KanbanGroupMode } from '../layouts/TaskKanbanLayout';
import { TaskCalendarLayout } from '../layouts/TaskCalendarLayout';
import { TaskTableLayout } from '../layouts/TaskTableLayout';
import { BulkActionBar } from '../components/BulkActionBar';

export type SmartCollectionType =
  | 'inbox'
  | 'today'
  | 'upcoming'
  | 'overdue'
  | 'assigned_to_me'
  | 'assigned_by_me'
  | 'my_tasks'
  | 'all'
  | 'unassigned'
  | 'high_priority'
  | 'waiting'
  | 'blocked'
  | 'in_review'
  | 'completed'
  | 'recurring'
  | 'archived';

const COLLECTION_TITLES: Record<SmartCollectionType, { title: string; subtitle: string }> = {
  inbox: { title: 'My Inbox', subtitle: 'Uncategorized capture and standalone work items' },
  today: { title: 'Today', subtitle: 'Tasks planned for today plus overdue priorities' },
  upcoming: { title: 'Upcoming', subtitle: 'Scheduled commitments over the coming days' },
  overdue: { title: 'Overdue Tasks', subtitle: 'Active tasks past scheduled date or hard deadline' },
  assigned_to_me: { title: 'Assigned to Me', subtitle: 'Work items where you are the primary owner' },
  assigned_by_me: { title: 'Assigned by Me', subtitle: 'Tasks you created or delegated across your authorized scope' },
  my_tasks: { title: 'My Tasks', subtitle: 'Your assigned, personal, and collaborated tasks' },
  all: { title: 'All Tasks', subtitle: 'Complete task registry across authorized scope' },
  unassigned: { title: 'Unassigned Tasks', subtitle: 'Company-level and departmental work awaiting an owner' },
  high_priority: { title: 'High Priority (P1 & P2)', subtitle: 'Urgent and high-priority operational deliverables' },
  waiting: { title: 'Waiting', subtitle: 'Tasks awaiting external or client response' },
  blocked: { title: 'Blocked', subtitle: 'Tasks halted by unresolved dependencies or blockers' },
  in_review: { title: 'In Review', subtitle: 'Tasks submitted for managerial verification' },
  completed: { title: 'Completed Tasks', subtitle: 'Completed task history and audit trail' },
  recurring: { title: 'Recurring Tasks', subtitle: 'Scheduled operational routines and series' },
  archived: { title: 'Archived Tasks', subtitle: 'Archived tasks retained for historical reference' },
};

export const TaskCollectionPage: React.FC<{ collection: SmartCollectionType }> = ({ collection }) => {
  const { currentUser } = useAuth();
  const { availableClients } = useWorkspace();
  const { openQuickAdd, setCommandPaletteOpen, setShortcutsModalOpen, resolvedCompanyName } = useModule();
  const {
    tasks,
    recurringSchedules,
    occurrences,
    labels,
    departments,
    activeLayout,
    setActiveLayout,
    lastUndo,
    executeUndo,
    actionFeedback,
    dismissActionFeedback,
    openTaskDetail,
    toggleCompleteTask,
    updateTask,
    userPrefs,
  } = useTaskData();

  const [searchTerm, setSearchTerm] = useState('');
  const [contextFilter, setContextFilter] = useState<string>('ALL');
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | TaskPriority>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | TaskStatusKey>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [labelFilter, setLabelFilter] = useState<string>('ALL');
  const [recurrenceFilter, setRecurrenceFilter] = useState<'ALL' | 'one_time' | 'recurring' | 'daily' | 'weekly' | 'monthly'>('ALL');
  const [scheduleStatusFilter, setScheduleStatusFilter] = useState<'ALL' | 'active' | 'paused'>('ALL');
  const [occurrenceStatusFilter, setOccurrenceStatusFilter] = useState<'ALL' | 'pending' | 'completed' | 'missed' | 'overdue'>('ALL');
  const [groupBy, setGroupBy] = useState<KanbanGroupMode>('status');
  const [showCompleted, setShowCompleted] = useState(collection === 'completed');
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);

  useEffect(() => {
    setShowCompleted(collection === 'completed');
  }, [collection]);

  const todayIso = toLocalIsoDate();

  const collectionTasks = useMemo(() => {
    const base = tasks.filter(t => {
      if (t.isDeleted) return false;
      if (collection === 'archived') return t.isArchived;
      if (t.isArchived) return false;

      switch (collection) {
        case 'inbox':
          return t.statusKey === 'inbox' || (!t.projectId && t.statusKey !== 'completed' && t.statusKey !== 'cancelled');
        case 'today': {
          const isFlexiblePeriod =
            t.recurrenceRule?.scheduleMode === 'flexible_period' &&
            t.occurrence?.periodStart &&
            t.occurrence?.periodEnd &&
            todayIso >= t.occurrence.periodStart &&
            todayIso <= t.occurrence.periodEnd;
          if (isFlexiblePeriod) return false;
          return (t.scheduledDate === todayIso || isTaskOverdue(t)) && t.statusKey !== 'completed' && t.statusKey !== 'cancelled';
        }
        case 'upcoming':
          return Boolean(t.scheduledDate && t.scheduledDate >= todayIso) && t.statusKey !== 'completed' && t.statusKey !== 'cancelled';
        case 'overdue':
          return isTaskOverdue(t);
        case 'assigned_to_me':
          return (
            t.assigneeUserId === currentUser?.id ||
            Boolean(currentUser?.employeeId && t.primaryAssigneeId === currentUser.employeeId)
          );
        case 'assigned_by_me':
          return t.creatorUserId === currentUser?.id;
        case 'my_tasks':
          return (
            t.assigneeUserId === currentUser?.id ||
            t.creatorUserId === currentUser?.id ||
            (Boolean(currentUser?.employeeId) && t.primaryAssigneeId === currentUser?.employeeId) ||
            Boolean(t.collaborators?.some(c => c.userId === currentUser?.id))
          );
        case 'unassigned':
          return !t.primaryAssigneeId && t.statusKey !== 'completed' && t.statusKey !== 'cancelled';
        case 'high_priority':
          return (t.priority === 'p1' || t.priority === 'p2') && t.statusKey !== 'completed';
        case 'waiting':
          return t.statusKey === 'waiting';
        case 'blocked':
          return t.statusKey === 'blocked';
        case 'in_review':
          return t.statusKey === 'in_review' || t.approvalStatus === 'pending';
        case 'completed':
          return t.statusKey === 'completed';
        case 'recurring':
          return Boolean(t.recurrenceRuleId);
        case 'all':
        default:
          return true;
      }
    });

    if (collection === 'upcoming' || activeLayout === 'calendar') {
      const existingKeys = new Set(occurrences.map(o => `${o.recurrenceRuleId}|${o.occurrenceKey}`));
      const projected = projectFutureOccurrences(recurringSchedules, existingKeys, todayIso, 35);
      return [...base, ...projected];
    }
    return base;
  }, [tasks, collection, todayIso, currentUser, activeLayout, occurrences, recurringSchedules]);

  const flexiblePeriodTodayTasks = useMemo(() => {
    if (collection !== 'today') return [];
    return tasks.filter(
      t =>
        !t.isDeleted &&
        !t.isArchived &&
        t.statusKey !== 'completed' &&
        t.statusKey !== 'cancelled' &&
        t.recurrenceRule?.scheduleMode === 'flexible_period' &&
        t.occurrence?.periodStart &&
        t.occurrence?.periodEnd &&
        todayIso >= t.occurrence.periodStart &&
        todayIso <= t.occurrence.periodEnd
    );
  }, [collection, tasks, todayIso]);

  const filteredTasks = useMemo(() => {
    return collectionTasks.filter(t => {
      if (contextFilter === 'PERSONAL' && t.contextType !== 'personal') return false;
      if (contextFilter !== 'ALL' && contextFilter !== 'PERSONAL' && (t.contextType === 'personal' || t.clientId !== contextFilter)) {
        return false;
      }
      if (priorityFilter !== 'ALL' && t.priority !== priorityFilter) return false;
      if (statusFilter !== 'ALL' && t.statusKey !== statusFilter) return false;
      if (deptFilter !== 'ALL' && t.departmentId !== deptFilter) return false;
      if (labelFilter !== 'ALL' && !t.labelIds.includes(labelFilter)) return false;

      if (recurrenceFilter === 'one_time' && t.recurrenceRuleId) return false;
      if (recurrenceFilter === 'recurring' && !t.recurrenceRuleId) return false;
      if (recurrenceFilter === 'daily' && !['daily', 'working_days', 'every_n_days'].includes(t.recurrenceRule?.frequency || '')) return false;
      if (recurrenceFilter === 'weekly' && !['weekly', 'every_n_weeks'].includes(t.recurrenceRule?.frequency || '')) return false;
      if (recurrenceFilter === 'monthly' && t.recurrenceRule?.frequency !== 'monthly') return false;

      if (scheduleStatusFilter !== 'ALL' && t.recurrenceRule?.scheduleStatus !== scheduleStatusFilter) return false;
      if (occurrenceStatusFilter !== 'ALL') {
        const occSt = t.occurrence?.status;
        if (occurrenceStatusFilter === 'pending' && !['pending', 'scheduled', 'in_progress'].includes(occSt || (t.statusKey !== 'completed' ? 'pending' : ''))) return false;
        if (occurrenceStatusFilter === 'completed' && occSt !== 'completed' && t.statusKey !== 'completed') return false;
        if (occurrenceStatusFilter === 'missed' && occSt !== 'missed') return false;
        if (occurrenceStatusFilter === 'overdue' && occSt !== 'overdue' && !isTaskOverdue(t)) return false;
      }
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        if (
          !t.title.toLowerCase().includes(q) &&
          !t.taskRef.toLowerCase().includes(q) &&
          !(t.description || '').toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [
    collectionTasks,
    contextFilter,
    priorityFilter,
    statusFilter,
    deptFilter,
    labelFilter,
    recurrenceFilter,
    scheduleStatusFilter,
    occurrenceStatusFilter,
    searchTerm,
  ]);

  // Desktop keyboard shortcuts (safely ignoring inputs/textareas/selects)
  useEffect(() => {
    if (userPrefs && !userPrefs.keyboardShortcutsEnabled) return;

    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      const isEditingText = tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target as HTMLElement)?.isContentEditable;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(true);
        return;
      }

      if (isEditingText) return;

      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setShortcutsModalOpen(true);
      } else if (e.key.toLowerCase() === 'q' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        openQuickAdd();
      } else if (e.key === '/') {
        e.preventDefault();
        setCommandPaletteOpen(true);
      } else if (e.key === '1' && !e.shiftKey) setActiveLayout('list');
      else if (e.key === '2' && !e.shiftKey) setActiveLayout('board');
      else if (e.key === '3' && !e.shiftKey) setActiveLayout('calendar');
      else if (e.key === '4' && !e.shiftKey) setActiveLayout('table');
      else if (e.key.toLowerCase() === 'j') {
        setFocusedIndex(i => Math.min(filteredTasks.length - 1, i + 1));
      } else if (e.key.toLowerCase() === 'k') {
        setFocusedIndex(i => Math.max(0, i - 1));
      } else if ((e.key === 'Enter' || e.key.toLowerCase() === 'e') && focusedIndex >= 0 && filteredTasks[focusedIndex]) {
        openTaskDetail(filteredTasks[focusedIndex].id);
      } else if (e.key.toLowerCase() === 'c' && focusedIndex >= 0 && filteredTasks[focusedIndex]) {
        toggleCompleteTask(filteredTasks[focusedIndex]);
      } else if (e.shiftKey && ['!', '@', '#', '$'].includes(e.key) && focusedIndex >= 0 && filteredTasks[focusedIndex]) {
        const prioMap: Record<string, TaskPriority> = { '!': 'p1', '@': 'p2', '#': 'p3', '$': 'p4' };
        updateTask(filteredTasks[focusedIndex].id, { priority: prioMap[e.key] });
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [
    userPrefs,
    filteredTasks,
    focusedIndex,
    openQuickAdd,
    setCommandPaletteOpen,
    setShortcutsModalOpen,
    setActiveLayout,
    openTaskDetail,
    toggleCompleteTask,
    updateTask,
  ]);

  const meta = COLLECTION_TITLES[collection];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-surface-container-high">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-accent">
            {resolvedCompanyName}
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl text-primary font-bold">{meta.title}</h1>
          <p className="text-xs text-on-surface-variant">{meta.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 4-Layout Switcher */}
          <div className="flex rounded-lg bg-surface-container-low border border-surface-container-high p-0.5 text-xs font-bold">
            {(
              [
                { id: 'list', label: 'List', Icon: LayoutList },
                { id: 'board', label: 'Board', Icon: Kanban },
                { id: 'calendar', label: 'Calendar', Icon: Calendar },
                { id: 'table', label: 'Table', Icon: Table },
              ] as { id: TaskLayout; label: string; Icon: any }[]
            ).map(l => (
              <button
                key={l.id}
                type="button"
                onClick={() => setActiveLayout(l.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md transition-colors ${
                  activeLayout === l.id
                    ? 'bg-primary text-white shadow-xs'
                    : 'text-on-surface-variant hover:text-primary'
                }`}
              >
                <l.Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{l.label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShortcutsModalOpen(true)}
            className="p-2 rounded-lg bg-surface-container-low border border-surface-container-high text-on-surface-variant hover:text-primary"
            title="Keyboard Shortcuts (?)"
          >
            <Keyboard className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => openQuickAdd({ scheduledDate: collection === 'today' ? todayIso : undefined })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Add Task</span>
          </button>
        </div>
      </div>

      {/* Progressive Disclosure Filter & Grouping Bar */}
      <div className="bg-surface-container-lowest p-3 rounded-xl border border-surface-container-high space-y-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Search tasks by title or ref..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-surface-container-low border border-transparent focus:border-primary/30 focus:bg-white text-xs focus:outline-none"
            />
          </div>

          <select
            value={contextFilter}
            onChange={e => setContextFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-surface-container-high bg-white text-xs font-semibold text-primary"
          >
            <option value="ALL">All Contexts</option>
            <option value="PERSONAL">Personal</option>
            {availableClients.map(c => (
              <option key={c.id} value={c.id}>
                {c.isInternal || c.code === 'AVENCIS' ? `${c.name} (Internal)` : c.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowMoreFilters(v => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold ${
              showMoreFilters || priorityFilter !== 'ALL' || statusFilter !== 'ALL' || deptFilter !== 'ALL' || recurrenceFilter !== 'ALL'
                ? 'bg-primary/10 text-primary border-primary/30'
                : 'bg-white text-on-surface-variant border-surface-container-high'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>More Filters</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCompleted(v => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold ${
              showCompleted
                ? 'bg-primary text-white border-primary'
                : 'bg-white text-on-surface-variant border-surface-container-high'
            }`}
          >
            {showCompleted ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>Completed</span>
          </button>
        </div>

        {showMoreFilters && (
          <div className="pt-2.5 border-t border-surface-container-high flex flex-wrap items-center gap-2">
            <select
              value={priorityFilter}
              onChange={e => setPriorityFilter(e.target.value as any)}
              className="px-2.5 py-1.5 rounded-lg border border-surface-container-high bg-white text-xs font-semibold"
            >
              <option value="ALL">All Priorities</option>
              <option value="p1">P1 — Urgent</option>
              <option value="p2">P2 — High</option>
              <option value="p3">P3 — Medium</option>
              <option value="p4">P4 — Normal</option>
            </select>

            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as any)}
              className="px-2.5 py-1.5 rounded-lg border border-surface-container-high bg-white text-xs font-semibold"
            >
              <option value="ALL">All Statuses</option>
              <option value="inbox">Inbox</option>
              <option value="todo">To Do</option>
              <option value="in_progress">In Progress</option>
              <option value="waiting">Waiting</option>
              <option value="blocked">Blocked</option>
              <option value="in_review">In Review</option>
              <option value="completed">Completed</option>
            </select>

            {departments.length > 0 && (
              <select
                value={deptFilter}
                onChange={e => setDeptFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-surface-container-high bg-white text-xs font-semibold"
              >
                <option value="ALL">All Departments</option>
                {departments.map(d => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}

            {labels.length > 0 && (
              <select
                value={labelFilter}
                onChange={e => setLabelFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-surface-container-high bg-white text-xs font-semibold"
              >
                <option value="ALL">All Labels</option>
                {labels.map(l => (
                  <option key={l.id} value={l.id}>
                    @{l.name}
                  </option>
                ))}
              </select>
            )}

            {(activeLayout === 'list' || activeLayout === 'board') && (
              <select
                value={groupBy}
                onChange={e => setGroupBy(e.target.value as KanbanGroupMode)}
                className="px-2.5 py-1.5 rounded-lg border border-surface-container-high bg-white text-xs font-semibold"
              >
                <option value="status">Group: Status</option>
                <option value="priority">Group: Priority</option>
                <option value="assignee">Group: Assignee</option>
                <option value="department">Group: Department</option>
                <option value="company">Group: Company</option>
              </select>
            )}

            <select
              value={recurrenceFilter}
              onChange={e => setRecurrenceFilter(e.target.value as any)}
              className="px-2.5 py-1.5 rounded-lg border border-surface-container-high bg-white text-xs font-semibold"
            >
              <option value="ALL">All Frequencies</option>
              <option value="one_time">One-time Tasks</option>
              <option value="recurring">All Recurring</option>
              <option value="daily">Daily Routines</option>
              <option value="weekly">Weekly Routines</option>
              <option value="monthly">Monthly Routines</option>
            </select>

            <select
              value={scheduleStatusFilter}
              onChange={e => setScheduleStatusFilter(e.target.value as any)}
              className="px-2.5 py-1.5 rounded-lg border border-surface-container-high bg-white text-xs font-semibold"
            >
              <option value="ALL">All Schedules</option>
              <option value="active">Active Schedules</option>
              <option value="paused">Paused Schedules</option>
            </select>

            <select
              value={occurrenceStatusFilter}
              onChange={e => setOccurrenceStatusFilter(e.target.value as any)}
              className="px-2.5 py-1.5 rounded-lg border border-surface-container-high bg-white text-xs font-semibold"
            >
              <option value="ALL">All Occurrences</option>
              <option value="pending">Pending Occurrences</option>
              <option value="completed">Completed Occurrences</option>
              <option value="missed">Missed Occurrences</option>
              <option value="overdue">Overdue Occurrences</option>
            </select>
          </div>
        )}
      </div>

      {/* Action Feedback Toast */}
      {actionFeedback && (
        <div className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600" />
            <span>{actionFeedback}</span>
          </div>
          <button type="button" onClick={dismissActionFeedback} className="p-1 rounded hover:bg-emerald-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Flexible Weekly & Monthly Current Period Section (Today View) */}
      {collection === 'today' && flexiblePeriodTodayTasks.length > 0 && (
        <div className="bg-white rounded-xl border border-primary/20 p-3.5 space-y-2 shadow-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-primary">
              <Repeat className="w-3.5 h-3.5 text-accent" />
              <span>Current Period Routines (Flexible Weekly / Monthly — Complete Any Day Before Period End)</span>
            </div>
            <span className="text-[11px] font-semibold text-on-surface-variant">
              {flexiblePeriodTodayTasks.length} pending
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {flexiblePeriodTodayTasks.map(ft => (
              <div
                key={ft.id}
                className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-surface-container-high bg-surface-container-lowest text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => toggleCompleteTask(ft)}
                    className="px-2 py-1 rounded bg-accent/10 text-accent hover:bg-accent hover:text-white font-bold text-[10px] shrink-0 transition-colors"
                  >
                    Mark Done
                  </button>
                  <button
                    type="button"
                    onClick={() => openTaskDetail(ft.id)}
                    className="font-semibold text-primary hover:text-accent truncate text-left"
                  >
                    {ft.title}
                  </button>
                </div>
                <span className="text-[10px] font-semibold text-on-surface-variant shrink-0">
                  Period ends {ft.occurrence?.periodEnd || ft.scheduledDate}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Undo Toast */}
      {lastUndo && (
        <div className="flex items-center justify-between px-4 py-2 rounded-xl bg-primary text-white text-xs">
          <span>{lastUndo.label}</span>
          <button
            type="button"
            onClick={executeUndo}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-accent text-white font-bold"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Undo</span>
          </button>
        </div>
      )}

      {/* Active Layout Rendering the Exact Same Filtered Records */}
      {activeLayout === 'list' && (
        <TaskListLayout
          tasks={filteredTasks}
          groupBy={groupBy === 'assignee' || groupBy === 'department' ? 'none' : (groupBy as any)}
          showCompleted={showCompleted}
        />
      )}
      {activeLayout === 'board' && <TaskKanbanLayout tasks={filteredTasks} groupBy={groupBy} />}
      {activeLayout === 'calendar' && <TaskCalendarLayout tasks={filteredTasks} />}
      {activeLayout === 'table' && <TaskTableLayout tasks={filteredTasks} />}

      <BulkActionBar />
    </div>
  );
};
