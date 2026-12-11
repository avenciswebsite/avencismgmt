/**
 * Avencis Workforce Management (WFM)
 * Module 02 — Unified Task & Performance Data Synchronization Context
 *
 * Ensures List, Kanban, Calendar, Table, Executive Overview, Projects,
 * Objectives, and KPIs operate on the exact same synchronized records.
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useWorkspace } from '../../../context/WorkspaceContext';
import { useModule } from '../../../context/ModuleContext';
import { employeeService, policyService } from '../../../services';
import { DepartmentRow, EmployeeRow } from '../../../services/serviceTypes';
import {
  CompanyKPI,
  CompanyObjective,
  TaskApproval,
  TaskLabel,
  TaskLayout,
  TaskModuleSettings,
  TaskNotification,
  TaskProject,
  TaskRecord,
  TaskSavedFilter,
  TaskTemplate,
  TaskUserPreferences,
} from '../types';
import {
  CreateTaskPayload,
  UpdateTaskPayload,
  objectiveKpiService,
  projectService,
  taskApprovalService,
  taskFilterLabelService,
  taskNotificationAnalyticsService,
  taskService,
} from '../services';
import { taskStore, OfflineMutationItem } from '../stores/taskStore';

export interface UndoEntry {
  id: string;
  label: string;
  taskId: string;
  restorePatch: UpdateTaskPayload;
}

export interface TaskDataContextType {
  tasks: TaskRecord[];
  projects: TaskProject[];
  objectives: CompanyObjective[];
  kpis: CompanyKPI[];
  labels: TaskLabel[];
  savedFilters: TaskSavedFilter[];
  templates: TaskTemplate[];
  approvals: TaskApproval[];
  notifications: TaskNotification[];
  employees: EmployeeRow[];
  departments: DepartmentRow[];
  userPrefs: TaskUserPreferences | null;
  moduleSettings: TaskModuleSettings | null;
  isLoading: boolean;
  schemaError: string | null;
  isOffline: boolean;
  outboxCount: number;
  outboxItems: OfflineMutationItem[];
  activeLayout: TaskLayout;
  setActiveLayout: (layout: TaskLayout) => void;
  selectedTaskId: string | null;
  openTaskDetail: (taskId: string) => void;
  closeTaskDetail: () => void;
  selectedTaskIds: string[];
  toggleTaskSelection: (taskId: string) => void;
  setSelectedTaskIds: (ids: string[]) => void;
  clearSelection: () => void;
  lastUndo: UndoEntry | null;
  executeUndo: () => Promise<void>;
  refreshAll: () => Promise<void>;
  createTask: (payload: Omit<CreateTaskPayload, 'creatorUserId' | 'creatorEmployeeId' | 'creatorName'>) => Promise<{ success: boolean; task?: TaskRecord; error?: string }>;
  updateTask: (taskId: string, patch: UpdateTaskPayload, undoLabel?: string) => Promise<{ success: boolean; error?: string }>;
  toggleCompleteTask: (task: TaskRecord) => Promise<{ success: boolean; error?: string }>;
  syncOfflineChanges: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  toggleFavorite: (item: { type: 'project' | 'label' | 'filter' | 'view'; id: string; label: string; route: string }) => Promise<void>;
  addRecentSearch: (q: string) => Promise<void>;
}

const TaskDataContext = createContext<TaskDataContextType | undefined>(undefined);

export const TaskDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser } = useAuth();
  const { availableClients } = useWorkspace();
  const { taskCompanyScope } = useModule();

  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [projects, setProjects] = useState<TaskProject[]>([]);
  const [objectives, setObjectives] = useState<CompanyObjective[]>([]);
  const [kpis, setKpis] = useState<CompanyKPI[]>([]);
  const [labels, setLabels] = useState<TaskLabel[]>([]);
  const [savedFilters, setSavedFilters] = useState<TaskSavedFilter[]>([]);
  const [templates, setTemplates] = useState<TaskTemplate[]>([]);
  const [approvals, setApprovals] = useState<TaskApproval[]>([]);
  const [notifications, setNotifications] = useState<TaskNotification[]>([]);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [userPrefs, setUserPrefs] = useState<TaskUserPreferences | null>(null);
  const [moduleSettings, setModuleSettings] = useState<TaskModuleSettings | null>(null);

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [outboxItems, setOutboxItems] = useState<OfflineMutationItem[]>(taskStore.getOutbox());
  const [activeLayout, setActiveLayout] = useState<TaskLayout>('list');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [lastUndo, setLastUndo] = useState<UndoEntry | null>(null);

  const callerScope = useMemo(
    () =>
      currentUser
        ? {
            role: currentUser.role,
            clientId: currentUser.clientId || null,
            employeeId: currentUser.employeeId || null,
          }
        : undefined,
    [currentUser?.role, currentUser?.clientId, currentUser?.employeeId]
  );

  // Bind & clear scoped offline store on user / tenant changes
  useEffect(() => {
    taskStore.bindSession(currentUser?.id || null, currentUser?.clientId || null);
    setOutboxItems(taskStore.getOutbox());
  }, [currentUser?.id, currentUser?.clientId]);

  // Network connectivity listener
  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
      taskService.syncOfflineOutbox().then(() => setOutboxItems(taskStore.getOutbox()));
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const refreshAll = useCallback(async () => {
    if (!currentUser) {
      setTasks([]);
      setProjects([]);
      setObjectives([]);
      setKpis([]);
      return;
    }

    setIsLoading(true);
    setSchemaError(null);

    const effectiveScope = currentUser.role === 'super_admin' ? taskCompanyScope : currentUser.clientId || '';
    if (!effectiveScope) {
      setIsLoading(false);
      return;
    }

    try {
      const [
        tasksRes,
        projsRes,
        objsRes,
        kpisRes,
        lblsRes,
        fltRes,
        tplRes,
        appRes,
        notifRes,
        prefsRes,
        empRes,
      ] = await Promise.all([
        taskService.getTasks({ clientId: effectiveScope, includeCompleted: true, includeArchived: true }, callerScope),
        projectService.getProjects(effectiveScope, callerScope),
        objectiveKpiService.getObjectives(effectiveScope, callerScope),
        objectiveKpiService.getKPIs(effectiveScope, callerScope),
        taskFilterLabelService.getLabels(effectiveScope),
        taskFilterLabelService.getSavedFilters(effectiveScope),
        taskFilterLabelService.getTemplates(effectiveScope),
        taskApprovalService.getApprovals(effectiveScope, callerScope),
        taskNotificationAnalyticsService.getNotifications(currentUser.id),
        taskFilterLabelService.getUserPreferences(currentUser.id),
        employeeService.getEmployees(effectiveScope !== 'ALL' ? { clientId: effectiveScope } : undefined, callerScope),
      ]);

      if (!tasksRes.success && tasksRes.error?.message?.includes('Migrations 26-29')) {
        setSchemaError(tasksRes.error.message);
      }

      const clientNameMap = new Map(availableClients.map(c => [c.id, c.name]));
      const emps = empRes.success && empRes.data ? empRes.data : [];
      const empMap = new Map(emps.map(e => [e.id, `${e.first_name} ${e.last_name}`]));
      const projMap = new Map((projsRes.data || []).map(p => [p.id, p.name]));
      const objMap = new Map((objsRes.data || []).map(o => [o.id, o.title]));
      const kpiMap = new Map((kpisRes.data || []).map(k => [k.id, k.name]));

      // Load departments for selected client or all clients
      let deptList: DepartmentRow[] = [];
      if (effectiveScope !== 'ALL') {
        const dRes = await policyService.getDepartments(effectiveScope);
        if (dRes.success && dRes.data) deptList = dRes.data;
        const setRes = await taskNotificationAnalyticsService.getModuleSettings(effectiveScope);
        if (setRes.success && setRes.data) setModuleSettings(setRes.data);
      } else {
        const dResults = await Promise.all(availableClients.map(c => policyService.getDepartments(c.id)));
        dResults.forEach(r => {
          if (r.success && r.data) deptList.push(...r.data);
        });
      }
      const deptMap = new Map(deptList.map(d => [d.id, d.name]));

      const hydratedTasks = (tasksRes.data || []).map(t => ({
        ...t,
        clientName: t.clientName || clientNameMap.get(t.clientId),
        primaryAssigneeName: t.primaryAssigneeId ? empMap.get(t.primaryAssigneeId) || t.primaryAssigneeName : undefined,
        projectName: t.projectId ? projMap.get(t.projectId) || t.projectName : undefined,
        departmentName: t.departmentId ? deptMap.get(t.departmentId) || t.departmentName : undefined,
        objectiveTitle: t.objectiveId ? objMap.get(t.objectiveId) : undefined,
        kpiName: t.kpiId ? kpiMap.get(t.kpiId) : undefined,
      }));

      setTasks(hydratedTasks);
      setProjects((projsRes.data || []).map(p => ({ ...p, clientName: clientNameMap.get(p.clientId) })));
      setObjectives(
        (objsRes.data || []).map(o => ({
          ...o,
          clientName: clientNameMap.get(o.clientId),
          departmentName: o.departmentId ? deptMap.get(o.departmentId) : undefined,
          ownerName: o.ownerEmployeeId ? empMap.get(o.ownerEmployeeId) : undefined,
        }))
      );
      setKpis(
        (kpisRes.data || []).map(k => ({
          ...k,
          clientName: clientNameMap.get(k.clientId),
          objectiveTitle: k.objectiveId ? objMap.get(k.objectiveId) : undefined,
          responsibleName: k.responsibleEmployeeId ? empMap.get(k.responsibleEmployeeId) : undefined,
        }))
      );
      setLabels(lblsRes.data || []);
      setSavedFilters(fltRes.data || []);
      setTemplates(tplRes.data || []);
      setApprovals(appRes.data || []);
      setNotifications(notifRes.data || []);
      if (prefsRes.success && prefsRes.data) {
        setUserPrefs(prefsRes.data);
      }
      setEmployees(emps);
      setDepartments(deptList);
      setOutboxItems(taskStore.getOutbox());
    } catch (err: any) {
      setSchemaError(err?.message || 'Failed to load task module data.');
    } finally {
      setIsLoading(false);
    }
  }, [currentUser?.id, currentUser?.role, currentUser?.clientId, taskCompanyScope, callerScope, availableClients]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const createTask = useCallback(
    async (payload: Omit<CreateTaskPayload, 'creatorUserId' | 'creatorEmployeeId' | 'creatorName'>) => {
      if (!currentUser) return { success: false, error: 'Authentication required.' };
      const clientObj = availableClients.find(c => c.id === payload.clientId);
      const res = await taskService.createTask(
        {
          ...payload,
          clientCode: clientObj?.code || payload.clientCode,
          creatorUserId: currentUser.id,
          creatorEmployeeId: currentUser.employeeId || null,
          creatorName: currentUser.fullName,
        },
        callerScope
      );
      if (!res.success || !res.data) {
        return { success: false, error: res.error?.message || 'Failed to create task.' };
      }
      setOutboxItems(taskStore.getOutbox());
      await refreshAll();
      return { success: true, task: res.data };
    },
    [currentUser, availableClients, callerScope, refreshAll]
  );

  const updateTask = useCallback(
    async (taskId: string, patch: UpdateTaskPayload, undoLabel?: string) => {
      const prev = tasks.find(t => t.id === taskId);
      const res = await taskService.updateTask(taskId, patch, callerScope);
      if (!res.success) {
        return { success: false, error: res.error?.message || 'Failed to update task.' };
      }
      if (prev && undoLabel) {
        setLastUndo({
          id: `undo-${Date.now()}`,
          label: undoLabel,
          taskId,
          restorePatch: {
            statusKey: prev.statusKey,
            priority: prev.priority,
            scheduledDate: prev.scheduledDate,
            isArchived: prev.isArchived,
          },
        });
      }
      setOutboxItems(taskStore.getOutbox());
      await refreshAll();
      return { success: true };
    },
    [tasks, callerScope, refreshAll]
  );

  const toggleCompleteTask = useCallback(
    async (task: TaskRecord) => {
      const nextStatus = task.statusKey === 'completed' ? 'todo' : 'completed';
      if (task.recurrenceRuleId && nextStatus === 'completed') {
        const res = await taskFilterLabelService.completeRecurringTaskAndAdvance(
          task.id,
          currentUser?.id || ''
        );
        if (!res.success) return { success: false, error: res.error?.message };
        await refreshAll();
        return { success: true };
      }
      return updateTask(
        task.id,
        { statusKey: nextStatus },
        nextStatus === 'completed' ? `Completed "${task.title}"` : `Reopened "${task.title}"`
      );
    },
    [currentUser?.id, refreshAll, updateTask]
  );

  const executeUndo = useCallback(async () => {
    if (!lastUndo) return;
    const entry = lastUndo;
    setLastUndo(null);
    await taskService.updateTask(entry.taskId, entry.restorePatch, callerScope);
    await refreshAll();
  }, [lastUndo, callerScope, refreshAll]);

  const syncOfflineChanges = useCallback(async () => {
    await taskService.syncOfflineOutbox();
    setOutboxItems(taskStore.getOutbox());
    await refreshAll();
  }, [refreshAll]);

  const markNotificationRead = useCallback(async (id: string) => {
    await taskNotificationAnalyticsService.markNotificationRead(id);
    setNotifications(prev => prev.map(n => (n.id === id ? { ...n, isRead: true } : n)));
  }, []);

  const toggleFavorite = useCallback(
    async (item: { type: 'project' | 'label' | 'filter' | 'view'; id: string; label: string; route: string }) => {
      if (!userPrefs) return;
      const exists = userPrefs.favoriteItems.some(f => f.type === item.type && f.id === item.id);
      const nextFavs = exists
        ? userPrefs.favoriteItems.filter(f => !(f.type === item.type && f.id === item.id))
        : [...userPrefs.favoriteItems, item];
      const updated = { ...userPrefs, favoriteItems: nextFavs };
      setUserPrefs(updated);
      await taskFilterLabelService.saveUserPreferences(updated);
    },
    [userPrefs]
  );

  const addRecentSearch = useCallback(
    async (q: string) => {
      if (!userPrefs || !q.trim()) return;
      const next = [q.trim(), ...userPrefs.recentSearches.filter(x => x !== q.trim())].slice(0, 8);
      const updated = { ...userPrefs, recentSearches: next };
      setUserPrefs(updated);
      await taskFilterLabelService.saveUserPreferences(updated);
    },
    [userPrefs]
  );

  const toggleTaskSelection = useCallback((taskId: string) => {
    setSelectedTaskIds(prev => (prev.includes(taskId) ? prev.filter(id => id !== taskId) : [...prev, taskId]));
  }, []);

  const clearSelection = useCallback(() => setSelectedTaskIds([]), []);

  const value = useMemo<TaskDataContextType>(
    () => ({
      tasks,
      projects,
      objectives,
      kpis,
      labels,
      savedFilters,
      templates,
      approvals,
      notifications,
      employees,
      departments,
      userPrefs,
      moduleSettings,
      isLoading,
      schemaError,
      isOffline,
      outboxCount: outboxItems.length,
      outboxItems,
      activeLayout,
      setActiveLayout,
      selectedTaskId,
      openTaskDetail: setSelectedTaskId,
      closeTaskDetail: () => setSelectedTaskId(null),
      selectedTaskIds,
      toggleTaskSelection,
      setSelectedTaskIds,
      clearSelection,
      lastUndo,
      executeUndo,
      refreshAll,
      createTask,
      updateTask,
      toggleCompleteTask,
      syncOfflineChanges,
      markNotificationRead,
      toggleFavorite,
      addRecentSearch,
    }),
    [
      tasks,
      projects,
      objectives,
      kpis,
      labels,
      savedFilters,
      templates,
      approvals,
      notifications,
      employees,
      departments,
      userPrefs,
      moduleSettings,
      isLoading,
      schemaError,
      isOffline,
      outboxItems,
      activeLayout,
      selectedTaskId,
      selectedTaskIds,
      toggleTaskSelection,
      clearSelection,
      lastUndo,
      executeUndo,
      refreshAll,
      createTask,
      updateTask,
      toggleCompleteTask,
      syncOfflineChanges,
      markNotificationRead,
      toggleFavorite,
      addRecentSearch,
    ]
  );

  return <TaskDataContext.Provider value={value}>{children}</TaskDataContext.Provider>;
};

export const useTaskData = () => {
  const ctx = useContext(TaskDataContext);
  if (!ctx) throw new Error('useTaskData must be used within a TaskDataProvider');
  return ctx;
};
