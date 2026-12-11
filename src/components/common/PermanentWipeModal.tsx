import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { authService } from '../../services/authService';
import {
  Trash2,
  AlertTriangle,
  ShieldAlert,
  X,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Lock,
} from 'lucide-react';

export interface PermanentWipeTarget {
  userId?: string | null;
  employeeId?: string | null;
  exactName: string;
  email?: string;
  subtitle?: string;
}

interface PermanentWipeModalProps {
  isOpen: boolean;
  onClose: () => void;
  target: PermanentWipeTarget | null;
  onPurgeSuccess: (result: {
    purgedUserId: string | null;
    purgedEmployeeId: string | null;
    deletedCounts: Record<string, number>;
  }) => void;
}

/**
 * Super Admin Exclusive Modal: Permanently erases a user account, linked employee profile,
 * and 100% of associated operational, payroll, attendance, and audit history.
 * Enforces exact name typing and explicit acknowledgement to prevent accidental deletion.
 */
export const PermanentWipeModal: React.FC<PermanentWipeModalProps> = ({
  isOpen,
  onClose,
  target,
  onPurgeSuccess,
}) => {
  const { currentUser } = useAuth();
  const [typedName, setTypedName] = useState('');
  const [isAcknowledged, setIsAcknowledged] = useState(false);
  const [isPurging, setIsPurging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTypedName('');
      setIsAcknowledged(false);
      setIsPurging(false);
      setErrorMsg(null);
    }
  }, [isOpen, target?.userId, target?.employeeId, target?.exactName]);

  const callerScope = useMemo(
    () => ({
      role: currentUser?.role,
      clientId: currentUser?.clientId,
      employeeId: currentUser?.employeeId,
    }),
    [currentUser?.role, currentUser?.clientId, currentUser?.employeeId]
  );

  // Strict UI Gate: Only Super Admin may view or interact with this modal
  if (!isOpen || !target || currentUser?.role !== 'super_admin') {
    return null;
  }

  const expectedName = (target.exactName || '').trim();
  const isExactMatch = expectedName.length > 0 && typedName.trim() === expectedName;
  const canConfirm = isExactMatch && isAcknowledged && !isPurging;

  const handleConfirmPurge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfirm) return;

    setIsPurging(true);
    setErrorMsg(null);

    try {
      const res = await authService.purgeUserCompletely(
        {
          userId: target.userId,
          employeeId: target.employeeId,
          confirmationName: typedName.trim(),
        },
        callerScope
      );

      if (!res.success || !res.data) {
        setErrorMsg(res.error?.message || 'Failed to permanently wipe user record and history.');
        setIsPurging(false);
        return;
      }

      onPurgeSuccess(res.data);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'An unexpected error occurred during permanent wipe.');
      setIsPurging(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/65 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={() => !isPurging && onClose()}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border-2 border-red-500/40 max-w-lg w-full max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-red-200 dark:border-red-900/50 bg-red-600 text-white flex items-center justify-between sticky top-0 z-10">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Trash2 className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center space-x-1.5">
                <span className="text-[10px] font-mono uppercase tracking-widest bg-black/25 px-2 py-0.5 rounded font-bold">
                  Super Admin Only
                </span>
              </div>
              <h3 className="text-base font-serif font-bold text-white mt-0.5">
                Permanently Wipe User & All History
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isPurging}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors disabled:opacity-40"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleConfirmPurge} className="p-4 sm:p-5 space-y-4 text-xs">
          {/* Target Summary Card */}
          <div className="p-3.5 rounded-xl bg-surface-container-low border border-surface-container-high flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
                Target Account / Employee
              </div>
              <div className="text-sm font-bold text-primary truncate mt-0.5">{expectedName}</div>
              {target.email && (
                <div className="text-[11px] text-on-surface-variant truncate">{target.email}</div>
              )}
              {target.subtitle && (
                <div className="text-[11px] font-mono text-on-surface-variant mt-0.5 truncate">
                  {target.subtitle}
                </div>
              )}
            </div>
            <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          </div>

          {/* Irreversible Danger Warning */}
          <div className="p-3.5 bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-800/70 rounded-xl space-y-2">
            <div className="flex items-center space-x-2 text-red-800 dark:text-red-200 font-bold">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <span>Irreversible Hard Wipe — Zero Recovery Possible</span>
            </div>
            <p className="text-red-800/90 dark:text-red-300/90 leading-relaxed text-[11px]">
              Unlike standard employee removal (which revokes access while preserving Form XIX statutory records), this Super Admin operation <strong>completely erases every trace</strong> of this person from the database:
            </p>
            <ul className="list-disc list-inside space-y-1 text-red-800/90 dark:text-red-300/90 text-[11px]">
              <li>Login credentials, active sessions, and user profile</li>
              <li>Employee master record, KYC (PAN, Aadhaar, UAN, ESIC), salary &amp; bank details</li>
              <li>All GPS attendance punches, daily muster logs, and regularisation / WFH history</li>
              <li>All leave balances, leave applications, payroll items, payslips, and audit trails</li>
            </ul>
          </div>

          {/* Exact Name Confirmation Input */}
          <div className="space-y-2 pt-1">
            <label className="block text-xs font-semibold text-on-surface">
              To confirm permanent deletion, type the exact full name{' '}
              <span className="inline-block px-2 py-0.5 rounded bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-200 font-mono font-bold select-all border border-red-200 dark:border-red-800">
                {expectedName}
              </span>
            </label>
            <div className="relative">
              <input
                type="text"
                value={typedName}
                onChange={(e) => setTypedName(e.target.value)}
                placeholder={`Type "${expectedName}" exactly`}
                disabled={isPurging}
                autoComplete="off"
                spellCheck={false}
                className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-medium bg-surface-container-lowest focus:outline-none transition-colors pr-24 ${
                  typedName.length === 0
                    ? 'border-outline-variant focus:border-red-500'
                    : isExactMatch
                    ? 'border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20 focus:border-emerald-600'
                    : 'border-red-400 focus:border-red-600'
                }`}
              />
              <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center space-x-1 pointer-events-none">
                {typedName.length > 0 && (
                  isExactMatch ? (
                    <span className="inline-flex items-center space-x-1 text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Matched</span>
                    </span>
                  ) : (
                    <span className="text-[10px] font-semibold text-red-600 bg-red-50 px-2 py-0.5 rounded-full">
                      No match
                    </span>
                  )
                )}
              </div>
            </div>
            <p className="text-[10px] text-on-surface-variant flex items-center space-x-1">
              <Lock className="w-3 h-3 shrink-0" />
              <span>Exact case-sensitive match required to unlock the wipe button.</span>
            </p>
          </div>

          {/* Explicit Acknowledgement Checkbox */}
          <label className="flex items-start space-x-2.5 p-3 rounded-xl bg-surface-container-low border border-surface-container-high cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isAcknowledged}
              onChange={(e) => setIsAcknowledged(e.target.checked)}
              disabled={isPurging}
              className="mt-0.5 rounded border-red-400 text-red-600 focus:ring-red-500"
            />
            <span className="text-[11px] text-on-surface leading-snug">
              I understand that wiping <strong>{expectedName}</strong> permanently destroys their account and all historical payroll/attendance records and cannot be undone.
            </span>
          </label>

          {errorMsg && (
            <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-300 text-red-800 dark:text-red-200 text-xs rounded-xl flex items-start space-x-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Footer Buttons */}
          <div className="pt-3 border-t border-surface-container-high flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isPurging}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-semibold text-on-surface-variant hover:bg-surface-container-high transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canConfirm}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-all flex items-center justify-center space-x-1.5 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isPurging ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Wiping All Data...</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Wipe User &amp; All History Permanently</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
