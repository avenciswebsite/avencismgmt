import React, { useState, useMemo } from 'react';
import {
  ArrowUpDown,
  Download,
  SlidersHorizontal,
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useTaskData } from '../context/TaskDataContext';
import { TaskPriority, TaskRecord, TaskStatusKey } from '../types';
import { canUserEditTask } from '../permissions/taskPermissions';
import { downloadCsvFile } from '../utils/sanitize';
import { taskFilterLabelService } from '../services';

interface ColumnDef {
  id: string;
  label: string;
  defaultWidth: number;
}

const ALL_COLUMNS: ColumnDef[] = [
  { id: 'taskRef', label: 'Ref', defaultWidth: 100 },
  { id: 'title', label: 'Title', defaultWidth: 260 },
  { id: 'clientName', label: 'Company', defaultWidth: 150 },
  { id: 'departmentName', label: 'Department', defaultWidth: 140 },
  { id: 'projectName', label: 'Project', defaultWidth: 150 },
  { id: 'primaryAssigneeName', label: 'Assignee', defaultWidth: 150 },
  { id: 'creatorName', label: 'Creator', defaultWidth: 130 },
  { id: 'statusKey', label: 'Status', defaultWidth: 130 },
  { id: 'recurrenceFrequency', label: 'Recurrence', defaultWidth: 130 },
  { id: 'occurrenceStatus', label: 'Occurrence Status', defaultWidth: 130 },
  { id: 'scheduleStatus', label: 'Schedule Status', defaultWidth: 130 },
  { id: 'priority', label: 'Priority', defaultWidth: 110 },
  { id: 'scheduledDate', label: 'Scheduled', defaultWidth: 130 },
  { id: 'hardDeadline', label: 'Deadline', defaultWidth: 140 },
  { id: 'completionPercent', label: 'Progress %', defaultWidth: 100 },
  { id: 'estimatedMinutes', label: 'Est. Effort', defaultWidth: 100 },
  { id: 'updatedAt', label: 'Last Updated', defaultWidth: 140 },
];

export const TaskTableLayout: React.FC<{ tasks: TaskRecord[] }> = ({ tasks }) => {
  const { currentUser } = useAuth();
  const { userPrefs, selectedTaskIds, toggleTaskSelection, openTaskDetail, updateTask, toggleCompleteTask } = useTaskData();

  const savedCfg = userPrefs?.tableColumnConfigs?.default;
  const [visibleCols, setVisibleCols] = useState<string[]>(
    savedCfg?.visible || ALL_COLUMNS.map(c => c.id)
  );
  const [colOrder, setColOrder] = useState<string[]>(
    savedCfg?.order || ALL_COLUMNS.map(c => c.id)
  );
  const [colWidths, setColWidths] = useState<Record<string, number>>(
    savedCfg?.widths || Object.fromEntries(ALL_COLUMNS.map(c => [c.id, c.defaultWidth]))
  );
  const [showColMenu, setShowColMenu] = useState(false);
  const [sortField, setSortField] = useState<string>('updatedAt');
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const [page, setPage] = useState<number>(1);
  const pageSize = 25;

  const activeOrderedCols = useMemo(
    () =>
      colOrder
        .filter(id => visibleCols.includes(id))
        .map(id => ALL_COLUMNS.find(c => c.id === id)!)
        .filter(Boolean),
    [colOrder, visibleCols]
  );

  const sortedTasks = useMemo(() => {
    const base = tasks.filter(t => !t.isDeleted && !t.isArchived && !t.isProjectedOccurrence);
    return [...base].sort((a: any, b: any) => {
      const va = String(a[sortField] ?? '');
      const vb = String(b[sortField] ?? '');
      return sortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
    });
  }, [tasks, sortField, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(sortedTasks.length / pageSize));
  const pagedTasks = sortedTasks.slice((page - 1) * pageSize, page * pageSize);

  const persistConfig = async (nextVisible: string[], nextOrder: string[], nextWidths: Record<string, number>) => {
    if (!userPrefs) return;
    await taskFilterLabelService.saveUserPreferences({
      ...userPrefs,
      tableColumnConfigs: {
        ...userPrefs.tableColumnConfigs,
        default: { visible: nextVisible, order: nextOrder, widths: nextWidths },
      },
    });
  };

  const moveColumn = (colId: string, dir: -1 | 1) => {
    const idx = colOrder.indexOf(colId);
    const nextIdx = idx + dir;
    if (idx < 0 || nextIdx < 0 || nextIdx >= colOrder.length) return;
    const nextOrder = [...colOrder];
    [nextOrder[idx], nextOrder[nextIdx]] = [nextOrder[nextIdx], nextOrder[idx]];
    setColOrder(nextOrder);
    persistConfig(visibleCols, nextOrder, colWidths);
  };

  const handleExportCsv = () => {
    downloadCsvFile(
      `avencis_tasks_table_${new Date().toISOString().slice(0, 10)}.csv`,
      activeOrderedCols.map(c => c.label),
      sortedTasks.map((t: any) => activeOrderedCols.map(c => t[c.id] ?? ''))
    );
  };

  return (
    <div className="bg-surface-container-lowest rounded-xl border border-surface-container-high shadow-card overflow-hidden">
      {/* Toolbar */}
      <div className="px-4 py-2.5 border-b border-surface-container-high bg-surface-container-low flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-primary">
          Enterprise Task Table ({sortedTasks.length} records)
        </span>
        <div className="flex items-center gap-2 relative">
          <button
            type="button"
            onClick={() => setShowColMenu(v => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-surface-container-high text-xs font-semibold text-primary hover:bg-surface-container"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Columns</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>

          {showColMenu && (
            <div className="absolute right-0 top-full mt-1.5 w-72 bg-white rounded-xl shadow-elevated border border-surface-container-high p-3 z-30 max-h-80 overflow-y-auto space-y-1.5">
              <div className="text-[10px] font-bold uppercase text-on-surface-variant pb-1 border-b border-surface-container-high">
                Visibility, Order & Width
              </div>
              {colOrder.map(id => {
                const def = ALL_COLUMNS.find(c => c.id === id);
                if (!def) return null;
                const checked = visibleCols.includes(id);
                return (
                  <div key={id} className="flex items-center justify-between gap-2 text-xs py-0.5">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = checked
                            ? visibleCols.filter(x => x !== id)
                            : [...visibleCols, id];
                          setVisibleCols(next);
                          persistConfig(next, colOrder, colWidths);
                        }}
                      />
                      <span className="font-medium">{def.label}</span>
                    </label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveColumn(id, -1)}
                        className="p-0.5 rounded hover:bg-surface-container"
                        title="Move left"
                      >
                        <ArrowLeft className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveColumn(id, 1)}
                        className="p-0.5 rounded hover:bg-surface-container"
                        title="Move right"
                      >
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Scrollable Table with Sticky Header */}
      <div className="overflow-x-auto max-h-[64vh]">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-surface-container-low border-b border-surface-container-high">
            <tr>
              <th className="w-10 px-3 py-2.5" />
              {activeOrderedCols.map(col => (
                <th
                  key={col.id}
                  style={{ minWidth: `${colWidths[col.id] || col.defaultWidth}px` }}
                  className="px-3 py-2.5 font-bold text-[10px] uppercase tracking-wider text-on-surface-variant border-r border-surface-container-high select-none"
                >
                  <div className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (sortField === col.id) setSortAsc(a => !a);
                        else {
                          setSortField(col.id);
                          setSortAsc(true);
                        }
                      }}
                      className="inline-flex items-center gap-1 hover:text-primary"
                    >
                      <span>{col.label}</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                    <input
                      type="range"
                      min={80}
                      max={380}
                      value={colWidths[col.id] || col.defaultWidth}
                      onChange={e => {
                        const next = { ...colWidths, [col.id]: Number(e.target.value) };
                        setColWidths(next);
                      }}
                      onMouseUp={() => persistConfig(visibleCols, colOrder, colWidths)}
                      className="w-10 opacity-30 hover:opacity-100 cursor-ew-resize"
                      title={`Resize ${col.label}`}
                    />
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-container-high bg-white">
            {pagedTasks.map(task => {
              const canEdit = canUserEditTask(currentUser, task);
              const selected = selectedTaskIds.includes(task.id);
              return (
                <tr key={task.id} className={`hover:bg-surface-container-low/60 ${selected ? 'bg-accent/5' : ''}`}>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => toggleTaskSelection(task.id)}
                    />
                  </td>
                  {activeOrderedCols.map(col => (
                    <td key={col.id} className="px-3 py-2 border-r border-surface-container-high/50">
                      {col.id === 'taskRef' && (
                        <button
                          type="button"
                          onClick={() => openTaskDetail(task.id)}
                          className="font-mono font-bold text-secondary hover:text-accent"
                        >
                          {task.taskRef}
                        </button>
                      )}
                      {col.id === 'title' && (
                        <button
                          type="button"
                          onClick={() => openTaskDetail(task.id)}
                          className="font-semibold text-primary hover:text-accent text-left"
                        >
                          {task.title}
                        </button>
                      )}
                      {col.id === 'clientName' && <span>{task.clientName || task.clientId}</span>}
                      {col.id === 'departmentName' && <span>{task.departmentName || '—'}</span>}
                      {col.id === 'projectName' && <span>{task.projectName || '—'}</span>}
                      {col.id === 'primaryAssigneeName' && (
                        <span>{task.primaryAssigneeName || task.assignmentScope}</span>
                      )}
                      {col.id === 'creatorName' && <span>{task.creatorName || '—'}</span>}
                      {col.id === 'statusKey' && (
                        <select
                          disabled={!canEdit}
                          value={task.statusKey}
                          onChange={e => {
                            const nextVal = e.target.value as TaskStatusKey;
                            if ((task.recurrenceRuleId || task.occurrenceId) && (nextVal === 'completed' || task.statusKey === 'completed')) {
                              toggleCompleteTask(task);
                            } else {
                              updateTask(task.id, { statusKey: nextVal });
                            }
                          }}
                          className="px-1.5 py-0.5 rounded border border-outline-variant/40 bg-surface-container-low text-[11px] font-semibold"
                        >
                          <option value="inbox">Inbox</option>
                          <option value="todo">To Do</option>
                          <option value="in_progress">In Progress</option>
                          <option value="waiting">Waiting</option>
                          <option value="blocked">Blocked</option>
                          <option value="in_review">In Review</option>
                          <option value="completed">Completed</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                      )}
                      {col.id === 'recurrenceFrequency' && (
                        <span className="text-[11px] capitalize font-semibold text-secondary">
                          {task.recurrenceRule
                            ? `${task.recurrenceRule.frequency.replace('_', ' ')}${task.recurrenceRule.scheduleMode === 'flexible_period' ? ' (Flexible)' : ''}`
                            : 'One-time'}
                        </span>
                      )}
                      {col.id === 'occurrenceStatus' && (
                        <span className="text-[11px] capitalize">
                          {task.occurrence?.status || (task.recurrenceRuleId ? 'pending' : '—')}
                        </span>
                      )}
                      {col.id === 'scheduleStatus' && (
                        <span className="text-[11px] capitalize">
                          {task.recurrenceRule?.scheduleStatus || '—'}
                        </span>
                      )}
                      {col.id === 'priority' && (
                        <select
                          disabled={!canEdit}
                          value={task.priority}
                          onChange={e => updateTask(task.id, { priority: e.target.value as TaskPriority })}
                          className="px-1.5 py-0.5 rounded border border-outline-variant/40 bg-surface-container-low text-[11px] font-bold uppercase"
                        >
                          <option value="p1">P1</option>
                          <option value="p2">P2</option>
                          <option value="p3">P3</option>
                          <option value="p4">P4</option>
                        </select>
                      )}
                      {col.id === 'scheduledDate' && (
                        <input
                          type="date"
                          disabled={!canEdit}
                          value={task.scheduledDate || ''}
                          onChange={e => updateTask(task.id, { scheduledDate: e.target.value || null })}
                          className="px-1.5 py-0.5 rounded border border-transparent hover:border-outline-variant/50 bg-transparent text-[11px]"
                        />
                      )}
                      {col.id === 'hardDeadline' && (
                        <span className="text-[11px]">{task.hardDeadline ? task.hardDeadline.slice(0, 10) : '—'}</span>
                      )}
                      {col.id === 'completionPercent' && <span>{task.completionPercent}%</span>}
                      {col.id === 'estimatedMinutes' && (
                        <span>{task.estimatedMinutes ? `${task.estimatedMinutes}m` : '—'}</span>
                      )}
                      {col.id === 'updatedAt' && (
                        <span className="text-[11px] text-on-surface-variant">
                          {new Date(task.updatedAt).toLocaleDateString()}
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="px-4 py-2.5 border-t border-surface-container-high bg-surface-container-low flex items-center justify-between text-xs">
        <span className="text-on-surface-variant">
          Page {page} of {totalPages}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage(p => Math.max(1, p - 1))}
            className="p-1 rounded bg-white border border-surface-container-high disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage(p => Math.min(totalPages, p + 1))}
            className="p-1 rounded bg-white border border-surface-container-high disabled:opacity-40"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
