import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  MessageSquare,
  Bell,
  AlertTriangle,
  Plus,
  Clock,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useWorkspace } from '../../../context/WorkspaceContext';
import { useModule } from '../../../context/ModuleContext';
import { useTaskData } from '../context/TaskDataContext';
import { taskApprovalService } from '../services';
import { canUserApproveTask, hasTaskCapability } from '../permissions/taskPermissions';
import { TaskEscalationLog, TaskEscalationRule } from '../types';

export const ApprovalsEscalationsPage: React.FC<{ initialTab?: 'approvals' | 'escalations' }> = ({
  initialTab = 'approvals',
}) => {
  const { currentUser } = useAuth();
  const { availableClients } = useWorkspace();
  const { taskCompanyScope, isAllCompaniesMode, resolvedCompanyName } = useModule();
  const { approvals, moduleSettings, refreshAll, openTaskDetail } = useTaskData();

  const [tab, setTab] = useState<'approvals' | 'escalations'>(initialTab);
  const [rules, setRules] = useState<TaskEscalationRule[]>([]);
  const [logs, setLogs] = useState<TaskEscalationLog[]>([]);
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Escalation rule creation
  const [ruleClientId, setRuleClientId] = useState('');
  const [ruleName, setRuleName] = useState('');
  const [ruleCondition, setRuleCondition] = useState<TaskEscalationRule['triggerCondition']>('overdue_days');
  const [ruleThreshold, setRuleThreshold] = useState('3');
  const [ruleNotifyRole, setRuleNotifyRole] = useState<TaskEscalationRule['notifyRole']>('client_admin');
  const [ruleThrottle, setRuleThrottle] = useState('24');

  const callerScope = currentUser
    ? { role: currentUser.role, clientId: currentUser.clientId || null, employeeId: currentUser.employeeId || null }
    : undefined;

  const canManageEsc = hasTaskCapability(currentUser, 'manage_escalations');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const scope = currentUser?.role === 'super_admin' ? taskCompanyScope : currentUser?.clientId || '';
    if (!scope) return;
    Promise.all([
      taskApprovalService.getEscalationRules(scope),
      taskApprovalService.getEscalationLogs(scope),
    ]).then(([rRes, lRes]) => {
      setRules(rRes.data || []);
      setLogs(lRes.data || []);
    });
  }, [taskCompanyScope, currentUser?.role, currentUser?.clientId]);

  const handleDecision = async (approvalId: string, decision: 'approved' | 'rejected' | 'changes_requested') => {
    if (!currentUser) return;
    setFeedback(null);
    const res = await taskApprovalService.decideApproval(
      {
        approvalId,
        decision,
        notes: decisionNotes[approvalId] || '',
        reviewerUserId: currentUser.id,
        reviewerName: currentUser.fullName,
      },
      callerScope
    );
    if (!res.success) {
      setFeedback({ type: 'error', message: res.error?.message || 'Decision failed.' });
      return;
    }
    setFeedback({ type: 'success', message: `Submission ${decision.replace('_', ' ')}.` });
    await refreshAll();
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetClient =
      ruleClientId || (!isAllCompaniesMode && taskCompanyScope !== 'ALL' ? taskCompanyScope : currentUser?.clientId || '');
    if (!targetClient) {
      setFeedback({ type: 'error', message: 'Select a company for the escalation rule.' });
      return;
    }
    const res = await taskApprovalService.createEscalationRule({
      clientId: targetClient,
      name: ruleName,
      triggerCondition: ruleCondition,
      thresholdValue: Number(ruleThreshold),
      notifyRole: ruleNotifyRole,
      throttleHours: Number(ruleThrottle),
    });
    if (res.success && res.data) {
      setRules(prev => [res.data!, ...prev]);
      setRuleName('');
      setFeedback({ type: 'success', message: 'Escalation rule saved.' });
    }
  };

  const pendingApprovals = approvals.filter(a => a.decision === 'pending');
  const historyApprovals = approvals.filter(a => a.decision !== 'pending');

  return (
    <div className="space-y-5">
      <div className="pb-3 border-b border-surface-container-high">
        <span className="text-[11px] font-bold uppercase tracking-wider text-accent">{resolvedCompanyName}</span>
        <h1 className="font-serif text-2xl sm:text-3xl text-primary font-bold">
          Review Queue & Escalation Center
        </h1>
        <p className="text-xs text-on-surface-variant">
          Authorize deliverables with anti-self-approval enforcement and configure non-punitive operational escalations.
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

      <div className="flex gap-2 border-b border-surface-container-high pb-2 text-xs font-bold">
        <button
          type="button"
          onClick={() => setTab('approvals')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg ${
            tab === 'approvals' ? 'bg-primary text-white' : 'bg-surface-container-low text-on-surface-variant'
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          <span>Approval Queue ({pendingApprovals.length} Pending)</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('escalations')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg ${
            tab === 'escalations' ? 'bg-primary text-white' : 'bg-surface-container-low text-on-surface-variant'
          }`}
        >
          <Bell className="w-4 h-4" />
          <span>Escalation Center ({rules.length} Rules)</span>
        </button>
      </div>

      {tab === 'approvals' ? (
        <div className="space-y-5">
          <div className="space-y-3">
            <h2 className="font-serif text-lg text-primary font-bold">Awaiting Review</h2>
            {pendingApprovals.length === 0 ? (
              <div className="p-8 text-center bg-surface-container-lowest rounded-xl border text-xs text-on-surface-variant">
                No tasks awaiting review.
              </div>
            ) : (
              pendingApprovals.map(app => {
                const canDecide = canUserApproveTask(currentUser, app.submittedByUserId, app.clientId, moduleSettings);
                return (
                  <div
                    key={app.id}
                    className="bg-surface-container-lowest p-4 rounded-xl border border-surface-container-high shadow-card space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <button
                          type="button"
                          onClick={() => openTaskDetail(app.taskId)}
                          className="text-sm font-bold text-primary hover:text-accent text-left"
                        >
                          {app.taskRef ? `${app.taskRef} — ` : ''}
                          {app.taskTitle || 'Submitted Task'}
                        </button>
                        <div className="text-[11px] text-on-surface-variant">
                          Submitted by {app.submittedByName || app.submittedByUserId} on{' '}
                          {new Date(app.submittedAt).toLocaleString()}
                        </div>
                        {app.submissionNotes && (
                          <p className="text-xs text-on-surface mt-1 bg-surface-container-low p-2 rounded">
                            {app.submissionNotes}
                          </p>
                        )}
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 text-[10px] font-bold uppercase self-start">
                        Pending Review
                      </span>
                    </div>

                    {canDecide ? (
                      <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-surface-container-high">
                        <input
                          type="text"
                          value={decisionNotes[app.id] || ''}
                          onChange={e => setDecisionNotes(p => ({ ...p, [app.id]: e.target.value }))}
                          placeholder="Reviewer feedback or rejection reason (required for rejection)..."
                          className="flex-1 px-3 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleDecision(app.id, 'approved')}
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-success text-white text-xs font-bold"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecision(app.id, 'changes_requested')}
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-warning text-white text-xs font-bold"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>Request Changes</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecision(app.id, 'rejected')}
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-error text-white text-xs font-bold"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </div>
                    ) : (
                      <p className="text-[11px] text-on-surface-variant italic">
                        Self-approval is disabled or managerial reviewer privileges are required.
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {historyApprovals.length > 0 && (
            <div className="space-y-2">
              <h2 className="font-serif text-lg text-primary font-bold">Review History</h2>
              <div className="bg-surface-container-lowest rounded-xl border divide-y">
                {historyApprovals.map(h => (
                  <div key={h.id} className="p-3 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-bold text-primary">{h.taskTitle || h.taskId}</span>
                      {h.decisionNotes && <span className="ml-2 text-on-surface-variant">— {h.decisionNotes}</span>}
                    </div>
                    <span className="uppercase font-bold text-[10px] px-2 py-0.5 rounded bg-surface-container">
                      {h.decision.replace('_', ' ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-surface-container-lowest p-5 rounded-xl border border-surface-container-high space-y-4">
            <h2 className="font-serif text-lg text-primary font-bold">Configured Escalation Rules</h2>
            <p className="text-[11px] text-on-surface-variant">
              Escalations notify authorized managers/administrators with throttling; they never impose automatic payroll deductions.
            </p>
            {canManageEsc && (
              <form onSubmit={handleCreateRule} className="p-3.5 rounded-xl bg-surface-container-low border space-y-2.5 text-xs">
                {currentUser?.role === 'super_admin' && (
                  <select
                    value={ruleClientId}
                    onChange={e => setRuleClientId(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border bg-white"
                  >
                    <option value="">Use Active Company Context</option>
                    {availableClients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                )}
                <input
                  type="text"
                  required
                  value={ruleName}
                  onChange={e => setRuleName(e.target.value)}
                  placeholder="Rule Name (e.g. Notify Client Admin after 3 overdue days)"
                  className="w-full px-3 py-1.5 rounded-lg border bg-white"
                />
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <select
                    value={ruleCondition}
                    onChange={e => setRuleCondition(e.target.value as any)}
                    className="px-2 py-1.5 rounded-lg border bg-white"
                  >
                    <option value="before_deadline_hours">Before Deadline (hrs)</option>
                    <option value="overdue_days">Overdue (days)</option>
                    <option value="urgent_blocked_hours">Urgent Blocked (hrs)</option>
                    <option value="kpi_review_overdue_days">KPI Review Overdue (days)</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    value={ruleThreshold}
                    onChange={e => setRuleThreshold(e.target.value)}
                    className="px-2 py-1.5 rounded-lg border bg-white"
                    title="Threshold"
                  />
                  <select
                    value={ruleNotifyRole}
                    onChange={e => setRuleNotifyRole(e.target.value as any)}
                    className="px-2 py-1.5 rounded-lg border bg-white"
                  >
                    <option value="assignee">Assignee</option>
                    <option value="department_head">Dept Head</option>
                    <option value="client_manager">Client Manager</option>
                    <option value="client_admin">Client Admin</option>
                    <option value="super_admin">Avencis Super Admin</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={ruleThrottle}
                    onChange={e => setRuleThrottle(e.target.value)}
                    className="px-2 py-1.5 rounded-lg border bg-white"
                    title="Throttle Hours"
                  />
                </div>
                <button type="submit" className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg bg-accent text-white font-bold">
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Escalation Rule</span>
                </button>
              </form>
            )}
            <div className="space-y-2">
              {rules.map(r => (
                <div key={r.id} className="p-3 rounded-lg bg-surface-container-low border text-xs flex justify-between items-center">
                  <div>
                    <div className="font-bold text-primary">{r.name}</div>
                    <div className="text-[11px] text-on-surface-variant">
                      {r.triggerCondition} ≥ {r.thresholdValue} → Notify {r.notifyRole} (throttle {r.throttleHours}h)
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold">Active</span>
                </div>
              ))}
              {rules.length === 0 && <p className="text-xs text-on-surface-variant">No escalation rules configured yet.</p>}
            </div>
          </div>

          <div className="bg-surface-container-lowest p-5 rounded-xl border border-surface-container-high space-y-3">
            <h2 className="font-serif text-lg text-primary font-bold">Escalation History</h2>
            {logs.length === 0 ? (
              <p className="text-xs text-on-surface-variant">No escalation triggers logged yet.</p>
            ) : (
              logs.map(l => (
                <div key={l.id} className="p-3 rounded-lg bg-surface-container-low text-xs">
                  <div className="font-bold text-primary">{l.message}</div>
                  <div className="text-[11px] text-on-surface-variant">{new Date(l.triggeredAt).toLocaleString()}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
