/**
 * Avencis Workforce Management (WFM)
 * Milestone 4 — Minutes of Meeting (MOM) Module
 *
 * Centralized, searchable MOM repository for Avencis Super Admins and authorized Client Managers.
 * Ordinary Client Employees have zero access. Preserves pasted line breaks and plain-text formatting safely.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  FileText,
  Plus,
  Search,
  Lock,
  Eye,
  Building2,
  Calendar,
  Copy,
  Check,
  Edit3,
  Archive,
  RotateCcw,
  ChevronDown,
  ChevronRight,
  SlidersHorizontal,
  ShieldAlert,
  Loader2,
  X,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useModule } from '../../context/ModuleContext';
import { momService, MomContextType, MomRecord, MomVisibility } from '../../services/momService';
import { CallerScope } from '../../services/serviceTypes';

const ALLOWED_CLIENT_MANAGER_ROLES = ['client_admin', 'hr_admin', 'client_manager', 'location_manager'];

export const MomPage: React.FC = () => {
  const { currentUser } = useAuth();
  const { availableClients, activeClientId } = useWorkspace();
  const { isConfigurableModuleEnabled } = useModule();

  const isSuperAdmin = currentUser?.role === 'super_admin' || Boolean(currentUser?.isAvencisStaff);
  const isClientManager = ALLOWED_CLIENT_MANAGER_ROLES.includes(currentUser?.role || '');
  const isAuthorizedRole = isSuperAdmin || isClientManager;

  const clientMomEnabled = useMemo(() => {
    if (isSuperAdmin) return true;
    const cid = currentUser?.clientId || activeClientId || '';
    return cid ? isConfigurableModuleEnabled(cid, 'mom') : false;
  }, [isSuperAdmin, currentUser?.clientId, activeClientId, isConfigurableModuleEnabled]);

  const avencisClient = useMemo(
    () => availableClients.find(c => c.isInternal || c.code === 'AVENCIS'),
    [availableClients]
  );

  const callerScope = useMemo<CallerScope & { userId?: string; fullName?: string } | undefined>(
    () =>
      currentUser
        ? {
            role: currentUser.role,
            clientId: currentUser.clientId || null,
            employeeId: currentUser.employeeId || null,
            userId: currentUser.id,
            fullName: currentUser.fullName,
          }
        : undefined,
    [currentUser]
  );

  const [records, setRecords] = useState<MomRecord[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [clientFilter, setClientFilter] = useState<string>('ALL');
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [visibilityFilter, setVisibilityFilter] = useState<'ALL' | MomVisibility>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);

  // Create / Edit Modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<MomRecord | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formClientId, setFormClientId] = useState('');
  const [formContextType, setFormContextType] = useState<MomContextType>('client');
  const [formDate, setFormDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formContent, setFormContent] = useState('');
  const [formVisibility, setFormVisibility] = useState<MomVisibility>('avencis_internal');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [formAttendees, setFormAttendees] = useState('');
  const [formMode, setFormMode] = useState('');
  const [formExtraNotes, setFormExtraNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadMoms = useCallback(async () => {
    if (!isAuthorizedRole || !clientMomEnabled) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMsg(null);
    const res = await momService.getMomRecords(
      {
        clientId: isSuperAdmin ? clientFilter : currentUser?.clientId,
        search: searchQuery,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        includeArchived,
        visibility: visibilityFilter,
      },
      callerScope
    );
    if (res.success && res.data) {
      setRecords(res.data);
      if (res.data.length > 0 && (!selectedId || !res.data.some(r => r.id === selectedId))) {
        setSelectedId(res.data[0].id);
      } else if (res.data.length === 0) {
        setSelectedId(null);
      }
    } else {
      setErrorMsg(res.error?.message || 'Unable to load Minutes of Meeting records.');
    }
    setIsLoading(false);
  }, [
    isAuthorizedRole,
    clientMomEnabled,
    isSuperAdmin,
    clientFilter,
    currentUser?.clientId,
    searchQuery,
    dateFrom,
    dateTo,
    includeArchived,
    visibilityFilter,
    callerScope,
  ]);

  useEffect(() => {
    loadMoms();
  }, [loadMoms]);

  const selectedRecord = useMemo(
    () => records.find(r => r.id === selectedId) || null,
    [records, selectedId]
  );

  const openCreateModal = () => {
    setEditingRecord(null);
    setFormTitle('');
    const defaultClient = isSuperAdmin
      ? activeClientId || avencisClient?.id || availableClients[0]?.id || ''
      : currentUser?.clientId || '';
    const isInternal = avencisClient && defaultClient === avencisClient.id;
    setFormClientId(defaultClient);
    setFormContextType(isInternal ? 'avencis' : 'client');
    setFormVisibility(isSuperAdmin ? 'avencis_internal' : 'client_visible');
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormContent('');
    setFormAttendees('');
    setFormMode('');
    setFormExtraNotes('');
    setShowAdvanced(false);
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEditModal = (rec: MomRecord) => {
    setEditingRecord(rec);
    setFormTitle(rec.title);
    setFormClientId(rec.clientId);
    setFormContextType(rec.contextType);
    setFormVisibility(rec.visibility);
    setFormDate(rec.meetingDate);
    setFormContent(rec.content);
    setFormAttendees(rec.attendees || '');
    setFormMode(rec.meetingMode || '');
    setFormExtraNotes(rec.extraNotes || '');
    setShowAdvanced(Boolean(rec.attendees || rec.meetingMode || rec.extraNotes));
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleSelectClientChange = (cid: string) => {
    setFormClientId(cid);
    const isInternal = avencisClient && cid === avencisClient.id;
    setFormContextType(isInternal ? 'avencis' : 'client');
    if (isInternal) {
      setFormVisibility('avencis_internal');
    } else if (!isSuperAdmin) {
      setFormVisibility('client_visible');
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) {
      setFormError('Meeting title / subject is required.');
      return;
    }
    if (!formContent.trim()) {
      setFormError('Please paste or enter the Minutes of Meeting notes.');
      return;
    }
    if (!formClientId) {
      setFormError('Please select a company context.');
      return;
    }

    setIsSaving(true);
    setFormError(null);

    if (editingRecord) {
      const res = await momService.updateMomRecord(
        editingRecord.id,
        {
          title: formTitle,
          meetingDate: formDate,
          content: formContent,
          visibility: formContextType === 'avencis' ? 'avencis_internal' : formVisibility,
          attendees: formAttendees || null,
          meetingMode: formMode || null,
          extraNotes: formExtraNotes || null,
        },
        callerScope
      );
      setIsSaving(false);
      if (!res.success || !res.data) {
        setFormError(res.error?.message || 'Failed to update MOM record.');
        return;
      }
      setIsFormOpen(false);
      setSelectedId(res.data.id);
      await loadMoms();
      return;
    }

    const res = await momService.createMomRecord(
      {
        clientId: formClientId,
        contextType: formContextType,
        title: formTitle,
        meetingDate: formDate,
        content: formContent,
        visibility: formContextType === 'avencis' ? 'avencis_internal' : formVisibility,
        attendees: formAttendees,
        meetingMode: formMode,
        extraNotes: formExtraNotes,
      },
      callerScope
    );

    setIsSaving(false);
    if (!res.success || !res.data) {
      setFormError(res.error?.message || 'Failed to save MOM record.');
      return;
    }

    setIsFormOpen(false);
    setSelectedId(res.data.id);
    await loadMoms();
  };

  const handleToggleArchive = async (rec: MomRecord) => {
    const res = await momService.updateMomRecord(rec.id, { isArchived: !rec.isArchived }, callerScope);
    if (res.success) {
      await loadMoms();
    } else {
      setErrorMsg(res.error?.message || 'Unable to update archive status.');
    }
  };

  const handleCopyContent = async (rec: MomRecord) => {
    const text = `${rec.title} (${rec.meetingDate})\n${rec.clientName ? `Organization: ${rec.clientName}\n` : ''}\n${rec.content}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(rec.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  if (!isAuthorizedRole) {
    return (
      <div className="max-w-xl mx-auto mt-12 p-8 bg-surface-container-lowest rounded-xl border border-error/20 text-center space-y-3">
        <ShieldAlert className="w-10 h-10 text-error mx-auto" />
        <h1 className="font-serif text-xl text-primary font-normal">Access Restricted</h1>
        <p className="text-xs text-on-surface-variant">
          Minutes of Meeting (MOM) is restricted to Avencis Super Administrators and authorized Client Managers.
        </p>
      </div>
    );
  }

  if (!clientMomEnabled) {
    return (
      <div className="max-w-xl mx-auto mt-12 p-8 bg-surface-container-lowest rounded-xl border border-outline-variant/40 text-center space-y-3">
        <Lock className="w-10 h-10 text-on-surface-variant mx-auto" />
        <h1 className="font-serif text-xl text-primary font-normal">Minutes of Meeting Disabled</h1>
        <p className="text-xs text-on-surface-variant">
          The Minutes of Meeting (MOM) module is not currently enabled for your organization. Please contact your Avencis administrator.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl text-primary font-normal flex items-center gap-2.5">
            <FileText className="w-6 h-6 text-accent" />
            <span>Minutes of Meeting</span>
          </h1>
          <p className="text-xs text-on-surface-variant mt-0.5">
            Centralized, searchable log of internal consultancy and client-shared meeting notes.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold shadow-sm transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>New MOM Record</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="bg-surface-container-lowest p-4 rounded-xl border border-outline-variant/30 shadow-sm space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-outline" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search title, meeting notes, or attendees..."
                className="w-full pl-9 pr-3 py-1.5 bg-surface-container-low border border-outline-variant/30 rounded-lg text-xs focus:outline-none focus:border-primary"
              />
            </div>

            {isSuperAdmin && (
              <select
                value={clientFilter}
                onChange={e => setClientFilter(e.target.value)}
                className="px-3 py-1.5 bg-surface-container-low border border-outline-variant/30 rounded-lg text-xs font-medium text-primary"
              >
                <option value="ALL">All Organizations</option>
                {availableClients.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setShowMoreFilters(s => !s)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                showMoreFilters || dateFrom || dateTo || visibilityFilter !== 'ALL' || includeArchived
                  ? 'bg-primary/10 border-primary/30 text-primary font-semibold'
                  : 'bg-surface-container-low border-outline-variant/30 text-on-surface-variant'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>More Filters</span>
            </button>
          </div>

          <span className="text-xs font-semibold text-on-surface-variant">
            {records.length} {records.length === 1 ? 'record' : 'records'}
          </span>
        </div>

        {showMoreFilters && (
          <div className="pt-3 border-t border-outline-variant/20 flex flex-wrap items-center gap-3 text-xs">
            {isSuperAdmin && (
              <div className="flex items-center gap-1.5">
                <span className="text-on-surface-variant">Visibility:</span>
                <select
                  value={visibilityFilter}
                  onChange={e => setVisibilityFilter(e.target.value as any)}
                  className="px-2.5 py-1 bg-white border border-outline-variant/40 rounded-lg text-xs"
                >
                  <option value="ALL">All Scopes</option>
                  <option value="avencis_internal">Avencis Internal Only</option>
                  <option value="client_visible">Client Visible</option>
                </select>
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <span className="text-on-surface-variant">From:</span>
              <input
                type="date"
                value={dateFrom}
                onChange={e => setDateFrom(e.target.value)}
                className="px-2 py-1 bg-white border border-outline-variant/40 rounded-lg text-xs"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-on-surface-variant">To:</span>
              <input
                type="date"
                value={dateTo}
                onChange={e => setDateTo(e.target.value)}
                className="px-2 py-1 bg-white border border-outline-variant/40 rounded-lg text-xs"
              />
            </div>

            <label className="inline-flex items-center gap-1.5 cursor-pointer text-on-surface-variant">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={e => setIncludeArchived(e.target.checked)}
                className="accent-primary"
              />
              <span>Show Archived</span>
            </label>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg bg-error/10 border border-error/20 text-xs text-error flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main Master-Detail Layout */}
      {isLoading ? (
        <div className="p-12 bg-surface-container-lowest rounded-xl border border-outline-variant/30 text-center space-y-2 text-xs text-on-surface-variant">
          <Loader2 className="w-6 h-6 animate-spin text-primary mx-auto" />
          <p>Loading Minutes of Meeting...</p>
        </div>
      ) : records.length === 0 ? (
        <div className="p-12 bg-surface-container-lowest rounded-xl border border-outline-variant/30 text-center space-y-3">
          <FileText className="w-10 h-10 text-outline mx-auto" />
          <h3 className="font-serif text-lg text-primary font-normal">No MOM Records Yet</h3>
          <p className="text-xs text-on-surface-variant max-w-md mx-auto">
            Capture meeting notes by pasting discussion points, client decisions, and action takeaways in one clean workspace.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-white text-xs font-bold"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create First MOM</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Searchable List */}
          <div className="lg:col-span-5 space-y-2.5 max-h-[70vh] overflow-y-auto pr-1">
            {records.map(rec => {
              const active = rec.id === selectedRecord?.id;
              return (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => setSelectedId(rec.id)}
                  className={`w-full text-left p-4 rounded-xl border transition-all space-y-2 ${
                    active
                      ? 'bg-white border-primary shadow-md ring-1 ring-primary/20'
                      : 'bg-surface-container-lowest border-outline-variant/30 hover:border-primary/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-serif text-base text-primary font-normal line-clamp-2">
                      {rec.title}
                    </h3>
                    <span
                      className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        rec.visibility === 'avencis_internal'
                          ? 'bg-slate-100 text-slate-700 border border-slate-300'
                          : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      }`}
                    >
                      {rec.visibility === 'avencis_internal' ? (
                        <>
                          <Lock className="w-2.5 h-2.5" />
                          <span>Internal</span>
                        </>
                      ) : (
                        <>
                          <Eye className="w-2.5 h-2.5" />
                          <span>Client Visible</span>
                        </>
                      )}
                    </span>
                  </div>

                  <p className="text-xs text-on-surface-variant line-clamp-2 whitespace-pre-line">
                    {rec.content}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-on-surface-variant">
                    <span className="inline-flex items-center gap-1 font-medium text-primary">
                      <Building2 className="w-3 h-3 text-accent" />
                      <span>{rec.clientName || 'Avencis'}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Calendar className="w-3 h-3" />
                      <span>{rec.meetingDate}</span>
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Detail View */}
          {selectedRecord && (
            <div className="lg:col-span-7 bg-surface-container-lowest rounded-xl border border-outline-variant/30 shadow-sm overflow-hidden flex flex-col">
              <div className="p-5 border-b border-outline-variant/25 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="px-2 py-0.5 rounded bg-primary/10 text-primary font-bold">
                        {selectedRecord.clientName || 'Avencis'}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-surface-container text-on-surface-variant font-mono font-semibold">
                        {selectedRecord.meetingDate}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-bold ${
                          selectedRecord.visibility === 'avencis_internal'
                            ? 'bg-slate-100 text-slate-800 border border-slate-300'
                            : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        }`}
                      >
                        {selectedRecord.visibility === 'avencis_internal' ? (
                          <>
                            <Lock className="w-3 h-3" />
                            <span>Avencis Internal Only</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3 h-3" />
                            <span>Visible to Client Managers</span>
                          </>
                        )}
                      </span>
                      {selectedRecord.isArchived && (
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">
                          Archived
                        </span>
                      )}
                    </div>
                    <h2 className="font-serif text-xl sm:text-2xl text-primary font-normal">
                      {selectedRecord.title}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopyContent(selectedRecord)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-outline-variant/40 text-xs font-semibold text-primary hover:bg-surface-container-low"
                    >
                      {copiedId === selectedRecord.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-success" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(selectedRecord)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-outline-variant/40 text-xs font-semibold text-primary hover:bg-surface-container-low"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleArchive(selectedRecord)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-outline-variant/40 text-xs font-semibold text-on-surface-variant hover:text-primary hover:bg-surface-container-low"
                    >
                      {selectedRecord.isArchived ? (
                        <>
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Restore</span>
                        </>
                      ) : (
                        <>
                          <Archive className="w-3.5 h-3.5" />
                          <span>Archive</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {(selectedRecord.attendees || selectedRecord.meetingMode) && (
                  <div className="flex flex-wrap gap-4 text-xs text-on-surface-variant pt-1">
                    {selectedRecord.attendees && (
                      <span>
                        <strong>Attendees:</strong> {selectedRecord.attendees}
                      </span>
                    )}
                    {selectedRecord.meetingMode && (
                      <span>
                        <strong>Location / Mode:</strong> {selectedRecord.meetingMode}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Plain-text XSS-safe preserved formatting */}
              <div className="p-5 flex-1 bg-white">
                <div className="text-sm text-on-surface leading-relaxed whitespace-pre-wrap break-words font-sans">
                  {selectedRecord.content}
                </div>

                {selectedRecord.extraNotes && (
                  <div className="mt-5 pt-4 border-t border-outline-variant/20 text-xs text-on-surface-variant whitespace-pre-wrap">
                    <strong className="text-primary block mb-1">Additional Notes</strong>
                    {selectedRecord.extraNotes}
                  </div>
                )}
              </div>

              <div className="px-5 py-3 bg-surface-container-low/50 border-t border-outline-variant/20 text-[11px] text-on-surface-variant flex flex-wrap justify-between gap-2">
                <span>
                  Created by <strong>{selectedRecord.createdByName || 'User'}</strong> ·{' '}
                  {new Date(selectedRecord.createdAt).toLocaleString('en-IN')}
                </span>
                {selectedRecord.updatedByName && (
                  <span>
                    Updated by <strong>{selectedRecord.updatedByName}</strong> ·{' '}
                    {new Date(selectedRecord.updatedAt).toLocaleString('en-IN')}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create / Edit MOM Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-2 sm:p-4">
          <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-outline-variant/30 overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-4 bg-primary text-white flex items-center justify-between shrink-0">
              <div>
                <h2 className="font-serif text-lg font-normal">
                  {editingRecord ? 'Edit Minutes of Meeting' : 'Record Minutes of Meeting'}
                </h2>
                <p className="text-[11px] text-white/80">
                  Paste structured notes directly — line breaks and bullet points are preserved safely.
                </p>
              </div>
              <button type="button" onClick={() => setIsFormOpen(false)} className="p-1 rounded hover:bg-white/15">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="p-5 space-y-4 overflow-y-auto text-xs flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="font-bold text-primary block mb-1">Meeting Title / Subject *</label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={e => setFormTitle(e.target.value)}
                    placeholder="e.g. Monthly Operational Review — Q4 Action Plan"
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant/40 bg-surface-container-low text-xs focus:outline-none focus:border-primary"
                  />
                </div>

                <div>
                  <label className="font-bold text-primary block mb-1">Organization Context *</label>
                  {isSuperAdmin && !editingRecord ? (
                    <select
                      value={formClientId}
                      onChange={e => handleSelectClientChange(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-outline-variant/40 bg-surface-container-low text-xs font-semibold text-primary"
                    >
                      {availableClients.map(c => (
                        <option key={c.id} value={c.id}>
                          {c.isInternal || c.code === 'AVENCIS' ? `${c.name} (Internal)` : c.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      disabled
                      value={
                        availableClients.find(c => c.id === formClientId)?.name ||
                        editingRecord?.clientName ||
                        'Authorized Organization'
                      }
                      className="w-full px-3 py-2 rounded-lg border border-outline-variant/30 bg-surface-container text-xs font-semibold text-on-surface-variant"
                    />
                  )}
                </div>

                <div>
                  <label className="font-bold text-primary block mb-1">Meeting Date *</label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={e => setFormDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant/40 bg-surface-container-low text-xs"
                  />
                </div>
              </div>

              {/* Explicit Confidentiality / Visibility Control */}
              <div
                className={`p-3 rounded-xl border ${
                  formVisibility === 'avencis_internal'
                    ? 'bg-slate-50 border-slate-300'
                    : 'bg-emerald-50/70 border-emerald-200'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-primary">
                    {formVisibility === 'avencis_internal' ? (
                      <Lock className="w-4 h-4 text-slate-700" />
                    ) : (
                      <Eye className="w-4 h-4 text-emerald-700" />
                    )}
                    <span>
                      Visibility:{' '}
                      {formVisibility === 'avencis_internal'
                        ? 'Avencis Internal Only (Hidden from Client)'
                        : 'Client Visible (Accessible to Authorized Client Managers)'}
                    </span>
                  </div>

                  {isSuperAdmin && formContextType !== 'avencis' && (
                    <select
                      value={formVisibility}
                      onChange={e => setFormVisibility(e.target.value as MomVisibility)}
                      className="px-2.5 py-1 rounded-lg border border-outline-variant/40 bg-white text-xs font-semibold text-primary"
                    >
                      <option value="avencis_internal">Avencis Internal (Default)</option>
                      <option value="client_visible">Client Visible</option>
                    </select>
                  )}
                </div>
              </div>

              {/* Large Comfortable Paste-Friendly Content Box */}
              <div>
                <label className="font-bold text-primary block mb-1">
                  Minutes of Meeting / Points Discussed *
                </label>
                <textarea
                  required
                  rows={10}
                  value={formContent}
                  onChange={e => setFormContent(e.target.value)}
                  placeholder="Paste your meeting agenda, discussion summary, key decisions, and action items here..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline-variant/40 bg-surface-container-low text-sm leading-relaxed focus:outline-none focus:border-primary font-sans"
                />
              </div>

              {/* Progressive Disclosure: Optional Fields */}
              <div className="border border-outline-variant/30 rounded-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAdvanced(s => !s)}
                  className="w-full px-3.5 py-2.5 bg-surface-container-low flex items-center justify-between text-xs font-semibold text-primary"
                >
                  <span>Advanced Options (Attendees, Mode, Additional Notes)</span>
                  {showAdvanced ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                </button>
                {showAdvanced && (
                  <div className="p-3.5 space-y-3 bg-white">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="font-semibold text-on-surface block mb-1">Attendees</label>
                        <input
                          type="text"
                          value={formAttendees}
                          onChange={e => setFormAttendees(e.target.value)}
                          placeholder="e.g. Tauqir, Client Director, Operations Lead"
                          className="w-full px-3 py-1.5 rounded-lg border border-outline-variant/40 bg-surface-container-low text-xs"
                        />
                      </div>
                      <div>
                        <label className="font-semibold text-on-surface block mb-1">Location / Mode</label>
                        <input
                          type="text"
                          value={formMode}
                          onChange={e => setFormMode(e.target.value)}
                          placeholder="e.g. Google Meet, Plant Conference Room"
                          className="w-full px-3 py-1.5 rounded-lg border border-outline-variant/40 bg-surface-container-low text-xs"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="font-semibold text-on-surface block mb-1">Additional Notes</label>
                      <textarea
                        rows={2}
                        value={formExtraNotes}
                        onChange={e => setFormExtraNotes(e.target.value)}
                        placeholder="Optional follow-up remarks or reference links..."
                        className="w-full px-3 py-1.5 rounded-lg border border-outline-variant/40 bg-surface-container-low text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>

              {formError && (
                <div className="p-2.5 rounded-lg bg-error/10 border border-error/20 text-error text-xs font-medium">
                  {formError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-outline-variant/20">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 rounded-lg border border-outline-variant/40 text-xs font-semibold text-on-surface-variant hover:bg-surface-container"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-primary hover:bg-primary-dark text-white text-xs font-bold disabled:opacity-50"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingRecord ? 'Save Changes' : 'Save MOM Record'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
