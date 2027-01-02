/**
 * Avencis Workforce Management (WFM)
 * Milestone 3 — Monthly Attendance Master Panel (Employee × Date Matrix)
 *
 * Interactive organization-wide monthly attendance matrix inside Client Overview:
 * - Batch loads employees, daily records, leaves, corrections, holidays & payroll lock state
 * - Supports 28/29/30/31-day months, sticky employee column, desktop & mobile horizontal scroll
 * - Read-only for Client Managers; Super Admins can click cells to perform audited overrides
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Search,
  SlidersHorizontal,
  Lock,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  X,
  Clock,
  Loader2,
  RefreshCw,
  Info,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  attendanceService,
  MatrixCell,
  MatrixCellStatus,
  MatrixCorrectionTargetStatus,
  MatrixEmployeeRow,
  MonthlyAttendanceMatrixResult,
} from '../../services/attendanceService';
import { CallerScope } from '../../services/serviceTypes';

interface AttendanceMasterPanelProps {
  clientId: string;
  clientName?: string;
}

interface StatusMeta {
  code: string;
  label: string;
  cellClass: string;
  badgeClass: string;
}

const STATUS_META: Record<MatrixCellStatus, StatusMeta> = {
  PRESENT: {
    code: 'P',
    label: 'Present',
    cellClass: 'bg-emerald-100/90 text-emerald-900 border-emerald-300 hover:bg-emerald-200',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  ABSENT: {
    code: 'A',
    label: 'Absent',
    cellClass: 'bg-red-100/90 text-red-900 border-red-300 hover:bg-red-200',
    badgeClass: 'bg-red-100 text-red-800 border-red-200',
  },
  WORK_FROM_HOME: {
    code: 'WFH',
    label: 'Work From Home',
    cellClass: 'bg-blue-100/90 text-blue-900 border-blue-300 hover:bg-blue-200',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
  },
  HALF_DAY: {
    code: 'HD',
    label: 'Half Day',
    cellClass: 'bg-amber-100/90 text-amber-900 border-amber-300 hover:bg-amber-200',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  LATE: {
    code: 'L',
    label: 'Late',
    cellClass: 'bg-yellow-100/90 text-yellow-900 border-yellow-300 hover:bg-yellow-200',
    badgeClass: 'bg-yellow-100 text-yellow-800 border-yellow-200',
  },
  ON_DUTY: {
    code: 'OD',
    label: 'On Duty / Field',
    cellClass: 'bg-indigo-100/90 text-indigo-900 border-indigo-300 hover:bg-indigo-200',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  },
  PAID_LEAVE: {
    code: 'PL',
    label: 'Approved Leave',
    cellClass: 'bg-purple-100/90 text-purple-900 border-purple-300 hover:bg-purple-200',
    badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
  },
  UNPAID_LEAVE: {
    code: 'LWP',
    label: 'Unpaid Leave (LWP)',
    cellClass: 'bg-rose-100/90 text-rose-900 border-rose-300 hover:bg-rose-200',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
  },
  WEEKLY_OFF: {
    code: 'WO',
    label: 'Weekly Off',
    cellClass: 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  HOLIDAY: {
    code: 'HO',
    label: 'Public Holiday',
    cellClass: 'bg-teal-100/90 text-teal-900 border-teal-300 hover:bg-teal-200',
    badgeClass: 'bg-teal-100 text-teal-800 border-teal-200',
  },
  MISSING_PUNCH: {
    code: 'MP',
    label: 'Missing Punch-Out',
    cellClass: 'bg-orange-100/90 text-orange-900 border-orange-300 hover:bg-orange-200',
    badgeClass: 'bg-orange-100 text-orange-800 border-orange-200',
  },
  PENDING_REGULARISATION: {
    code: 'REQ',
    label: 'Pending Regularisation',
    cellClass: 'bg-orange-50 text-orange-800 border-orange-300 border-dashed hover:bg-orange-100',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-300',
  },
  UNMARKED: {
    code: '·',
    label: 'Unmarked / No Record',
    cellClass: 'bg-surface-container-low text-on-surface-variant border-outline-variant/40 hover:bg-surface-container',
    badgeClass: 'bg-surface-container text-on-surface-variant border-outline-variant/40',
  },
  BEFORE_JOINING: {
    code: '—',
    label: 'Before Joining Date',
    cellClass: 'bg-surface-container-lowest text-outline border-outline-variant/20 cursor-not-allowed',
    badgeClass: 'bg-surface-container text-outline border-outline-variant/20',
  },
  AFTER_EXIT: {
    code: '—',
    label: 'After Last Working Day',
    cellClass: 'bg-surface-container-lowest text-outline border-outline-variant/20 cursor-not-allowed',
    badgeClass: 'bg-surface-container text-outline border-outline-variant/20',
  },
  FUTURE: {
    code: '',
    label: 'Upcoming Day',
    cellClass: 'bg-white text-outline border-outline-variant/25 hover:bg-surface-container-low',
    badgeClass: 'bg-surface-container text-on-surface-variant border-outline-variant/30',
  },
};

const EDITABLE_STATUS_OPTIONS: { value: MatrixCorrectionTargetStatus; label: string }[] = [
  { value: 'PRESENT', label: 'Present (P)' },
  { value: 'WORK_FROM_HOME', label: 'Work From Home (WFH)' },
  { value: 'HALF_DAY', label: 'Half Day (HD)' },
  { value: 'ABSENT', label: 'Absent (A)' },
  { value: 'PAID_LEAVE', label: 'Approved Paid Leave (PL)' },
  { value: 'UNPAID_LEAVE', label: 'Unpaid Leave / LWP (LWP)' },
  { value: 'ON_DUTY', label: 'On Duty / Field Visit (OD)' },
  { value: 'LATE', label: 'Late Arrival (L)' },
  { value: 'WEEKLY_OFF', label: 'Weekly Off (WO)' },
  { value: 'HOLIDAY', label: 'Public Holiday (HO)' },
];

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const AttendanceMasterPanel: React.FC<AttendanceMasterPanelProps> = ({ clientId, clientName }) => {
  const { currentUser } = useAuth();
  const isSuperAdmin = currentUser?.role === 'super_admin' || Boolean(currentUser?.isAvencisStaff);
  const canEditMatrix =
    isSuperAdmin ||
    ['client_admin', 'hr_admin', 'client_manager', 'location_manager'].includes(currentUser?.role || '');

  const now = useMemo(() => new Date(), []);
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth() + 1);

  const [matrix, setMatrix] = useState<MonthlyAttendanceMatrixResult | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filters (progressive disclosure)
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

  // Interactive Correction Drawer State (Super Admin only)
  const [selectedCell, setSelectedCell] = useState<{
    row: MatrixEmployeeRow;
    cell: MatrixCell;
    isFuture: boolean;
  } | null>(null);
  const [editStatus, setEditStatus] = useState<MatrixCorrectionTargetStatus>('PRESENT');
  const [editReason, setEditReason] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const callerScope = useMemo<CallerScope | undefined>(
    () =>
      currentUser
        ? {
            role: currentUser.role,
            clientId: currentUser.clientId || clientId,
            employeeId: currentUser.employeeId || null,
          }
        : undefined,
    [currentUser, clientId]
  );

  const loadMatrix = useCallback(async () => {
    if (!clientId) return;
    setIsLoading(true);
    setErrorMsg(null);
    const res = await attendanceService.getMonthlyAttendanceMatrix(
      clientId,
      selectedYear,
      selectedMonth,
      callerScope
    );
    if (res.success && res.data) {
      setMatrix(res.data);
    } else {
      setErrorMsg(res.error?.message || 'Unable to load monthly attendance matrix.');
    }
    setIsLoading(false);
  }, [clientId, selectedYear, selectedMonth, callerScope]);

  useEffect(() => {
    loadMatrix();
  }, [loadMatrix]);

  const handlePrevMonth = () => {
    if (selectedMonth === 1) {
      setSelectedMonth(12);
      setSelectedYear(y => y - 1);
    } else {
      setSelectedMonth(m => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonth === 12) {
      setSelectedMonth(1);
      setSelectedYear(y => y + 1);
    } else {
      setSelectedMonth(m => m + 1);
    }
  };

  const departments = useMemo(() => {
    if (!matrix) return [];
    const set = new Map<string, string>();
    matrix.rows.forEach(r => set.set(r.departmentName, r.departmentName));
    return Array.from(set.values()).sort();
  }, [matrix]);

  const categories = useMemo(() => {
    if (!matrix) return [];
    return Array.from(new Set(matrix.rows.map(r => r.employmentArrangement))).sort();
  }, [matrix]);

  const filteredRows = useMemo(() => {
    if (!matrix) return [];
    return matrix.rows.filter(r => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        if (
          !r.fullName.toLowerCase().includes(q) &&
          !r.employeeCode.toLowerCase().includes(q) &&
          !r.designation.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      if (deptFilter !== 'ALL' && r.departmentName !== deptFilter) return false;
      if (categoryFilter !== 'ALL' && r.employmentArrangement !== categoryFilter) return false;
      if (statusFilter !== 'ALL') {
        const hasStatus = Object.values(r.cells).some(
          c => c.status === statusFilter || (statusFilter === 'MISSING_PUNCH' && c.missingPunch)
        );
        if (!hasStatus) return false;
      }
      return true;
    });
  }, [matrix, searchQuery, deptFilter, categoryFilter, statusFilter]);

  const orgTotals = useMemo(() => {
    return filteredRows.reduce(
      (acc, r) => ({
        present: acc.present + r.summary.present,
        wfh: acc.wfh + r.summary.wfh,
        absent: acc.absent + r.summary.absent,
        halfDay: acc.halfDay + r.summary.halfDay,
        leaves: acc.leaves + r.summary.leaveDays,
        exceptions: acc.exceptions + r.summary.missingPunch + r.summary.pendingRegularisation,
      }),
      { present: 0, wfh: 0, absent: 0, halfDay: 0, leaves: 0, exceptions: 0 }
    );
  }, [filteredRows]);

  const openCellEditor = (row: MatrixEmployeeRow, cell: MatrixCell, isFuture: boolean) => {
    if (cell.status === 'BEFORE_JOINING' || cell.status === 'AFTER_EXIT') return;
    setSelectedCell({ row, cell, isFuture });
    const initialTarget: MatrixCorrectionTargetStatus =
      cell.rawStatus && EDITABLE_STATUS_OPTIONS.some(o => o.value === cell.rawStatus)
        ? (cell.rawStatus as MatrixCorrectionTargetStatus)
        : cell.status === 'WORK_FROM_HOME'
        ? 'WORK_FROM_HOME'
        : 'PRESENT';
    setEditStatus(initialTarget);
    setEditReason('');
    setSaveError(null);
  };

  const handleSaveCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCell || !canEditMatrix) return;
    if (matrix?.payrollLocked) {
      setSaveError('Payroll is finalized and locked for this period. Attendance corrections are disabled.');
      return;
    }
    if (!editReason.trim() || editReason.trim().length < 3) {
      setSaveError('Please enter a brief audit reason for this attendance correction.');
      return;
    }

    setIsSaving(true);
    setSaveError(null);

    const res = await attendanceService.superadminCorrectAttendance(
      {
        employeeId: selectedCell.row.employeeId,
        date: selectedCell.cell.date,
        newStatus: editStatus,
        reason: editReason.trim(),
        expectedUpdatedAt: selectedCell.cell.updatedAt,
      },
      callerScope
    );

    setIsSaving(false);

    if (!res.success) {
      setSaveError(res.error?.message || 'Could not save attendance correction.');
      return;
    }

    setToastMsg(
      `Updated ${selectedCell.row.fullName} on ${selectedCell.cell.date} to ${STATUS_META[editStatus]?.label || editStatus}.`
    );
    setSelectedCell(null);
    await loadMatrix();
    setTimeout(() => setToastMsg(null), 5000);
  };

  const yearOptions = useMemo(() => {
    const base = now.getFullYear();
    return [base - 1, base, base + 1];
  }, [now]);

  return (
    <section
      aria-label="Monthly Attendance Master Panel"
      className="bg-surface-container-lowest rounded-xl border border-outline-variant/30 shadow-sm overflow-hidden"
    >
      {/* Header & Month Controls */}
      <div className="p-4 sm:p-5 border-b border-outline-variant/25 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <CalendarDays className="w-5 h-5 text-accent" />
            <h2 className="font-serif text-xl text-primary font-normal">
              Monthly Attendance Master Panel
            </h2>
            {canEditMatrix ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                <ShieldCheck className="w-3 h-3" />
                <span>Interactive Attendance Editing Enabled</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant">
                <span>View Only</span>
              </span>
            )}
            {matrix?.payrollLocked && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                <Lock className="w-3 h-3" />
                <span>Payroll Locked ({MONTH_NAMES[selectedMonth - 1]} {selectedYear})</span>
              </span>
            )}
          </div>
          <p className="text-xs text-on-surface-variant mt-0.5">
            {clientName || 'Organization'} day-by-day employee attendance matrix for{' '}
            <strong>{MONTH_NAMES[selectedMonth - 1]} {selectedYear}</strong> ({matrix?.daysInMonth || 30} days).
          </p>
        </div>

        {/* Month Navigation Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center bg-surface-container-low border border-outline-variant/30 rounded-lg p-0.5">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="Previous Month"
              className="p-1.5 rounded hover:bg-surface-container text-on-surface transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <select
              aria-label="Select Month"
              value={selectedMonth}
              onChange={e => setSelectedMonth(Number(e.target.value))}
              className="bg-transparent text-xs font-bold text-primary px-2 py-1 focus:outline-none"
            >
              {MONTH_NAMES.map((m, idx) => (
                <option key={m} value={idx + 1}>{m}</option>
              ))}
            </select>
            <select
              aria-label="Select Year"
              value={selectedYear}
              onChange={e => setSelectedYear(Number(e.target.value))}
              className="bg-transparent text-xs font-bold text-primary px-2 py-1 focus:outline-none"
            >
              {yearOptions.map(y => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="Next Month"
              className="p-1.5 rounded hover:bg-surface-container text-on-surface transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={loadMatrix}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container border border-outline-variant/30 text-xs font-semibold text-primary transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {toastMsg && (
        <div className="mx-4 mt-3 p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{toastMsg}</span>
          </div>
          <button type="button" onClick={() => setToastMsg(null)} className="text-emerald-700 hover:text-emerald-900">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search, Summary Strip & Progressive Filters */}
      <div className="px-4 sm:px-5 py-3 bg-surface-container-low/50 border-b border-outline-variant/20 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-outline" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search employee or ID..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-outline-variant/40 rounded-lg focus:outline-none focus:border-primary"
              />
            </div>

            <select
              aria-label="Filter by Department"
              value={deptFilter}
              onChange={e => setDeptFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-outline-variant/40 rounded-lg text-on-surface focus:outline-none"
            >
              <option value="ALL">All Departments</option>
              {departments.map(d => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowMoreFilters(s => !s)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg border transition-colors ${
                showMoreFilters || statusFilter !== 'ALL' || categoryFilter !== 'ALL'
                  ? 'bg-primary/10 border-primary/30 text-primary font-semibold'
                  : 'bg-white border-outline-variant/40 text-on-surface-variant hover:text-primary'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>More Filters</span>
            </button>
          </div>

          {/* Organization Monthly Rollup Pills */}
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="px-2 py-1 rounded bg-white border border-outline-variant/30 font-semibold text-primary">
              Staff: {filteredRows.length}
            </span>
            <span className="px-2 py-1 rounded bg-emerald-50 border border-emerald-200 font-semibold text-emerald-800">
              P: {orgTotals.present}
            </span>
            <span className="px-2 py-1 rounded bg-blue-50 border border-blue-200 font-semibold text-blue-800">
              WFH: {orgTotals.wfh}
            </span>
            <span className="px-2 py-1 rounded bg-amber-50 border border-amber-200 font-semibold text-amber-800">
              HD: {orgTotals.halfDay}
            </span>
            <span className="px-2 py-1 rounded bg-purple-50 border border-purple-200 font-semibold text-purple-800">
              Leave: {orgTotals.leaves}
            </span>
            <span className="px-2 py-1 rounded bg-red-50 border border-red-200 font-semibold text-red-800">
              Absent: {orgTotals.absent}
            </span>
            {orgTotals.exceptions > 0 && (
              <span className="px-2 py-1 rounded bg-orange-50 border border-orange-200 font-semibold text-orange-800">
                Exceptions: {orgTotals.exceptions}
              </span>
            )}
          </div>
        </div>

        {/* Expandable Secondary Filters */}
        {showMoreFilters && (
          <div className="pt-2 border-t border-outline-variant/20 flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-on-surface-variant font-medium">Contains Status:</span>
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                className="px-2.5 py-1 bg-white border border-outline-variant/40 rounded-lg text-xs"
              >
                <option value="ALL">All Statuses</option>
                <option value="PRESENT">Present (P)</option>
                <option value="ABSENT">Absent (A)</option>
                <option value="WORK_FROM_HOME">Work From Home (WFH)</option>
                <option value="HALF_DAY">Half Day (HD)</option>
                <option value="PAID_LEAVE">Paid Leave (PL)</option>
                <option value="UNPAID_LEAVE">Unpaid Leave (LWP)</option>
                <option value="MISSING_PUNCH">Missing Punch-Out (MP)</option>
                <option value="PENDING_REGULARISATION">Pending Regularisation (REQ)</option>
                <option value="UNMARKED">Unmarked</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-on-surface-variant font-medium">Category:</span>
              <select
                value={categoryFilter}
                onChange={e => setCategoryFilter(e.target.value)}
                className="px-2.5 py-1 bg-white border border-outline-variant/40 rounded-lg text-xs"
              >
                <option value="ALL">All Categories</option>
                {categories.map(cat => (
                  <option key={cat} value={cat}>{cat.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </div>

            {(statusFilter !== 'ALL' || categoryFilter !== 'ALL' || deptFilter !== 'ALL' || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('ALL');
                  setCategoryFilter('ALL');
                  setDeptFilter('ALL');
                  setSearchQuery('');
                }}
                className="text-xs font-semibold text-accent hover:underline"
              >
                Clear All Filters
              </button>
            )}
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="px-4 sm:px-5 py-2 border-b border-outline-variant/20 bg-white flex flex-wrap items-center gap-2 text-[10px]">
        <span className="font-bold uppercase tracking-wider text-on-surface-variant mr-1">Legend:</span>
        {(
          [
            'PRESENT',
            'WORK_FROM_HOME',
            'HALF_DAY',
            'LATE',
            'PAID_LEAVE',
            'ABSENT',
            'WEEKLY_OFF',
            'HOLIDAY',
            'ON_DUTY',
            'MISSING_PUNCH',
            'PENDING_REGULARISATION',
            'UNMARKED',
          ] as MatrixCellStatus[]
        ).map(st => {
          const m = STATUS_META[st];
          return (
            <span
              key={st}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-semibold ${m.badgeClass}`}
            >
              <span className="font-mono font-bold">{m.code || '·'}</span>
              <span>{m.label}</span>
            </span>
          );
        })}
      </div>

      {/* Body States */}
      {isLoading && (
        <div className="p-10 text-center space-y-2 text-xs text-on-surface-variant">
          <Loader2 className="w-6 h-6 animate-spin text-primary mx-auto" />
          <p>Loading monthly attendance matrix...</p>
        </div>
      )}

      {!isLoading && errorMsg && (
        <div className="p-6 m-4 rounded-lg bg-error/10 border border-error/20 text-xs text-error flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={loadMatrix}
            className="px-3 py-1 bg-error text-white rounded font-bold"
          >
            Retry
          </button>
        </div>
      )}

      {!isLoading && !errorMsg && filteredRows.length === 0 && (
        <div className="p-10 text-center text-xs text-on-surface-variant">
          No employees matched the selected attendance filters for this organization.
        </div>
      )}

      {/* Responsive Matrix Grid */}
      {!isLoading && !errorMsg && matrix && filteredRows.length > 0 && (
        <div className="overflow-auto max-w-full max-h-[65vh] relative">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-20">
              <tr className="bg-surface-container-low border-b border-outline-variant/30 text-[10px] text-on-surface-variant shadow-[0_2px_4px_rgba(0,0,0,0.03)]">
                <th className="sticky left-0 top-0 z-30 bg-surface-container-low px-3 py-2.5 font-bold text-primary border-r border-outline-variant/30 min-w-[165px] sm:min-w-[210px] shadow-[2px_0_4px_rgba(0,0,0,0.03)]">
                  Employee
                </th>
                {matrix.days.map(day => (
                  <th
                    key={day.date}
                    title={day.holidayName || `${day.date} (${day.weekdayShort})`}
                    className={`px-1 py-2 text-center font-bold border-r border-outline-variant/15 min-w-[34px] sm:min-w-[32px] ${
                      day.isToday
                        ? 'bg-accent/15 text-accent ring-1 ring-inset ring-accent/40'
                        : day.holidayName
                        ? 'bg-teal-50 text-teal-800'
                        : day.isWeeklyOff
                        ? 'bg-slate-100/80 text-slate-600'
                        : ''
                    }`}
                  >
                    <div className="leading-tight">{day.day}</div>
                    <div className="text-[9px] font-medium opacity-80">{day.weekdayShort.slice(0, 2)}</div>
                  </th>
                ))}
                <th className="px-2 py-2 text-center font-bold text-emerald-800 bg-emerald-50/60 border-l border-outline-variant/30 min-w-[34px]" title="Present + Late + On Duty">P</th>
                <th className="px-2 py-2 text-center font-bold text-blue-800 bg-blue-50/60 min-w-[38px]" title="Work From Home">WFH</th>
                <th className="px-2 py-2 text-center font-bold text-amber-800 bg-amber-50/60 min-w-[34px]" title="Half Day">HD</th>
                <th className="px-2 py-2 text-center font-bold text-purple-800 bg-purple-50/60 min-w-[34px]" title="Paid Leave Days">L</th>
                <th className="px-2 py-2 text-center font-bold text-red-800 bg-red-50/60 min-w-[34px]" title="Absent & Unpaid Leave Days">A</th>
                <th
                  className="px-2.5 py-2 text-right font-bold text-primary bg-surface-container-low min-w-[54px]"
                  title="Operational attendance ratio across elapsed working days (excluding weekly offs, holidays, and approved paid leave)"
                >
                  Att %
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/20 text-xs">
              {filteredRows.map(row => (
                <tr key={row.employeeId} className="hover:bg-surface-container-low/40 transition-colors">
                  {/* Sticky Employee Column */}
                  <td className="sticky left-0 z-10 bg-white px-3 py-2 border-r border-outline-variant/30 shadow-[2px_0_4px_rgba(0,0,0,0.03)]">
                    <div className="font-semibold text-primary truncate max-w-[150px] sm:max-w-[195px]" title={row.fullName}>
                      {row.fullName}
                    </div>
                    <div className="text-[10px] text-on-surface-variant flex items-center gap-1.5 truncate max-w-[150px] sm:max-w-[195px]">
                      <span className="font-mono font-semibold text-secondary">{row.employeeCode}</span>
                      <span>·</span>
                      <span className="truncate">{row.departmentName}</span>
                    </div>
                  </td>

                  {/* Calendar Cells */}
                  {matrix.days.map(day => {
                    const cell = row.cells[day.date];
                    const effectiveDisplayStatus: MatrixCellStatus =
                      cell.missingPunch ? 'MISSING_PUNCH' : cell.status;
                    const meta = STATUS_META[effectiveDisplayStatus] || STATUS_META.UNMARKED;
                    const tooltip = `${row.fullName} · ${day.date} (${meta.label})${
                      cell.checkInTime ? ` | In: ${cell.checkInTime}` : ''
                    }${cell.checkOutTime ? ` Out: ${cell.checkOutTime}` : ''}${
                      cell.correctionReason ? ` | Reason: ${cell.correctionReason}` : ''
                    }`;

                    return (
                      <td key={day.date} className="p-0.5 border-r border-outline-variant/15 text-center align-middle">
                        <button
                          type="button"
                          onClick={() => openCellEditor(row, cell, day.isFuture)}
                          disabled={cell.status === 'BEFORE_JOINING' || cell.status === 'AFTER_EXIT'}
                          title={tooltip}
                          aria-label={tooltip}
                          className={`w-8 h-8 sm:w-7 sm:h-7 mx-auto rounded border text-[10px] font-bold flex items-center justify-center relative transition-colors ${meta.cellClass}`}
                        >
                          <span>{meta.code}</span>
                          {cell.isRegularised && (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-primary absolute top-0.5 right-0.5"
                              title="Manually corrected / regularised"
                            />
                          )}
                        </button>
                      </td>
                    );
                  })}

                  {/* Employee Totals */}
                  <td className="px-2 py-2 text-center font-bold text-emerald-800 bg-emerald-50/30 border-l border-outline-variant/30 text-[11px]">
                    {row.summary.present}
                  </td>
                  <td className="px-2 py-2 text-center font-bold text-blue-800 bg-blue-50/30 text-[11px]">
                    {row.summary.wfh}
                  </td>
                  <td className="px-2 py-2 text-center font-bold text-amber-800 bg-amber-50/30 text-[11px]">
                    {row.summary.halfDay}
                  </td>
                  <td className="px-2 py-2 text-center font-bold text-purple-800 bg-purple-50/30 text-[11px]">
                    {row.summary.leaveDays}
                  </td>
                  <td className="px-2 py-2 text-center font-bold text-red-800 bg-red-50/30 text-[11px]">
                    {row.summary.absent}
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono font-bold text-primary bg-surface-container-low/40 text-[11px]">
                    {row.summary.attendancePercent !== null ? `${row.summary.attendancePercent}%` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Footer note */}
      <div className="px-4 sm:px-5 py-2.5 bg-surface-container-low/40 border-t border-outline-variant/20 flex flex-wrap items-center justify-between gap-2 text-[11px] text-on-surface-variant">
        <div className="flex items-center gap-1.5">
          <Info className="w-3.5 h-3.5 text-primary shrink-0" />
          <span>
            Attendance % reflects elapsed post-joining working days excluding weekly offs, holidays, and approved leave. Blue dot indicates an audited manual adjustment.
          </span>
        </div>
        {isSuperAdmin && (
          <span className="font-semibold text-primary">
            Click any cell to inspect or override attendance
          </span>
        )}
      </div>

      {/* Super Admin Correction / Cell Detail Drawer Modal (Mobile Bottom-Sheet + Desktop Modal) */}
      {selectedCell && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl border border-outline-variant/30 overflow-hidden max-h-[90vh] overflow-y-auto">
            <div className="px-5 py-4 bg-primary text-white flex items-center justify-between">
              <div>
                <h3 className="font-serif text-lg font-normal">{selectedCell.row.fullName}</h3>
                <p className="text-xs text-white/80">
                  {selectedCell.row.employeeCode} · {selectedCell.cell.date}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCell(null)}
                className="p-1 rounded hover:bg-white/15"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {/* Existing Attendance Snapshot */}
              <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/30 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-on-surface-variant font-semibold">Current Status:</span>
                  <span
                    className={`px-2 py-0.5 rounded border font-bold text-[11px] ${
                      (STATUS_META[selectedCell.cell.status] || STATUS_META.UNMARKED).badgeClass
                    }`}
                  >
                    {(STATUS_META[selectedCell.cell.status] || STATUS_META.UNMARKED).label}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-outline-variant/20">
                  <div className="flex items-center gap-1.5 text-on-surface-variant">
                    <Clock className="w-3.5 h-3.5 text-primary" />
                    <span>In: <strong>{selectedCell.cell.checkInTime || 'No punch'}</strong></span>
                  </div>
                  <div className="flex items-center gap-1.5 text-on-surface-variant">
                    <Clock className="w-3.5 h-3.5 text-primary" />
                    <span>Out: <strong>{selectedCell.cell.checkOutTime || 'No punch'}</strong></span>
                  </div>
                </div>
                {selectedCell.cell.correctionReason && (
                  <div className="pt-1 border-t border-outline-variant/20 text-[11px] text-on-surface-variant">
                    <strong>Audit Note:</strong> {selectedCell.cell.correctionReason}
                  </div>
                )}
              </div>

              {!canEditMatrix ? (
                <div className="p-3 rounded-lg bg-surface-container text-on-surface-variant text-xs">
                  Editing attendance cells directly on the Master Panel is restricted to authorized Managers and Avencis Super Admins.
                </div>
              ) : matrix?.payrollLocked ? (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2">
                  <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Payroll for {MONTH_NAMES[selectedMonth - 1]} {selectedYear} is finalized and locked. Reopen payroll before making attendance changes.
                  </span>
                </div>
              ) : (
                <form onSubmit={handleSaveCorrection} className="space-y-3.5">
                  <div>
                    <label className="block font-bold text-primary mb-1">Set Effective Attendance Status *</label>
                    <select
                      value={editStatus}
                      onChange={e => setEditStatus(e.target.value as MatrixCorrectionTargetStatus)}
                      className="w-full px-3 py-2 rounded-lg border border-outline-variant/50 bg-surface-container-low text-xs font-semibold text-primary focus:outline-none focus:border-primary"
                    >
                      {EDITABLE_STATUS_OPTIONS.map(opt => (
                        <option
                          key={opt.value}
                          value={opt.value}
                          disabled={selectedCell.isFuture && ['ABSENT', 'HALF_DAY', 'LATE'].includes(opt.value)}
                        >
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <p className="text-[10px] text-on-surface-variant mt-1">
                      Original GPS punch timestamps are preserved without fabrication. Leave balances remain unchanged.
                    </p>
                  </div>

                  <div>
                    <label className="block font-bold text-primary mb-1">Reason for Correction *</label>
                    <textarea
                      rows={3}
                      required
                      value={editReason}
                      onChange={e => setEditReason(e.target.value)}
                      placeholder="e.g. Employee was physically on-site at plant, forgot mobile punch-in."
                      className="w-full px-3 py-2 rounded-lg border border-outline-variant/50 bg-surface-container-low text-xs focus:outline-none focus:border-primary"
                    />
                  </div>

                  {saveError && (
                    <div className="p-2.5 rounded-lg bg-error/10 border border-error/20 text-error text-xs font-medium flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{saveError}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setSelectedCell(null)}
                      className="px-4 py-2 rounded-lg border border-outline-variant/40 text-xs font-semibold text-on-surface-variant hover:bg-surface-container"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSaving}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary hover:bg-primary-dark text-white text-xs font-bold disabled:opacity-50"
                    >
                      {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Save Audited Correction</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
