import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X, CheckSquare, FolderKanban, Target, BarChart2, Users, Tag, Plus, LayoutList, Kanban, Calendar, Table } from 'lucide-react';
import { useModule } from '../../../context/ModuleContext';
import { useTaskData } from '../context/TaskDataContext';

export const CommandPaletteModal: React.FC = () => {
  const navigate = useNavigate();
  const { isCommandPaletteOpen, setCommandPaletteOpen, openQuickAdd } = useModule();
  const { tasks, projects, objectives, kpis, employees, labels, userPrefs, openTaskDetail, setActiveLayout, addRecentSearch } =
    useTaskData();

  const [query, setQuery] = useState('');

  const q = query.trim().toLowerCase();

  const results = useMemo(() => {
    if (!q) return { tasks: [], projects: [], objectives: [], kpis: [], employees: [], labels: [] };
    return {
      tasks: tasks.filter(t => !t.isDeleted && (t.title.toLowerCase().includes(q) || t.taskRef.toLowerCase().includes(q))).slice(0, 6),
      projects: projects.filter(p => p.name.toLowerCase().includes(q)).slice(0, 4),
      objectives: objectives.filter(o => o.title.toLowerCase().includes(q)).slice(0, 4),
      kpis: kpis.filter(k => k.name.toLowerCase().includes(q)).slice(0, 4),
      employees: employees.filter(e => `${e.first_name} ${e.last_name}`.toLowerCase().includes(q) || e.employee_code.toLowerCase().includes(q)).slice(0, 4),
      labels: labels.filter(l => l.name.toLowerCase().includes(q)).slice(0, 4),
    };
  }, [q, tasks, projects, objectives, kpis, employees, labels]);

  if (!isCommandPaletteOpen) return null;

  const close = () => {
    setCommandPaletteOpen(false);
    setQuery('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-primary-dark/50 backdrop-blur-xs p-4 pt-16">
      <div className="w-full max-w-2xl bg-surface-container-lowest rounded-2xl border border-surface-container-high shadow-elevated overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-surface-container-high bg-white">
          <Search className="w-4 h-4 text-primary shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape') close();
              if (e.key === 'Enter' && query.trim()) addRecentSearch(query.trim());
            }}
            placeholder="Search tasks, projects, objectives, KPIs, employees, labels or run commands..."
            className="flex-1 text-sm bg-transparent focus:outline-none text-on-surface"
          />
          <button type="button" onClick={close} className="p-1 rounded hover:bg-surface-container">
            <X className="w-4 h-4 text-on-surface-variant" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-3 space-y-4">
          {!q && (
            <>
              <div>
                <div className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
                  Quick Actions
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      openQuickAdd();
                    }}
                    className="flex items-center gap-2 p-2.5 rounded-xl bg-surface-container-low hover:bg-surface-container text-xs font-bold text-primary"
                  >
                    <Plus className="w-4 h-4 text-accent" />
                    <span>New Task (Q)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveLayout('list');
                      navigate('/tasks/all');
                      close();
                    }}
                    className="flex items-center gap-2 p-2.5 rounded-xl bg-surface-container-low hover:bg-surface-container text-xs font-semibold"
                  >
                    <LayoutList className="w-4 h-4 text-secondary" />
                    <span>List View</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveLayout('board');
                      navigate('/tasks/all');
                      close();
                    }}
                    className="flex items-center gap-2 p-2.5 rounded-xl bg-surface-container-low hover:bg-surface-container text-xs font-semibold"
                  >
                    <Kanban className="w-4 h-4 text-secondary" />
                    <span>Kanban Board</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveLayout('calendar');
                      navigate('/tasks/all');
                      close();
                    }}
                    className="flex items-center gap-2 p-2.5 rounded-xl bg-surface-container-low hover:bg-surface-container text-xs font-semibold"
                  >
                    <Calendar className="w-4 h-4 text-secondary" />
                    <span>Calendar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveLayout('table');
                      navigate('/tasks/all');
                      close();
                    }}
                    className="flex items-center gap-2 p-2.5 rounded-xl bg-surface-container-low hover:bg-surface-container text-xs font-semibold"
                  >
                    <Table className="w-4 h-4 text-secondary" />
                    <span>Table View</span>
                  </button>
                </div>
              </div>

              {userPrefs?.recentSearches && userPrefs.recentSearches.length > 0 && (
                <div>
                  <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
                    Recent Searches
                  </div>
                  <div className="flex flex-wrap gap-1.5 px-2">
                    {userPrefs.recentSearches.map(rs => (
                      <button
                        key={rs}
                        type="button"
                        onClick={() => setQuery(rs)}
                        className="px-2.5 py-1 rounded-full bg-surface-container text-xs font-medium hover:bg-surface-container-high"
                      >
                        {rs}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {q && (
            <div className="space-y-3">
              {results.tasks.length > 0 && (
                <div>
                  <div className="px-2 pb-1 text-[10px] font-bold uppercase text-on-surface-variant">Tasks</div>
                  {results.tasks.map(t => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        addRecentSearch(query);
                        close();
                        navigate('/tasks/all');
                        openTaskDetail(t.id);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-surface-container-low text-left"
                    >
                      <span className="flex items-center gap-2 text-xs font-semibold text-primary">
                        <CheckSquare className="w-3.5 h-3.5 text-accent" />
                        <span className="font-mono text-[11px] text-secondary">{t.taskRef}</span>
                        <span>{t.title}</span>
                      </span>
                      <span className="text-[10px] text-on-surface-variant">{t.clientName}</span>
                    </button>
                  ))}
                </div>
              )}

              {results.projects.length > 0 && (
                <div>
                  <div className="px-2 pb-1 text-[10px] font-bold uppercase text-on-surface-variant">Projects</div>
                  {results.projects.map(p => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        close();
                        navigate(`/tasks/projects/${p.id}`);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-surface-container-low text-left text-xs font-semibold"
                    >
                      <span className="flex items-center gap-2">
                        <FolderKanban className="w-3.5 h-3.5 text-primary" />
                        <span>{p.name}</span>
                      </span>
                      <span className="text-[10px] text-on-surface-variant">{p.clientName}</span>
                    </button>
                  ))}
                </div>
              )}

              {results.objectives.length > 0 && (
                <div>
                  <div className="px-2 pb-1 text-[10px] font-bold uppercase text-on-surface-variant">Objectives</div>
                  {results.objectives.map(o => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => {
                        close();
                        navigate('/tasks/objectives');
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-surface-container-low text-left text-xs font-semibold"
                    >
                      <span className="flex items-center gap-2">
                        <Target className="w-3.5 h-3.5 text-accent" />
                        <span>{o.title}</span>
                      </span>
                      <span className="text-[10px] text-on-surface-variant">{o.clientName}</span>
                    </button>
                  ))}
                </div>
              )}

              {results.kpis.length > 0 && (
                <div>
                  <div className="px-2 pb-1 text-[10px] font-bold uppercase text-on-surface-variant">KPIs</div>
                  {results.kpis.map(k => (
                    <button
                      key={k.id}
                      type="button"
                      onClick={() => {
                        close();
                        navigate('/tasks/kpis');
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-surface-container-low text-left text-xs font-semibold"
                    >
                      <span className="flex items-center gap-2">
                        <BarChart2 className="w-3.5 h-3.5 text-success" />
                        <span>{k.name}</span>
                      </span>
                      <span className="text-[10px] text-on-surface-variant">{k.currentValue}/{k.targetValue} {k.unit}</span>
                    </button>
                  ))}
                </div>
              )}

              {results.employees.length > 0 && (
                <div>
                  <div className="px-2 pb-1 text-[10px] font-bold uppercase text-on-surface-variant">Authorized Employees</div>
                  {results.employees.map(emp => (
                    <div key={emp.id} className="flex items-center justify-between px-3 py-2 text-xs">
                      <span className="flex items-center gap-2 font-semibold">
                        <Users className="w-3.5 h-3.5 text-secondary" />
                        <span>{emp.first_name} {emp.last_name}</span>
                      </span>
                      <span className="text-[10px] text-on-surface-variant">{emp.designation}</span>
                    </div>
                  ))}
                </div>
              )}

              {results.labels.length > 0 && (
                <div>
                  <div className="px-2 pb-1 text-[10px] font-bold uppercase text-on-surface-variant">Labels</div>
                  {results.labels.map(lbl => (
                    <button
                      key={lbl.id}
                      type="button"
                      onClick={() => {
                        close();
                        navigate('/tasks/filters');
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-surface-container-low text-xs font-semibold"
                    >
                      <Tag className="w-3.5 h-3.5 text-secondary" />
                      <span>@{lbl.name}</span>
                    </button>
                  ))}
                </div>
              )}

              {Object.values(results).every(arr => arr.length === 0) && (
                <p className="text-center text-xs text-on-surface-variant py-6">
                  No authorized results matched &quot;{query}&quot;.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
