import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { EMPLOYEE_REQUEST_CATEGORIES, requestService } from '../../services/requestService';
import { CallerScope, EmployeeRequestRow } from '../../services/serviceTypes';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  Loader2,
  MessageSquareText,
  RefreshCw,
  XCircle,
} from 'lucide-react';

function formatCategoryBadge(category: EmployeeRequestRow['category']) {
  const label = EMPLOYEE_REQUEST_CATEGORIES.find(c => c.value === category)?.label || category;
  switch (category) {
    case 'ATTENDANCE_CORRECTION':
      return { label, classes: 'bg-blue-50 text-blue-700 border-blue-200' };
    case 'WFH_EXCEPTION':
      return { label, classes: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
    case 'WEEKLY_OFF_WORK':
      return { label, classes: 'bg-amber-50 text-amber-700 border-amber-200' };
    case 'PAYROLL_QUESTION':
      return { label, classes: 'bg-purple-50 text-purple-700 border-purple-200' };
    default:
      return { label, classes: 'bg-surface-container text-on-surface-variant border-outline-variant/40' };
  }
}

function formatDateShort(dateStr: string): string {
  if (!dateStr) return '—';
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3) return dateStr;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return dt.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const datePart = dt.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const timePart = dt.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart} at ${timePart}`;
}

export const RequestsQueriesView: React.FC = () => {
  const { user } = useAuth();
  const { clientId: paramClientId } = useParams<{ clientId?: string }>();
  const { activeClientId, currentClient } = useWorkspace();

  const effectiveClientId = paramClientId || activeClientId || user?.clientId || '';
  const callerScope: CallerScope | undefined = user
    ? { role: user.role, clientId: user.clientId, employeeId: user.employeeId }
    : undefined;

  const [requests, setRequests] = useState<EmployeeRequestRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    if (!effectiveClientId) return;
    setIsLoading(true);
    setErrorMsg(null);
    const res = await requestService.getEmployeeRequests(effectiveClientId, undefined, callerScope);
    if (res.success && res.data) {
      setRequests(res.data);
    } else {
      setErrorMsg(res.error?.message || 'Unable to load requests and queries.');
    }
    setIsLoading(false);
  }, [effectiveClientId, user?.role, user?.clientId, user?.employeeId]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const handleDecision = async (req: EmployeeRequestRow, decision: 'RESOLVED' | 'REJECTED') => {
    setProcessingId(req.id);
    setErrorMsg(null);
    setActionBanner(null);
    const replyText = (replyDrafts[req.id] || '').trim();
    const res = await requestService.resolveEmployeeRequest(req.id, decision, replyText || undefined, callerScope);
    if (res.success) {
      setActionBanner(
        `Request "${req.subject}" from ${req.employee_name || 'Employee'} marked ${decision === 'RESOLVED' ? 'Resolved' : 'Rejected'}.`
      );
      setReplyDrafts(prev => {
        const next = { ...prev };
        delete next[req.id];
        return next;
      });
      await loadRequests();
    } else {
      setErrorMsg(res.error?.message || 'Could not update request decision.');
    }
    setProcessingId(null);
  };

  const pendingRequests = requests.filter(r => r.status === 'PENDING');
  const pastRequests = requests.filter(r => r.status !== 'PENDING');

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl text-primary font-normal tracking-tight">
            Requests / Queries
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant mt-1">
            Attendance corrections, payroll questions and other queries from employees ({currentClient?.name || 'Client'}).
            Resolving one records the answer; make any correction with the attendance grid or regularisation tools.
          </p>
        </div>

        <button
          type="button"
          onClick={loadRequests}
          disabled={isLoading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-outline-variant/40 bg-surface-container-lowest hover:bg-surface-container text-xs font-semibold text-primary self-start shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {actionBanner && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2 font-medium">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{actionBanner}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-error/10 border border-error/20 text-xs text-error font-medium">
          {errorMsg}
        </div>
      )}

      {/* Pending Requests Section */}
      <section className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-outline-variant/20 flex items-center gap-2.5">
          <MessageSquareText className="w-4 h-4 text-primary shrink-0" />
          <div>
            <h2 className="font-serif text-base font-bold text-primary">
              Pending requests {pendingRequests.length > 0 ? `(${pendingRequests.length})` : ''}
            </h2>
            <p className="text-xs text-on-surface-variant">Requests and queries from your team land here.</p>
          </div>
        </div>

        {isLoading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-on-surface-variant">
            <Loader2 className="w-4 h-4 animate-spin text-primary" />
            <span>Loading employee requests...</span>
          </div>
        ) : pendingRequests.length === 0 ? (
          <div className="py-14 px-4 text-center space-y-2">
            <div className="w-10 h-10 rounded-full border-2 border-outline-variant/50 flex items-center justify-center mx-auto text-on-surface-variant">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="text-sm font-semibold text-primary">All caught up</div>
            <p className="text-xs text-on-surface-variant">No requests are waiting for an answer.</p>
          </div>
        ) : (
          <div className="divide-y divide-outline-variant/20">
            {pendingRequests.map(req => {
              const badge = formatCategoryBadge(req.category);
              const isBusy = processingId === req.id;
              return (
                <div key={req.id} className="p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-1.5 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-primary">{req.employee_name || 'Employee'}</span>
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${badge.classes}`}>
                        {badge.label}
                      </span>
                      <span className="text-xs text-on-surface-variant">{formatDateShort(req.target_date)}</span>
                    </div>
                    <div className="text-sm font-bold text-on-surface">{req.subject}</div>
                    <p className="text-xs text-on-surface-variant whitespace-pre-line leading-relaxed">{req.message}</p>
                    <div className="text-[11px] text-outline pt-0.5">
                      Submitted {formatTimestamp(req.created_at)}
                    </div>
                  </div>

                  <div className="w-full lg:w-80 space-y-2 shrink-0">
                    <textarea
                      rows={2}
                      value={replyDrafts[req.id] || ''}
                      onChange={e => setReplyDrafts(prev => ({ ...prev, [req.id]: e.target.value }))}
                      placeholder="Optional note / answer to employee (e.g., Corrected in Attendance Grid)..."
                      className="w-full px-3 py-2 rounded-lg border border-outline-variant/40 bg-surface-container-low text-xs text-on-surface focus:outline-none focus:border-primary resize-none"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDecision(req, 'REJECTED')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDecision(req, 'RESOLVED')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs disabled:opacity-50"
                      >
                        {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        <span>Resolve</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Past Requests Section */}
      <section className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-outline-variant/20 flex items-center gap-2.5">
          <History className="w-4 h-4 text-primary shrink-0" />
          <div>
            <h2 className="font-serif text-base font-bold text-primary">Past requests</h2>
            <p className="text-xs text-on-surface-variant">
              {pastRequests.length} resolved or rejected {pastRequests.length === 1 ? 'request' : 'requests'}.
            </p>
          </div>
        </div>

        {pastRequests.length === 0 ? (
          <div className="py-10 px-4 text-center text-xs text-on-surface-variant">
            No resolved or rejected requests recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-outline-variant/25 text-on-surface-variant bg-surface-container-low/50">
                  <th className="py-3 px-4 font-semibold">Employee</th>
                  <th className="py-3 px-4 font-semibold min-w-[260px]">Request</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Submitted</th>
                  <th className="py-3 px-4 font-semibold">Decision</th>
                  <th className="py-3 px-4 font-semibold">Reply</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Decided</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/20 align-top">
                {pastRequests.map(req => {
                  const badge = formatCategoryBadge(req.category);
                  const isExpanded = Boolean(expandedIds[req.id]);
                  const isLong = req.message.length > 90 || req.message.includes('\n');
                  return (
                    <tr key={req.id} className="hover:bg-surface-container-low/40 transition-colors">
                      <td className="py-4 px-4 font-bold text-primary whitespace-nowrap">
                        {req.employee_name || 'Employee'}
                      </td>
                      <td className="py-4 px-4 space-y-1 max-w-md">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-semibold ${badge.classes}`}>
                            {badge.label}
                          </span>
                          <span className="text-[11px] text-on-surface-variant">{formatDateShort(req.target_date)}</span>
                        </div>
                        <div className="font-bold text-on-surface">{req.subject}</div>
                        <p className={`text-on-surface-variant whitespace-pre-line ${!isExpanded ? 'line-clamp-2' : ''}`}>
                          {req.message}
                        </p>
                        {isLong && (
                          <button
                            type="button"
                            onClick={() => setExpandedIds(prev => ({ ...prev, [req.id]: !prev[req.id] }))}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline pt-0.5"
                          >
                            {isExpanded ? (
                              <>
                                <ChevronUp className="w-3 h-3" />
                                <span>Show less</span>
                              </>
                            ) : (
                              <>
                                <ChevronDown className="w-3 h-3" />
                                <span>Read more</span>
                              </>
                            )}
                          </button>
                        )}
                      </td>
                      <td className="py-4 px-4 text-on-surface-variant whitespace-nowrap">
                        {formatTimestamp(req.created_at)}
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap">
                        {req.status === 'RESOLVED' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold text-[11px]">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                            <span>Resolved</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-50 border border-red-200 text-red-700 font-semibold text-[11px]">
                            <span className="w-1.5 h-1.5 rounded-full bg-red-600" />
                            <span>Rejected</span>
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-4 text-on-surface-variant max-w-xs">
                        {req.manager_reply || '-'}
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap">
                        <div className="text-on-surface">{formatTimestamp(req.decided_at)}</div>
                        {req.decided_by_name && (
                          <div className="text-[11px] text-on-surface-variant mt-0.5">
                            by {req.decided_by_name}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
