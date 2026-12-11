/**
 * Avencis Workforce Management (WFM)
 * Module & Multi-Company Task Context Provider
 *
 * Manages active ERP module switching without re-authentication and
 * provides the persistent Company Context Selector ('ALL' for super_admin,
 * Avencis internal org, or specific client organization).
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ERP_MODULES,
  ErpModuleDefinition,
  ModuleId,
  resolveModuleFromPath,
  getModuleDefaultPath,
} from '../modules/moduleRegistry';
import { useAuth } from './AuthContext';
import { useWorkspace } from './WorkspaceContext';

export type CompanyContextId = 'ALL' | string;

export interface ModuleContextType {
  activeModule: ModuleId;
  availableModules: ErpModuleDefinition[];
  switchModule: (moduleId: ModuleId) => void;
  // Task Module Global Company Context
  taskCompanyScope: CompanyContextId;
  setTaskCompanyScope: (scope: CompanyContextId) => void;
  isAllCompaniesMode: boolean;
  resolvedCompanyName: string;
  // Module availability per client
  enabledModulesByClient: Record<string, ModuleId[]>;
  isModuleEnabledForClient: (clientId: string, moduleId: ModuleId) => boolean;
  setClientModuleEnabled: (clientId: string, moduleId: ModuleId, enabled: boolean) => void;
  // Global Quick Add / Command Palette triggers
  isQuickAddOpen: boolean;
  openQuickAdd: (prefill?: QuickAddPrefill) => void;
  closeQuickAdd: () => void;
  quickAddPrefill: QuickAddPrefill | null;
  isCommandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  isShortcutsModalOpen: boolean;
  setShortcutsModalOpen: (open: boolean) => void;
}

export interface QuickAddPrefill {
  projectId?: string;
  sectionId?: string;
  statusKey?: string;
  scheduledDate?: string;
  parentTaskId?: string;
  objectiveId?: string;
  kpiId?: string;
  clientId?: string;
}

const ModuleContext = createContext<ModuleContextType | undefined>(undefined);

const STORAGE_SCOPE_KEY = 'avencis_task_company_scope';
const STORAGE_CLIENT_MODULES_KEY = 'avencis_client_module_subscriptions';

export const ModuleProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser } = useAuth();
  const { availableClients, activeClientId } = useWorkspace();
  const location = useLocation();
  const navigate = useNavigate();

  const activeModule = useMemo(
    () => resolveModuleFromPath(location.pathname),
    [location.pathname]
  );

  const isSuperAdmin = currentUser?.role === 'super_admin';

  // Persist task company context safely, obeying database/RBAC boundaries
  const [taskCompanyScope, setTaskCompanyScopeState] = useState<CompanyContextId>(() => {
    try {
      return localStorage.getItem(STORAGE_SCOPE_KEY) || 'ALL';
    } catch {
      return 'ALL';
    }
  });

  // Client module subscriptions (in-memory/local cache synced with DB when available)
  const [enabledModulesByClient, setEnabledModulesByClient] = useState<Record<string, ModuleId[]>>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_CLIENT_MODULES_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  // Modals / Palettes
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [quickAddPrefill, setQuickAddPrefill] = useState<QuickAddPrefill | null>(null);
  const [isCommandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [isShortcutsModalOpen, setShortcutsModalOpen] = useState(false);

  // Enforce tenant boundary on taskCompanyScope whenever user or clients change
  useEffect(() => {
    if (!currentUser) return;
    if (!isSuperAdmin) {
      const userClient = currentUser.clientId || activeClientId || '';
      if (userClient && taskCompanyScope !== userClient) {
        setTaskCompanyScopeState(userClient);
      }
      return;
    }

    // Super admin: validate saved scope is 'ALL' or an existing accessible client
    if (
      taskCompanyScope !== 'ALL' &&
      availableClients.length > 0 &&
      !availableClients.some(c => c.id === taskCompanyScope)
    ) {
      setTaskCompanyScopeState('ALL');
    }
  }, [currentUser, isSuperAdmin, activeClientId, availableClients, taskCompanyScope]);

  const setTaskCompanyScope = useCallback(
    (scope: CompanyContextId) => {
      if (!isSuperAdmin) {
        // Non-super-admin cannot switch outside their assigned client
        const forced = currentUser?.clientId || activeClientId || '';
        setTaskCompanyScopeState(forced);
        return;
      }
      setTaskCompanyScopeState(scope);
      try {
        localStorage.setItem(STORAGE_SCOPE_KEY, scope);
      } catch {
        // ignore storage restrictions
      }
    },
    [isSuperAdmin, currentUser?.clientId, activeClientId]
  );

  const isModuleEnabledForClient = useCallback(
    (clientId: string, moduleId: ModuleId): boolean => {
      if (moduleId === 'attendance_payroll') return true;
      const list = enabledModulesByClient[clientId];
      if (!list) return true; // default enabled unless explicitly disabled
      return list.includes(moduleId);
    },
    [enabledModulesByClient]
  );

  const setClientModuleEnabled = useCallback(
    (clientId: string, moduleId: ModuleId, enabled: boolean) => {
      setEnabledModulesByClient(prev => {
        const current = prev[clientId] || ['attendance_payroll', 'task_performance'];
        const next = enabled
          ? Array.from(new Set([...current, moduleId]))
          : current.filter(m => m !== moduleId || m === 'attendance_payroll');
        const updated = { ...prev, [clientId]: next };
        try {
          localStorage.setItem(STORAGE_CLIENT_MODULES_KEY, JSON.stringify(updated));
        } catch {
          // ignore
        }
        return updated;
      });
    },
    []
  );

  const availableModules = useMemo(() => {
    if (!currentUser) return [];
    return ERP_MODULES.filter(mod => {
      if (!mod.allowedRoles.includes(currentUser.role)) return false;
      if (!isSuperAdmin && currentUser.clientId) {
        return isModuleEnabledForClient(currentUser.clientId, mod.id);
      }
      return true;
    }).sort((a, b) => a.order - b.order);
  }, [currentUser, isSuperAdmin, isModuleEnabledForClient]);

  const switchModule = useCallback(
    (moduleId: ModuleId) => {
      const target = getModuleDefaultPath(moduleId, currentUser?.role);
      navigate(target);
    },
    [navigate, currentUser?.role]
  );

  const openQuickAdd = useCallback((prefill?: QuickAddPrefill) => {
    setQuickAddPrefill(prefill || null);
    setIsQuickAddOpen(true);
  }, []);

  const closeQuickAdd = useCallback(() => {
    setIsQuickAddOpen(false);
    setQuickAddPrefill(null);
  }, []);

  const isAllCompaniesMode = isSuperAdmin && taskCompanyScope === 'ALL';

  const resolvedCompanyName = useMemo(() => {
    if (isAllCompaniesMode) return 'All Companies';
    const match = availableClients.find(c => c.id === taskCompanyScope);
    return match?.name || availableClients.find(c => c.id === activeClientId)?.name || 'Organization';
  }, [isAllCompaniesMode, availableClients, taskCompanyScope, activeClientId]);

  const value = useMemo<ModuleContextType>(
    () => ({
      activeModule,
      availableModules,
      switchModule,
      taskCompanyScope,
      setTaskCompanyScope,
      isAllCompaniesMode,
      resolvedCompanyName,
      enabledModulesByClient,
      isModuleEnabledForClient,
      setClientModuleEnabled,
      isQuickAddOpen,
      openQuickAdd,
      closeQuickAdd,
      quickAddPrefill,
      isCommandPaletteOpen,
      setCommandPaletteOpen,
      isShortcutsModalOpen,
      setShortcutsModalOpen,
    }),
    [
      activeModule,
      availableModules,
      switchModule,
      taskCompanyScope,
      setTaskCompanyScope,
      isAllCompaniesMode,
      resolvedCompanyName,
      enabledModulesByClient,
      isModuleEnabledForClient,
      setClientModuleEnabled,
      isQuickAddOpen,
      openQuickAdd,
      closeQuickAdd,
      quickAddPrefill,
      isCommandPaletteOpen,
      isShortcutsModalOpen,
    ]
  );

  return <ModuleContext.Provider value={value}>{children}</ModuleContext.Provider>;
};

export const useModule = () => {
  const ctx = useContext(ModuleContext);
  if (!ctx) throw new Error('useModule must be used within a ModuleProvider');
  return ctx;
};
