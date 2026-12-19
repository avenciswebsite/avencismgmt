import React, { useState, useMemo } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Clock,
  Calendar as CalIcon,
  Repeat,
  AlertCircle,
} from 'lucide-react';
import { useModule } from '../../../context/ModuleContext';
import { useTaskData } from '../context/TaskDataContext';
import { TaskRecord } from '../types';
import { PriorityBadge } from '../components/PriorityBadge';

type CalendarMode = 'month' | 'week' | '3day' | 'day' | 'agenda';
type ColorMode = 'priority' | 'project' | 'company';

function isoFromDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const TaskCalendarLayout: React.FC<{ tasks: TaskRecord[] }> = ({ tasks }) => {
  const { openQuickAdd } = useModule();
  const { projects, updateTask, openTaskDetail } = useTaskData();

  const [calMode, setCalMode] = useState<CalendarMode>('month');
  const [colorMode, setColorMode] = useState<ColorMode>('priority');
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [showUnscheduled, setShowUnscheduled] = useState(true);

  const activeTasks = useMemo(
    () => tasks.filter(t => !t.isDeleted && !t.isArchived),
    [tasks]
  );

  const unscheduledTasks = useMemo(
    () => activeTasks.filter(t => !t.scheduledDate && t.statusKey !== 'completed'),
    [activeTasks]
  );

  const projectColorMap = useMemo(() => new Map(projects.map(p => [p.id, p.color])), [projects]);

  const getChipStyle = (t: TaskRecord): string => {
    if (colorMode === 'priority') {
      if (t.priority === 'p1') return 'bg-red-50 border-red-300 text-red-900';
      if (t.priority === 'p2') return 'bg-amber-50 border-amber-300 text-amber-900';
      if (t.priority === 'p3') return 'bg-sky-50 border-sky-300 text-sky-900';
      return 'bg-surface-container border-outline-variant/50 text-on-surface';
    }
    if (colorMode === 'company') {
      return 'bg-primary/5 border-primary/25 text-primary';
    }
    return 'bg-secondary/10 border-secondary/30 text-primary';
  };

  const handleNavigate = (dir: -1 | 1) => {
    const next = new Date(anchorDate);
    if (calMode === 'month') next.setMonth(next.getMonth() + dir);
    else if (calMode === 'week') next.setDate(next.getDate() + dir * 7);
    else if (calMode === '3day') next.setDate(next.getDate() + dir * 3);
    else next.setDate(next.getDate() + dir);
    setAnchorDate(next);
  };

  // Build visible dates grid
  const visibleDays = useMemo(() => {
    const days: Date[] = [];
    if (calMode === 'month') {
      const first = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
      const startOffset = first.getDay();
      const start = new Date(first);
      start.setDate(start.getDate() - startOffset);
      for (let i = 0; i < 42; i++) {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        days.push(d);
      }
    } else if (calMode === 'week') {
      const start = new Date(anchorDate);
      start.setDate(start.getDate() - start.getDay());
      for (let i = 0; i < 7; i++) {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        days.push(d);
      }
    } else if (calMode === '3day') {
      for (let i = 0; i < 3; i++) {
        const d = new Date(anchorDate);
        d.setDate(anchorDate.getDate() + i);
        days.push(d);
      }
    } else {
      days.push(new Date(anchorDate));
    }
    return days;
  }, [anchorDate, calMode]);

  const handleDropOnDate = async (targetDateIso: string) => {
    if (!dragTaskId) return;
    // IMPORTANT: Rescheduling updates scheduledDate ONLY — hardDeadline remains unchanged!
    await updateTask(dragTaskId, { scheduledDate: targetDateIso }, `Rescheduled to ${targetDateIso}`);
    setDragTaskId(null);
  };

  const todayIso = isoFromDate(new Date());

  return (
    <div className="flex flex-col lg:flex-row gap-4">
      <div className="flex-1 bg-surface-container-lowest rounded-xl border border-surface-container-high shadow-card overflow-hidden">
        {/* Calendar Toolbar */}
        <div className="p-3.5 border-b border-surface-container-high flex flex-wrap items-center justify-between gap-3 bg-surface-container-low">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleNavigate(-1)}
              className="p-1.5 rounded-lg bg-white border border-surface-container-high hover:bg-surface-container"
              aria-label="Previous period"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setAnchorDate(new Date())}
              className="px-2.5 py-1 rounded-lg bg-white border border-surface-container-high text-xs font-bold text-primary"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => handleNavigate(1)}
              className="p-1.5 rounded-lg bg-white border border-surface-container-high hover:bg-surface-container"
              aria-label="Next period"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <span className="font-serif text-base text-primary font-bold ml-2">
              {anchorDate.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={colorMode}
              onChange={e => setColorMode(e.target.value as ColorMode)}
              className="px-2.5 py-1 rounded-lg border border-surface-container-high bg-white text-xs font-semibold"
            >
              <option value="priority">Color: Priority</option>
              <option value="project">Color: Project</option>
              <option value="company">Color: Company</option>
            </select>

            <div className="flex rounded-lg bg-white border border-surface-container-high p-0.5 text-[11px] font-bold">
              {(['month', 'week', '3day', 'day', 'agenda'] as CalendarMode[]).map(m => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setCalMode(m)}
                  className={`px-2 py-1 rounded-md capitalize ${
                    calMode === m ? 'bg-primary text-white' : 'text-on-surface-variant hover:text-primary'
                  }`}
                >
                  {m === '3day' ? '3-Day' : m}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowUnscheduled(v => !v)}
              className="px-2.5 py-1 rounded-lg bg-white border border-surface-container-high text-xs font-semibold text-primary"
            >
              Unscheduled ({unscheduledTasks.length})
            </button>
          </div>
        </div>

        {/* Agenda Mode */}
        {calMode === 'agenda' ? (
          <div className="divide-y divide-surface-container-high max-h-[65vh] overflow-y-auto">
            {activeTasks
              .filter(t => t.scheduledDate || t.hardDeadline)
              .sort((a, b) =>
                (a.scheduledDate || a.hardDeadline || '').localeCompare(b.scheduledDate || b.hardDeadline || '')
              )
              .map(t => (
                <div
                  key={t.id}
                  onClick={() => openTaskDetail(t.id)}
                  className="p-3.5 hover:bg-surface-container-low flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] font-bold text-secondary">{t.taskRef}</span>
                      <span className="text-xs font-bold text-primary truncate">{t.title}</span>
                    </div>
                    <div className="text-[11px] text-on-surface-variant mt-0.5">
                      Scheduled: {t.scheduledDate || 'None'} {t.scheduledTime || ''} •{' '}
                      {t.estimatedMinutes ? `${t.estimatedMinutes}m` : 'No duration'}
                      {t.hardDeadline ? ` • Hard Deadline: ${t.hardDeadline.slice(0, 10)}` : ''}
                    </div>
                  </div>
                  <PriorityBadge priority={t.priority} compact />
                </div>
              ))}
          </div>
        ) : (
          /* Grid Modes (Month / Week / 3-Day / Day) */
          <div
            className={`grid ${
              calMode === 'month' || calMode === 'week'
                ? 'grid-cols-7'
                : calMode === '3day'
                ? 'grid-cols-3'
                : 'grid-cols-1'
            }`}
          >
            {(calMode === 'month' || calMode === 'week') &&
              ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
                <div
                  key={day}
                  className="px-2 py-1.5 text-[10px] font-bold uppercase tracking-wider text-center text-on-surface-variant border-b border-r border-surface-container-high bg-surface-container-low"
                >
                  {day}
                </div>
              ))}

            {visibleDays.map(dayObj => {
              const iso = isoFromDate(dayObj);
              const isToday = iso === todayIso;
              const isCurrentMonth = dayObj.getMonth() === anchorDate.getMonth();
              const dayTasks = activeTasks.filter(
                t => t.scheduledDate === iso && t.recurrenceRule?.scheduleMode !== 'flexible_period'
              );
              const deadlineTasks = activeTasks.filter(
                t => t.hardDeadline && t.hardDeadline.slice(0, 10) === iso && t.scheduledDate !== iso
              );

              return (
                <div
                  key={iso}
                  onDragOver={e => e.preventDefault()}
                  onDrop={() => handleDropOnDate(iso)}
                  className={`min-h-[105px] p-1.5 border-b border-r border-surface-container-high flex flex-col gap-1 ${
                    !isCurrentMonth && calMode === 'month' ? 'bg-surface-container-low/50 opacity-75' : 'bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between px-1">
                    <span
                      className={`text-[11px] font-bold w-6 h-6 flex items-center justify-center rounded-full ${
                        isToday ? 'bg-accent text-white' : 'text-primary'
                      }`}
                    >
                      {dayObj.getDate()}
                    </span>
                    <button
                      type="button"
                      onClick={() => openQuickAdd({ scheduledDate: iso })}
                      className="p-0.5 rounded hover:bg-surface-container text-on-surface-variant hover:text-accent"
                      title={`Add task on ${iso}`}
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>

                  <div className="space-y-1 overflow-y-auto max-h-[110px]">
                    {dayTasks.map(t => (
                      <div
                        key={t.id}
                        draggable={!t.isProjectedOccurrence}
                        onDragStart={() => !t.isProjectedOccurrence && setDragTaskId(t.id)}
                        onClick={() => !t.isProjectedOccurrence && openTaskDetail(t.id)}
                        style={
                          colorMode === 'project' && t.projectId
                            ? { borderLeftWidth: '3px', borderLeftColor: projectColorMap.get(t.projectId) || '#000a3f' }
                            : undefined
                        }
                        className={`px-1.5 py-1 rounded border text-[10px] font-semibold truncate cursor-pointer ${getChipStyle(
                          t
                        )} ${t.isProjectedOccurrence ? 'border-dashed opacity-75' : ''} ${t.statusKey === 'completed' ? 'line-through opacity-60' : ''}`}
                        title={`${t.taskRef}: ${t.title}${t.isProjectedOccurrence ? ' (Projected schedule)' : ''}${t.estimatedMinutes ? ` (${t.estimatedMinutes}m)` : ''}`}
                      >
                        {t.scheduledTime && <span className="mr-1 font-mono">{t.scheduledTime.slice(0, 5)}</span>}
                        {t.recurrenceRuleId && <Repeat className="w-2.5 h-2.5 inline mr-1" />}
                        {t.isProjectedOccurrence ? `[Proj] ${t.title}` : t.title}
                      </div>
                    ))}
                    {deadlineTasks.map(t => (
                      <div
                        key={`dl-${t.id}`}
                        onClick={() => openTaskDetail(t.id)}
                        className="px-1.5 py-0.5 rounded border border-red-300 bg-red-50 text-red-800 text-[9px] font-bold truncate cursor-pointer"
                        title={`Hard Deadline: ${t.title}`}
                      >
                        <AlertCircle className="w-2.5 h-2.5 inline mr-1" />
                        DL: {t.title}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Unscheduled & Flexible Period Panel */}
      {showUnscheduled && (
        <div className="w-full lg:w-64 shrink-0 bg-surface-container-lowest rounded-xl border border-surface-container-high shadow-card flex flex-col max-h-[72vh]">
          <div className="px-3.5 py-2.5 border-b border-surface-container-high bg-surface-container-low text-xs font-bold text-primary">
            Unscheduled &amp; Flexible Period ({unscheduledTasks.length + activeTasks.filter(t => t.recurrenceRule?.scheduleMode === 'flexible_period').length})
          </div>
          <div className="p-2.5 space-y-2 overflow-y-auto flex-1">
            <p className="text-[10px] text-on-surface-variant">
              Flexible weekly/monthly routines &amp; unscheduled tasks. Drag onto a date to plan work.
            </p>
            {activeTasks
              .filter(t => t.recurrenceRule?.scheduleMode === 'flexible_period' && !t.isProjectedOccurrence)
              .map(t => (
                <div
                  key={`flex-${t.id}`}
                  onClick={() => openTaskDetail(t.id)}
                  className="p-2 rounded-lg border border-primary/20 bg-primary/5 text-xs cursor-pointer hover:border-primary"
                >
                  <div className="font-semibold text-primary truncate">{t.title}</div>
                  <div className="text-[10px] text-secondary font-medium">
                    Flexible {t.recurrenceRule?.frequency} • Ends {t.occurrence?.periodEnd || t.scheduledDate}
                  </div>
                </div>
              ))}
            {unscheduledTasks.map(t => (
              <div
                key={t.id}
                draggable
                onDragStart={() => setDragTaskId(t.id)}
                onClick={() => openTaskDetail(t.id)}
                className="p-2.5 rounded-lg bg-surface-container-low border border-surface-container-high hover:border-primary/40 cursor-pointer space-y-1"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] text-secondary font-bold">{t.taskRef}</span>
                  <PriorityBadge priority={t.priority} compact />
                </div>
                <div className="text-xs font-semibold text-primary line-clamp-2">{t.title}</div>
              </div>
            ))}
            {unscheduledTasks.length === 0 && (
              <div className="py-6 text-center text-xs text-on-surface-variant">All tasks scheduled</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
