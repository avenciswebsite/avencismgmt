import React, { useState, useMemo } from 'react';
import {
  Plus,
  ChevronRight,
  ChevronLeft,
  Calendar,
  AlertTriangle,
  Building2,
  CheckCircle2,
  MoveRight,
  Repeat,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useWorkspace } from '../../../context/WorkspaceContext';
import { useModule } from '../../../context/ModuleContext';
import { useTaskData } from '../context/TaskDataContext';
import { TaskPriority, TaskRecord, TaskStatusKey } from '../types';
import { PriorityBadge } from '../components/PriorityBadge';
import { canUserEditTask, isTaskOverdue } from '../permissions/taskPermissions';

export type KanbanGroupMode = 'status' | 'priority' | 'assignee' | 'department' | 'company' | 'section';

interface TaskKanbanLayoutProps {
  tasks: TaskRecord[];
  groupBy?: KanbanGroupMode;
  projectId?: string;
}

const DEFAULT_STATUS_COLUMNS: { key: TaskStatusKey; title: string; color: string }[] = [
  { key: 'inbox', title: 'Inbox', color: '#757683' },
  { key: 'todo', title: 'To Do', color: '#515c88' },
  { key: 'in_progress', title: 'In Progress', color: '#0284c7' },
  { key: 'waiting', title: 'Waiting', color: '#d97706' },
  { key: 'blocked', title: 'Blocked', color: '#ba1a1a' },
  { key: 'in_review', title: 'In Review', color: '#e4692d' },
  { key: 'completed', title: 'Completed', color: '#1e7e34' },
];

export const TaskKanbanLayout: React.FC<TaskKanbanLayoutProps> = ({
  tasks,
  groupBy = 'status',
  projectId,
}) => {
  const { currentUser } = useAuth();
  const { availableClients } = useWorkspace();
  const { openQuickAdd } = useModule();
  const { employees, departments, projects, updateTask, toggleCompleteTask, openTaskDetail } = useTaskData();

  const [collapsedCols, setCollapsedCols] = useState<Record<string, boolean>>({});
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [boardNotice, setBoardNotice] = useState<string | null>(null);

  const visibleTasks = useMemo(
    () => tasks.filter(t => !t.isDeleted && !t.isArchived && !t.isProjectedOccurrence),
    [tasks]
  );

  const columns = useMemo(() => {
    if (groupBy === 'status') {
      return DEFAULT_STATUS_COLUMNS.map(col => ({
        key: col.key,
        title: col.title,
        color: col.color,
        wipLimit: null as number | null,
        items: visibleTasks.filter(t => t.statusKey === col.key),
      }));
    }
    if (groupBy === 'priority') {
      const prios: { key: TaskPriority; title: string; color: string }[] = [
        { key: 'p1', title: 'P1 — Urgent', color: '#ba1a1a' },
        { key: 'p2', title: 'P2 — High', color: '#d97706' },
        { key: 'p3', title: 'P3 — Medium', color: '#0284c7' },
        { key: 'p4', title: 'P4 — Normal', color: '#757683' },
      ];
      return prios.map(p => ({
        key: p.key,
        title: p.title,
        color: p.color,
        wipLimit: null,
        items: visibleTasks.filter(t => t.priority === p.key),
      }));
    }
    if (groupBy === 'company') {
      const cols = availableClients.map(c => ({
        key: c.id,
        title: c.name,
        color: '#000a3f',
        wipLimit: null,
        items: visibleTasks.filter(t => t.clientId === c.id),
      }));
      return cols.filter(c => c.items.length > 0 || availableClients.length <= 5);
    }
    if (groupBy === 'department') {
      const cols = [
        { key: 'unassigned', title: 'No Department', color: '#757683', wipLimit: null, items: visibleTasks.filter(t => !t.departmentId) },
        ...departments.map(d => ({
          key: d.id,
          title: d.name,
          color: '#515c88',
          wipLimit: null,
          items: visibleTasks.filter(t => t.departmentId === d.id),
        })),
      ];
      return cols.filter(c => c.items.length > 0 || c.key === 'unassigned');
    }
    if (groupBy === 'section') {
      const proj = projects.find(p => p.id === projectId);
      const secs = proj?.sections || [];
      if (secs.length > 0) {
        return [
          ...secs.map(s => ({
            key: s.id,
            title: s.name,
            color: '#000a3f',
            wipLimit: s.wipLimit || null,
            items: visibleTasks.filter(t => t.sectionId === s.id),
          })),
          {
            key: 'unsectioned',
            title: 'General',
            color: '#757683',
            wipLimit: null,
            items: visibleTasks.filter(t => !t.sectionId),
          },
        ];
      }
    }
    // Assignee grouping
    return [
      {
        key: 'unassigned',
        title: 'Unassigned / Org',
        color: '#757683',
        wipLimit: null,
        items: visibleTasks.filter(t => !t.primaryAssigneeId),
      },
      ...employees
        .map(emp => ({
          key: emp.id,
          title: `${emp.first_name} ${emp.last_name}`,
          color: '#000a3f',
          wipLimit: null,
          items: visibleTasks.filter(t => t.primaryAssigneeId === emp.id),
        }))
        .filter(c => c.items.length > 0),
    ];
  }, [groupBy, visibleTasks, availableClients, departments, employees, projects, projectId]);

  const moveTaskToColumn = async (taskId: string, targetColKey: string) => {
    setBoardNotice(null);
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    if (groupBy === 'company') {
      if (targetColKey !== task.clientId) {
        setBoardNotice(
          'Cross-tenant transfer blocked: dragging a card into another company column cannot silently transfer tenant ownership.'
        );
      }
      return;
    }

    if (groupBy === 'status') {
      if (
        (task.recurrenceRuleId || task.occurrenceId) &&
        (targetColKey === 'completed' || (task.statusKey === 'completed' && targetColKey === 'todo'))
      ) {
        const res = await toggleCompleteTask(task);
        if (!res.success && res.error) setBoardNotice(res.error);
        else if (res.feedbackMessage) setBoardNotice(res.feedbackMessage);
        return;
      }
      const res = await updateTask(taskId, { statusKey: targetColKey as TaskStatusKey }, `Moved to ${targetColKey}`);
      if (!res.success && res.error) setBoardNotice(res.error);
    } else if (groupBy === 'priority') {
      await updateTask(taskId, { priority: targetColKey as TaskPriority });
    } else if (groupBy === 'assignee') {
      const empId = targetColKey === 'unassigned' ? null : targetColKey;
      const emp = empId ? employees.find(e => e.id === empId) : null;
      if (emp && emp.client_id !== task.clientId) {
        setBoardNotice('Cross-tenant assignment blocked: employee belongs to another company.');
        return;
      }
      await updateTask(taskId, { primaryAssigneeId: empId });
    } else if (groupBy === 'department') {
      const deptId = targetColKey === 'unassigned' ? null : targetColKey;
      const dept = deptId ? departments.find(d => d.id === deptId) : null;
      if (dept && dept.client_id !== task.clientId) {
        setBoardNotice('Cross-tenant department link blocked.');
        return;
      }
      await updateTask(taskId, { departmentId: deptId });
    } else if (groupBy === 'section') {
      await updateTask(taskId, { sectionId: targetColKey === 'unsectioned' ? null : targetColKey });
    }
  };

  return (
    <div className="space-y-3">
      {boardNotice && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
          <span>{boardNotice}</span>
        </div>
      )}

      <div className="flex gap-3.5 overflow-x-auto pb-4 items-start">
        {columns.map(col => {
          const isCollapsed = Boolean(collapsedCols[col.key]);
          const wipExceeded = col.wipLimit !== null && col.items.length > col.wipLimit;

          return (
            <div
              key={col.key}
              onDragOver={e => e.preventDefault()}
              onDrop={() => {
                if (dragTaskId) moveTaskToColumn(dragTaskId, col.key);
                setDragTaskId(null);
              }}
              className={`${
                isCollapsed ? 'w-12' : 'w-72 sm:w-80'
              } shrink-0 bg-surface-container-low rounded-xl border border-surface-container-high flex flex-col max-h-[72vh] transition-all`}
            >
              {/* Column Header */}
              <div
                className="px-3 py-2.5 border-b border-surface-container-high flex items-center justify-between gap-2 bg-surface-container-lowest rounded-t-xl"
                style={{ borderTop: `3px solid ${col.color}` }}
              >
                {!isCollapsed && (
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-bold text-primary truncate">{col.title}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                        wipExceeded ? 'bg-red-100 text-red-700' : 'bg-surface-container text-on-surface-variant'
                      }`}
                    >
                      {col.items.length}
                      {col.wipLimit ? `/${col.wipLimit}` : ''}
                    </span>
                  </div>
                )}
                <div className="flex items-center gap-1">
                  {!isCollapsed && groupBy === 'status' && (
                    <button
                      type="button"
                      onClick={() => openQuickAdd({ statusKey: col.key, projectId })}
                      className="p-1 rounded hover:bg-surface-container text-on-surface-variant hover:text-accent"
                      title={`Quick add to ${col.title}`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCollapsedCols(p => ({ ...p, [col.key]: !p[col.key] }))}
                    className="p-1 rounded hover:bg-surface-container text-on-surface-variant"
                    title={isCollapsed ? 'Expand column' : 'Collapse column'}
                  >
                    {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {/* Cards */}
              {!isCollapsed && (
                <div className="p-2.5 space-y-2.5 overflow-y-auto flex-1">
                  {col.items.map(task => {
                    const overdue = isTaskOverdue(task);
                    const canEdit = canUserEditTask(currentUser, task);

                    return (
                      <div
                        key={task.id}
                        draggable={canEdit}
                        onDragStart={() => setDragTaskId(task.id)}
                        className="bg-white rounded-xl p-3 border border-surface-container-high shadow-card hover:border-primary/40 transition-all space-y-2 cursor-pointer"
                        onClick={() => openTaskDetail(task.id)}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[10px] font-bold text-secondary">{task.taskRef}</span>
                            {task.recurrenceRuleId && (
                              <span
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-secondary/10 text-secondary text-[9px] font-bold capitalize"
                                title={task.recurrenceRule?.ruleSummary || 'Recurring occurrence'}
                              >
                                <Repeat className="w-2.5 h-2.5" />
                                {task.recurrenceRule?.frequency?.replace('_', ' ') || 'Recurring'}
                              </span>
                            )}
                          </div>
                          <PriorityBadge priority={task.priority} compact />
                        </div>

                        <div className="text-xs font-semibold text-primary leading-snug">{task.title}</div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-on-surface-variant">
                          {task.clientName && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-container font-semibold text-primary">
                              <Building2 className="w-2.5 h-2.5" />
                              {task.clientName}
                            </span>
                          )}
                          {task.scheduledDate && (
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-semibold ${
                                overdue ? 'bg-red-50 text-red-700' : 'bg-surface-container-low'
                              }`}
                            >
                              <Calendar className="w-2.5 h-2.5" />
                              {task.scheduledDate}
                            </span>
                          )}
                        </div>

                        {/* Accessible & Mobile-Friendly Non-Drag Move Control */}
                        {canEdit && groupBy !== 'company' && (
                          <div
                            className="pt-1.5 border-t border-surface-container-high flex items-center justify-between gap-2"
                            onClick={e => e.stopPropagation()}
                          >
                            <span className="text-[10px] text-on-surface-variant truncate">
                              {task.primaryAssigneeName || task.assignmentScope}
                            </span>
                            <select
                              aria-label={`Move ${task.title}`}
                              value={col.key}
                              onChange={e => moveTaskToColumn(task.id, e.target.value)}
                              className="px-1.5 py-0.5 rounded border border-outline-variant/40 bg-surface-container-low text-[10px] font-semibold"
                            >
                              {columns.map(opt => (
                                <option key={opt.key} value={opt.key}>
                                  → {opt.title}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {col.items.length === 0 && (
                    <div className="py-6 text-center text-[11px] text-on-surface-variant">
                      No tasks
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
