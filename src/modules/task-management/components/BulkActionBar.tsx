import React, { useState } from 'react';
import {
  CheckSquare,
  X,
  Archive,
  Download,
  Flag,
  Calendar,
  ArrowRightLeft,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useTaskData } from '../context/TaskDataContext';
import { taskService } from '../services';
import { TaskPriority, TaskStatusKey } from '../types';
import { downloadCsvFile } from '../utils/sanitize';

export const BulkActionBar: React.FC = () => {
  const { currentUser } = useAuth();
  const { tasks, selectedTaskIds, clearSelection, refreshAll, employees } = useTaskData();
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  if (selectedTaskIds.length === 0) return null;

  const selectedTasks = tasks.filter(t => selectedTaskIds.includes(t.id));
  const distinctCompanies = Array.from(new Set(selectedTasks.map(t => t.clientName || t.clientId)));
  const isCrossCompany = distinctCompanies.length > 1;
  const callerScope = currentUser
    ? { role: currentUser.role, clientId: currentUser.clientId || null, employeeId: currentUser.employeeId || null }
    : undefined;

  const runBulk = async (label: string, patch: any) => {
    setIsProcessing(true);
    setStatusMessage(null);
    const res = await taskService.bulkUpdateTasks(selectedTaskIds, patch, callerScope);
    setIsProcessing(false);
    if (res.success && res.data) {
      const { succeeded, failed } = res.data;
      if (failed.length > 0) {
        setStatusMessage(
          `${label}: ${succeeded.length} updated, ${failed.length} failed (${failed[0].reason}).`
        );
      } else {
        setStatusMessage(`${label}: ${succeeded.length} tasks updated.`);
        clearSelection();
      }
      await refreshAll();
    }
  };

  const handleBulkExport = () => {
    downloadCsvFile(
      `avencis_tasks_export_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Ref', 'Title', 'Company', 'Project', 'Status', 'Priority', 'Assignee', 'Scheduled', 'Deadline'],
      selectedTasks.map(t => [
        t.taskRef,
        t.title,
        t.clientName || t.clientId,
        t.projectName || '',
        t.statusKey,
        t.priority.toUpperCase(),
        t.primaryAssigneeName || 'Unassigned',
        t.scheduledDate || '',
        t.hardDeadline || '',
      ])
    );
  };

  return (
    <div className="sticky bottom-3 z-30 bg-primary text-white rounded-xl px-4 py-2.5 shadow-elevated border border-white/15 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-accent text-white text-xs font-bold">
          <CheckSquare className="w-3.5 h-3.5" />
          <span>{selectedTaskIds.length} Selected</span>
        </span>
        {isCrossCompany && (
          <span className="inline-flex items-center gap-1 text-[11px] text-accent-light font-semibold">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Cross-company ({distinctCompanies.length} orgs) — tenant ownership preserved</span>
          </span>
        )}
        {statusMessage && <span className="text-[11px] text-white/90 font-medium">{statusMessage}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          disabled={isProcessing}
          defaultValue=""
          onChange={e => {
            if (e.target.value) runBulk('Priority update', { priority: e.target.value as TaskPriority });
            e.target.value = '';
          }}
          className="px-2 py-1 rounded bg-white/10 text-white text-xs font-semibold border border-white/20"
        >
          <option value="" className="text-on-surface">Set Priority...</option>
          <option value="p1" className="text-on-surface">P1 — Urgent</option>
          <option value="p2" className="text-on-surface">P2 — High</option>
          <option value="p3" className="text-on-surface">P3 — Medium</option>
          <option value="p4" className="text-on-surface">P4 — Normal</option>
        </select>

        <select
          disabled={isProcessing}
          defaultValue=""
          onChange={e => {
            if (e.target.value) runBulk('Status update', { statusKey: e.target.value as TaskStatusKey });
            e.target.value = '';
          }}
          className="px-2 py-1 rounded bg-white/10 text-white text-xs font-semibold border border-white/20"
        >
          <option value="" className="text-on-surface">Set Status...</option>
          <option value="todo" className="text-on-surface">To Do</option>
          <option value="in_progress" className="text-on-surface">In Progress</option>
          <option value="waiting" className="text-on-surface">Waiting</option>
          <option value="blocked" className="text-on-surface">Blocked</option>
          <option value="completed" className="text-on-surface">Completed</option>
        </select>

        {!isCrossCompany && employees.length > 0 && (
          <select
            disabled={isProcessing}
            defaultValue=""
            onChange={e => {
              if (e.target.value) runBulk('Reassign', { primaryAssigneeId: e.target.value });
              e.target.value = '';
            }}
            className="px-2 py-1 rounded bg-white/10 text-white text-xs font-semibold border border-white/20 max-w-[160px]"
          >
            <option value="" className="text-on-surface">Assign to...</option>
            {employees
              .filter(emp => !selectedTasks[0] || emp.client_id === selectedTasks[0].clientId)
              .map(emp => (
                <option key={emp.id} value={emp.id} className="text-on-surface">
                  {emp.first_name} {emp.last_name}
                </option>
              ))}
          </select>
        )}

        <button
          type="button"
          disabled={isProcessing}
          onClick={() => runBulk('Schedule today', { scheduledDate: new Date().toISOString().slice(0, 10) })}
          className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1"
        >
          <Calendar className="w-3.5 h-3.5" />
          <span>Today</span>
        </button>

        <button
          type="button"
          disabled={isProcessing}
          onClick={() => runBulk('Archive', { isArchived: true })}
          className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1"
        >
          <Archive className="w-3.5 h-3.5" />
          <span>Archive</span>
        </button>

        <button
          type="button"
          onClick={handleBulkExport}
          className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1"
        >
          <Download className="w-3.5 h-3.5" />
          <span>CSV</span>
        </button>

        <button
          type="button"
          onClick={clearSelection}
          className="p-1 rounded hover:bg-white/15 text-white/80 hover:text-white"
          title="Clear Selection"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
