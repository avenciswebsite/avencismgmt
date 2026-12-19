import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  CheckCircle2,
  Circle,
  Plus,
  Paperclip,
  MessageSquare,
  GitBranch,
  Bell,
  Clock,
  Calendar,
  Flag,
  Trash2,
  Copy,
  Archive,
  ShieldCheck,
  Send,
  Mic,
  Square,
  Download,
  History,
  AlertTriangle,
  ExternalLink,
  Loader2,
  Repeat,
  PauseCircle,
  PlayCircle,
  StopCircle,
  SkipForward,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useModule } from '../../../context/ModuleContext';
import { useTaskData } from '../context/TaskDataContext';
import {
  taskApprovalService,
  taskCollaborationService,
  taskNotificationAnalyticsService,
  taskService,
} from '../services';
import {
  TaskActivityLog,
  TaskAttachment,
  TaskChecklistItem,
  TaskComment,
  TaskDependency,
  TaskPriority,
  TaskReminder,
  TaskStatusKey,
} from '../types';
import { PriorityBadge, StatusBadge } from './PriorityBadge';
import {
  canUserEditTask,
  canUserManageRecurringSchedule,
  canUserReassignTask,
  isTaskOverdue,
} from '../permissions/taskPermissions';
import { sanitizeAndFormatComment } from '../utils/sanitize';
import { formatRecurrenceSummary } from '../utils/recurrenceEngine';
import { RecurringScheduleModal } from './RecurringScheduleModal';

export const TaskDetailDrawer: React.FC = () => {
  const { currentUser } = useAuth();
  const { openQuickAdd } = useModule();
  const {
    tasks,
    projects,
    objectives,
    kpis,
    labels,
    employees,
    departments,
    occurrences,
    moduleSettings,
    selectedTaskId,
    closeTaskDetail,
    openTaskDetail,
    updateTask,
    toggleCompleteTask,
    skipOccurrence,
    manageScheduleAction,
    editSingleOccurrence,
    refreshAll,
  } = useTaskData();

  const task = useMemo(() => tasks.find(t => t.id === selectedTaskId) || null, [tasks, selectedTaskId]);

  const [activeTab, setActiveTab] = useState<'details' | 'history' | 'comments' | 'files' | 'activity'>('details');
  const [editScope, setEditScope] = useState<'single' | 'future'>('single');
  const [showEditRuleModal, setShowEditRuleModal] = useState(false);
  const [skipReasonInput, setSkipReasonInput] = useState('');
  const [showSkipPrompt, setShowSkipPrompt] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');
  const [checklists, setChecklists] = useState<TaskChecklistItem[]>([]);
  const [newCheckItem, setNewCheckItem] = useState('');
  const [dependencies, setDependencies] = useState<TaskDependency[]>([]);
  const [depTargetId, setDepTargetId] = useState('');
  const [depType, setDepType] = useState<TaskDependency['dependencyType']>('blocked_by');
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [attachments, setAttachments] = useState<TaskAttachment[]>([]);
  const [reminders, setReminders] = useState<TaskReminder[]>([]);
  const [activity, setActivity] = useState<TaskActivityLog[]>([]);
  const [reminderAt, setReminderAt] = useState('');
  const [reminderChannel, setReminderChannel] = useState<'in_app' | 'email' | 'push'>('in_app');
  const [reminderUrgent, setReminderUrgent] = useState(false);

  // Extension request & Approval submission
  const [showExtForm, setShowExtForm] = useState(false);
  const [extDeadline, setExtDeadline] = useState('');
  const [extReason, setExtReason] = useState('');
  const [approvalNotes, setApprovalNotes] = useState('');

  // Voice note recording
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [mediaRecorder, setMediaRecorder] = useState<MediaRecorder | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (!task) return;
    setTitleDraft(task.title);
    setDescDraft(task.description || '');
    setFeedback(null);
    setShowExtForm(false);

    let mounted = true;
    Promise.all([
      taskService.getChecklistItems(task.id),
      taskService.getDependencies(task.id),
      taskCollaborationService.getComments({ taskId: task.id }),
      taskCollaborationService.getAttachments({ taskId: task.id }),
      taskNotificationAnalyticsService.getRemindersForTask(task.id),
      taskCollaborationService.getActivityLogs({ clientId: task.clientId, entityId: task.id }),
    ]).then(([cliRes, depRes, cmtRes, attRes, remRes, actRes]) => {
      if (!mounted) return;
      setChecklists(cliRes.data || []);
      setDependencies(depRes.data || []);
      setComments(cmtRes.data || []);
      setAttachments(attRes.data || []);
      setReminders(remRes.data || []);
      setActivity(actRes.data || []);
    });
    return () => {
      mounted = false;
    };
  }, [task?.id]);

  if (!task) return null;

  const canEdit = canUserEditTask(currentUser, task, moduleSettings);
  const canReassign = canUserReassignTask(currentUser, task, moduleSettings);
  const canManageSchedule = canUserManageRecurringSchedule(currentUser, task.recurrenceRule);
  const overdue = isTaskOverdue(task);
  const ruleOccurrences = useMemo(() => {
    if (!task.recurrenceRuleId) return [];
    return occurrences
      .filter(o => o.recurrenceRuleId === task.recurrenceRuleId)
      .sort((a, b) => b.occurrenceDate.localeCompare(a.occurrenceDate) || b.occurrenceIndex - a.occurrenceIndex);
  }, [occurrences, task.recurrenceRuleId]);

  const subtasks = tasks.filter(t => t.parentTaskId === task.id && !t.isDeleted);
  const tenantEmployees = employees.filter(e => e.client_id === task.clientId && e.status === 'ACTIVE');
  const tenantProjects = projects.filter(p => p.clientId === task.clientId);
  const tenantDepts = departments.filter(d => d.client_id === task.clientId);
  const tenantObjectives = objectives.filter(o => o.clientId === task.clientId);
  const tenantKpis = kpis.filter(k => k.clientId === task.clientId);
  const tenantLabels = labels.filter(l => l.clientId === task.clientId);
  const otherTenantTasks = tasks.filter(t => t.clientId === task.clientId && t.id !== task.id && !t.isDeleted);

  const unfinishedBlockers = dependencies.filter(
    d => d.dependencyType === 'blocked_by' && !d.overrideAllowed && d.targetTaskStatus !== 'completed'
  );

  const handleSaveField = async (patch: any, label?: string) => {
    setFeedback(null);
    if (task.recurrenceRuleId && editScope === 'future' && canManageSchedule) {
      const rulePayload: Record<string, any> = {};
      if (patch.title !== undefined) rulePayload.title = patch.title;
      if (patch.description !== undefined) rulePayload.description = patch.description;
      if (patch.primaryAssigneeId !== undefined) rulePayload.primary_assignee_id = patch.primaryAssigneeId;
      if (patch.departmentId !== undefined) rulePayload.department_id = patch.departmentId;
      if (patch.projectId !== undefined) rulePayload.project_id = patch.projectId;
      if (patch.priority !== undefined) rulePayload.priority = patch.priority;
      if (patch.scheduledTime !== undefined) rulePayload.scheduled_time = patch.scheduledTime;
      if (Object.keys(rulePayload).length > 0) {
        const sRes = await manageScheduleAction(task.recurrenceRuleId, 'edit_schedule', rulePayload);
        if (!sRes.success) {
          setFeedback({ type: 'error', message: sRes.error || 'Failed to update schedule.' });
        } else {
          setFeedback({ type: 'success', message: 'Updated recurring schedule & future occurrences.' });
        }
        return;
      }
    }
    if (task.recurrenceRuleId && (patch.title !== undefined || patch.description !== undefined || patch.primaryAssigneeId !== undefined || patch.scheduledDate !== undefined || patch.scheduledTime !== undefined || patch.priority !== undefined)) {
      const eRes = await editSingleOccurrence(task.id, task.occurrenceId, patch);
      if (!eRes.success) {
        setFeedback({ type: 'error', message: eRes.error || 'Failed to update occurrence.' });
      } else {
        setFeedback({ type: 'success', message: 'Updated this occurrence only. Schedule rules unchanged.' });
      }
      return;
    }
    const res = await updateTask(task.id, { ...patch, expectedVersion: task.version }, label);
    if (!res.success) {
      setFeedback({ type: 'error', message: res.error || 'Failed to update task.' });
    }
  };

  const handleAddChecklist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCheckItem.trim()) return;
    const res = await taskService.addChecklistItem(task.clientId, task.id, newCheckItem);
    if (res.success && res.data) {
      setChecklists(prev => [...prev, res.data!]);
      setNewCheckItem('');
    }
  };

  const handleAddDependency = async () => {
    if (!depTargetId) return;
    setFeedback(null);
    const res = await taskService.addDependency({
      clientId: task.clientId,
      sourceTaskId: task.id,
      targetTaskId: depTargetId,
      dependencyType: depType,
    });
    if (!res.success) {
      setFeedback({ type: 'error', message: res.error?.message || 'Unable to add dependency.' });
      return;
    }
    if (res.data) setDependencies(prev => [...prev, res.data!]);
    setDepTargetId('');
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim() || !currentUser) return;
    const mentionMatches = Array.from(newComment.matchAll(/@([A-Za-z0-9_.-]+)/g)).map(m => ({
      userId: currentUser.id,
      name: m[1],
    }));
    const res = await taskCollaborationService.addComment({
      clientId: task.clientId,
      taskId: task.id,
      authorUserId: currentUser.id,
      authorName: currentUser.fullName,
      body: newComment,
      mentions: mentionMatches,
    });
    if (res.success && res.data) {
      setComments(prev => [...prev, res.data!]);
      setNewComment('');
    } else {
      setFeedback({ type: 'error', message: res.error?.message || 'Failed to post comment.' });
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>, isEvidence = false) => {
    const file = e.target.files?.[0];
    if (!file || !currentUser) return;
    setIsBusy(true);
    setFeedback(null);
    const res = await taskCollaborationService.uploadAttachment({
      clientId: task.clientId,
      taskId: task.id,
      file,
      isCompletionEvidence: isEvidence,
      uploadedByUserId: currentUser.id,
      uploadedByName: currentUser.fullName,
      maxFileSizeMb: moduleSettings?.maxAttachmentSizeMb || 10,
    });
    setIsBusy(false);
    e.target.value = '';
    if (!res.success) {
      setFeedback({ type: 'error', message: res.error?.message || 'File upload failed.' });
      return;
    }
    if (res.data) setAttachments(prev => [res.data!, ...prev]);
    setFeedback({ type: 'success', message: `${file.name} attached securely.` });
  };

  const handleToggleVoiceRecord = async () => {
    if (isRecordingVoice && mediaRecorder) {
      mediaRecorder.stop();
      setIsRecordingVoice(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setFeedback({ type: 'error', message: 'Microphone recording is not supported in this browser.' });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = ev => chunks.push(ev.data);
      recorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunks, { type: 'audio/webm' });
        const file = new File([blob], `voice_note_${Date.now()}.webm`, { type: 'audio/webm' });
        if (currentUser) {
          const res = await taskCollaborationService.uploadAttachment({
            clientId: task.clientId,
            taskId: task.id,
            file,
            uploadedByUserId: currentUser.id,
            uploadedByName: currentUser.fullName,
          });
          if (res.success && res.data) {
            setAttachments(prev => [res.data!, ...prev]);
            setFeedback({ type: 'success', message: 'Voice note saved.' });
          }
        }
      };
      recorder.start();
      setMediaRecorder(recorder);
      setIsRecordingVoice(true);
    } catch {
      setFeedback({ type: 'error', message: 'Microphone access denied.' });
    }
  };

  const handleAddReminder = async () => {
    if (!reminderAt || !currentUser) return;
    const res = await taskNotificationAnalyticsService.createReminder({
      clientId: task.clientId,
      taskId: task.id,
      userId: currentUser.id,
      reminderType: reminderUrgent ? 'urgent' : 'scheduled',
      remindAt: new Date(reminderAt).toISOString(),
      isUrgent: reminderUrgent,
      channel: reminderChannel,
    });
    if (res.success && res.data) {
      setReminders(prev => [...prev, res.data!]);
      setReminderAt('');
      if (res.data.deliveryStatus === 'deferred') {
        setFeedback({ type: 'error', message: res.data.lastError || 'External channel unconfigured.' });
      }
    }
  };

  const handleSubmitForApproval = async () => {
    if (!currentUser) return;
    setIsBusy(true);
    const res = await taskApprovalService.submitForApproval({
      clientId: task.clientId,
      taskId: task.id,
      submittedByUserId: currentUser.id,
      submittedByName: currentUser.fullName,
      submissionNotes: approvalNotes,
      evidenceAttachmentId: attachments.find(a => a.isCompletionEvidence)?.id || null,
    });
    setIsBusy(false);
    if (!res.success) {
      setFeedback({ type: 'error', message: res.error?.message || 'Failed to submit for approval.' });
      return;
    }
    setApprovalNotes('');
    setFeedback({ type: 'success', message: 'Submitted for managerial review.' });
    await refreshAll();
  };

  const handleRequestExtension = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !extDeadline || !extReason.trim()) return;
    const res = await taskService.requestDeadlineExtension({
      clientId: task.clientId,
      taskId: task.id,
      requestedByUserId: currentUser.id,
      requestedByName: currentUser.fullName,
      currentDeadline: task.hardDeadline,
      requestedDeadline: new Date(extDeadline).toISOString(),
      reason: extReason,
    });
    if (res.success) {
      setShowExtForm(false);
      setExtReason('');
      setFeedback({ type: 'success', message: 'Deadline extension request submitted.' });
    } else {
      setFeedback({ type: 'error', message: res.error?.message || 'Failed to submit request.' });
    }
  };

  const completedChecklist = checklists.filter(c => c.isCompleted).length;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-primary-dark/40 backdrop-blur-xs">
      <div className="w-full lg:max-w-2xl bg-surface-container-lowest h-full flex flex-col shadow-elevated border-l border-surface-container-high overflow-hidden">
        {/* Top Bar */}
        <div className="px-5 py-3.5 border-b border-surface-container-high bg-surface-container-low flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={async () => {
                const res = await toggleCompleteTask(task);
                if (res.feedbackMessage) {
                  setFeedback({ type: 'success', message: res.feedbackMessage });
                } else if (!res.success && res.error) {
                  setFeedback({ type: 'error', message: res.error });
                }
              }}
              disabled={!canEdit}
              className="text-primary hover:text-accent transition-colors shrink-0"
              title={
                task.recurrenceRuleId
                  ? task.statusKey === 'completed'
                    ? 'Reopen this occurrence'
                    : 'Complete this occurrence only'
                  : task.statusKey === 'completed'
                  ? 'Reopen task'
                  : 'Complete task'
              }
            >
              {task.statusKey === 'completed' ? (
                <CheckCircle2 className="w-5 h-5 text-success" />
              ) : (
                <Circle className="w-5 h-5" />
              )}
            </button>
            <span className="px-2 py-0.5 rounded bg-primary/10 text-primary font-mono text-[11px] font-bold shrink-0">
              {task.taskRef}
            </span>
            <span className="text-xs font-semibold text-on-surface-variant truncate">
              {task.clientName || 'Organization'}
            </span>
            {overdue && (
              <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-bold uppercase">
                Overdue
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                if (!currentUser) return;
                const res = await taskService.duplicateTask(task.id, {
                  userId: currentUser.id,
                  name: currentUser.fullName,
                });
                if (res.success && res.data) {
                  await refreshAll();
                  openTaskDetail(res.data.id);
                }
              }}
              className="p-1.5 rounded-lg text-on-surface-variant hover:text-primary hover:bg-surface-container"
              title="Duplicate Task"
            >
              <Copy className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleSaveField({ isArchived: !task.isArchived }, 'Archive toggled')}
              className="p-1.5 rounded-lg text-on-surface-variant hover:text-primary hover:bg-surface-container"
              title={task.isArchived ? 'Restore from Archive' : 'Archive Task'}
            >
              <Archive className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={closeTaskDetail}
              className="p-1.5 rounded-lg text-on-surface-variant hover:text-primary hover:bg-surface-container"
              aria-label="Close Task Detail"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Strip */}
        <div className="px-5 border-b border-surface-container-high flex items-center gap-4 bg-white text-xs font-bold overflow-x-auto">
          {(['details', ...(task.recurrenceRuleId ? (['history'] as const) : []), 'comments', 'files', 'activity'] as const).map(tab => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab as any)}
              className={`py-2.5 border-b-2 capitalize transition-colors shrink-0 ${
                activeTab === tab
                  ? 'border-accent text-primary'
                  : 'border-transparent text-on-surface-variant hover:text-primary'
              }`}
            >
              {tab === 'history'
                ? `History (${ruleOccurrences.length})`
                : tab === 'comments'
                ? `Comments (${comments.length})`
                : tab === 'files'
                ? `Attachments (${attachments.length})`
                : tab}
            </button>
          ))}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {feedback && (
            <div
              className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
                feedback.type === 'error'
                  ? 'bg-red-50 text-red-800 border-red-200'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-200'
              }`}
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{feedback.message}</span>
            </div>
          )}

          {unfinishedBlockers.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-700" />
                <span>Blocked by {unfinishedBlockers.length} unfinished prerequisite(s):</span>
              </div>
              <ul className="mt-1 list-disc list-inside">
                {unfinishedBlockers.map(b => (
                  <li key={b.id}>
                    {b.targetTaskRef} — {b.targetTaskTitle}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {task.recurrenceRule && (
            <div className="p-3.5 rounded-xl bg-primary/5 border border-primary/20 space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-primary">
                    <Repeat className="w-3.5 h-3.5 text-accent" />
                    <span>Permanent Recurring Responsibility</span>
                    <span className="px-1.5 py-0.5 rounded bg-white border border-primary/20 text-[10px] uppercase">
                      {task.recurrenceRule.scheduleStatus}
                    </span>
                  </div>
                  <div className="text-[11px] text-on-surface-variant">
                    {task.recurrenceRule.ruleSummary || formatRecurrenceSummary(task.recurrenceRule)}
                    {task.recurrenceRule.nextOccurrenceDate && ` • Next: ${task.recurrenceRule.nextOccurrenceDate}`}
                  </div>
                  <div className="text-[10px] font-semibold text-secondary">
                    Completing marks this occurrence only; the schedule stays active.
                  </div>
                </div>
              </div>

              {/* Occurrence vs Schedule Controls */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {task.statusKey !== 'completed' && (
                  <button
                    type="button"
                    onClick={() => setShowSkipPrompt(v => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-outline-variant/60 text-[11px] font-semibold text-on-surface hover:bg-amber-50"
                  >
                    <SkipForward className="w-3 h-3 text-amber-700" />
                    <span>Skip Occurrence</span>
                  </button>
                )}

                {canManageSchedule && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowEditRuleModal(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-outline-variant/60 text-[11px] font-semibold text-primary hover:bg-surface-container-low"
                    >
                      <span>Edit Schedule Rules</span>
                    </button>

                    {task.recurrenceRule.scheduleStatus === 'active' ? (
                      <button
                        type="button"
                        onClick={() => manageScheduleAction(task.recurrenceRule!.id, 'pause')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800"
                      >
                        <PauseCircle className="w-3 h-3" /> Pause Schedule
                      </button>
                    ) : task.recurrenceRule.scheduleStatus === 'paused' ? (
                      <button
                        type="button"
                        onClick={() => manageScheduleAction(task.recurrenceRule!.id, 'resume')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800"
                      >
                        <PlayCircle className="w-3 h-3" /> Resume Schedule
                      </button>
                    ) : null}

                    {task.recurrenceRule.scheduleStatus !== 'discontinued' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await manageScheduleAction(task.recurrenceRule!.id, 'discontinue');
                          setFeedback({ type: 'success', message: 'Schedule stopped. Historical records preserved.' });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-50 border border-orange-200 text-[11px] font-semibold text-orange-800"
                      >
                        <StopCircle className="w-3 h-3" /> Stop Repeating
                      </button>
                    )}
                  </>
                )}
              </div>

              {canManageSchedule && (
                <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-primary/15 text-[11px]">
                  <span className="font-bold text-primary">Edit Scope when saving fields below:</span>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="radio"
                      checked={editScope === 'single'}
                      onChange={() => setEditScope('single')}
                    />
                    <span>This occurrence only</span>
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="radio"
                      checked={editScope === 'future'}
                      onChange={() => setEditScope('future')}
                    />
                    <span>This &amp; future occurrences (Schedule)</span>
                  </label>
                </div>
              )}

              {showSkipPrompt && (
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    type="text"
                    value={skipReasonInput}
                    onChange={e => setSkipReasonInput(e.target.value)}
                    placeholder="Reason for skipping this occurrence..."
                    className="flex-1 px-2.5 py-1 rounded-lg border border-outline-variant/60 bg-white text-xs"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await skipOccurrence(task.id, task.occurrenceId, skipReasonInput);
                      setShowSkipPrompt(false);
                      setSkipReasonInput('');
                    }}
                    className="px-3 py-1 rounded-lg bg-amber-600 text-white text-xs font-bold"
                  >
                    Confirm Skip
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'details' && (
            <>
              {/* Editable Title & Description */}
              <div className="space-y-2.5">
                <input
                  type="text"
                  value={titleDraft}
                  disabled={!canEdit}
                  onChange={e => setTitleDraft(e.target.value)}
                  onBlur={() => {
                    if (titleDraft.trim() && titleDraft.trim() !== task.title) {
                      handleSaveField({ title: titleDraft.trim() }, 'Updated title');
                    }
                  }}
                  className="w-full font-serif text-xl text-primary bg-transparent border border-transparent focus:border-outline-variant/60 focus:bg-white rounded-lg px-2 py-1 focus:outline-none"
                />
                <textarea
                  rows={3}
                  value={descDraft}
                  disabled={!canEdit}
                  onChange={e => setDescDraft(e.target.value)}
                  onBlur={() => {
                    if (descDraft !== (task.description || '')) {
                      handleSaveField({ description: descDraft });
                    }
                  }}
                  placeholder="Add operational instructions, scope, or acceptance criteria..."
                  className="w-full text-xs text-on-surface bg-surface-container-low rounded-xl p-3 border border-surface-container-high focus:bg-white focus:border-primary/40 focus:outline-none"
                />
              </div>

              {/* Metadata Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-surface-container-low border border-surface-container-high text-xs">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                    Workflow Status
                  </label>
                  <select
                    value={task.statusKey}
                    disabled={!canEdit}
                    onChange={e =>
                      handleSaveField({ statusKey: e.target.value as TaskStatusKey }, 'Changed status')
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white font-semibold"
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
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                    Priority
                  </label>
                  <select
                    value={task.priority}
                    disabled={!canEdit}
                    onChange={e =>
                      handleSaveField({ priority: e.target.value as TaskPriority }, 'Changed priority')
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white font-semibold"
                  >
                    <option value="p1">P1 — Urgent</option>
                    <option value="p2">P2 — High</option>
                    <option value="p3">P3 — Medium</option>
                    <option value="p4">P4 — Normal</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                    Primary Assignee ({task.assignmentScope})
                  </label>
                  <select
                    value={task.primaryAssigneeId || ''}
                    disabled={!canReassign}
                    onChange={e => handleSaveField({ primaryAssigneeId: e.target.value || null }, 'Reassigned task')}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white"
                  >
                    <option value="">-- Unassigned / Org-Level --</option>
                    {tenantEmployees.map(emp => (
                      <option key={emp.id} value={emp.id}>
                        {emp.first_name} {emp.last_name} ({emp.employee_code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                    Department
                  </label>
                  <select
                    value={task.departmentId || ''}
                    disabled={!canEdit}
                    onChange={e => handleSaveField({ departmentId: e.target.value || null })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white"
                  >
                    <option value="">-- None --</option>
                    {tenantDepts.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                    Planned Work Date (Reschedulable)
                  </label>
                  <input
                    type="date"
                    value={task.scheduledDate || ''}
                    disabled={!canEdit}
                    onChange={e => handleSaveField({ scheduledDate: e.target.value || null }, 'Rescheduled')}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                    Hard Deadline (Cutoff)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="datetime-local"
                      value={task.hardDeadline ? task.hardDeadline.slice(0, 16) : ''}
                      disabled={!canReassign}
                      onChange={e =>
                        handleSaveField({ hardDeadline: e.target.value ? new Date(e.target.value).toISOString() : null })
                      }
                      className="flex-1 px-2 py-1.5 rounded-lg border border-outline-variant/50 bg-white"
                    />
                    {!canReassign && (
                      <button
                        type="button"
                        onClick={() => setShowExtForm(v => !v)}
                        className="px-2 py-1 rounded bg-accent/15 text-accent-hover text-[10px] font-bold"
                      >
                        Request Extension
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                    Project
                  </label>
                  <select
                    value={task.projectId || ''}
                    disabled={!canEdit}
                    onChange={e => handleSaveField({ projectId: e.target.value || null })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white"
                  >
                    <option value="">-- Standalone --</option>
                    {tenantProjects.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">
                    Objective / KPI Alignment
                  </label>
                  <div className="flex gap-1.5">
                    <select
                      value={task.objectiveId || ''}
                      disabled={!canEdit}
                      onChange={e => handleSaveField({ objectiveId: e.target.value || null })}
                      className="w-1/2 px-2 py-1.5 rounded-lg border border-outline-variant/50 bg-white"
                    >
                      <option value="">No Objective</option>
                      {tenantObjectives.map(o => (
                        <option key={o.id} value={o.id}>
                          {o.title}
                        </option>
                      ))}
                    </select>
                    <select
                      value={task.kpiId || ''}
                      disabled={!canEdit}
                      onChange={e => handleSaveField({ kpiId: e.target.value || null })}
                      className="w-1/2 px-2 py-1.5 rounded-lg border border-outline-variant/50 bg-white"
                    >
                      <option value="">No KPI</option>
                      {tenantKpis.map(k => (
                        <option key={k.id} value={k.id}>
                          {k.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {showExtForm && (
                <form
                  onSubmit={handleRequestExtension}
                  className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5 text-xs"
                >
                  <div className="font-bold text-amber-900">Request Deadline Extension</div>
                  <input
                    type="datetime-local"
                    required
                    value={extDeadline}
                    onChange={e => setExtDeadline(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-amber-300 bg-white"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Reason for extension..."
                    value={extReason}
                    onChange={e => setExtReason(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded border border-amber-300 bg-white"
                  />
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setShowExtForm(false)} className="px-3 py-1 rounded bg-white">
                      Cancel
                    </button>
                    <button type="submit" className="px-3 py-1 rounded bg-primary text-white font-bold">
                      Submit Request
                    </button>
                  </div>
                </form>
              )}

              {/* Labels */}
              {tenantLabels.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                    Labels
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {tenantLabels.map(lbl => {
                      const active = task.labelIds.includes(lbl.id);
                      return (
                        <button
                          key={lbl.id}
                          type="button"
                          disabled={!canEdit}
                          onClick={() => {
                            const next = active
                              ? task.labelIds.filter(id => id !== lbl.id)
                              : [...task.labelIds, lbl.id];
                            handleSaveField({ labelIds: next });
                          }}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                            active
                              ? 'bg-primary text-white border-primary'
                              : 'bg-surface-container-low text-on-surface-variant border-outline-variant/40'
                          }`}
                        >
                          @{lbl.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Approval Submission Box */}
              {task.requiresApproval && (
                <div className="p-4 rounded-xl bg-accent/5 border border-accent/20 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold text-primary">
                      <ShieldCheck className="w-4 h-4 text-accent" />
                      <span>Approval Status: {task.approvalStatus.toUpperCase()}</span>
                    </div>
                  </div>
                  {task.approvalStatus !== 'approved' && (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        placeholder="Submission notes for reviewer..."
                        value={approvalNotes}
                        onChange={e => setApprovalNotes(e.target.value)}
                        className="flex-1 px-3 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={handleSubmitForApproval}
                        className="px-3.5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold"
                      >
                        Submit for Review
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Subtasks */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-primary">
                    Subtasks ({subtasks.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      openQuickAdd({
                        parentTaskId: task.id,
                        clientId: task.clientId,
                        projectId: task.projectId || undefined,
                      })
                    }
                    className="inline-flex items-center gap-1 text-xs font-bold text-accent hover:text-accent-hover"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Subtask</span>
                  </button>
                </div>
                {subtasks.length === 0 ? (
                  <p className="text-xs text-on-surface-variant">No subtasks yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {subtasks.map(st => (
                      <div
                        key={st.id}
                        className="flex items-center justify-between p-2.5 rounded-lg bg-surface-container-low border border-surface-container-high"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <button type="button" onClick={() => toggleCompleteTask(st)}>
                            {st.statusKey === 'completed' ? (
                              <CheckCircle2 className="w-4 h-4 text-success" />
                            ) : (
                              <Circle className="w-4 h-4 text-on-surface-variant" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => openTaskDetail(st.id)}
                            className={`text-xs font-semibold text-left truncate hover:text-accent ${
                              st.statusKey === 'completed' ? 'line-through text-on-surface-variant' : 'text-primary'
                            }`}
                          >
                            {st.taskRef}: {st.title}
                          </button>
                        </div>
                        <PriorityBadge priority={st.priority} compact />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Checklist */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-primary">
                    Checklist ({completedChecklist}/{checklists.length})
                  </h3>
                </div>
                <div className="space-y-1.5">
                  {checklists.map(item => (
                    <label
                      key={item.id}
                      className="flex items-center gap-2.5 p-2 rounded-lg bg-surface-container-low cursor-pointer text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={item.isCompleted}
                        onChange={async e => {
                          const res = await taskService.toggleChecklistItem(
                            item.id,
                            e.target.checked,
                            currentUser?.id || ''
                          );
                          if (res.success && res.data) {
                            setChecklists(prev => prev.map(x => (x.id === item.id ? res.data! : x)));
                          }
                        }}
                      />
                      <span className={item.isCompleted ? 'line-through text-on-surface-variant' : 'text-on-surface'}>
                        {item.title}
                      </span>
                    </label>
                  ))}
                </div>
                <form onSubmit={handleAddChecklist} className="flex gap-2">
                  <input
                    type="text"
                    value={newCheckItem}
                    onChange={e => setNewCheckItem(e.target.value)}
                    placeholder="Add checklist step..."
                    className="flex-1 px-3 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                  />
                  <button type="submit" className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold">
                    Add
                  </button>
                </form>
              </div>

              {/* Dependencies */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                  <GitBranch className="w-3.5 h-3.5" />
                  <span>Dependencies ({dependencies.length})</span>
                </h3>
                {dependencies.map(d => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between p-2 rounded-lg bg-surface-container-low border border-surface-container-high text-xs"
                  >
                    <span>
                      <strong className="uppercase text-[10px] text-secondary mr-1.5">
                        {d.dependencyType.replace('_', ' ')}:
                      </strong>
                      {d.targetTaskRef || d.targetTaskId} {d.targetTaskTitle}
                    </span>
                    {d.targetTaskStatus && <StatusBadge statusKey={d.targetTaskStatus} />}
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  <select
                    value={depType}
                    onChange={e => setDepType(e.target.value as TaskDependency['dependencyType'])}
                    className="px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                  >
                    <option value="blocked_by">Blocked By</option>
                    <option value="blocks">Blocks</option>
                    <option value="related_to">Related To</option>
                    <option value="duplicate_of">Duplicate Of</option>
                  </select>
                  <select
                    value={depTargetId}
                    onChange={e => setDepTargetId(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                  >
                    <option value="">Select task...</option>
                    {otherTenantTasks.map(t => (
                      <option key={t.id} value={t.id}>
                        {t.taskRef} — {t.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleAddDependency}
                    className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold"
                  >
                    Link
                  </button>
                </div>
              </div>

              {/* Reminders */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5" />
                  <span>Reminders ({reminders.length})</span>
                </h3>
                {reminders.map(r => (
                  <div key={r.id} className="flex items-center justify-between p-2 rounded-lg bg-surface-container-low text-xs">
                    <span>
                      {r.remindAt ? new Date(r.remindAt).toLocaleString() : 'Relative'} • {r.channel.toUpperCase()}
                      {r.isUrgent ? ' (URGENT)' : ''}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-surface-container text-[10px] font-bold uppercase">
                      {r.deliveryStatus}
                    </span>
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="datetime-local"
                    value={reminderAt}
                    onChange={e => setReminderAt(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                  />
                  <select
                    value={reminderChannel}
                    onChange={e => setReminderChannel(e.target.value as 'in_app' | 'email' | 'push')}
                    className="px-2.5 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                  >
                    <option value="in_app">In-App</option>
                    <option value="email">Email (Provider Required)</option>
                    <option value="push">Push (Provider Required)</option>
                  </select>
                  <label className="inline-flex items-center gap-1 text-xs">
                    <input
                      type="checkbox"
                      checked={reminderUrgent}
                      onChange={e => setReminderUrgent(e.target.checked)}
                    />
                    <span>Urgent</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleAddReminder}
                    className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold"
                  >
                    Set Reminder
                  </button>
                </div>
              </div>
            </>
          )}

          {activeTab === 'comments' && (
            <div className="space-y-4">
              <div className="space-y-3">
                {comments.length === 0 ? (
                  <p className="text-xs text-on-surface-variant text-center py-6">
                    No comments yet. Use **bold**, `code`, or @name to collaborate.
                  </p>
                ) : (
                  comments.map(c => (
                    <div key={c.id} className="p-3.5 rounded-xl bg-surface-container-low border border-surface-container-high space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-primary">{c.authorName || 'Team Member'}</span>
                        <span className="text-on-surface-variant">{new Date(c.createdAt).toLocaleString()}</span>
                      </div>
                      <div
                        className="text-xs text-on-surface leading-relaxed"
                        dangerouslySetInnerHTML={{ __html: sanitizeAndFormatComment(c.body) }}
                      />
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handlePostComment} className="space-y-2 pt-2 border-t border-surface-container-high">
                <textarea
                  rows={3}
                  value={newComment}
                  onChange={e => setNewComment(e.target.value)}
                  placeholder="Write an update... Supports **bold**, *italic*, `code`, and @mention"
                  className="w-full p-3 rounded-xl border border-outline-variant/60 bg-white text-xs focus:outline-none focus:border-primary"
                />
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={handleToggleVoiceRecord}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                      isRecordingVoice
                        ? 'bg-red-50 text-red-700 border-red-200'
                        : 'bg-surface-container-low text-on-surface border-outline-variant/50'
                    }`}
                  >
                    {isRecordingVoice ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                    <span>{isRecordingVoice ? 'Stop & Attach Voice Note' : 'Record Voice Note'}</span>
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Post Comment</span>
                  </button>
                </div>
              </form>
            </div>
          )}

          {activeTab === 'files' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-white text-xs font-bold cursor-pointer">
                  <Paperclip className="w-3.5 h-3.5" />
                  <span>Attach File (Max {moduleSettings?.maxAttachmentSizeMb || 10}MB)</span>
                  <input type="file" className="hidden" onChange={e => handleUploadFile(e, false)} />
                </label>
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent text-white text-xs font-bold cursor-pointer">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Upload Completion Evidence</span>
                  <input type="file" className="hidden" onChange={e => handleUploadFile(e, true)} />
                </label>
              </div>

              {attachments.length === 0 ? (
                <p className="text-xs text-on-surface-variant py-6 text-center">
                  No files attached. Files are stored in private tenant-scoped Supabase Storage.
                </p>
              ) : (
                <div className="space-y-2">
                  {attachments.map(att => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between p-3 rounded-xl bg-surface-container-low border border-surface-container-high text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-primary truncate">{att.fileName}</div>
                        <div className="text-[11px] text-on-surface-variant">
                          {(att.fileSizeBytes / 1024).toFixed(1)} KB • {att.mimeType}
                          {att.isCompletionEvidence && (
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                              Completion Evidence
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {att.signedUrl && (
                          <a
                            href={att.signedUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 rounded bg-white border border-outline-variant/40 text-primary hover:text-accent"
                            title="Secure Signed Download"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await taskCollaborationService.deleteAttachment(att.id, att.storagePath);
                            setAttachments(prev => prev.filter(a => a.id !== att.id));
                          }}
                          className="p-1.5 rounded text-red-600 hover:bg-red-50"
                          title="Delete Attachment"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'history' && (
            <div className="space-y-2.5">
              <div className="text-xs text-on-surface-variant">
                Full compliance history for this permanent recurring responsibility. Completing an occurrence logs history without erasing earlier periods.
              </div>
              {ruleOccurrences.length === 0 ? (
                <p className="text-xs text-on-surface-variant text-center py-6">No occurrence records yet.</p>
              ) : (
                ruleOccurrences.map(occ => (
                  <div
                    key={occ.id}
                    className="p-3 rounded-xl bg-surface-container-low border border-surface-container-high flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-primary">
                        {occ.occurrenceDate}
                        {occ.periodEnd && occ.periodEnd !== occ.occurrenceDate && (
                          <span className="ml-1.5 font-normal text-[11px] text-on-surface-variant">
                            ({occ.periodStart} to {occ.periodEnd})
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-on-surface-variant">
                        Owner: {occ.assigneeNameSnapshot || task.primaryAssigneeName || 'Assigned'}
                        {occ.completedAt && ` • Done ${new Date(occ.completedAt).toLocaleString()}`}
                        {occ.completedByName && ` by ${occ.completedByName}`}
                        {occ.skippedReason && ` • Skipped: ${occ.skippedReason}`}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        occ.status === 'completed'
                          ? 'bg-emerald-100 text-emerald-800'
                          : occ.status === 'missed'
                          ? 'bg-red-100 text-red-800'
                          : occ.status === 'overdue'
                          ? 'bg-orange-100 text-orange-800'
                          : occ.status === 'skipped'
                          ? 'bg-slate-100 text-slate-700'
                          : 'bg-sky-100 text-sky-800'
                      }`}
                    >
                      {occ.isLate && occ.status === 'completed' ? 'Completed (Late)' : occ.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'activity' && (
            <div className="space-y-2.5">
              {activity.length === 0 ? (
                <p className="text-xs text-on-surface-variant text-center py-6">No recorded activity events yet.</p>
              ) : (
                activity.map(act => (
                  <div key={act.id} className="p-3 rounded-xl bg-surface-container-low border border-surface-container-high text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-primary">{act.action}</span>
                      <span className="text-[11px] text-on-surface-variant">{new Date(act.createdAt).toLocaleString()}</span>
                    </div>
                    <div className="text-[11px] text-on-surface-variant mt-0.5">Actor: {act.actorName}</div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {task.recurrenceRule && (
        <RecurringScheduleModal
          isOpen={showEditRuleModal}
          onClose={() => setShowEditRuleModal(false)}
          editingRule={task.recurrenceRule}
        />
      )}
    </div>
  );
};
