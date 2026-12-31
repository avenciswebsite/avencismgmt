/**
 * Avencis Workforce Management (WFM)
 * Module & Multi-Company Task Context Provider
 *
 * Manages active ERP module switching without re-authentication, syncs client-wise
 * 4-module availability from Supabase (client_module_subscriptions), enforces
 * module dependency rules (Payroll -> Attendance & Workforce), and provides
 * the persistent Task Context Selector (Personal, All Companies, Avencis, or Client).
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
import { ConfigurableModuleId, ClientModuleConfig } from '../types';
import { policyService } from '../services/policyService';
import { useAuth } from './AuthContext';
import { useWorkspace } from './WorkspaceContext';

export type CompanyContextId = 'ALL' | 'PERSONAL' | string;

const DEFAULT_CLIENT_MODULES: ClientModuleConfig = {
  attendance_workforce: true,
  payroll: true,
  task_management: true,
  mom: true,
};

export interface ModuleContextType {
  activeModule: ModuleId;
  availableModules: ErpModuleDefinition[];
  switchModule: (moduleId: ModuleId) => void;
  // Task Module Global Company Context
  taskCompanyScope: CompanyContextId;
  setTaskCompanyScope: (scope: CompanyContextId) => void;
  isAllCompaniesMode: boolean;
  isPersonalScope: boolean;
  resolvedCompanyName: string;
  // 4-Module availability per client (DB-backed)
  clientModuleConfigs: Record<string, ClientModuleConfig>;
  isConfigurableModuleEnabled: (clientId: string, moduleId: ConfigurableModuleId) => boolean;
  updateClientModuleConfig: (
    clientId: string,
    config: ClientModuleConfig,
    notes?: string
  ) => Promise<{ success: boolean; error?: string }>;
  refreshModuleSubscriptions: () => Promise<void>;
  // Top-level module compatibility helpers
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
  contextType?: 'personal' | 'avencis' | 'client';
}

const ModuleContext = createContext<ModuleContextType | undefined>(undefined);

const STORAGE_SCOPE_KEY = 'avencis_task_company_scope';
const STORAGE_CLIENT_MODULES_KEY = 'avencis_client_module_configs_v2';

export const ModuleProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, isAuthenticated } = useAuth();
  const { availableClients, activeClientId } = useWorkspace();
  const location = useLocation();
  const navigate = useNavigate();

  const activeModule = useMemo(
    () => resolveModuleFromPath(location.pathname),
    [location.pathname]
  );

  const isSuperAdmin = currentUser?.role === 'super_admin' || Boolean(currentUser?.isAvencisStaff);

  const [taskCompanyScope, setTaskCompanyScopeState] = useState<CompanyContextId>(() => {
    try {
      return localStorage.getItem(STORAGE_SCOPE_KEY) || 'ALL';
    } catch {
      return 'ALL';
    }
  });

  const [clientModuleConfigs, setClientModuleConfigs] = useState<Record<string, ClientModuleConfig>>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_CLIENT_MODULES_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [quickAddPrefill, setQuickAddPrefill] = useState<QuickAddPrefill | null>(null);
  const [isCommandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [isShortcutsModalOpen, setShortcutsModalOpen] = useState(false);

  const refreshModuleSubscriptions = useCallback(async () => {
    if (!isAuthenticated || !currentUser) return;
    const targetClientId = !isSuperAdmin ? (currentUser.clientId || activeClientId) : undefined;
    const res = await policyService.getClientModuleSubscriptions(targetClientId || undefined);
    if (res.success && res.data) {
      setClientModuleConfigs(prev => {
        const merged = { ...prev, ...res.data };
        try {
          localStorage.setItem(STORAGE_CLIENT_MODULES_KEY, JSON.stringify(merged));
        } catch {
          // ignore
        }
        return merged;
      });
    }
  }, [isAuthenticated, currentUser, isSuperAdmin, activeClientId]);

  useEffect(() => {
    refreshModuleSubscriptions();
  }, [refreshModuleSubscriptions]);

  useEffect(() => {
    if (!currentUser) return;
    if (!isSuperAdmin) {
      const userClient = currentUser.clientId || activeClientId || '';
      if (taskCompanyScope !== 'PERSONAL' && userClient && taskCompanyScope !== userClient) {
        setTaskCompanyScopeState(userClient);
      }
      return;
    }

    if (
      taskCompanyScope !== 'ALL' &&
      taskCompanyScope !== 'PERSONAL' &&
      availableClients.length > 0 &&
      !availableClients.some(c => c.id === taskCompanyScope)
    ) {
      setTaskCompanyScopeState('ALL');
    }
  }, [currentUser, isSuperAdmin, activeClientId, availableClients, taskCompanyScope]);

  const setTaskCompanyScope = useCallback(
    (scope: CompanyContextId) => {
      if (!isSuperAdmin) {
        const allowed = scope === 'PERSONAL' ? 'PERSONAL' : (currentUser?.clientId || activeClientId || '');
        setTaskCompanyScopeState(allowed);
        return;
      }
      setTaskCompanyScopeState(scope);
      try {
        localStorage.setItem(STORAGE_SCOPE_KEY, scope);
      } catch {
        // ignore
      }
    },
    [isSuperAdmin, currentUser?.clientId, activeClientId]
  );

  const isConfigurableModuleEnabled = useCallback(
    (clientId: string, moduleId: ConfigurableModuleId): boolean => {
      if (!clientId) return false;
      const cfg = clientModuleConfigs[clientId];
      if (!cfg) return DEFAULT_CLIENT_MODULES[moduleId];
      return Boolean(cfg[moduleId]);
    },
    [clientModuleConfigs]
  );

  const isModuleEnabledForClient = useCallback(
    (clientId: string, moduleId: ModuleId): boolean => {
      if (!clientId) return moduleId !== 'mom';
      const cfg = clientModuleConfigs[clientId] || DEFAULT_CLIENT_MODULES;
      if (moduleId === 'attendance_payroll') {
        return Boolean(cfg.attendance_workforce || cfg.payroll);
      }
      if (moduleId === 'task_performance') {
        return Boolean(cfg.task_management);
      }
      if (moduleId === 'mom') {
        return Boolean(cfg.mom);
      }
      return true;
    },
    [clientModuleConfigs]
  );

  const updateClientModuleConfig = useCallback(
    async (
      clientId: string,
      config: ClientModuleConfig,
      notes?: string
    ): Promise<{ success: boolean; error?: string }> => {
      if (config.payroll && !config.attendance_workforce) {
        return {
          success: false,
          error: 'Payroll requires Attendance & Workforce Management to be enabled.',
        };
      }
      const res = await policyService.setClientModuleSubscriptions(clientId, config, notes);
      if (!res.success) {
        return { success: false, error: res.error?.message || 'Failed to update client modules.' };
      }
      setClientModuleConfigs(prev => {
        const updated = { ...prev, [clientId]: res.data || config };
        try {
          localStorage.setItem(STORAGE_CLIENT_MODULES_KEY, JSON.stringify(updated));
        } catch {
          // ignore
        }
        return updated;
      });
      return { success: true };
    },
    []
  );

  const enabledModulesByClient = useMemo(() => {
    const out: Record<string, ModuleId[]> = {};
    for (const [cid, cfg] of Object.entries(clientModuleConfigs)) {
      const list: ModuleId[] = [];
      if (cfg.attendance_workforce || cfg.payroll) list.push('attendance_payroll');
      if (cfg.task_management) list.push('task_performance');
      if (cfg.mom) list.push('mom');
      out[cid] = list;
    }
    return out;
  }, [clientModuleConfigs]);

  const setClientModuleEnabled = useCallback(
    (clientId: string, moduleId: ModuleId, enabled: boolean) => {
      const current = clientModuleConfigs[clientId] || { ...DEFAULT_CLIENT_MODULES };
      const next: ClientModuleConfig = { ...current };
      if (moduleId === 'attendance_payroll') {
        next.attendance_workforce = enabled;
        if (!enabled) next.payroll = false;
      } else if (moduleId === 'task_performance') {
        next.task_management = enabled;
      } else if (moduleId === 'mom') {
        next.mom = enabled;
      }
      void updateClientModuleConfig(clientId, next);
    },
    [clientModuleConfigs, updateClientModuleConfig]
  );

  const availableModules = useMemo(() => {
    if (!currentUser) return [];
    const targetClient = activeClientId || currentUser.clientId || '';
    return ERP_MODULES.filter(mod => {
      if (!mod.allowedRoles.includes(currentUser.role)) return false;
      // Non-Super Admin always restricted by their client's module subscription
      if (!isSuperAdmin && currentUser.clientId) {
        return isModuleEnabledForClient(currentUser.clientId, mod.id);
      }
      // Super Admins inside an active client workspace also see MOM / Tasks / Workforce accurately;
      // note Tasks remains accessible to Avencis Super Admins even if a client has client-facing tasks off
      if (isSuperAdmin && targetClient && mod.id === 'attendance_payroll') {
        // Keep Attendance & Payroll accessible in switcher if Super Admin wants admin dashboard
        return true;
      }
      return true;
    }).sort((a, b) => a.order - b.order);
  }, [currentUser, isSuperAdmin, activeClientId, isModuleEnabledForClient]);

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
  const isPersonalScope = taskCompanyScope === 'PERSONAL';

  const resolvedCompanyName = useMemo(() => {
    if (isPersonalScope) return 'Personal';
    if (isAllCompaniesMode) return 'All Companies';
    const match = availableClients.find(c => c.id === taskCompanyScope);
    return match?.name || availableClients.find(c => c.id === activeClientId)?.name || 'Organization';
  }, [isPersonalScope, isAllCompaniesMode, availableClients, taskCompanyScope, activeClientId]);

  const value = useMemo<ModuleContextType>(
    () => ({
      activeModule,
      availableModules,
      switchModule,
      taskCompanyScope,
      setTaskCompanyScope,
      isAllCompaniesMode,
      isPersonalScope,
      resolvedCompanyName,
      clientModuleConfigs,
      isConfigurableModuleEnabled,
      updateClientModuleConfig,
      refreshModuleSubscriptions,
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
      isPersonalScope,
      resolvedCompanyName,
      clientModuleConfigs,
      isConfigurableModuleEnabled,
      updateClientModuleConfig,
      refreshModuleSubscriptions,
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
