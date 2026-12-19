import React, { useState, useMemo } from 'react';
import {
  CheckCircle2,
  Circle,
  ChevronRight,
  ChevronDown,
  Calendar,
  Flag,
  Building2,
  Plus,
  Repeat,
  ShieldCheck,
  Clock,
  ArrowUp,
  ArrowDown,
  Edit3,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useModule } from '../../../context/ModuleContext';
import { useTaskData } from '../context/TaskDataContext';
import { TaskPriority, TaskRecord, TaskStatusKey } from '../types';
import { PriorityBadge, StatusBadge } from '../components/PriorityBadge';
import { canUserEditTask, isTaskOverdue } from '../permissions/taskPermissions';

interface TaskListLayoutProps {
  tasks: TaskRecord[];
  groupBy?: 'none' | 'status' | 'priority' | 'project' | 'company' | 'section';
  showCompleted?: boolean;
  onQuickAddInGroup?: (groupKey: string) => void;
}

export const TaskListLayout: React.FC<TaskListLayoutProps> = ({
  tasks,
  groupBy = 'none',
  showCompleted = false,
  onQuickAddInGroup,
}) => {
  const { currentUser } = useAuth();
  const { openQuickAdd } = useModule();
  const {
    labels,
    moduleSettings,
    selectedTaskIds,
    toggleTaskSelection,
    openTaskDetail,
    toggleCompleteTask,
    updateTask,
  } = useTaskData();

  const [expandedParents, setExpandedParents] = useState<Record<string, boolean>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'sortPosition' | 'priority' | 'scheduledDate' | 'hardDeadline'>('sortPosition');

  const labelMap = useMemo(() => new Map(labels.map(l => [l.id, l])), [labels]);

  // Separate top-level tasks vs subtasks
  const visibleTasks = useMemo(() => {
    const filtered = tasks.filter(t => {
      if (t.isDeleted || t.isArchived) return false;
      if (!showCompleted && (t.statusKey === 'completed' || t.statusKey === 'cancelled')) return false;
      return true;
    });

    const priorityRank: Record<TaskPriority, number> = { p1: 1, p2: 2, p3: 3, p4: 4 };
    return [...filtered].sort((a, b) => {
      if (sortBy === 'priority') return priorityRank[a.priority] - priorityRank[b.priority];
      if (sortBy === 'scheduledDate') return (a.scheduledDate || '9999').localeCompare(b.scheduledDate || '9999');
      if (sortBy === 'hardDeadline') return (a.hardDeadline || '9999').localeCompare(b.hardDeadline || '9999');
      return a.sortPosition - b.sortPosition;
    });
  }, [tasks, showCompleted, sortBy]);

  const subtasksByParent = useMemo(() => {
    const map: Record<string, TaskRecord[]> = {};
    for (const t of tasks) {
      if (t.parentTaskId && !t.isDeleted) {
        if (!map[t.parentTaskId]) map[t.parentTaskId] = [];
        map[t.parentTaskId].push(t);
      }
    }
    return map;
  }, [tasks]);

  const topLevel = useMemo(() => {
    const ids = new Set(visibleTasks.map(t => t.id));
    return visibleTasks.filter(t => !t.parentTaskId || !ids.has(t.parentTaskId));
  }, [visibleTasks]);

  const groups = useMemo(() => {
    if (groupBy === 'none') return [{ key: 'all', title: 'Tasks', items: topLevel }];
    const buckets: Record<string, { title: string; items: TaskRecord[] }> = {};
    for (const t of topLevel) {
      let key = 'other';
      let title = 'Other';
      if (groupBy === 'status') {
        key = t.statusKey;
        title = t.statusKey.replace('_', ' ').toUpperCase();
      } else if (groupBy === 'priority') {
        key = t.priority;
        title = t.priority.toUpperCase();
      } else if (groupBy === 'project') {
        key = t.projectId || 'none';
        title = t.projectName || 'Standalone / Inbox';
      } else if (groupBy === 'company') {
        key = t.clientId;
        title = t.clientName || t.clientId;
      } else if (groupBy === 'section') {
        key = t.sectionId || 'none';
        title = t.sectionName || 'General Section';
      }
      if (!buckets[key]) buckets[key] = { title, items: [] };
      buckets[key].items.push(t);
    }
    return Object.entries(buckets).map(([key, val]) => ({ key, ...val }));
  }, [topLevel, groupBy]);

  const handleReorder = async (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    const targetTask = tasks.find(t => t.id === targetId);
    if (!targetTask) return;
    await updateTask(sourceId, { sortPosition: Math.max(1, targetTask.sortPosition - 5) });
  };

  const renderTaskRow = (task: TaskRecord, depth = 0) => {
    const children = subtasksByParent[task.id] || [];
    const isExpanded = Boolean(expandedParents[task.id]);
    const isSelected = selectedTaskIds.includes(task.id);
    const overdue = isTaskOverdue(task);
    const canEdit = canUserEditTask(currentUser, task);

    return (
      <React.Fragment key={task.id}>
        <div
          draggable={canEdit}
          onDragStart={() => setDragTaskId(task.id)}
          onDragOver={e => e.preventDefault()}
          onDrop={() => {
            if (dragTaskId) handleReorder(dragTaskId, task.id);
            setDragTaskId(null);
          }}
          style={{ paddingLeft: `${12 + depth * 22}px` }}
          className={`group flex flex-col sm:flex-row sm:items-center justify-between gap-2 pr-3 py-2.5 border-b border-surface-container-high hover:bg-surface-container-low/70 transition-colors ${
            isSelected ? 'bg-accent/5' : 'bg-white'
          }`}
        >
          <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
            <input
              type="checkbox"
              checked={isSelected}
              onChange={() => toggleTaskSelection(task.id)}
              className="mt-1 sm:mt-0 rounded border-outline-variant cursor-pointer shrink-0"
              aria-label={`Select ${task.title}`}
            />

            {children.length > 0 ? (
              <button
                type="button"
                onClick={() => setExpandedParents(p => ({ ...p, [task.id]: !p[task.id] }))}
                className="p-0.5 rounded hover:bg-surface-container text-on-surface-variant shrink-0"
                title="Expand subtasks"
              >
                {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            ) : (
              <span className="w-4 shrink-0" />
            )}

            <button
              type="button"
              disabled={!canEdit || Boolean(task.isProjectedOccurrence)}
              onClick={() => !task.isProjectedOccurrence && toggleCompleteTask(task)}
              className="mt-0.5 sm:mt-0 text-primary hover:text-accent shrink-0 disabled:opacity-40"
              title={
                task.isProjectedOccurrence
                  ? 'Future projected occurrence'
                  : task.statusKey === 'completed'
                  ? 'Reopen task'
                  : 'Mark complete'
              }
            >
              {task.statusKey === 'completed' ? (
                <CheckCircle2 className="w-4 h-4 text-success" />
              ) : (
                <Circle className="w-4 h-4" />
              )}
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] font-bold text-secondary shrink-0">{task.taskRef}</span>
                {editingId === task.id ? (
                  <input
                    type="text"
                    autoFocus
                    value={editingTitle}
                    onChange={e => setEditingTitle(e.target.value)}
                    onBlur={async () => {
                      if (editingTitle.trim() && editingTitle.trim() !== task.title) {
                        await updateTask(task.id, { title: editingTitle.trim() });
                      }
                      setEditingId(null);
                    }}
                    onKeyDown={async e => {
                      if (e.key === 'Enter') {
                        if (editingTitle.trim() && editingTitle.trim() !== task.title) {
                          await updateTask(task.id, { title: editingTitle.trim() });
                        }
                        setEditingId(null);
                      }
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    className="px-2 py-0.5 rounded border border-primary text-xs font-semibold flex-1"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => !task.isProjectedOccurrence && openTaskDetail(task.id)}
                    className={`text-xs sm:text-sm font-semibold text-left truncate hover:text-accent ${
                      task.statusKey === 'completed' ? 'line-through text-on-surface-variant' : 'text-primary'
                    }`}
                  >
                    {task.title}
                  </button>
                )}

                {canEdit && !task.isProjectedOccurrence && editingId !== task.id && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(task.id);
                      setEditingTitle(task.title);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-0.5 text-on-surface-variant hover:text-primary"
                    title="Inline edit title"
                  >
                    <Edit3 className="w-3 h-3" />
                  </button>
                )}

                {task.recurrenceRuleId && (
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                      task.isProjectedOccurrence
                        ? 'bg-slate-100 text-slate-600 border border-dashed border-slate-300'
                        : 'bg-secondary/10 text-secondary'
                    }`}
                    title={task.recurrenceRule?.ruleSummary || 'Recurring responsibility'}
                  >
                    <Repeat className="w-2.5 h-2.5" />
                    <span className="capitalize">
                      {task.isProjectedOccurrence
                        ? `Projected (${task.recurrenceRule?.frequency?.replace('_', ' ') || 'Recurring'})`
                        : task.recurrenceRule?.scheduleStatus === 'paused'
                        ? 'Paused'
                        : task.recurrenceRule?.frequency?.replace('_', ' ') || 'Recurring'}
                    </span>
                  </span>
                )}
                {task.requiresApproval && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-accent" title="Approval Required">
                    <ShieldCheck className="w-3 h-3" />
                  </span>
                )}
                {children.length > 0 && (
                  <span className="text-[10px] font-semibold text-on-surface-variant">
                    ({children.filter(c => c.statusKey === 'completed').length}/{children.length} subtasks)
                  </span>
                )}
              </div>

              {/* Meta chips */}
              <div className="flex flex-wrap items-center gap-2 mt-1 text-[10px] text-on-surface-variant">
                {task.clientName && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-container font-semibold text-primary">
                    <Building2 className="w-2.5 h-2.5" />
                    {task.clientName}
                  </span>
                )}
                {task.projectName && (
                  <span className="px-1.5 py-0.5 rounded bg-secondary/10 text-secondary font-semibold">
                    #{task.projectName}
                  </span>
                )}
                {task.labelIds.map(lid => {
                  const lbl = labelMap.get(lid);
                  if (!lbl) return null;
                  return (
                    <span
                      key={lid}
                      className="px-1.5 py-0.5 rounded-full border border-outline-variant/40 bg-surface-container-low font-semibold"
                    >
                      @{lbl.name}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Meta Controls */}
          <div className="flex flex-wrap items-center gap-2 pl-8 sm:pl-0 shrink-0">
            <StatusBadge statusKey={task.statusKey} />
            <PriorityBadge priority={task.priority} compact />

            {task.scheduledDate && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold ${
                  overdue ? 'bg-red-50 text-red-700' : 'bg-surface-container-low text-on-surface-variant'
                }`}
                title="Planned work date"
              >
                <Calendar className="w-3 h-3" />
                <span>{task.scheduledDate}</span>
              </span>
            )}

            {task.hardDeadline && (
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 text-[10px] font-bold"
                title={`Hard Deadline: ${new Date(task.hardDeadline).toLocaleString()}`}
              >
                <Clock className="w-3 h-3" />
                <span>DL {task.hardDeadline.slice(0, 10)}</span>
              </span>
            )}

            <span
              className="px-2 py-0.5 rounded-full bg-primary/5 text-primary text-[11px] font-semibold max-w-[120px] truncate"
              title={task.primaryAssigneeName || task.assignmentScope}
            >
              {task.primaryAssigneeName || (task.assignmentScope === 'company' ? 'Company' : task.assignmentScope === 'department' ? 'Dept' : 'Unassigned')}
            </span>

            {canEdit && (
              <div className="hidden lg:flex items-center gap-0.5 opacity-0 group-hover:opacity-100">
                <button
                  type="button"
                  onClick={() => updateTask(task.id, { sortPosition: Math.max(1, task.sortPosition - 15) })}
                  className="p-1 rounded hover:bg-surface-container text-on-surface-variant"
                  title="Move Up"
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => updateTask(task.id, { sortPosition: task.sortPosition + 15 })}
                  className="p-1 rounded hover:bg-surface-container text-on-surface-variant"
                  title="Move Down"
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>
        </div>
        {isExpanded && children.map(child => renderTaskRow(child, depth + 1))}
      </React.Fragment>
    );
  };

  return (
    <div className="space-y-4">
      {/* Sort Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-on-surface-variant">
          Showing {topLevel.length} task(s)
        </span>
        <div className="flex items-center gap-2">
          <span className="text-on-surface-variant font-semibold">Sort:</span>
          <select
            value={sortBy}
            onChange={e => setSortBy(e.target.value as any)}
            className="px-2.5 py-1 rounded-lg border border-surface-container-high bg-white text-xs font-semibold"
          >
            <option value="sortPosition">Manual Order</option>
            <option value="priority">Priority (P1 → P4)</option>
            <option value="scheduledDate">Scheduled Date</option>
            <option value="hardDeadline">Hard Deadline</option>
          </select>
        </div>
      </div>

      {topLevel.length === 0 ? (
        <div className="bg-surface-container-lowest rounded-2xl border border-surface-container-high p-10 text-center space-y-3">
          <p className="text-sm font-serif text-primary">No tasks in this view</p>
          <p className="text-xs text-on-surface-variant">Use Quick Add (Q) to capture operational tasks, recurring work, or project milestones.</p>
          <button
            type="button"
            onClick={() => openQuickAdd()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold"
          >
            <Plus className="w-4 h-4" />
            <span>Create Task</span>
          </button>
        </div>
      ) : (
        groups.map(grp => (
          <div
            key={grp.key}
            className="bg-surface-container-lowest rounded-xl border border-surface-container-high shadow-card overflow-hidden"
          >
            {groupBy !== 'none' && (
              <div className="px-4 py-2 bg-surface-container-low border-b border-surface-container-high flex items-center justify-between">
                <span className="text-xs font-bold text-primary uppercase tracking-wider">
                  {grp.title} ({grp.items.length})
                </span>
                {onQuickAddInGroup && (
                  <button
                    type="button"
                    onClick={() => onQuickAddInGroup(grp.key)}
                    className="text-[11px] font-bold text-accent hover:text-accent-hover inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                )}
              </div>
            )}
            <div>{grp.items.map(item => renderTaskRow(item, 0))}</div>
          </div>
        ))
      )}
    </div>
  );
};
