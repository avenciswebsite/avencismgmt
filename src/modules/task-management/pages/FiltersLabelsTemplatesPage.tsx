import React, { useState, useMemo } from 'react';
import {
  Filter,
  Tag,
  Copy,
  Upload,
  Plus,
  Play,
  Star,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useWorkspace } from '../../../context/WorkspaceContext';
import { useModule } from '../../../context/ModuleContext';
import { useTaskData } from '../context/TaskDataContext';
import { taskFilterLabelService } from '../services';
import { evaluateFilterGroup, parseQueryExpressionToAst } from '../utils/filterEngine';
import { FilterCondition, FilterGroup, TaskLayout, TaskPriority } from '../types';
import { TaskListLayout } from '../layouts/TaskListLayout';

export const FiltersLabelsTemplatesPage: React.FC<{
  initialTab?: 'filters' | 'labels' | 'templates' | 'import';
}> = ({ initialTab = 'filters' }) => {
  const { currentUser } = useAuth();
  const { availableClients } = useWorkspace();
  const { taskCompanyScope, isAllCompaniesMode, resolvedCompanyName } = useModule();
  const { tasks, labels, savedFilters, templates, refreshAll, createTask, toggleFavorite } = useTaskData();

  const [tab, setTab] = useState<'filters' | 'labels' | 'templates' | 'import'>(initialTab);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Filter Builder State
  const [filterName, setFilterName] = useState('');
  const [queryExpr, setQueryExpr] = useState('overdue & p1');
  const [builderLogic, setBuilderLogic] = useState<'AND' | 'OR'>('AND');
  const [builderConds, setBuilderConds] = useState<FilterCondition[]>([
    { id: 'c1', field: 'priority', operator: 'eq', value: 'p1' },
  ]);
  const [activeAst, setActiveAst] = useState<FilterGroup | null>(null);

  // Labels State
  const [labelName, setLabelName] = useState('');
  const [labelColor, setLabelColor] = useState('#515c88');
  const [labelScope, setLabelScope] = useState<'company' | 'shared' | 'personal'>('company');

  // Templates State
  const [tplName, setTplName] = useState('');
  const [tplTitle, setTplTitle] = useState('');
  const [tplPriority, setTplPriority] = useState<TaskPriority>('p2');
  const [tplSubtasks, setTplSubtasks] = useState('');

  // CSV Import State
  const [csvText, setCsvText] = useState('');
  const [importClientId, setImportClientId] = useState('');
  const [importPreview, setImportPreview] = useState<{ title: string; priority: TaskPriority; scheduledDate?: string }[]>([]);

  const targetClientId =
    !isAllCompaniesMode && taskCompanyScope !== 'ALL' ? taskCompanyScope : currentUser?.clientId || availableClients[0]?.id || '';

  const matchedTasks = useMemo(() => {
    if (!activeAst) return [];
    const today = new Date();
    const weekEnd = new Date();
    weekEnd.setDate(today.getDate() + 7);
    const ctx = {
      todayIso: today.toISOString().slice(0, 10),
      weekEndIso: weekEnd.toISOString().slice(0, 10),
      currentUserId: currentUser?.id,
      currentEmployeeId: currentUser?.employeeId,
    };
    return tasks.filter(t => !t.isDeleted && evaluateFilterGroup(t, activeAst, ctx));
  }, [tasks, activeAst, currentUser]);

  const handleRunExpression = () => {
    const ast = parseQueryExpressionToAst(queryExpr);
    setActiveAst(ast);
  };

  const handleRunVisualBuilder = () => {
    setActiveAst({ id: 'visual-root', logic: builderLogic, conditions: builderConds });
  };

  const handleSaveFilter = async () => {
    if (!filterName.trim() || !currentUser) {
      setFeedback({ type: 'error', message: 'Filter name is required.' });
      return;
    }
    const ast = activeAst || parseQueryExpressionToAst(queryExpr);
    const res = await taskFilterLabelService.createSavedFilter({
      clientId: currentUser.role === 'super_admin' && isAllCompaniesMode ? null : targetClientId,
      ownerUserId: currentUser.id,
      name: filterName,
      queryExpression: queryExpr,
      filterAst: ast,
      preferredLayout: 'list',
      scope: 'personal',
    });
    if (res.success) {
      setFilterName('');
      setFeedback({ type: 'success', message: 'Saved filter stored.' });
      await refreshAll();
    }
  };

  const handleCreateLabel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetClientId) return;
    const res = await taskFilterLabelService.createLabel({
      clientId: targetClientId,
      name: labelName,
      color: labelColor,
      scope: labelScope,
      ownerUserId: currentUser?.id,
    });
    if (res.success) {
      setLabelName('');
      setFeedback({ type: 'success', message: 'Label created.' });
      await refreshAll();
    }
  };

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    const res = await taskFilterLabelService.createTemplate({
      clientId: targetClientId || null,
      templateType: 'task',
      name: tplName,
      scope: 'company',
      payload: {
        title: tplTitle || tplName,
        priority: tplPriority,
        subtasks: tplSubtasks.split('\n').map(s => s.trim()).filter(Boolean),
      },
      createdBy: currentUser.id,
    });
    if (res.success) {
      setTplName('');
      setTplTitle('');
      setTplSubtasks('');
      setFeedback({ type: 'success', message: 'Template saved.' });
      await refreshAll();
    }
  };

  const handleParseCsv = () => {
    const lines = csvText.split('\n').map(l => l.trim()).filter(Boolean);
    const parsed: { title: string; priority: TaskPriority; scheduledDate?: string }[] = [];
    for (const line of lines.slice(0, 100)) {
      const cols = line.split(',').map(c => c.trim().replace(/^"|"$/g, ''));
      if (!cols[0] || cols[0].toLowerCase() === 'title') continue;
      const p = cols[1]?.toLowerCase();
      const prio: TaskPriority = p === 'p1' || p === 'p2' || p === 'p3' || p === 'p4' ? p : 'p3';
      parsed.push({ title: cols[0], priority: prio, scheduledDate: cols[2] || undefined });
    }
    setImportPreview(parsed);
  };

  const handleCommitImport = async () => {
    const dest = importClientId || targetClientId;
    if (!dest) {
      setFeedback({ type: 'error', message: 'Destination company must be explicitly chosen before importing.' });
      return;
    }
    let count = 0;
    for (const row of importPreview) {
      const res = await createTask({
        clientId: dest,
        title: row.title,
        priority: row.priority,
        scheduledDate: row.scheduledDate || null,
      });
      if (res.success) count++;
    }
    setImportPreview([]);
    setCsvText('');
    setFeedback({ type: 'success', message: `Imported ${count} task(s) into selected company.` });
  };

  return (
    <div className="space-y-5">
      <div className="pb-3 border-b border-surface-container-high">
        <span className="text-[11px] font-bold uppercase tracking-wider text-accent">{resolvedCompanyName}</span>
        <h1 className="font-serif text-2xl sm:text-3xl text-primary font-bold">
          Filters, Labels, Templates & Import
        </h1>
        <p className="text-xs text-on-surface-variant">
          Build parameterized saved filters, manage labels, instantiate templates, and safely import CSV tasks.
        </p>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl text-xs font-semibold border ${
            feedback.type === 'error'
              ? 'bg-red-50 text-red-800 border-red-200'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
          }`}
        >
          {feedback.message}
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-surface-container-high pb-2 text-xs font-bold">
        {(
          [
            { id: 'filters', label: `Saved Filters (${savedFilters.length})`, Icon: Filter },
            { id: 'labels', label: `Labels (${labels.length})`, Icon: Tag },
            { id: 'templates', label: `Templates (${templates.length})`, Icon: Copy },
            { id: 'import', label: 'CSV Import', Icon: Upload },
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

      {tab === 'filters' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Expression & Visual Filter Builder */}
            <div className="bg-surface-container-lowest p-5 rounded-xl border border-surface-container-high space-y-3 text-xs">
              <h2 className="font-serif text-lg text-primary font-bold">Query Expression & Visual Filter</h2>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={queryExpr}
                  onChange={e => setQueryExpr(e.target.value)}
                  placeholder="e.g. overdue & p1 | status:in_review & assigned:me"
                  className="flex-1 px-3 py-2 rounded-lg border font-mono"
                />
                <button
                  type="button"
                  onClick={handleRunExpression}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-primary text-white font-bold"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Run</span>
                </button>
              </div>

              <div className="pt-2 border-t space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-on-surface-variant uppercase text-[10px]">Visual Rule Builder</span>
                  <select
                    value={builderLogic}
                    onChange={e => setBuilderLogic(e.target.value as 'AND' | 'OR')}
                    className="px-2 py-1 rounded border bg-white font-bold"
                  >
                    <option value="AND">Match ALL (AND)</option>
                    <option value="OR">Match ANY (OR)</option>
                  </select>
                </div>
                {builderConds.map((c, idx) => (
                  <div key={c.id} className="flex flex-wrap gap-1.5">
                    <select
                      value={c.field}
                      onChange={e =>
                        setBuilderConds(prev =>
                          prev.map((x, i) => (i === idx ? { ...x, field: e.target.value as any } : x))
                        )
                      }
                      className="px-2 py-1 rounded border bg-white"
                    >
                      <option value="priority">Priority</option>
                      <option value="statusKey">Status</option>
                      <option value="isOverdue">Is Overdue</option>
                      <option value="isRecurring">Is Recurring</option>
                      <option value="keyword">Keyword</option>
                    </select>
                    <select
                      value={c.operator}
                      onChange={e =>
                        setBuilderConds(prev =>
                          prev.map((x, i) => (i === idx ? { ...x, operator: e.target.value as any } : x))
                        )
                      }
                      className="px-2 py-1 rounded border bg-white"
                    >
                      <option value="eq">Equals</option>
                      <option value="neq">Not Equals</option>
                      <option value="contains">Contains</option>
                      <option value="is_true">True</option>
                    </select>
                    <input
                      type="text"
                      value={String(c.value ?? '')}
                      onChange={e =>
                        setBuilderConds(prev =>
                          prev.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x))
                        )
                      }
                      placeholder="Value (e.g. p1, blocked)"
                      className="flex-1 px-2 py-1 rounded border bg-white"
                    />
                  </div>
                ))}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setBuilderConds(p => [
                        ...p,
                        { id: `c-${Date.now()}`, field: 'statusKey', operator: 'eq', value: 'blocked' },
                      ])
                    }
                    className="px-2.5 py-1 rounded border text-[11px] font-semibold"
                  >
                    + Condition
                  </button>
                  <button
                    type="button"
                    onClick={handleRunVisualBuilder}
                    className="px-3 py-1 rounded bg-secondary text-white text-[11px] font-bold"
                  >
                    Evaluate Visual Rules
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t flex gap-2">
                <input
                  type="text"
                  value={filterName}
                  onChange={e => setFilterName(e.target.value)}
                  placeholder="Save filter as..."
                  className="flex-1 px-3 py-1.5 rounded-lg border"
                />
                <button
                  type="button"
                  onClick={handleSaveFilter}
                  className="px-3.5 py-1.5 rounded-lg bg-accent text-white font-bold"
                >
                  Save Filter
                </button>
              </div>
            </div>

            {/* Saved Filters List */}
            <div className="bg-surface-container-lowest p-5 rounded-xl border border-surface-container-high space-y-2.5 text-xs">
              <h2 className="font-serif text-lg text-primary font-bold">Saved Filters</h2>
              {[
                { name: 'All overdue P1 tasks', expr: 'overdue & p1' },
                { name: 'Tasks awaiting review', expr: 'status:in_review' },
                { name: 'Recurring routines', expr: 'recurring' },
              ].map(preset => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => {
                    setQueryExpr(preset.expr);
                    setActiveAst(parseQueryExpressionToAst(preset.expr));
                  }}
                  className="w-full text-left p-2.5 rounded-lg bg-surface-container-low hover:bg-surface-container flex justify-between"
                >
                  <span className="font-bold text-primary">{preset.name}</span>
                  <span className="font-mono text-[10px] text-secondary">{preset.expr}</span>
                </button>
              ))}
              {savedFilters.map(sf => (
                <div key={sf.id} className="p-2.5 rounded-lg bg-surface-container-low flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setActiveAst(sf.filterAst)}
                    className="font-bold text-primary hover:text-accent text-left"
                  >
                    {sf.name}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      toggleFavorite({
                        type: 'filter',
                        id: sf.id,
                        label: sf.name,
                        route: '/tasks/filters',
                      })
                    }
                    className="text-on-surface-variant hover:text-accent"
                  >
                    <Star className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {activeAst && <TaskListLayout tasks={matchedTasks} showCompleted />}
        </div>
      )}

      {tab === 'labels' && (
        <div className="bg-surface-container-lowest p-5 rounded-xl border border-surface-container-high space-y-4 text-xs">
          <form onSubmit={handleCreateLabel} className="flex flex-wrap gap-2">
            <input
              type="text"
              required
              value={labelName}
              onChange={e => setLabelName(e.target.value)}
              placeholder="Label name (e.g. Compliance, Finance, Client Follow-up)"
              className="flex-1 px-3 py-2 rounded-lg border"
            />
            <input type="color" value={labelColor} onChange={e => setLabelColor(e.target.value)} className="h-9 w-12 rounded border" />
            <select value={labelScope} onChange={e => setLabelScope(e.target.value as any)} className="px-3 py-2 rounded-lg border bg-white">
              <option value="company">Company Label</option>
              <option value="shared">Shared Label</option>
              <option value="personal">Personal Label</option>
            </select>
            <button type="submit" className="px-4 py-2 rounded-lg bg-accent text-white font-bold">Add Label</button>
          </form>

          <div className="flex flex-wrap gap-2">
            {labels.map(l => (
              <div key={l.id} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border bg-surface-container-low">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: l.color }} />
                <span className="font-bold text-primary">@{l.name}</span>
                <span className="text-[10px] text-on-surface-variant uppercase">{l.scope}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'templates' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <form onSubmit={handleCreateTemplate} className="bg-surface-container-lowest p-5 rounded-xl border space-y-3">
            <h2 className="font-serif text-lg text-primary font-bold">Create Task Template</h2>
            <input type="text" required placeholder="Template Name *" value={tplName} onChange={e => setTplName(e.target.value)} className="w-full px-3 py-2 rounded-lg border" />
            <input type="text" placeholder="Default Task Title" value={tplTitle} onChange={e => setTplTitle(e.target.value)} className="w-full px-3 py-2 rounded-lg border" />
            <select value={tplPriority} onChange={e => setTplPriority(e.target.value as any)} className="w-full px-3 py-2 rounded-lg border bg-white">
              <option value="p1">P1 — Urgent</option>
              <option value="p2">P2 — High</option>
              <option value="p3">P3 — Medium</option>
              <option value="p4">P4 — Normal</option>
            </select>
            <textarea rows={3} placeholder="Subtask titles (one per line)" value={tplSubtasks} onChange={e => setTplSubtasks(e.target.value)} className="w-full px-3 py-2 rounded-lg border" />
            <button type="submit" className="px-4 py-2 rounded-lg bg-accent text-white font-bold">Save Template</button>
          </form>

          <div className="bg-surface-container-lowest p-5 rounded-xl border space-y-2.5">
            <h2 className="font-serif text-lg text-primary font-bold">Available Templates</h2>
            {templates.map(tpl => (
              <div key={tpl.id} className="p-3 rounded-lg bg-surface-container-low border flex items-center justify-between">
                <div>
                  <div className="font-bold text-primary">{tpl.name}</div>
                  <div className="text-[10px] text-on-surface-variant uppercase">{tpl.templateType} • {tpl.scope}</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (!currentUser || !targetClientId) return;
                    await taskFilterLabelService.instantiateTaskTemplate(tpl, targetClientId, {
                      userId: currentUser.id,
                      name: currentUser.fullName,
                      employeeId: currentUser.employeeId,
                    });
                    setFeedback({ type: 'success', message: `Template "${tpl.name}" instantiated.` });
                    await refreshAll();
                  }}
                  className="px-3 py-1 rounded bg-primary text-white font-bold"
                >
                  Use Template
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'import' && (
        <div className="bg-surface-container-lowest p-5 rounded-xl border space-y-4 text-xs">
          <h2 className="font-serif text-lg text-primary font-bold">CSV Task Import (Validated & Tenant-Safe)</h2>
          <p className="text-on-surface-variant">Format: <code>Title, Priority (p1..p4), ScheduledDate (YYYY-MM-DD)</code></p>
          {currentUser?.role === 'super_admin' && (
            <select value={importClientId} onChange={e => setImportClientId(e.target.value)} className="px-3 py-2 rounded-lg border bg-white">
              <option value="">-- Select Explicit Destination Company --</option>
              {availableClients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <textarea
            rows={5}
            value={csvText}
            onChange={e => setCsvText(e.target.value)}
            placeholder={'Title,Priority,ScheduledDate\nMonthly GST Reconciliation,p1,2026-12-15\nQuarterly SOP Audit,p2,2026-12-20'}
            className="w-full p-3 rounded-xl border font-mono"
          />
          <div className="flex gap-2">
            <button type="button" onClick={handleParseCsv} className="px-4 py-2 rounded-lg bg-primary text-white font-bold">
              Preview Rows
            </button>
            {importPreview.length > 0 && (
              <button type="button" onClick={handleCommitImport} className="px-4 py-2 rounded-lg bg-accent text-white font-bold">
                Import {importPreview.length} Validated Tasks
              </button>
            )}
          </div>
          {importPreview.length > 0 && (
            <div className="border rounded-lg divide-y">
              {importPreview.map((r, i) => (
                <div key={i} className="p-2 flex justify-between">
                  <span className="font-bold text-primary">{r.title}</span>
                  <span>{r.priority.toUpperCase()} • {r.scheduledDate || 'Unscheduled'}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
