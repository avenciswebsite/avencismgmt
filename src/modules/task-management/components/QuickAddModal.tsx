import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Sparkles,
  Calendar,
  Clock,
  Flag,
  Building2,
  Users,
  FolderKanban,
  Repeat,
  Tag,
  Target,
  BarChart2,
  ShieldCheck,
  AlertTriangle,
  ListPlus,
  Mic,
  MicOff,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useWorkspace } from '../../../context/WorkspaceContext';
import { useModule } from '../../../context/ModuleContext';
import { useTaskData } from '../context/TaskDataContext';
import { parseNaturalLanguageTask } from '../utils/naturalLanguageParser';
import { formatRecurrenceSummary, todayInTimezone } from '../utils/recurrenceEngine';
import {
  AssignmentScope,
  RecurrenceMissedPolicy,
  RecurrenceMonthlyRule,
  RecurrenceScheduleMode,
  TaskPriority,
  TaskRecurrenceRule,
  TaskStatusKey,
  TaskVisibility,
} from '../types';
import { taskFilterLabelService } from '../services';

export const QuickAddModal: React.FC = () => {
  const { currentUser } = useAuth();
  const { availableClients } = useWorkspace();
  const {
    isQuickAddOpen,
    closeQuickAdd,
    quickAddPrefill,
    taskCompanyScope,
    isAllCompaniesMode,
  } = useModule();
  const {
    projects,
    labels,
    objectives,
    kpis,
    employees,
    departments,
    templates,
    createTask,
    createRecurringSchedule,
    refreshAll,
  } = useTaskData();

  const isSuperAdmin = currentUser?.role === 'super_admin';
  const isManagerOrAdmin = ['super_admin', 'client_admin', 'hr_admin', 'client_manager', 'location_manager'].includes(
    currentUser?.role || ''
  );

  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [expanded, setExpanded] = useState(false);
  const [nlpInput, setNlpInput] = useState('');
  const [bulkInput, setBulkInput] = useState('');

  // Form fields
  const [clientId, setClientId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignmentScope, setAssignmentScope] = useState<AssignmentScope>('individual');
  const [primaryAssigneeId, setPrimaryAssigneeId] = useState<string>('');
  const [departmentId, setDepartmentId] = useState<string>('');
  const [projectId, setProjectId] = useState<string>('');
  const [objectiveId, setObjectiveId] = useState<string>('');
  const [kpiId, setKpiId] = useState<string>('');
  const [priority, setPriority] = useState<TaskPriority>('p3');
  const [statusKey, setStatusKey] = useState<TaskStatusKey>('todo');
  const [scheduledDate, setScheduledDate] = useState<string>('');
  const [scheduledTime, setScheduledTime] = useState<string>('');
  const [hardDeadline, setHardDeadline] = useState<string>('');
  const [estimatedMinutes, setEstimatedMinutes] = useState<string>('');
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [visibility, setVisibility] = useState<TaskVisibility>('company');
  const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>([]);

  // Recurrence fields
  const [frequencyChoice, setFrequencyChoice] = useState<'one_time' | 'daily' | 'weekly' | 'monthly' | 'custom'>('one_time');
  const [enableRecurrence, setEnableRecurrence] = useState(false);
  const [recFreq, setRecFreq] = useState<TaskRecurrenceRule['frequency']>('daily');
  const [recInterval, setRecInterval] = useState<number>(1);
  const [recMode, setRecMode] = useState<RecurrenceScheduleMode>('fixed');
  const [recWorkingOnly, setRecWorkingOnly] = useState(false);
  const [recWeekdays, setRecWeekdays] = useState<number[]>([1]);
  const [recMonthDay, setRecMonthDay] = useState<number>(new Date().getDate());
  const [recMonthlyRule, setRecMonthlyRule] = useState<RecurrenceMonthlyRule>('specific_date');
  const [recMissedPolicy, setRecMissedPolicy] = useState<RecurrenceMissedPolicy>('record_as_missed');
  const [recEndType, setRecEndType] = useState<'never' | 'on_date' | 'after_occurrences'>('never');
  const [recEndDate, setRecEndDate] = useState('');
  const [recDeadlineTime, setRecDeadlineTime] = useState('');

  // Voice dictation (Web Speech API where supported)
  const [isListening, setIsListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Initialize defaults when modal opens
  useEffect(() => {
    if (!isQuickAddOpen) return;
    setErrorMsg(null);
    setNlpInput('');
    setBulkInput('');
    setTitle('');
    setDescription('');

    const defaultClient =
      quickAddPrefill?.clientId ||
      (!isAllCompaniesMode && taskCompanyScope !== 'ALL'
        ? taskCompanyScope
        : !isSuperAdmin
        ? currentUser?.clientId || ''
        : '');
    setClientId(defaultClient);
    setProjectId(quickAddPrefill?.projectId || '');
    setStatusKey((quickAddPrefill?.statusKey as TaskStatusKey) || 'todo');
    setScheduledDate(quickAddPrefill?.scheduledDate || '');
    setObjectiveId(quickAddPrefill?.objectiveId || '');
    setKpiId(quickAddPrefill?.kpiId || '');
    setPriority('p3');
    setPrimaryAssigneeId(
      !isManagerOrAdmin && currentUser?.employeeId ? currentUser.employeeId : ''
    );
    setAssignmentScope(isManagerOrAdmin ? 'individual' : 'personal');
    setVisibility(isManagerOrAdmin ? 'company' : 'private_personal');
    setSelectedLabelIds([]);
    setFrequencyChoice('one_time');
    setEnableRecurrence(false);
    setRecFreq('daily');
    setRecInterval(1);
    setRecMode('fixed');
    setRecWorkingOnly(false);
    setRecWeekdays([1]);
    setRecMonthDay(new Date().getDate());
    setRecMonthlyRule('specific_date');
    setRecMissedPolicy('record_as_missed');
    setRecEndType('never');
    setRecEndDate('');
    setRecDeadlineTime('');
    setRequiresApproval(false);
    setHardDeadline('');
    setScheduledTime('');
    setEstimatedMinutes('');
  }, [isQuickAddOpen, quickAddPrefill, isAllCompaniesMode, taskCompanyScope, isSuperAdmin, isManagerOrAdmin, currentUser]);

  // Live NLP preview
  const parsedPreview = useMemo(() => parseNaturalLanguageTask(nlpInput), [nlpInput]);

  // Ambiguity check for +assignee across multiple companies
  const assigneeMatches = useMemo(() => {
    if (!parsedPreview.assigneeQuery) return [];
    const q = parsedPreview.assigneeQuery.toLowerCase();
    return employees.filter(e => {
      if (clientId && e.client_id !== clientId) return false;
      const full = `${e.first_name} ${e.last_name}`.toLowerCase();
      return full.includes(q) || e.employee_code.toLowerCase() === q;
    });
  }, [parsedPreview.assigneeQuery, employees, clientId]);

  const tenantEmployees = useMemo(
    () => (clientId ? employees.filter(e => e.client_id === clientId && e.status === 'ACTIVE') : []),
    [employees, clientId]
  );
  const tenantProjects = useMemo(
    () => (clientId ? projects.filter(p => p.clientId === clientId && !p.isArchived) : []),
    [projects, clientId]
  );
  const tenantDepartments = useMemo(
    () => (clientId ? departments.filter(d => d.client_id === clientId) : []),
    [departments, clientId]
  );
  const tenantLabels = useMemo(
    () => (clientId ? labels.filter(l => l.clientId === clientId) : []),
    [labels, clientId]
  );
  const tenantObjectives = useMemo(
    () => (clientId ? objectives.filter(o => o.clientId === clientId) : []),
    [objectives, clientId]
  );
  const tenantKpis = useMemo(
    () => (clientId ? kpis.filter(k => k.clientId === clientId) : []),
    [kpis, clientId]
  );

  const handleApplyNlp = () => {
    if (!nlpInput.trim()) return;
    setTitle(parsedPreview.cleanTitle);
    if (parsedPreview.priority) setPriority(parsedPreview.priority);
    if (parsedPreview.scheduledDate) setScheduledDate(parsedPreview.scheduledDate);
    if (parsedPreview.scheduledTime) setScheduledTime(parsedPreview.scheduledTime);
    if (parsedPreview.hardDeadline) setHardDeadline(parsedPreview.hardDeadline.slice(0, 16));
    if (parsedPreview.estimatedMinutes) setEstimatedMinutes(String(parsedPreview.estimatedMinutes));
    if (parsedPreview.recurrence) {
      setEnableRecurrence(true);
      const pf = parsedPreview.recurrence.frequency || 'daily';
      setRecFreq(pf);
      if (['daily', 'working_days', 'every_n_days'].includes(pf)) setFrequencyChoice('daily');
      else if (['weekly', 'every_n_weeks'].includes(pf)) setFrequencyChoice('weekly');
      else if (pf === 'monthly') setFrequencyChoice('monthly');
      else setFrequencyChoice('custom');
      if (parsedPreview.recurrence.intervalValue) setRecInterval(parsedPreview.recurrence.intervalValue);
      if (parsedPreview.recurrence.scheduleMode) setRecMode(parsedPreview.recurrence.scheduleMode);
      if (parsedPreview.recurrence.useWorkingDaysOnly) setRecWorkingOnly(true);
      if (parsedPreview.recurrence.weekdays?.length) setRecWeekdays(parsedPreview.recurrence.weekdays);
      if (parsedPreview.recurrence.monthDay != null) setRecMonthDay(parsedPreview.recurrence.monthDay);
      if (parsedPreview.recurrence.monthlyRule) setRecMonthlyRule(parsedPreview.recurrence.monthlyRule);
    }
    if (parsedPreview.companyQuery && isSuperAdmin) {
      const cq = parsedPreview.companyQuery.toLowerCase();
      const matchedClient = availableClients.find(
        c => c.code.toLowerCase() === cq || c.name.toLowerCase().includes(cq)
      );
      if (matchedClient) setClientId(matchedClient.id);
    }
    if (parsedPreview.projectName) {
      const pq = parsedPreview.projectName.toLowerCase();
      const matchedProj = tenantProjects.find(p => p.name.toLowerCase().includes(pq));
      if (matchedProj) setProjectId(matchedProj.id);
    }
    if (parsedPreview.labelNames.length > 0) {
      const matchedIds = tenantLabels
        .filter(l => parsedPreview.labelNames.some(n => l.name.toLowerCase() === n.toLowerCase()))
        .map(l => l.id);
      if (matchedIds.length) setSelectedLabelIds(matchedIds);
    }
    if (assigneeMatches.length === 1) {
      setPrimaryAssigneeId(assigneeMatches[0].id);
      setAssignmentScope('individual');
    }
  };

  const handleVoiceCapture = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceNote('Browser voice dictation (Web Speech API) is unavailable in this browser; please type task text.');
      return;
    }
    setVoiceNote(null);
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.onstart = () => setIsListening(true);
    recognition.onend = () => setIsListening(false);
    recognition.onerror = () => {
      setIsListening(false);
      setVoiceNote('Microphone permission denied or speech capture unavailable.');
    };
    recognition.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setNlpInput(prev => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    recognition.start();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!clientId) {
      setErrorMsg('Explicit destination company selection is required.');
      return;
    }

    if (mode === 'bulk') {
      const lines = bulkInput
        .split('\n')
        .map(l => l.trim())
        .filter(Boolean);
      if (lines.length === 0) {
        setErrorMsg('Enter at least one task line.');
        return;
      }
      setIsSubmitting(true);
      for (const line of lines) {
        const parsed = parseNaturalLanguageTask(line);
        await createTask({
          clientId,
          title: parsed.cleanTitle,
          priority: parsed.priority || priority,
          scheduledDate: parsed.scheduledDate || scheduledDate || null,
          scheduledTime: parsed.scheduledTime || null,
          estimatedMinutes: parsed.estimatedMinutes ?? null,
          projectId: projectId || null,
          departmentId: departmentId || null,
          assignmentScope,
          primaryAssigneeId: assignmentScope === 'individual' ? primaryAssigneeId || null : null,
          visibility,
        });
      }
      setIsSubmitting(false);
      closeQuickAdd();
      return;
    }

    // Single task creation: merge NLP input if user typed only in NLP box
    const effectiveParsed = nlpInput.trim() ? parsedPreview : null;
    const finalTitle = (title || effectiveParsed?.cleanTitle || '').trim();
    if (!finalTitle) {
      setErrorMsg('Task title is required.');
      return;
    }

    if (effectiveParsed?.assigneeQuery && assigneeMatches.length > 1 && !primaryAssigneeId) {
      setErrorMsg(
        `Ambiguous assignee "+${effectiveParsed.assigneeQuery}" matched ${assigneeMatches.length} employees. Select the exact employee below.`
      );
      setExpanded(true);
      return;
    }

    setIsSubmitting(true);
    try {
      const useRec = enableRecurrence || frequencyChoice !== 'one_time' || Boolean(effectiveParsed?.recurrence);
      const effDate = scheduledDate || effectiveParsed?.scheduledDate || todayInTimezone('Asia/Kolkata');

      if (useRec) {
        const effFreq =
          effectiveParsed?.recurrence?.frequency ||
          (frequencyChoice === 'daily'
            ? recWorkingOnly
              ? 'working_days'
              : recInterval > 1
              ? 'every_n_days'
              : 'daily'
            : frequencyChoice === 'weekly'
            ? recInterval > 1
              ? 'every_n_weeks'
              : 'weekly'
            : frequencyChoice === 'monthly'
            ? 'monthly'
            : recFreq);
        const effMode = effectiveParsed?.recurrence?.scheduleMode || recMode;
        const effMonthlyRule = effectiveParsed?.recurrence?.monthlyRule || recMonthlyRule;
        const effWeekdays =
          effectiveParsed?.recurrence?.weekdays ||
          ((effFreq === 'weekly' || effFreq === 'every_n_weeks') && effMode === 'fixed' ? recWeekdays : undefined);
        const effMonthDay =
          effectiveParsed?.recurrence?.monthDay ?? (effFreq === 'monthly' ? recMonthDay : null);

        const recRes = await createRecurringSchedule({
          clientId,
          title: finalTitle,
          description,
          assignmentScope,
          primaryAssigneeId:
            assignmentScope === 'individual'
              ? primaryAssigneeId || (assigneeMatches.length === 1 ? assigneeMatches[0].id : null)
              : assignmentScope === 'personal'
              ? currentUser?.employeeId || null
              : null,
          departmentId: departmentId || null,
          projectId: projectId || null,
          priority: effectiveParsed?.priority || priority,
          visibility,
          labelIds: selectedLabelIds,
          requiresApproval,
          frequency: effFreq,
          intervalValue: effectiveParsed?.recurrence?.intervalValue || recInterval,
          weekdays: effWeekdays,
          monthDay: effMonthDay,
          monthlyRule: effMonthlyRule,
          useWorkingDaysOnly: effectiveParsed?.recurrence?.useWorkingDaysOnly ?? recWorkingOnly,
          scheduleMode: effMonthlyRule === 'flexible_month' ? 'flexible_period' : effMode,
          startDate: effDate,
          scheduledTime: scheduledTime || effectiveParsed?.scheduledTime || null,
          deadlineTime: recDeadlineTime || null,
          endType: recEndType,
          endDate: recEndType === 'on_date' ? recEndDate || null : null,
          missedPolicy: recMissedPolicy,
          timezone: 'Asia/Kolkata',
        });

        if (!recRes.success) {
          setErrorMsg(recRes.error || 'Failed to save recurring task.');
          setIsSubmitting(false);
          return;
        }
        closeQuickAdd();
        return;
      }

      const res = await createTask({
        clientId,
        title: finalTitle,
        description,
        assignmentScope,
        primaryAssigneeId:
          assignmentScope === 'individual'
            ? primaryAssigneeId || (assigneeMatches.length === 1 ? assigneeMatches[0].id : null)
            : assignmentScope === 'personal'
            ? currentUser?.employeeId || null
            : null,
        departmentId: departmentId || null,
        projectId: projectId || null,
        sectionId: quickAddPrefill?.sectionId || null,
        parentTaskId: quickAddPrefill?.parentTaskId || null,
        objectiveId: objectiveId || null,
        kpiId: kpiId || null,
        priority: effectiveParsed?.priority || priority,
        statusKey,
        scheduledDate: scheduledDate || effectiveParsed?.scheduledDate || null,
        scheduledTime: scheduledTime || effectiveParsed?.scheduledTime || null,
        hardDeadline: hardDeadline || effectiveParsed?.hardDeadline || null,
        estimatedMinutes: estimatedMinutes
          ? parseInt(estimatedMinutes, 10)
          : effectiveParsed?.estimatedMinutes ?? null,
        requiresApproval,
        visibility,
        labelIds: selectedLabelIds,
        recurrenceRuleId: null,
      });

      if (!res.success) {
        setErrorMsg(res.error || 'Failed to save task.');
        setIsSubmitting(false);
        return;
      }

      closeQuickAdd();
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isQuickAddOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-primary-dark/50 backdrop-blur-xs p-3 sm:p-6 overflow-y-auto">
      <div className="w-full max-w-2xl bg-surface-container-lowest rounded-2xl border border-surface-container-high shadow-elevated mt-4 sm:mt-10 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-primary text-white">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 text-accent-light" />
            <h2 className="font-serif text-lg font-normal text-white">
              {quickAddPrefill?.parentTaskId ? 'Add Subtask' : 'Quick Add Task'}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg bg-white/10 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setMode('single')}
                className={`px-2.5 py-1 rounded-md transition-colors ${mode === 'single' ? 'bg-accent text-white' : 'text-white/75 hover:text-white'}`}
              >
                Single
              </button>
              <button
                type="button"
                onClick={() => setMode('bulk')}
                className={`px-2.5 py-1 rounded-md transition-colors ${mode === 'bulk' ? 'bg-accent text-white' : 'text-white/75 hover:text-white'}`}
              >
                Bulk Lines
              </button>
            </div>
            <button
              type="button"
              onClick={closeQuickAdd}
              className="p-1 rounded-lg text-white/70 hover:text-white hover:bg-white/10"
              aria-label="Close Quick Add"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Mandatory Explicit Company Selector when Super Admin / All Companies */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-xl bg-surface-container-low border border-surface-container-high">
            <div className="flex items-center gap-2 text-xs font-bold text-primary shrink-0">
              <Building2 className="w-4 h-4 text-accent" />
              <span>Destination Company *</span>
            </div>
            {isSuperAdmin ? (
              <select
                value={clientId}
                onChange={e => {
                  setClientId(e.target.value);
                  setPrimaryAssigneeId('');
                  setDepartmentId('');
                  setProjectId('');
                }}
                className="flex-1 px-3 py-1.5 rounded-lg bg-white border border-outline-variant/50 text-xs font-semibold text-on-surface focus:outline-none focus:border-primary"
                required
              >
                <option value="">-- Select Target Organization (Required) --</option>
                {availableClients.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs font-bold text-primary">
                {availableClients.find(c => c.id === clientId)?.name || 'Assigned Organization'}
              </span>
            )}
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {mode === 'bulk' ? (
            <div className="space-y-2">
              <label className="block text-xs font-bold text-primary">
                Bulk Task Entry (One task per line — supports NLP like &quot;Review payroll every Friday P1&quot;)
              </label>
              <textarea
                rows={5}
                value={bulkInput}
                onChange={e => setBulkInput(e.target.value)}
                placeholder={'Prepare production report tomorrow at 4 PM P1\nVerify attendance muster every Friday\nCall vendor next Monday for 30m'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline-variant/50 bg-white text-xs focus:outline-none focus:border-primary"
              />
            </div>
          ) : (
            <>
              {/* Natural Language Bar */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-primary">
                    Natural Language Quick Entry
                  </label>
                  <button
                    type="button"
                    onClick={handleVoiceCapture}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                      isListening
                        ? 'bg-red-50 text-red-700 border-red-200'
                        : 'bg-surface-container-low text-on-surface-variant border-surface-container-high hover:text-primary'
                    }`}
                  >
                    {isListening ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                    <span>{isListening ? 'Listening...' : 'Voice Dictate'}</span>
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={nlpInput}
                    onChange={e => setNlpInput(e.target.value)}
                    placeholder='e.g. "Prepare monthly review on the last working day of every month P1 for 2h @Compliance"'
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-outline-variant/60 bg-white text-sm font-medium focus:outline-none focus:border-primary"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={handleApplyNlp}
                    className="px-3 py-2 rounded-xl bg-surface-container hover:bg-surface-container-high text-xs font-bold text-primary shrink-0"
                  >
                    Parse Fields
                  </button>
                </div>
                {voiceNote && <p className="text-[11px] text-warning font-medium">{voiceNote}</p>}

                {/* Live Parsed Tokens Preview */}
                {parsedPreview.parsedTokens.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
                      Detected:
                    </span>
                    {parsedPreview.parsedTokens.map((tok, i) => (
                      <span
                        key={i}
                        className="px-2 py-0.5 rounded-full bg-accent/10 text-accent-hover border border-accent/20 text-[11px] font-semibold"
                      >
                        {tok.label}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Explicit Title & Description */}
              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-on-surface-variant uppercase mb-1">
                    Task Title (override or edit parsed title)
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    placeholder={parsedPreview.cleanTitle || 'Enter task title...'}
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant/50 bg-white text-xs font-semibold focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={e => setDescription(e.target.value)}
                    placeholder="Optional description, acceptance criteria, or context..."
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant/50 bg-white text-xs focus:outline-none focus:border-primary"
                  />
                </div>
              </div>
            </>
          )}

          {/* Core Controls Row */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div>
              <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                Priority
              </label>
              <select
                value={priority}
                onChange={e => setPriority(e.target.value as TaskPriority)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs font-semibold"
              >
                <option value="p1">P1 — Urgent</option>
                <option value="p2">P2 — High</option>
                <option value="p3">P3 — Medium</option>
                <option value="p4">P4 — Normal</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                Planned Work Date
              </label>
              <input
                type="date"
                value={scheduledDate}
                onChange={e => setScheduledDate(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                Hard Deadline
              </label>
              <input
                type="datetime-local"
                value={hardDeadline}
                onChange={e => setHardDeadline(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                Assignment Scope
              </label>
              <select
                value={assignmentScope}
                onChange={e => setAssignmentScope(e.target.value as AssignmentScope)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs font-semibold"
              >
                <option value="individual">Individual</option>
                <option value="personal">Personal Work</option>
                {isManagerOrAdmin && <option value="department">Department</option>}
                {isManagerOrAdmin && <option value="company">Company-Wide</option>}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                Repeat Frequency
              </label>
                <select
                  value={frequencyChoice}
                  onChange={e => {
                    const v = e.target.value as any;
                    setFrequencyChoice(v);
                    setEnableRecurrence(v !== 'one_time');
                    if (v === 'daily') setRecFreq('daily');
                    if (v === 'weekly') setRecFreq('weekly');
                    if (v === 'monthly') setRecFreq('monthly');
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs font-semibold text-primary"
                >
                  <option value="one_time">One-time task</option>
                  <option value="daily">Daily routine</option>
                  <option value="weekly">Weekly routine</option>
                  <option value="monthly">Monthly routine</option>
                  <option value="custom">Custom interval</option>
                </select>
              </div>
            </div>

          {(frequencyChoice !== 'one_time' || enableRecurrence) && (
            <div className="p-3 rounded-xl bg-primary/5 border border-primary/20 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-primary flex items-center gap-1.5">
                  <Repeat className="w-3.5 h-3.5" />
                  <span>Permanent Recurrence Configuration</span>
                </span>
                <span className="text-[10px] font-semibold text-secondary">
                  Default: Repeats indefinitely until stopped
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {frequencyChoice === 'daily' && (
                  <label className="col-span-2 sm:col-span-1 inline-flex items-center gap-1.5 text-[11px] font-semibold bg-white px-2.5 py-1.5 rounded-lg border border-outline-variant/50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={recWorkingOnly}
                      onChange={e => setRecWorkingOnly(e.target.checked)}
                    />
                    <span>Working days only</span>
                  </label>
                )}

                {frequencyChoice === 'weekly' && (
                  <>
                    <select
                      value={recMode}
                      onChange={e => setRecMode(e.target.value as RecurrenceScheduleMode)}
                      className="px-2 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                    >
                      <option value="fixed">Fixed Weekday(s)</option>
                      <option value="flexible_period">Flexible (Once a week)</option>
                    </select>
                    {recMode === 'fixed' && (
                      <select
                        value={recWeekdays[0] ?? 1}
                        onChange={e => setRecWeekdays([Number(e.target.value)])}
                        className="px-2 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                      >
                        <option value={1}>Every Monday</option>
                        <option value={2}>Every Tuesday</option>
                        <option value={3}>Every Wednesday</option>
                        <option value={4}>Every Thursday</option>
                        <option value={5}>Every Friday</option>
                        <option value={6}>Every Saturday</option>
                        <option value={0}>Every Sunday</option>
                      </select>
                    )}
                  </>
                )}

                {frequencyChoice === 'monthly' && (
                  <>
                    <select
                      value={recMonthlyRule}
                      onChange={e => setRecMonthlyRule(e.target.value as RecurrenceMonthlyRule)}
                      className="px-2 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                    >
                      <option value="specific_date">Specific Date</option>
                      <option value="first_day">1st Day of Month</option>
                      <option value="last_day">Last Day of Month</option>
                      <option value="first_working_day">1st Working Day</option>
                      <option value="last_working_day">Last Working Day</option>
                      <option value="flexible_month">Flexible (Once a month)</option>
                    </select>
                    {recMonthlyRule === 'specific_date' && (
                      <input
                        type="number"
                        min={1}
                        max={31}
                        value={recMonthDay}
                        onChange={e => setRecMonthDay(Math.min(31, Math.max(1, Number(e.target.value))))}
                        className="px-2 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                        title="Day of month"
                      />
                    )}
                  </>
                )}

                {frequencyChoice === 'custom' && (
                  <select
                    value={recFreq}
                    onChange={e => setRecFreq(e.target.value as TaskRecurrenceRule['frequency'])}
                    className="px-2 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                  >
                    <option value="every_n_days">Every N Days</option>
                    <option value="every_n_weeks">Every N Weeks</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                )}

                <select
                  value={recMissedPolicy}
                  onChange={e => setRecMissedPolicy(e.target.value as RecurrenceMissedPolicy)}
                  className="px-2 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                  title="Missed occurrence policy"
                >
                  <option value="record_as_missed">Record Missed (Default)</option>
                  <option value="carry_forward">Carry Forward Overdue</option>
                  <option value="require_completion">Require Prior Completion</option>
                </select>

                <input
                  type="time"
                  value={recDeadlineTime}
                  onChange={e => setRecDeadlineTime(e.target.value)}
                  className="px-2 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                  title="Optional deadline time"
                />
              </div>

              <div className="text-[11px] font-semibold text-primary">
                Summary:{' '}
                {formatRecurrenceSummary({
                  frequency:
                    frequencyChoice === 'daily'
                      ? recWorkingOnly
                        ? 'working_days'
                        : 'daily'
                      : frequencyChoice === 'weekly'
                      ? 'weekly'
                      : frequencyChoice === 'monthly'
                      ? 'monthly'
                      : recFreq,
                  intervalValue: recInterval,
                  weekdays: frequencyChoice === 'weekly' && recMode === 'fixed' ? recWeekdays : undefined,
                  monthDay: frequencyChoice === 'monthly' ? recMonthDay : undefined,
                  monthlyRule: frequencyChoice === 'monthly' ? recMonthlyRule : undefined,
                  useWorkingDaysOnly: recWorkingOnly,
                  scheduleMode:
                    frequencyChoice === 'monthly' && recMonthlyRule === 'flexible_month' ? 'flexible_period' : recMode,
                  startDate: scheduledDate || todayInTimezone('Asia/Kolkata'),
                  scheduledTime: scheduledTime || null,
                  deadlineTime: recDeadlineTime || null,
                  endType: recEndType,
                  endDate: recEndDate || null,
                })}
              </div>
            </div>
          )}

          {/* Assignment + Project */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {assignmentScope === 'individual' && (
              <div>
                <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                  Primary Assignee
                </label>
                <select
                  value={primaryAssigneeId}
                  onChange={e => setPrimaryAssigneeId(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                >
                  <option value="">-- Unassigned --</option>
                  {tenantEmployees.map(emp => (
                    <option key={emp.id} value={emp.id}>
                      {emp.first_name} {emp.last_name} ({emp.employee_code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                Department
              </label>
              <select
                value={departmentId}
                onChange={e => setDepartmentId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
              >
                <option value="">-- Optional --</option>
                {tenantDepartments.map(d => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                Project
              </label>
              <select
                value={projectId}
                onChange={e => setProjectId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
              >
                <option value="">-- Standalone / Inbox --</option>
                {tenantProjects.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Toggle Expanded Form */}
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setExpanded(v => !v)}
              className="text-xs font-bold text-secondary hover:text-primary"
            >
              {expanded ? 'Hide Advanced Options ▲' : 'Show Objectives, KPIs, Recurrence, Labels & Approval ▼'}
            </button>

            {templates.length > 0 && clientId && (
              <select
                defaultValue=""
                onChange={async e => {
                  const tpl = templates.find(t => t.id === e.target.value);
                  if (tpl && currentUser) {
                    await taskFilterLabelService.instantiateTaskTemplate(tpl, clientId, {
                      userId: currentUser.id,
                      name: currentUser.fullName,
                      employeeId: currentUser.employeeId,
                    });
                    await refreshAll();
                    closeQuickAdd();
                  }
                }}
                className="px-2.5 py-1 rounded-lg border border-outline-variant/50 bg-surface-container-low text-[11px] font-semibold"
              >
                <option value="">Apply Template...</option>
                {templates
                  .filter(t => t.templateType === 'task' || t.templateType === 'recurring_task')
                  .map(t => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
              </select>
            )}
          </div>

          {expanded && (
            <div className="p-3.5 rounded-xl bg-surface-container-low border border-surface-container-high space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                    Linked Objective
                  </label>
                  <select
                    value={objectiveId}
                    onChange={e => setObjectiveId(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                  >
                    <option value="">-- None --</option>
                    {tenantObjectives.map(o => (
                      <option key={o.id} value={o.id}>
                        {o.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                    Linked KPI
                  </label>
                  <select
                    value={kpiId}
                    onChange={e => setKpiId(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                  >
                    <option value="">-- None --</option>
                    {tenantKpis.map(k => (
                      <option key={k.id} value={k.id}>
                        {k.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                    Duration (Minutes) & Time
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min={0}
                      placeholder="60m"
                      value={estimatedMinutes}
                      onChange={e => setEstimatedMinutes(e.target.value)}
                      className="w-20 px-2 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                    />
                    <input
                      type="time"
                      value={scheduledTime}
                      onChange={e => setScheduledTime(e.target.value)}
                      className="flex-1 px-2 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Labels */}
              {tenantLabels.length > 0 && (
                <div>
                  <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                    Labels
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {tenantLabels.map(lbl => {
                      const active = selectedLabelIds.includes(lbl.id);
                      return (
                        <button
                          key={lbl.id}
                          type="button"
                          onClick={() =>
                            setSelectedLabelIds(prev =>
                              active ? prev.filter(id => id !== lbl.id) : [...prev, lbl.id]
                            )
                          }
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border transition-colors ${
                            active
                              ? 'bg-primary text-white border-primary'
                              : 'bg-white text-on-surface-variant border-outline-variant/50'
                          }`}
                        >
                          @{lbl.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Approval & Visibility & Recurrence */}
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-on-surface cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requiresApproval}
                    onChange={e => setRequiresApproval(e.target.checked)}
                    className="rounded border-outline-variant"
                  />
                  <span>Requires Managerial Approval</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-on-surface cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enableRecurrence || frequencyChoice !== 'one_time'}
                    onChange={e => {
                      const on = e.target.checked;
                      setEnableRecurrence(on);
                      setFrequencyChoice(on ? 'daily' : 'one_time');
                    }}
                    className="rounded border-outline-variant"
                  />
                  <span>Recurring Task</span>
                </label>

                <select
                  value={visibility}
                  onChange={e => setVisibility(e.target.value as TaskVisibility)}
                  className="px-2.5 py-1 rounded-lg border border-outline-variant/50 bg-white text-xs font-semibold"
                >
                  <option value="company">Company Visible</option>
                  <option value="department">Department Visible</option>
                  <option value="project">Project Members</option>
                  <option value="private_personal">Personal (Private to Creator/Assignee)</option>
                </select>
              </div>

              {(enableRecurrence || frequencyChoice !== 'one_time') && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-surface-container-high">
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={recInterval}
                    onChange={e => setRecInterval(Math.max(1, Number(e.target.value)))}
                    className="px-2 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                    title="Repeat interval"
                  />
                  <select
                    value={recEndType}
                    onChange={e => setRecEndType(e.target.value as any)}
                    className="px-2 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                  >
                    <option value="never">Until Stopped (Default)</option>
                    <option value="on_date">Until Date</option>
                  </select>
                  {recEndType === 'on_date' && (
                    <input
                      type="date"
                      value={recEndDate}
                      onChange={e => setRecEndDate(e.target.value)}
                      className="px-2 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                    />
                  )}
                  <input
                    type="time"
                    value={scheduledTime}
                    onChange={e => setScheduledTime(e.target.value)}
                    className="px-2 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                    title="Scheduled time"
                  />
                </div>
              )}
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-surface-container-high">
            <button
              type="button"
              onClick={closeQuickAdd}
              className="px-4 py-2 rounded-lg border border-outline-variant/60 text-xs font-semibold text-on-surface hover:bg-surface-container-low"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex items-center gap-2 px-5 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold shadow-sm disabled:opacity-60"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{mode === 'bulk' ? 'Create All Tasks' : 'Create Task'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
