/**
 * Avencis Workforce Management (WFM)
 * Milestones 5 & 6 — Streamlined Cross-Client Quick Add Task Modal
 *
 * Default visible fields (5–10 sec capture):
 * 1. Task Title
 * 2. Company / Organizational Context (Personal, Avencis, or Client — searchable)
 * 3. Due Date (Today, Tomorrow, Pick Date, No Due Date)
 * 4. Assignee (Default: Myself; searchable Avencis staff & eligible Client employees)
 *
 * All secondary options (Priority, Description, Recurrence, Visibility, NLP, Bulk,
 * Department, Project, Objectives, KPIs, Labels, Approval, Duration) live cleanly
 * inside the collapsed Advanced Options drawer.
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Sparkles,
  Calendar,
  Building2,
  Repeat,
  AlertTriangle,
  Mic,
  MicOff,
  Loader2,
  ChevronDown,
  ChevronRight,
  Lock,
  Eye,
  User as UserIcon,
  Search,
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
  TaskContextType,
  TaskPriority,
  TaskRecurrenceRule,
  TaskStatusKey,
  TaskVisibility,
} from '../types';
import { taskFilterLabelService } from '../services';

function addDaysIso(baseIso: string, delta: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

export const QuickAddModal: React.FC = () => {
  const { currentUser } = useAuth();
  const { availableClients, activeClientId } = useWorkspace();
  const {
    isQuickAddOpen,
    closeQuickAdd,
    quickAddPrefill,
    taskCompanyScope,
    isAllCompaniesMode,
    isConfigurableModuleEnabled,
  } = useModule();
  const {
    projects,
    labels,
    objectives,
    kpis,
    employees,
    avencisUsers,
    departments,
    templates,
    createTask,
    createRecurringSchedule,
    refreshAll,
  } = useTaskData();

  const isSuperAdmin = currentUser?.role === 'super_admin' || Boolean(currentUser?.isAvencisStaff);
  const isManagerOrAdmin = ['super_admin', 'client_admin', 'hr_admin', 'client_manager', 'location_manager'].includes(
    currentUser?.role || ''
  );

  const avencisClient = useMemo(
    () => availableClients.find(c => c.isInternal || c.code === 'AVENCIS') || availableClients[0],
    [availableClients]
  );

  const todayIso = useMemo(() => todayInTimezone('Asia/Kolkata'), []);
  const tomorrowIso = useMemo(() => addDaysIso(todayIso, 1), [todayIso]);

  // Primary 4 Quick Add states
  const [title, setTitle] = useState('');
  const [contextChoice, setContextChoice] = useState<string>('PERSONAL'); // 'PERSONAL' | <clientId>
  const [contextSearch, setContextSearch] = useState('');
  const [scheduledDate, setScheduledDate] = useState<string>('');
  const [duePreset, setDuePreset] = useState<'today' | 'tomorrow' | 'pick' | 'none'>('today');
  const [assigneeValue, setAssigneeValue] = useState<string>('SELF'); // 'SELF' | 'UNASSIGNED' | 'user:<id>' | 'emp:<id>'
  const [assigneeSearch, setAssigneeSearch] = useState('');

  // Advanced Options toggle
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [nlpInput, setNlpInput] = useState('');
  const [bulkInput, setBulkInput] = useState('');

  // Advanced fields
  const [description, setDescription] = useState('');
  const [assignmentScope, setAssignmentScope] = useState<AssignmentScope>('individual');
  const [departmentId, setDepartmentId] = useState<string>('');
  const [projectId, setProjectId] = useState<string>('');
  const [objectiveId, setObjectiveId] = useState<string>('');
  const [kpiId, setKpiId] = useState<string>('');
  const [priority, setPriority] = useState<TaskPriority>('p3');
  const [statusKey, setStatusKey] = useState<TaskStatusKey>('todo');
  const [scheduledTime, setScheduledTime] = useState<string>('');
  const [hardDeadline, setHardDeadline] = useState<string>('');
  const [estimatedMinutes, setEstimatedMinutes] = useState<string>('');
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [visibility, setVisibility] = useState<TaskVisibility>('avencis_internal');
  const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>([]);

  // Recurrence fields
  const [frequencyChoice, setFrequencyChoice] = useState<'one_time' | 'daily' | 'weekly' | 'monthly' | 'custom'>('one_time');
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

  const [isListening, setIsListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const resolvedContextType: TaskContextType = useMemo(() => {
    if (contextChoice === 'PERSONAL') return 'personal';
    if (avencisClient && contextChoice === avencisClient.id) return 'avencis';
    return 'client';
  }, [contextChoice, avencisClient]);

  const effectiveClientId: string = useMemo(() => {
    if (contextChoice === 'PERSONAL') {
      return currentUser?.clientId || avencisClient?.id || availableClients[0]?.id || '';
    }
    return contextChoice;
  }, [contextChoice, currentUser?.clientId, avencisClient, availableClients]);

  const isClientTaskModuleEnabled = useMemo(() => {
    if (resolvedContextType !== 'client' || !effectiveClientId) return false;
    return isConfigurableModuleEnabled(effectiveClientId, 'task_management');
  }, [resolvedContextType, effectiveClientId, isConfigurableModuleEnabled]);

  useEffect(() => {
    if (!isQuickAddOpen) return;
    setErrorMsg(null);
    setShowAdvanced(false);
    setMode('single');
    setNlpInput('');
    setBulkInput('');
    setTitle('');
    setDescription('');
    setContextSearch('');
    setAssigneeSearch('');

    // Determine sensible default organizational context
    let initialContext = 'PERSONAL';
    if (quickAddPrefill?.contextType === 'personal') {
      initialContext = 'PERSONAL';
    } else if (quickAddPrefill?.clientId) {
      initialContext = quickAddPrefill.clientId;
    } else if (taskCompanyScope === 'PERSONAL') {
      initialContext = 'PERSONAL';
    } else if (!isAllCompaniesMode && taskCompanyScope !== 'ALL') {
      initialContext = taskCompanyScope;
    } else if (!isSuperAdmin && currentUser?.clientId) {
      initialContext = currentUser.clientId;
    } else if (activeClientId && availableClients.some(c => c.id === activeClientId)) {
      initialContext = activeClientId;
    } else if (avencisClient?.id) {
      initialContext = avencisClient.id;
    }
    setContextChoice(initialContext);

    const initDate = quickAddPrefill?.scheduledDate || todayIso;
    setScheduledDate(initDate);
    setDuePreset(initDate === todayIso ? 'today' : initDate === tomorrowIso ? 'tomorrow' : 'pick');

    setAssigneeValue('SELF');
    setProjectId(quickAddPrefill?.projectId || '');
    setStatusKey((quickAddPrefill?.statusKey as TaskStatusKey) || 'todo');
    setObjectiveId(quickAddPrefill?.objectiveId || '');
    setKpiId(quickAddPrefill?.kpiId || '');
    setPriority('p3');
    setDepartmentId('');
    setSelectedLabelIds([]);
    setFrequencyChoice('one_time');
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
  }, [
    isQuickAddOpen,
    quickAddPrefill,
    isAllCompaniesMode,
    taskCompanyScope,
    isSuperAdmin,
    currentUser,
    activeClientId,
    availableClients,
    avencisClient,
    todayIso,
    tomorrowIso,
  ]);

  // Keep default visibility secure & consistent with context & assignee
  useEffect(() => {
    if (resolvedContextType === 'personal') {
      setAssignmentScope('personal');
      setVisibility('private_personal');
      return;
    }
    if (resolvedContextType === 'avencis') {
      setAssignmentScope('individual');
      setVisibility('avencis_internal');
      return;
    }
    // Client context
    setAssignmentScope('individual');
    const assigningClientEmp = assigneeValue.startsWith('emp:') && isClientTaskModuleEnabled;
    if (!isSuperAdmin || assigningClientEmp) {
      setVisibility('client_visible');
    } else {
      setVisibility('avencis_internal');
    }
  }, [resolvedContextType, assigneeValue, isSuperAdmin, isClientTaskModuleEnabled]);

  // Searchable Context Options (Personal, Avencis, Clients)
  const filteredContextOptions = useMemo(() => {
    const q = contextSearch.trim().toLowerCase();
    const list: { id: string; label: string; badge: string }[] = [
      { id: 'PERSONAL', label: 'Personal (Private)', badge: 'Private' },
    ];
    if (isSuperAdmin) {
      availableClients
        .filter(c => c.status !== 'suspended')
        .forEach(c => {
          const isInt = c.isInternal || c.code === 'AVENCIS';
          list.push({
            id: c.id,
            label: isInt ? `${c.name} (Internal)` : c.name,
            badge: isInt ? 'Avencis' : c.code,
          });
        });
    } else if (currentUser?.clientId) {
      const own = availableClients.find(c => c.id === currentUser.clientId);
      if (own) list.push({ id: own.id, label: own.name, badge: own.code });
    }
    if (!q) return list;
    return list.filter(item => item.label.toLowerCase().includes(q) || item.badge.toLowerCase().includes(q));
  }, [contextSearch, isSuperAdmin, availableClients, currentUser?.clientId]);

  // Searchable Eligible Assignees (Avencis Staff across all contexts + Client Employees ONLY when client task module is enabled)
  const eligibleAvencisAssignees = useMemo(() => {
    if (!isSuperAdmin) return [];
    const seen = new Set<string>();
    const out: { value: string; label: string; sub: string }[] = [];
    for (const u of avencisUsers) {
      if (u.id === currentUser?.id) continue;
      seen.add(u.id);
      out.push({
        value: `user:${u.id}`,
        label: u.fullName,
        sub: u.email,
      });
    }
    if (avencisClient) {
      employees
        .filter(e => e.client_id === avencisClient.id && e.status === 'ACTIVE')
        .forEach(e => {
          if (e.id === currentUser?.employeeId) return;
          const matchingUser = avencisUsers.find(u => u.employeeId === e.id);
          if (matchingUser && seen.has(matchingUser.id)) return;
          out.push({
            value: `emp:${e.id}`,
            label: `${e.first_name} ${e.last_name}`.trim(),
            sub: `Avencis · ${e.employee_code}`,
          });
        });
    }
    return out;
  }, [isSuperAdmin, avencisUsers, avencisClient, employees, currentUser?.id, currentUser?.employeeId]);

  const eligibleClientEmployees = useMemo(() => {
    if (resolvedContextType !== 'client' || !effectiveClientId || !isClientTaskModuleEnabled) return [];
    return employees
      .filter(e => e.client_id === effectiveClientId && e.status === 'ACTIVE' && e.id !== currentUser?.employeeId)
      .map(e => ({
        value: `emp:${e.id}`,
        label: `${e.first_name} ${e.last_name}`.trim(),
        sub: `${e.designation} (${e.employee_code})`,
      }));
  }, [resolvedContextType, effectiveClientId, isClientTaskModuleEnabled, employees, currentUser?.employeeId]);

  const tenantProjects = useMemo(
    () => (effectiveClientId ? projects.filter(p => p.clientId === effectiveClientId && !p.isArchived) : []),
    [projects, effectiveClientId]
  );
  const tenantDepartments = useMemo(
    () => (effectiveClientId ? departments.filter(d => d.client_id === effectiveClientId) : []),
    [departments, effectiveClientId]
  );
  const tenantLabels = useMemo(
    () => (effectiveClientId ? labels.filter(l => l.clientId === effectiveClientId) : []),
    [labels, effectiveClientId]
  );
  const tenantObjectives = useMemo(
    () => (effectiveClientId ? objectives.filter(o => o.clientId === effectiveClientId) : []),
    [objectives, effectiveClientId]
  );
  const tenantKpis = useMemo(
    () => (effectiveClientId ? kpis.filter(k => k.clientId === effectiveClientId) : []),
    [kpis, effectiveClientId]
  );

  const parsedPreview = useMemo(() => parseNaturalLanguageTask(nlpInput), [nlpInput]);

  const handleApplyNlp = () => {
    if (!nlpInput.trim()) return;
    setTitle(parsedPreview.cleanTitle);
    if (parsedPreview.priority) setPriority(parsedPreview.priority);
    if (parsedPreview.scheduledDate) {
      setScheduledDate(parsedPreview.scheduledDate);
      setDuePreset('pick');
    }
    if (parsedPreview.scheduledTime) setScheduledTime(parsedPreview.scheduledTime);
    if (parsedPreview.hardDeadline) setHardDeadline(parsedPreview.hardDeadline.slice(0, 16));
    if (parsedPreview.estimatedMinutes) setEstimatedMinutes(String(parsedPreview.estimatedMinutes));
    if (parsedPreview.recurrence) {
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
      if (cq === 'personal') setContextChoice('PERSONAL');
      else {
        const matchedClient = availableClients.find(
          c => c.code.toLowerCase() === cq || c.name.toLowerCase().includes(cq)
        );
        if (matchedClient) setContextChoice(matchedClient.id);
      }
    }
  };

  const handleVoiceCapture = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceNote('Browser voice dictation is unavailable; please type task text.');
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
      setVoiceNote('Microphone access denied.');
    };
    recognition.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) setNlpInput(prev => (prev ? `${prev} ${transcript}` : transcript));
    };
    recognition.start();
  };

  const resolveAssigneePayload = (): {
    primaryAssigneeId: string | null;
    assigneeUserId: string | null;
    scope: AssignmentScope;
  } => {
    if (resolvedContextType === 'personal') {
      return {
        primaryAssigneeId: currentUser?.employeeId || null,
        assigneeUserId: currentUser?.id || null,
        scope: 'personal',
      };
    }
    if (assigneeValue === 'SELF') {
      return {
        primaryAssigneeId: currentUser?.employeeId || null,
        assigneeUserId: currentUser?.id || null,
        scope: 'individual',
      };
    }
    if (assigneeValue === 'UNASSIGNED') {
      return {
        primaryAssigneeId: null,
        assigneeUserId: null,
        scope: assignmentScope === 'company' ? 'company' : 'department',
      };
    }
    if (assigneeValue.startsWith('user:')) {
      const uid = assigneeValue.slice(5);
      const u = avencisUsers.find(x => x.id === uid);
      return {
        primaryAssigneeId: u?.employeeId || null,
        assigneeUserId: uid,
        scope: 'individual',
      };
    }
    if (assigneeValue.startsWith('emp:')) {
      const eid = assigneeValue.slice(4);
      return {
        primaryAssigneeId: eid,
        assigneeUserId: null,
        scope: 'individual',
      };
    }
    return {
      primaryAssigneeId: currentUser?.employeeId || null,
      assigneeUserId: currentUser?.id || null,
      scope: 'individual',
    };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!effectiveClientId) {
      setErrorMsg('Please select a task context.');
      return;
    }

    const { primaryAssigneeId, assigneeUserId, scope } = resolveAssigneePayload();
    const effVisibility: TaskVisibility =
      resolvedContextType === 'personal'
        ? 'private_personal'
        : resolvedContextType === 'avencis'
        ? 'avencis_internal'
        : visibility;

    if (mode === 'bulk') {
      const lines = bulkInput.split('\n').map(l => l.trim()).filter(Boolean);
      if (lines.length === 0) {
        setErrorMsg('Enter at least one task line.');
        return;
      }
      setIsSubmitting(true);
      for (const line of lines) {
        const parsed = parseNaturalLanguageTask(line);
        await createTask({
          clientId: effectiveClientId,
          contextType: resolvedContextType,
          title: parsed.cleanTitle,
          priority: parsed.priority || priority,
          scheduledDate: parsed.scheduledDate || (duePreset === 'none' ? null : scheduledDate || null),
          scheduledTime: parsed.scheduledTime || null,
          estimatedMinutes: parsed.estimatedMinutes ?? null,
          projectId: projectId || null,
          departmentId: departmentId || null,
          assignmentScope: scope,
          primaryAssigneeId,
          assigneeUserId,
          visibility: effVisibility,
        });
      }
      setIsSubmitting(false);
      closeQuickAdd();
      return;
    }

    const effectiveParsed = nlpInput.trim() ? parsedPreview : null;
    const finalTitle = (title || effectiveParsed?.cleanTitle || '').trim();
    if (!finalTitle) {
      setErrorMsg('Task title is required.');
      return;
    }

    setIsSubmitting(true);
    try {
      const useRec = frequencyChoice !== 'one_time' || Boolean(effectiveParsed?.recurrence);
      const effDate = duePreset === 'none' ? null : scheduledDate || effectiveParsed?.scheduledDate || null;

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
          clientId: effectiveClientId,
          contextType: resolvedContextType,
          assigneeUserId,
          title: finalTitle,
          description,
          assignmentScope: scope,
          primaryAssigneeId,
          departmentId: departmentId || null,
          projectId: projectId || null,
          priority: effectiveParsed?.priority || priority,
          visibility: effVisibility,
          labelIds: selectedLabelIds,
          requiresApproval,
          frequency: effFreq,
          intervalValue: effectiveParsed?.recurrence?.intervalValue || recInterval,
          weekdays: effWeekdays,
          monthDay: effMonthDay,
          monthlyRule: effMonthlyRule,
          useWorkingDaysOnly: effectiveParsed?.recurrence?.useWorkingDaysOnly ?? recWorkingOnly,
          scheduleMode: effMonthlyRule === 'flexible_month' ? 'flexible_period' : effMode,
          startDate: effDate || todayIso,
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
        clientId: effectiveClientId,
        contextType: resolvedContextType,
        title: finalTitle,
        description,
        assignmentScope: scope,
        primaryAssigneeId,
        assigneeUserId,
        departmentId: departmentId || null,
        projectId: projectId || null,
        sectionId: quickAddPrefill?.sectionId || null,
        parentTaskId: quickAddPrefill?.parentTaskId || null,
        objectiveId: objectiveId || null,
        kpiId: kpiId || null,
        priority: effectiveParsed?.priority || priority,
        statusKey,
        scheduledDate: effDate,
        scheduledTime: scheduledTime || effectiveParsed?.scheduledTime || null,
        hardDeadline: hardDeadline || effectiveParsed?.hardDeadline || null,
        estimatedMinutes: estimatedMinutes
          ? parseInt(estimatedMinutes, 10)
          : effectiveParsed?.estimatedMinutes ?? null,
        requiresApproval,
        visibility: effVisibility,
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
      <div className="w-full max-w-xl bg-surface-container-lowest rounded-2xl border border-surface-container-high shadow-elevated mt-4 sm:mt-12 overflow-hidden">
        {/* Clean Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-primary text-white">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-accent-light" />
            <h2 className="font-serif text-lg font-normal text-white">
              {quickAddPrefill?.parentTaskId ? 'Add Subtask' : 'Add Task'}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeQuickAdd}
            className="p-1 rounded-lg text-white/75 hover:text-white hover:bg-white/10"
            aria-label="Close Quick Add"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {/* 1. Task Title */}
          {mode === 'single' ? (
            <div>
              <label className="block font-bold text-primary mb-1">Task Title *</label>
              <input
                type="text"
                autoFocus
                value={title}
                onChange={e => setTitle(e.target.value)}
                placeholder="e.g. Download and analyze Sumang lead data..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline-variant/50 bg-white text-sm font-medium focus:outline-none focus:border-primary"
              />
            </div>
          ) : (
            <div>
              <label className="block font-bold text-primary mb-1">Bulk Lines (one task per line)</label>
              <textarea
                rows={4}
                value={bulkInput}
                onChange={e => setBulkInput(e.target.value)}
                placeholder="Review sales report today p1&#10;Follow up with client tomorrow"
                className="w-full px-3 py-2 rounded-xl border border-outline-variant/50 bg-white text-xs focus:outline-none focus:border-primary"
              />
            </div>
          )}

          {/* 2. Organizational Context (Searchable) */}
          <div className="space-y-1.5">
            <label className="font-bold text-primary flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-accent" />
              <span>Context (Personal, Avencis, or Client) *</span>
            </label>
            {filteredContextOptions.length > 5 && (
              <div className="relative">
                <Search className="w-3 h-3 text-outline absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={contextSearch}
                  onChange={e => setContextSearch(e.target.value)}
                  placeholder="Filter company or Personal..."
                  className="w-full pl-7 pr-2.5 py-1 rounded-lg bg-surface-container-low border border-outline-variant/30 text-[11px]"
                />
              </div>
            )}
            <select
              value={contextChoice}
              onChange={e => {
                setContextChoice(e.target.value);
                if (e.target.value === 'PERSONAL') {
                  setAssigneeValue('SELF');
                }
                setDepartmentId('');
                setProjectId('');
              }}
              className="w-full px-3 py-2 rounded-xl bg-white border border-outline-variant/50 text-xs font-semibold text-primary focus:outline-none focus:border-primary"
            >
              {filteredContextOptions.map(opt => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Due Date Quick Options + 4. Assignee */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-primary flex items-center gap-1.5 mb-1">
                <Calendar className="w-3.5 h-3.5 text-accent" />
                <span>Due Date</span>
              </label>
              <div className="flex flex-wrap gap-1 mb-1.5">
                {[
                  { id: 'today' as const, label: 'Today', val: todayIso },
                  { id: 'tomorrow' as const, label: 'Tomorrow', val: tomorrowIso },
                  { id: 'pick' as const, label: 'Pick Date', val: scheduledDate || todayIso },
                  { id: 'none' as const, label: 'No Date', val: '' },
                ].map(p => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setDuePreset(p.id);
                      setScheduledDate(p.val);
                    }}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                      duePreset === p.id
                        ? 'bg-primary text-white border-primary'
                        : 'bg-surface-container-low text-on-surface-variant border-outline-variant/30 hover:text-primary'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              {duePreset === 'pick' && (
                <input
                  type="date"
                  value={scheduledDate}
                  onChange={e => setScheduledDate(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                />
              )}
            </div>

            <div>
              <label className="font-bold text-primary flex items-center gap-1.5 mb-1">
                <UserIcon className="w-3.5 h-3.5 text-accent" />
                <span>Assignee</span>
              </label>
              <select
                value={assigneeValue}
                onChange={e => setAssigneeValue(e.target.value)}
                disabled={resolvedContextType === 'personal'}
                className="w-full px-3 py-2 rounded-xl border border-outline-variant/50 bg-white text-xs font-semibold text-primary disabled:opacity-70"
              >
                <option value="SELF">Myself ({currentUser?.fullName || 'Me'})</option>
                {isManagerOrAdmin && resolvedContextType !== 'personal' && (
                  <option value="UNASSIGNED">Company / Unassigned</option>
                )}
                {resolvedContextType !== 'personal' && eligibleAvencisAssignees.length > 0 && (
                  <optgroup label="Avencis Team (Cross-Client Eligible)">
                    {eligibleAvencisAssignees
                      .filter(a => !assigneeSearch || a.label.toLowerCase().includes(assigneeSearch.toLowerCase()))
                      .map(a => (
                        <option key={a.value} value={a.value}>
                          {a.label}
                        </option>
                      ))}
                  </optgroup>
                )}
                {resolvedContextType === 'client' && eligibleClientEmployees.length > 0 && (
                  <optgroup label="Client Employees">
                    {eligibleClientEmployees
                      .filter(a => !assigneeSearch || a.label.toLowerCase().includes(assigneeSearch.toLowerCase()))
                      .map(a => (
                        <option key={a.value} value={a.value}>
                          {a.label} ({a.sub})
                        </option>
                      ))}
                  </optgroup>
                )}
              </select>
              {resolvedContextType === 'client' && !isClientTaskModuleEnabled && isSuperAdmin && (
                <p className="text-[10px] text-on-surface-variant mt-1">
                  Client-facing Task Management is disabled for this client; internal Avencis assignees remain enabled.
                </p>
              )}
            </div>
          </div>

          {/* Effective Visibility Pill */}
          <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/25 text-[11px]">
            <div className="flex items-center gap-1.5 font-medium text-on-surface-variant">
              {resolvedContextType === 'personal' || visibility === 'avencis_internal' ? (
                <Lock className="w-3.5 h-3.5 text-primary" />
              ) : (
                <Eye className="w-3.5 h-3.5 text-emerald-700" />
              )}
              <span>
                {resolvedContextType === 'personal'
                  ? 'Private Personal Task (visible only to you)'
                  : resolvedContextType === 'avencis'
                  ? 'Avencis Internal Task'
                  : visibility === 'client_visible'
                  ? 'Client Visible Task'
                  : 'Avencis Internal for Client (hidden from client)'}
              </span>
            </div>
          </div>

          {/* Progressive Disclosure: Collapsed Advanced Options */}
          <div className="border border-outline-variant/30 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced(s => !s)}
              className="w-full px-3.5 py-2.5 bg-surface-container-low flex items-center justify-between text-xs font-bold text-primary hover:bg-surface-container/60"
            >
              <span>Advanced Options (Priority, Recurrence, Visibility, Description &amp; Links)</span>
              {showAdvanced ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>

            {showAdvanced && (
              <div className="p-3.5 bg-white space-y-3 border-t border-outline-variant/20">
                {/* Mode & Natural Language Quick Input */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-outline-variant/20">
                  <div className="flex items-center gap-1 bg-surface-container-low p-0.5 rounded-lg text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setMode('single')}
                      className={`px-2.5 py-1 rounded ${mode === 'single' ? 'bg-primary text-white' : 'text-on-surface-variant'}`}
                    >
                      Single
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('bulk')}
                      className={`px-2.5 py-1 rounded ${mode === 'bulk' ? 'bg-primary text-white' : 'text-on-surface-variant'}`}
                    >
                      Bulk Lines
                    </button>
                  </div>

                  {templates.length > 0 && effectiveClientId && (
                    <select
                      defaultValue=""
                      onChange={async e => {
                        const tpl = templates.find(t => t.id === e.target.value);
                        if (tpl && currentUser) {
                          await taskFilterLabelService.instantiateTaskTemplate(tpl, effectiveClientId, {
                            userId: currentUser.id,
                            name: currentUser.fullName,
                            employeeId: currentUser.employeeId,
                          });
                          await refreshAll();
                          closeQuickAdd();
                        }
                      }}
                      className="px-2 py-1 rounded border border-outline-variant/40 bg-surface-container-low text-[11px] font-semibold"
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

                {/* Natural language / Voice parser */}
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={nlpInput}
                    onChange={e => setNlpInput(e.target.value)}
                    placeholder='Quick parse e.g. "Check sales report every day p1"'
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-outline-variant/40 bg-surface-container-low text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleApplyNlp}
                    className="px-2.5 py-1.5 rounded-lg bg-primary/10 text-primary font-bold text-[11px]"
                  >
                    Parse
                  </button>
                  <button
                    type="button"
                    onClick={handleVoiceCapture}
                    className="p-1.5 rounded-lg border border-outline-variant/40 text-on-surface-variant"
                    title="Voice capture"
                  >
                    {isListening ? <MicOff className="w-3.5 h-3.5 text-error" /> : <Mic className="w-3.5 h-3.5" />}
                  </button>
                </div>
                {voiceNote && <p className="text-[10px] text-amber-700">{voiceNote}</p>}

                {/* Priority, Repeat, Client Visibility */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">Priority</label>
                    <select
                      value={priority}
                      onChange={e => setPriority(e.target.value as TaskPriority)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/40 bg-white text-xs"
                    >
                      <option value="p1">P1 — Urgent</option>
                      <option value="p2">P2 — High</option>
                      <option value="p3">P3 — Medium</option>
                      <option value="p4">P4 — Normal</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">Repeat</label>
                    <select
                      value={frequencyChoice}
                      onChange={e => {
                        const v = e.target.value as any;
                        setFrequencyChoice(v);
                        if (v === 'daily') setRecFreq('daily');
                        if (v === 'weekly') setRecFreq('weekly');
                        if (v === 'monthly') setRecFreq('monthly');
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/40 bg-white text-xs font-semibold text-primary"
                    >
                      <option value="one_time">One-time</option>
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                      <option value="monthly">Monthly</option>
                      <option value="custom">Custom interval</option>
                    </select>
                  </div>

                  {resolvedContextType === 'client' && isSuperAdmin && (
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">Visibility</label>
                      <select
                        value={visibility}
                        onChange={e => setVisibility(e.target.value as TaskVisibility)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/40 bg-white text-xs"
                      >
                        <option value="avencis_internal">Avencis Internal (Default)</option>
                        {isClientTaskModuleEnabled && <option value="client_visible">Client Visible</option>}
                      </select>
                    </div>
                  )}
                </div>

                {/* Recurrence options */}
                {frequencyChoice !== 'one_time' && (
                  <div className="p-2.5 rounded-lg bg-primary/5 border border-primary/20 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-bold text-primary">
                      <span className="flex items-center gap-1"><Repeat className="w-3.5 h-3.5" /> Recurrence Settings</span>
                      <span className="text-[10px] font-normal text-on-surface-variant">Repeats until stopped</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {frequencyChoice === 'daily' && (
                        <label className="inline-flex items-center gap-1.5 text-[11px] bg-white px-2 py-1 rounded border">
                          <input type="checkbox" checked={recWorkingOnly} onChange={e => setRecWorkingOnly(e.target.checked)} />
                          <span>Working days only</span>
                        </label>
                      )}
                      {frequencyChoice === 'weekly' && (
                        <>
                          <select
                            value={recMode}
                            onChange={e => setRecMode(e.target.value as RecurrenceScheduleMode)}
                            className="px-2 py-1 rounded border bg-white text-xs"
                          >
                            <option value="fixed">Fixed Weekday</option>
                            <option value="flexible_period">Flexible Weekly</option>
                          </select>
                          {recMode === 'fixed' && (
                            <select
                              value={recWeekdays[0] ?? 1}
                              onChange={e => setRecWeekdays([Number(e.target.value)])}
                              className="px-2 py-1 rounded border bg-white text-xs"
                            >
                              <option value={1}>Monday</option>
                              <option value={2}>Tuesday</option>
                              <option value={3}>Wednesday</option>
                              <option value={4}>Thursday</option>
                              <option value={5}>Friday</option>
                              <option value={6}>Saturday</option>
                              <option value={0}>Sunday</option>
                            </select>
                          )}
                        </>
                      )}
                      {frequencyChoice === 'monthly' && (
                        <>
                          <select
                            value={recMonthlyRule}
                            onChange={e => setRecMonthlyRule(e.target.value as RecurrenceMonthlyRule)}
                            className="px-2 py-1 rounded border bg-white text-xs"
                          >
                            <option value="specific_date">Specific Date</option>
                            <option value="first_day">1st Day</option>
                            <option value="last_day">Last Day</option>
                            <option value="first_working_day">1st Working Day</option>
                            <option value="last_working_day">Last Working Day</option>
                            <option value="flexible_month">Flexible Monthly</option>
                          </select>
                          {recMonthlyRule === 'specific_date' && (
                            <input
                              type="number"
                              min={1}
                              max={31}
                              value={recMonthDay}
                              onChange={e => setRecMonthDay(Math.min(31, Math.max(1, Number(e.target.value))))}
                              className="px-2 py-1 rounded border bg-white text-xs"
                            />
                          )}
                        </>
                      )}
                      <select
                        value={recMissedPolicy}
                        onChange={e => setRecMissedPolicy(e.target.value as RecurrenceMissedPolicy)}
                        className="px-2 py-1 rounded border bg-white text-xs"
                      >
                        <option value="record_as_missed">Record Missed</option>
                        <option value="carry_forward">Carry Forward</option>
                        <option value="require_completion">Require Prior Completion</option>
                      </select>
                    </div>
                    <div className="text-[11px] font-medium text-primary">
                      {formatRecurrenceSummary({
                        frequency: frequencyChoice === 'daily' ? (recWorkingOnly ? 'working_days' : 'daily') : frequencyChoice === 'weekly' ? 'weekly' : frequencyChoice === 'monthly' ? 'monthly' : recFreq,
                        intervalValue: recInterval,
                        weekdays: frequencyChoice === 'weekly' && recMode === 'fixed' ? recWeekdays : undefined,
                        monthDay: frequencyChoice === 'monthly' ? recMonthDay : undefined,
                        monthlyRule: frequencyChoice === 'monthly' ? recMonthlyRule : undefined,
                        useWorkingDaysOnly: recWorkingOnly,
                        scheduleMode: frequencyChoice === 'monthly' && recMonthlyRule === 'flexible_month' ? 'flexible_period' : recMode,
                        startDate: scheduledDate || todayIso,
                        scheduledTime: scheduledTime || null,
                        deadlineTime: recDeadlineTime || null,
                        endType: recEndType,
                        endDate: recEndDate || null,
                      })}
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">Description</label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={e => setDescription(e.target.value)}
                    placeholder="Optional details or instructions..."
                    className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/40 bg-white text-xs"
                  />
                </div>

                {/* Department, Project, Objectives, KPIs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">Project</label>
                    <select
                      value={projectId}
                      onChange={e => setProjectId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/40 bg-white text-xs"
                    >
                      <option value="">-- None --</option>
                      {tenantProjects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">Department</label>
                    <select
                      value={departmentId}
                      onChange={e => setDepartmentId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/40 bg-white text-xs"
                    >
                      <option value="">-- Optional --</option>
                      {tenantDepartments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  </div>
                  {tenantObjectives.length > 0 && (
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">Objective</label>
                      <select
                        value={objectiveId}
                        onChange={e => setObjectiveId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/40 bg-white text-xs"
                      >
                        <option value="">-- None --</option>
                        {tenantObjectives.map(o => <option key={o.id} value={o.id}>{o.title}</option>)}
                      </select>
                    </div>
                  )}
                  {tenantKpis.length > 0 && (
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">KPI</label>
                      <select
                        value={kpiId}
                        onChange={e => setKpiId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/40 bg-white text-xs"
                      >
                        <option value="">-- None --</option>
                        {tenantKpis.map(k => <option key={k.id} value={k.id}>{k.name}</option>)}
                      </select>
                    </div>
                  )}
                </div>

                {/* Duration, Time, Labels, Approval */}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase text-on-surface-variant">Time:</span>
                    <input
                      type="time"
                      value={scheduledTime}
                      onChange={e => setScheduledTime(e.target.value)}
                      className="px-2 py-1 rounded border border-outline-variant/40 text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase text-on-surface-variant">Est Min:</span>
                    <input
                      type="number"
                      min={0}
                      placeholder="30"
                      value={estimatedMinutes}
                      onChange={e => setEstimatedMinutes(e.target.value)}
                      className="w-16 px-2 py-1 rounded border border-outline-variant/40 text-xs"
                    />
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={requiresApproval}
                      onChange={e => setRequiresApproval(e.target.checked)}
                    />
                    <span>Requires Approval</span>
                  </label>
                </div>

                {tenantLabels.length > 0 && (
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
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            active ? 'bg-primary text-white border-primary' : 'bg-white text-on-surface-variant'
                          }`}
                        >
                          @{lbl.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-error/10 border border-error/20 text-xs text-error font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-outline-variant/20">
            <button
              type="button"
              onClick={closeQuickAdd}
              className="px-4 py-2 rounded-lg border border-outline-variant/40 text-xs font-semibold text-on-surface-variant hover:bg-surface-container"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-primary hover:bg-primary-dark text-white text-xs font-bold disabled:opacity-50 shadow-sm"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Add Task</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
