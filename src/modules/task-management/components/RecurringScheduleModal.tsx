import React, { useState, useMemo, useEffect } from 'react';
import { X, Repeat, Building2, Calendar, Clock, AlertTriangle, Loader2, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useWorkspace } from '../../../context/WorkspaceContext';
import { useModule } from '../../../context/ModuleContext';
import { useTaskData } from '../context/TaskDataContext';
import {
  AssignmentScope,
  RecurrenceFrequency,
  RecurrenceMissedPolicy,
  RecurrenceMonthlyRule,
  RecurrenceScheduleMode,
  TaskPriority,
  TaskRecurrenceRule,
} from '../types';
import { formatRecurrenceSummary, todayInTimezone } from '../utils/recurrenceEngine';

interface RecurringScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingRule?: TaskRecurrenceRule | null;
  defaultFrequency?: 'daily' | 'weekly' | 'monthly';
}

const WEEKDAYS = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 0, label: 'Sun' },
];

export const RecurringScheduleModal: React.FC<RecurringScheduleModalProps> = ({
  isOpen,
  onClose,
  editingRule = null,
  defaultFrequency = 'daily',
}) => {
  const { currentUser } = useAuth();
  const { availableClients } = useWorkspace();
  const { taskCompanyScope, isAllCompaniesMode, isConfigurableModuleEnabled } = useModule();
  const { employees, avencisUsers, departments, projects, createRecurringSchedule, manageScheduleAction } = useTaskData();

  const isSuperAdmin = currentUser?.role === 'super_admin' || Boolean(currentUser?.isAvencisStaff);
  const isManagerOrAdmin = ['super_admin', 'client_admin', 'hr_admin', 'client_manager', 'location_manager'].includes(
    currentUser?.role || ''
  );

  const avencisClient = useMemo(
    () => availableClients.find(c => c.isInternal || c.code === 'AVENCIS') || availableClients[0],
    [availableClients]
  );

  const [clientId, setClientId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignmentScope, setAssignmentScope] = useState<AssignmentScope>('individual');
  const [primaryAssigneeId, setPrimaryAssigneeId] = useState('');
  const [assigneeChoice, setAssigneeChoice] = useState<string>('SELF'); // 'SELF' | 'user:<id>' | 'emp:<id>'
  const [departmentId, setDepartmentId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('p3');
  const [requiresApproval, setRequiresApproval] = useState(false);

  const [frequencyCategory, setFrequencyCategory] = useState<'daily' | 'weekly' | 'monthly'>(defaultFrequency);
  const [dailyMode, setDailyMode] = useState<'every_day' | 'working_days' | 'selected_weekdays' | 'every_n_days'>('every_day');
  const [weeklyMode, setWeeklyMode] = useState<'fixed' | 'flexible_period'>('fixed');
  const [monthlyRule, setMonthlyRule] = useState<RecurrenceMonthlyRule>('specific_date');
  const [intervalValue, setIntervalValue] = useState(1);
  const [weekdays, setWeekdays] = useState<number[]>([1]);
  const [monthDay, setMonthDay] = useState<number>(new Date().getDate());
  const [monthEndPolicy, setMonthEndPolicy] = useState<'clamp_to_last_day' | 'skip_month'>('clamp_to_last_day');
  const [monthOrdinal, setMonthOrdinal] = useState<1 | 2 | 3 | 4 | -1>(1);
  const [monthWeekday, setMonthWeekday] = useState<number>(1);
  const [startDate, setStartDate] = useState(() => todayInTimezone('Asia/Kolkata'));
  const [scheduledTime, setScheduledTime] = useState('');
  const [deadlineTime, setDeadlineTime] = useState('');
  const [endType, setEndType] = useState<'never' | 'on_date' | 'after_occurrences'>('never');
  const [endDate, setEndDate] = useState('');
  const [maxOccurrences, setMaxOccurrences] = useState<number>(12);
  const [missedPolicy, setMissedPolicy] = useState<RecurrenceMissedPolicy>('record_as_missed');
  const [reminderMinutesBefore, setReminderMinutesBefore] = useState<string>('');

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    if (editingRule) {
      setClientId(editingRule.clientId);
      setTitle(editingRule.title);
      setDescription(editingRule.description || '');
      setAssignmentScope(editingRule.assignmentScope);
      setPrimaryAssigneeId(editingRule.primaryAssigneeId || '');
      setDepartmentId(editingRule.departmentId || '');
      setProjectId(editingRule.projectId || '');
      setPriority(editingRule.priority);
      setRequiresApproval(editingRule.requiresApproval);
      setIntervalValue(editingRule.intervalValue || 1);
      setWeekdays(editingRule.weekdays?.length ? editingRule.weekdays : [1]);
      setMonthDay(editingRule.monthDay || 1);
      setMonthEndPolicy(editingRule.monthEndPolicy || 'clamp_to_last_day');
      setMonthOrdinal((editingRule.monthWeekdayOrdinal || 1) as 1 | 2 | 3 | 4 | -1);
      setMonthWeekday(editingRule.monthWeekday ?? 1);
      setStartDate(editingRule.startDate || todayInTimezone(editingRule.timezone));
      setScheduledTime(editingRule.scheduledTime ? editingRule.scheduledTime.slice(0, 5) : '');
      setDeadlineTime(editingRule.deadlineTime ? editingRule.deadlineTime.slice(0, 5) : '');
      setEndType(editingRule.endType);
      setEndDate(editingRule.endDate || '');
      setMaxOccurrences(editingRule.maxOccurrences || 12);
      setMissedPolicy(editingRule.missedPolicy || 'record_as_missed');
      setReminderMinutesBefore(editingRule.reminderMinutesBefore ? String(editingRule.reminderMinutesBefore) : '');

      if (['daily', 'working_days', 'every_n_days'].includes(editingRule.frequency)) {
        setFrequencyCategory('daily');
        if (editingRule.frequency === 'working_days' || editingRule.useWorkingDaysOnly) setDailyMode('working_days');
        else if (editingRule.frequency === 'every_n_days' || editingRule.intervalValue > 1) setDailyMode('every_n_days');
        else if (editingRule.weekdays?.length) setDailyMode('selected_weekdays');
        else setDailyMode('every_day');
      } else if (['weekly', 'every_n_weeks'].includes(editingRule.frequency)) {
        setFrequencyCategory('weekly');
        setWeeklyMode(editingRule.scheduleMode === 'flexible_period' ? 'flexible_period' : 'fixed');
      } else {
        setFrequencyCategory('monthly');
        setMonthlyRule(
          editingRule.scheduleMode === 'flexible_period'
            ? 'flexible_month'
            : editingRule.monthlyRule || 'specific_date'
        );
      }
      return;
    }

    const defClient =
      taskCompanyScope === 'PERSONAL'
        ? (currentUser?.clientId || avencisClient?.id || '')
        : !isAllCompaniesMode && taskCompanyScope !== 'ALL'
        ? taskCompanyScope
        : !isSuperAdmin
        ? currentUser?.clientId || ''
        : (avencisClient?.id || '');
    setClientId(defClient);
    setTitle('');
    setDescription('');
    setAssignmentScope(taskCompanyScope === 'PERSONAL' ? 'personal' : isManagerOrAdmin ? 'individual' : 'personal');
    setPrimaryAssigneeId(currentUser?.employeeId || '');
    setAssigneeChoice('SELF');
    setDepartmentId('');
    setProjectId('');
    setPriority('p3');
    setRequiresApproval(false);
    setFrequencyCategory(defaultFrequency);
    setDailyMode('every_day');
    setWeeklyMode('fixed');
    setMonthlyRule('specific_date');
    setIntervalValue(1);
    setWeekdays([1]);
    setMonthDay(new Date().getDate());
    setMonthEndPolicy('clamp_to_last_day');
    setMonthOrdinal(1);
    setMonthWeekday(1);
    setStartDate(todayInTimezone('Asia/Kolkata'));
    setScheduledTime('');
    setDeadlineTime('');
    setEndType('never');
    setEndDate('');
    setMaxOccurrences(12);
    setMissedPolicy('record_as_missed');
    setReminderMinutesBefore('');
  }, [isOpen, editingRule, defaultFrequency, isAllCompaniesMode, taskCompanyScope, isSuperAdmin, isManagerOrAdmin, currentUser]);

  const tenantEmployees = useMemo(
    () => (clientId ? employees.filter(e => e.client_id === clientId && e.status === 'ACTIVE') : []),
    [employees, clientId]
  );
  const tenantDepartments = useMemo(
    () => (clientId ? departments.filter(d => d.client_id === clientId) : []),
    [departments, clientId]
  );
  const tenantProjects = useMemo(
    () => (clientId ? projects.filter(p => p.clientId === clientId && !p.isArchived) : []),
    [projects, clientId]
  );

  const resolvedFrequency: RecurrenceFrequency = useMemo(() => {
    if (frequencyCategory === 'daily') {
      if (dailyMode === 'working_days') return 'working_days';
      if (dailyMode === 'every_n_days') return 'every_n_days';
      return 'daily';
    }
    if (frequencyCategory === 'weekly') {
      return intervalValue > 1 ? 'every_n_weeks' : 'weekly';
    }
    return 'monthly';
  }, [frequencyCategory, dailyMode, intervalValue]);

  const resolvedScheduleMode: RecurrenceScheduleMode = useMemo(() => {
    if (frequencyCategory === 'weekly' && weeklyMode === 'flexible_period') return 'flexible_period';
    if (frequencyCategory === 'monthly' && monthlyRule === 'flexible_month') return 'flexible_period';
    return 'fixed';
  }, [frequencyCategory, weeklyMode, monthlyRule]);

  const liveSummary = useMemo(
    () =>
      formatRecurrenceSummary({
        frequency: resolvedFrequency,
        intervalValue: Math.max(1, intervalValue),
        weekdays:
          frequencyCategory === 'daily' && dailyMode === 'selected_weekdays'
            ? weekdays
            : frequencyCategory === 'weekly' && weeklyMode === 'fixed'
            ? weekdays
            : undefined,
        monthDay: frequencyCategory === 'monthly' ? monthDay : null,
        monthlyRule: frequencyCategory === 'monthly' ? monthlyRule : undefined,
        monthEndPolicy,
        monthWeekdayOrdinal: frequencyCategory === 'monthly' && monthlyRule === 'nth_weekday' ? monthOrdinal : null,
        monthWeekday: frequencyCategory === 'monthly' && monthlyRule === 'nth_weekday' ? monthWeekday : null,
        useWorkingDaysOnly: frequencyCategory === 'daily' && dailyMode === 'working_days',
        scheduleMode: resolvedScheduleMode,
        startDate,
        scheduledTime: scheduledTime || null,
        deadlineTime: deadlineTime || null,
        endType,
        endDate: endType === 'on_date' ? endDate : null,
        maxOccurrences: endType === 'after_occurrences' ? maxOccurrences : null,
      }),
    [
      resolvedFrequency,
      intervalValue,
      frequencyCategory,
      dailyMode,
      weeklyMode,
      weekdays,
      monthDay,
      monthlyRule,
      monthEndPolicy,
      monthOrdinal,
      monthWeekday,
      resolvedScheduleMode,
      startDate,
      scheduledTime,
      deadlineTime,
      endType,
      endDate,
      maxOccurrences,
    ]
  );

  if (!isOpen) return null;

  const toggleWeekday = (dayVal: number) => {
    setWeekdays(prev => {
      if (prev.includes(dayVal)) {
        return prev.length > 1 ? prev.filter(d => d !== dayVal) : prev;
      }
      return [...prev, dayVal];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!clientId) {
      setErrorMsg('Please select a destination company.');
      return;
    }
    if (!title.trim()) {
      setErrorMsg('Responsibility title is required.');
      return;
    }
    const isTargetClientInternal = Boolean(avencisClient && clientId === avencisClient.id);
    const isClientTasksEnabled = clientId ? isConfigurableModuleEnabled(clientId, 'task_management') : false;

    const resolvedContextType =
      assignmentScope === 'personal' ? 'personal' : isTargetClientInternal ? 'avencis' : 'client';
    let resolvedEmpId: string | null = primaryAssigneeId || null;
    let resolvedUserId: string | null = currentUser?.id || null;

    if (assignmentScope === 'personal') {
      resolvedEmpId = currentUser?.employeeId || null;
      resolvedUserId = currentUser?.id || null;
    } else if (assignmentScope === 'individual') {
      if (assigneeChoice === 'SELF') {
        resolvedEmpId = currentUser?.employeeId || null;
        resolvedUserId = currentUser?.id || null;
      } else if (assigneeChoice.startsWith('user:')) {
        const uid = assigneeChoice.slice(5);
        const u = avencisUsers.find(x => x.id === uid);
        resolvedUserId = uid;
        resolvedEmpId = u?.employeeId || null;
      } else if (assigneeChoice.startsWith('emp:')) {
        resolvedEmpId = assigneeChoice.slice(4);
        resolvedUserId = null;
      }
      if (!resolvedEmpId && !resolvedUserId) {
        setErrorMsg('Please select an assignee or change assignment target.');
        return;
      }
    } else {
      resolvedEmpId = null;
      resolvedUserId = null;
    }

    const activeWeekdays =
      (frequencyCategory === 'daily' && dailyMode === 'selected_weekdays') ||
      (frequencyCategory === 'weekly' && weeklyMode === 'fixed')
        ? weekdays
        : undefined;

    if (editingRule) {
      setIsSaving(true);
      const res = await manageScheduleAction(editingRule.id, 'edit_schedule', {
        title: title.trim(),
        description,
        assignment_scope: assignmentScope,
        primary_assignee_id: resolvedEmpId,
        assignee_user_id: resolvedUserId,
        department_id: departmentId || null,
        project_id: projectId || null,
        priority,
        requires_approval: requiresApproval,
        frequency: resolvedFrequency,
        interval_value: Math.max(1, intervalValue),
        schedule_mode: resolvedScheduleMode,
        monthly_rule: frequencyCategory === 'monthly' ? monthlyRule : 'specific_date',
        month_day: frequencyCategory === 'monthly' ? monthDay : null,
        month_weekday_ordinal: frequencyCategory === 'monthly' && monthlyRule === 'nth_weekday' ? monthOrdinal : null,
        month_weekday: frequencyCategory === 'monthly' && monthlyRule === 'nth_weekday' ? monthWeekday : null,
        weekdays: activeWeekdays || null,
        use_working_days_only: frequencyCategory === 'daily' && dailyMode === 'working_days',
        month_end_policy: monthEndPolicy,
        missed_policy: missedPolicy,
        scheduled_time: scheduledTime || null,
        deadline_time: deadlineTime || null,
        end_type: endType,
        end_date: endType === 'on_date' ? endDate || null : null,
        max_occurrences: endType === 'after_occurrences' ? maxOccurrences : null,
        rule_summary: liveSummary,
      });
      setIsSaving(false);
      if (!res.success) {
        setErrorMsg(res.error || 'Could not update recurring schedule.');
        return;
      }
      onClose();
      return;
    }

    setIsSaving(true);
    const assignedClientEmp = assigneeChoice.startsWith('emp:') && !isTargetClientInternal && isClientTasksEnabled;
    const effVisibility =
      resolvedContextType === 'personal'
        ? 'private_personal'
        : resolvedContextType === 'avencis'
        ? 'avencis_internal'
        : assignedClientEmp || !isSuperAdmin || assignmentScope === 'company' || assignmentScope === 'department'
        ? (assignmentScope === 'department' ? 'department' : 'client_visible')
        : 'avencis_internal';

    const res = await createRecurringSchedule({
      clientId,
      contextType: resolvedContextType,
      assigneeUserId: resolvedUserId,
      title: title.trim(),
      description,
      assignmentScope,
      primaryAssigneeId: resolvedEmpId,
      departmentId: departmentId || null,
      projectId: projectId || null,
      priority,
      visibility: effVisibility,
      requiresApproval,
      frequency: resolvedFrequency,
      intervalValue: Math.max(1, intervalValue),
      weekdays: activeWeekdays,
      monthDay: frequencyCategory === 'monthly' ? monthDay : null,
      monthlyRule: frequencyCategory === 'monthly' ? monthlyRule : 'specific_date',
      monthEndPolicy,
      monthWeekdayOrdinal: frequencyCategory === 'monthly' && monthlyRule === 'nth_weekday' ? monthOrdinal : null,
      monthWeekday: frequencyCategory === 'monthly' && monthlyRule === 'nth_weekday' ? monthWeekday : null,
      useWorkingDaysOnly: frequencyCategory === 'daily' && dailyMode === 'working_days',
      scheduleMode: resolvedScheduleMode,
      startDate,
      scheduledTime: scheduledTime || null,
      deadlineTime: deadlineTime || null,
      endType,
      endDate: endType === 'on_date' ? endDate || null : null,
      maxOccurrences: endType === 'after_occurrences' ? maxOccurrences : null,
      missedPolicy,
      reminderMinutesBefore: reminderMinutesBefore ? parseInt(reminderMinutesBefore, 10) : null,
      timezone: 'Asia/Kolkata',
    });
    setIsSaving(false);
    if (!res.success) {
      setErrorMsg(res.error || 'Failed to save recurring responsibility.');
      return;
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl shadow-elevated border border-outline-variant/40 max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-surface-container-high flex items-center justify-between bg-surface-container-lowest">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
              <Repeat className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-serif font-bold text-primary">
                {editingRule ? 'Edit Recurring Schedule' : 'New Permanent Recurring To-Do'}
              </h2>
              <p className="text-[11px] text-on-surface-variant">
                Defines an ongoing responsibility that repeats automatically until stopped.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container-high"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Frequency Selector Tabs */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-on-surface-variant mb-1.5">
              Recurrence Cadence
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['daily', 'weekly', 'monthly'] as const).map(cat => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFrequencyCategory(cat)}
                  className={`py-2 px-3 rounded-lg text-xs font-bold capitalize border transition-colors ${
                    frequencyCategory === cat
                      ? 'bg-primary text-white border-primary shadow-sm'
                      : 'bg-surface-container-lowest text-on-surface border-outline-variant/50 hover:bg-surface-container-low'
                  }`}
                >
                  {cat} Routine
                </button>
              ))}
            </div>
          </div>

          {/* Core Identity & Company */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-on-surface mb-1">Responsibility Title *</label>
              <input
                type="text"
                required
                value={title}
                onChange={e => setTitle(e.target.value)}
                placeholder="e.g., Check daily sales report / Call key client / Review monthly expenses"
                className="w-full px-3 py-2 rounded-lg border border-outline-variant/60 text-sm focus:outline-none focus:ring-2 focus:ring-accent/30"
              />
            </div>

            <div className="sm:col-span-2">
              <textarea
                rows={2}
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="Standard operating notes or checklist expectations (optional)..."
                className="w-full px-3 py-2 rounded-lg border border-outline-variant/60 text-xs focus:outline-none focus:ring-2 focus:ring-accent/30"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1 flex items-center gap-1">
                <Building2 className="w-3.5 h-3.5 text-primary" />
                <span>Company *</span>
              </label>
              <select
                value={clientId}
                disabled={!isSuperAdmin || Boolean(editingRule)}
                onChange={e => {
                  setClientId(e.target.value);
                  setPrimaryAssigneeId('');
                  setDepartmentId('');
                  setProjectId('');
                }}
                className="w-full px-2.5 py-2 rounded-lg border border-outline-variant/60 text-xs bg-white disabled:bg-surface-container-low"
              >
                <option value="">Select company...</option>
                {availableClients.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">Assignment Target</label>
              <select
                value={assignmentScope}
                disabled={!isManagerOrAdmin}
                onChange={e => setAssignmentScope(e.target.value as AssignmentScope)}
                className="w-full px-2.5 py-2 rounded-lg border border-outline-variant/60 text-xs bg-white disabled:bg-surface-container-low"
              >
                <option value="individual">Specific Employee / Manager</option>
                {isManagerOrAdmin && <option value="department">Department Responsibility</option>}
                {isManagerOrAdmin && <option value="company">Company-Level Responsibility</option>}
                <option value="personal">Personal Work Routine</option>
              </select>
            </div>

            {assignmentScope === 'individual' && (
              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1">Assigned Employee / Manager *</label>
                <select
                  value={assigneeChoice}
                  onChange={e => setAssigneeChoice(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-outline-variant/60 text-xs bg-white"
                >
                  <option value="SELF">Myself ({currentUser?.fullName || 'Me'})</option>
                  {isSuperAdmin && avencisUsers.filter(u => u.id !== currentUser?.id).length > 0 && (
                    <optgroup label="Avencis Team (Cross-Client Eligible)">
                      {avencisUsers
                        .filter(u => u.id !== currentUser?.id)
                        .map(u => (
                          <option key={u.id} value={`user:${u.id}`}>
                            {u.fullName}
                          </option>
                        ))}
                    </optgroup>
                  )}
                  {clientId && isConfigurableModuleEnabled(clientId, 'task_management') && tenantEmployees.length > 0 && (
                    <optgroup label="Client Employees">
                      {tenantEmployees.map(emp => (
                        <option key={emp.id} value={`emp:${emp.id}`}>
                          {emp.first_name} {emp.last_name} ({emp.designation})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">Department</label>
              <select
                value={departmentId}
                onChange={e => setDepartmentId(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-outline-variant/60 text-xs bg-white"
              >
                <option value="">All / Optional</option>
                {tenantDepartments.map(d => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">Project (Optional)</label>
              <select
                value={projectId}
                onChange={e => setProjectId(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-outline-variant/60 text-xs bg-white"
              >
                <option value="">Standalone Routine</option>
                {tenantProjects.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">Priority</label>
              <select
                value={priority}
                onChange={e => setPriority(e.target.value as TaskPriority)}
                className="w-full px-2.5 py-2 rounded-lg border border-outline-variant/60 text-xs bg-white"
              >
                <option value="p1">P1 — Urgent</option>
                <option value="p2">P2 — High</option>
                <option value="p3">P3 — Medium</option>
                <option value="p4">P4 — Low</option>
              </select>
            </div>
          </div>

          {/* Cadence Configuration Box */}
          <div className="p-3.5 rounded-xl bg-surface-container-lowest border border-surface-container-high space-y-3">
            {frequencyCategory === 'daily' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: 'every_day', label: 'Every Day' },
                    { id: 'working_days', label: 'Working Days' },
                    { id: 'selected_weekdays', label: 'Custom Days' },
                    { id: 'every_n_days', label: 'Every N Days' },
                  ].map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDailyMode(opt.id as any)}
                      className={`py-1.5 px-2.5 rounded-lg text-[11px] font-semibold border ${
                        dailyMode === opt.id
                          ? 'bg-accent text-white border-accent'
                          : 'bg-white text-on-surface border-outline-variant/50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {dailyMode === 'working_days' && (
                  <p className="text-[11px] text-on-surface-variant">
                    Automatically respects company weekly-off days and statutory holidays.
                  </p>
                )}
                {dailyMode === 'selected_weekdays' && (
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAYS.map(w => (
                      <button
                        key={w.value}
                        type="button"
                        onClick={() => toggleWeekday(w.value)}
                        className={`px-2.5 py-1 rounded-md text-xs font-bold border ${
                          weekdays.includes(w.value)
                            ? 'bg-primary text-white border-primary'
                            : 'bg-white text-on-surface-variant border-outline-variant/60'
                        }`}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>
                )}
                {dailyMode === 'every_n_days' && (
                  <div className="flex items-center gap-2 text-xs">
                    <span>Repeat every</span>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={intervalValue}
                      onChange={e => setIntervalValue(Math.max(1, Number(e.target.value)))}
                      className="w-20 px-2 py-1 rounded-md border border-outline-variant/60 bg-white"
                    />
                    <span>days</span>
                  </div>
                )}
              </div>
            )}

            {frequencyCategory === 'weekly' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setWeeklyMode('fixed')}
                    className={`p-2.5 rounded-lg text-left border ${
                      weeklyMode === 'fixed'
                        ? 'bg-primary/5 border-primary text-primary'
                        : 'bg-white border-outline-variant/50 text-on-surface'
                    }`}
                  >
                    <div className="text-xs font-bold">Fixed Weekday(s)</div>
                    <div className="text-[11px] text-on-surface-variant">e.g. Call Mr. X every Monday</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWeeklyMode('flexible_period')}
                    className={`p-2.5 rounded-lg text-left border ${
                      weeklyMode === 'flexible_period'
                        ? 'bg-primary/5 border-primary text-primary'
                        : 'bg-white border-outline-variant/50 text-on-surface'
                    }`}
                  >
                    <div className="text-xs font-bold">Flexible Once Per Week</div>
                    <div className="text-[11px] text-on-surface-variant">Complete once on any day during the week</div>
                  </button>
                </div>

                {weeklyMode === 'fixed' && (
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAYS.map(w => (
                      <button
                        key={w.value}
                        type="button"
                        onClick={() => toggleWeekday(w.value)}
                        className={`px-2.5 py-1 rounded-md text-xs font-bold border ${
                          weekdays.includes(w.value)
                            ? 'bg-primary text-white border-primary'
                            : 'bg-white text-on-surface-variant border-outline-variant/60'
                        }`}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-2 text-xs">
                  <span>Every</span>
                  <input
                    type="number"
                    min={1}
                    max={52}
                    value={intervalValue}
                    onChange={e => setIntervalValue(Math.max(1, Number(e.target.value)))}
                    className="w-16 px-2 py-1 rounded-md border border-outline-variant/60 bg-white"
                  />
                  <span>week(s)</span>
                </div>
              </div>
            )}

            {frequencyCategory === 'monthly' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-on-surface-variant mb-1">Monthly Rule</label>
                    <select
                      value={monthlyRule}
                      onChange={e => setMonthlyRule(e.target.value as RecurrenceMonthlyRule)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/60 text-xs bg-white"
                    >
                      <option value="specific_date">Specific Date of Month (1–31)</option>
                      <option value="first_day">First Day of Every Month</option>
                      <option value="last_day">Last Day of Every Month</option>
                      <option value="first_working_day">First Working Day of Month</option>
                      <option value="last_working_day">Last Working Day of Month</option>
                      <option value="nth_weekday">Relative Weekday (e.g., 1st Monday)</option>
                      <option value="flexible_month">Flexible Once Per Month</option>
                    </select>
                  </div>

                  {monthlyRule === 'specific_date' && (
                    <div>
                      <label className="block text-[11px] font-bold text-on-surface-variant mb-1">Day of Month</label>
                      <input
                        type="number"
                        min={1}
                        max={31}
                        value={monthDay}
                        onChange={e => setMonthDay(Math.min(31, Math.max(1, Number(e.target.value))))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/60 text-xs bg-white"
                      />
                    </div>
                  )}

                  {monthlyRule === 'nth_weekday' && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-bold text-on-surface-variant mb-1">Week</label>
                        <select
                          value={monthOrdinal}
                          onChange={e => setMonthOrdinal(Number(e.target.value) as 1 | 2 | 3 | 4 | -1)}
                          className="w-full px-2 py-1.5 rounded-lg border border-outline-variant/60 text-xs bg-white"
                        >
                          <option value={1}>1st</option>
                          <option value={2}>2nd</option>
                          <option value={3}>3rd</option>
                          <option value={4}>4th</option>
                          <option value={-1}>Last</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-on-surface-variant mb-1">Weekday</label>
                        <select
                          value={monthWeekday}
                          onChange={e => setMonthWeekday(Number(e.target.value))}
                          className="w-full px-2 py-1.5 rounded-lg border border-outline-variant/60 text-xs bg-white"
                        >
                          {WEEKDAYS.map(w => (
                            <option key={w.value} value={w.value}>
                              {w.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                </div>

                {monthlyRule === 'specific_date' && monthDay >= 29 && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                    <span>Month-end rule for days 29–31 (e.g., February):</span>
                    <select
                      value={monthEndPolicy}
                      onChange={e => setMonthEndPolicy(e.target.value as 'clamp_to_last_day' | 'skip_month')}
                      className="px-2 py-1 rounded border border-amber-300 bg-white text-xs font-semibold"
                    >
                      <option value="clamp_to_last_day">Use last valid day of month (Recommended)</option>
                      <option value="skip_month">Skip months without day {monthDay}</option>
                    </select>
                  </div>
                )}

                <div className="flex items-center gap-2 text-xs">
                  <span>Every</span>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={intervalValue}
                    onChange={e => setIntervalValue(Math.max(1, Number(e.target.value)))}
                    className="w-16 px-2 py-1 rounded-md border border-outline-variant/60 bg-white"
                  />
                  <span>month(s)</span>
                </div>
              </div>
            )}

            {/* Schedule Window, Times, End Condition & Missed Policy */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-surface-container-high">
              <div>
                <label className="block text-[11px] font-bold text-on-surface-variant mb-1 flex items-center gap-1">
                  <Calendar className="w-3 h-3" /> Start Date
                </label>
                <input
                  type="date"
                  value={startDate}
                  disabled={Boolean(editingRule)}
                  onChange={e => setStartDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/60 text-xs bg-white disabled:bg-surface-container-low"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-on-surface-variant mb-1 flex items-center gap-1">
                  <Clock className="w-3 h-3" /> Scheduled Time
                </label>
                <input
                  type="time"
                  value={scheduledTime}
                  onChange={e => setScheduledTime(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/60 text-xs bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-on-surface-variant mb-1 flex items-center gap-1">
                  <Clock className="w-3 h-3" /> Period Deadline Time
                </label>
                <input
                  type="time"
                  value={deadlineTime}
                  onChange={e => setDeadlineTime(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/60 text-xs bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-on-surface-variant mb-1">End Condition</label>
                <select
                  value={endType}
                  onChange={e => setEndType(e.target.value as 'never' | 'on_date' | 'after_occurrences')}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/60 text-xs bg-white"
                >
                  <option value="never">Repeat indefinitely until manually stopped</option>
                  <option value="on_date">Stop after specific end date</option>
                  <option value="after_occurrences">Stop after N occurrences</option>
                </select>
              </div>
              {endType === 'on_date' && (
                <div>
                  <label className="block text-[11px] font-bold text-on-surface-variant mb-1">End Date</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={e => setEndDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/60 text-xs bg-white"
                  />
                </div>
              )}
              {endType === 'after_occurrences' && (
                <div>
                  <label className="block text-[11px] font-bold text-on-surface-variant mb-1">Max Occurrences</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={maxOccurrences}
                    onChange={e => setMaxOccurrences(Math.max(1, Number(e.target.value)))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/60 text-xs bg-white"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-on-surface-variant mb-1">Missed Occurrence Policy</label>
                <select
                  value={missedPolicy}
                  onChange={e => setMissedPolicy(e.target.value as RecurrenceMissedPolicy)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/60 text-xs bg-white"
                >
                  <option value="record_as_missed">Record as Missed & create next occurrence (Default)</option>
                  <option value="carry_forward">Carry Forward overdue + create next occurrence</option>
                  <option value="require_completion">Require completion before generating next</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-on-surface cursor-pointer">
                <input
                  type="checkbox"
                  checked={requiresApproval}
                  onChange={e => setRequiresApproval(e.target.checked)}
                  className="rounded border-outline-variant"
                />
                <ShieldCheck className="w-3.5 h-3.5 text-secondary" />
                <span>Require managerial approval per occurrence</span>
              </label>

              <div className="flex items-center gap-2 text-xs">
                <span className="text-on-surface-variant font-semibold">Remind before (min):</span>
                <input
                  type="number"
                  min={5}
                  max={1440}
                  placeholder="30"
                  value={reminderMinutesBefore}
                  onChange={e => setReminderMinutesBefore(e.target.value)}
                  className="w-20 px-2 py-1 rounded-md border border-outline-variant/60 bg-white text-xs"
                />
              </div>
            </div>
          </div>

          {/* Human-Readable Summary Preview */}
          <div className="p-3 rounded-xl bg-primary/5 border border-primary/20 flex items-start gap-2.5">
            <Repeat className="w-4 h-4 text-primary shrink-0 mt-0.5" />
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-primary">
                Schedule Preview
              </div>
              <div className="text-xs font-semibold text-on-surface mt-0.5">{liveSummary}</div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-surface-container-high">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-outline-variant/60 text-xs font-semibold text-on-surface hover:bg-surface-container-low"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="flex items-center gap-2 px-5 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold shadow-sm disabled:opacity-60"
            >
              {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{editingRule ? 'Save Recurring Schedule' : 'Create Recurring Responsibility'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
