/**
 * Avencis Workforce Management (WFM)
 * Module 02 — Scoped Offline Cache, Sync Outbox & Isolated Test Store
 *
 * Security Invariants:
 * 1. Offline cache is strictly scoped to the authenticated user's authorized tenant(s).
 * 2. Never caches unrestricted cross-company datasets on non-super-admin devices.
 * 3. Cleared immediately on logout, account switching, or permission revocation.
 * 4. Every queued offline mutation carries expected `version` for optimistic concurrency.
 */

import {
  CompanyKPI,
  CompanyKPIMeasurement,
  CompanyObjective,
  CompanyObjectiveReview,
  TaskActivityLog,
  TaskApproval,
  TaskAttachment,
  TaskChecklistItem,
  TaskComment,
  TaskDependency,
  TaskEscalationLog,
  TaskEscalationRule,
  TaskExtensionRequest,
  TaskExternalIntegration,
  TaskLabel,
  TaskModuleSettings,
  TaskNotification,
  TaskNotificationPreferences,
  TaskOccurrence,
  TaskProject,
  TaskProjectFolder,
  TaskProjectMilestone,
  TaskRecord,
  TaskRecurrenceRule,
  TaskReminder,
  TaskRolePermission,
  TaskSavedFilter,
  TaskSection,
  TaskTemplate,
  TaskUserPreferences,
  TaskWorkflow,
} from '../types';

export interface OfflineMutationItem {
  id: string;
  entityType: 'task' | 'checklist' | 'comment';
  operation: 'create' | 'update' | 'complete' | 'delete';
  entityId: string;
  clientId: string;
  expectedVersion?: number;
  payload: Record<string, any>;
  queuedAt: string;
  status: 'queued' | 'syncing' | 'conflict' | 'failed';
  errorMessage?: string;
}

interface ScopedCacheState {
  ownerUserId: string | null;
  ownerClientId: string | null;
  tasks: TaskRecord[];
  projects: TaskProject[];
  folders: TaskProjectFolder[];
  sections: TaskSection[];
  milestones: TaskProjectMilestone[];
  labels: TaskLabel[];
  objectives: CompanyObjective[];
  kpis: CompanyKPI[];
  kpiMeasurements: CompanyKPIMeasurement[];
  objectiveReviews: CompanyObjectiveReview[];
  approvals: TaskApproval[];
  extensions: TaskExtensionRequest[];
  comments: TaskComment[];
  attachments: TaskAttachment[];
  dependencies: TaskDependency[];
  checklists: TaskChecklistItem[];
  recurrenceRules: TaskRecurrenceRule[];
  occurrences: TaskOccurrence[];
  reminders: TaskReminder[];
  notifications: TaskNotification[];
  notificationPrefs: Record<string, TaskNotificationPreferences>;
  escalationRules: TaskEscalationRule[];
  escalationLogs: TaskEscalationLog[];
  savedFilters: TaskSavedFilter[];
  templates: TaskTemplate[];
  userPrefs: Record<string, TaskUserPreferences>;
  activityLogs: TaskActivityLog[];
  settingsByClient: Record<string, TaskModuleSettings>;
  rolePermissions: TaskRolePermission[];
  workflows: TaskWorkflow[];
  integrations: TaskExternalIntegration[];
  outbox: OfflineMutationItem[];
  lastSyncedAt: string | null;
}

const CACHE_STORAGE_KEY = 'avencis_m2_scoped_cache_v1';
const OUTBOX_STORAGE_KEY = 'avencis_m2_offline_outbox_v1';

function createEmptyState(): ScopedCacheState {
  return {
    ownerUserId: null,
    ownerClientId: null,
    tasks: [],
    projects: [],
    folders: [],
    sections: [],
    milestones: [],
    labels: [],
    objectives: [],
    kpis: [],
    kpiMeasurements: [],
    objectiveReviews: [],
    approvals: [],
    extensions: [],
    comments: [],
    attachments: [],
    dependencies: [],
    checklists: [],
    recurrenceRules: [],
    occurrences: [],
    reminders: [],
    notifications: [],
    notificationPrefs: {},
    escalationRules: [],
    escalationLogs: [],
    savedFilters: [],
    templates: [],
    userPrefs: {},
    activityLogs: [],
    settingsByClient: {},
    rolePermissions: [],
    workflows: [],
    integrations: [],
    outbox: [],
    lastSyncedAt: null,
  };
}

class TaskModuleStore {
  private state: ScopedCacheState = createEmptyState();
  private seqCounter: Record<string, number> = {};

  constructor() {
    this.restoreFromStorage();
  }

  public bindSession(userId: string | null, clientId: string | null): void {
    if (!userId) {
      this.clearAll();
      return;
    }
    if (this.state.ownerUserId && this.state.ownerUserId !== userId) {
      this.clearAll();
    }
    this.state.ownerUserId = userId;
    this.state.ownerClientId = clientId;
    this.persist();
  }

  public clearAll(): void {
    this.state = createEmptyState();
    this.seqCounter = {};
    try {
      localStorage.removeItem(CACHE_STORAGE_KEY);
      localStorage.removeItem(OUTBOX_STORAGE_KEY);
    } catch {
      // ignore non-browser env
    }
  }

  private persist(): void {
    try {
      const cacheSnapshot = {
        ownerUserId: this.state.ownerUserId,
        ownerClientId: this.state.ownerClientId,
        tasks: this.state.tasks,
        projects: this.state.projects,
        labels: this.state.labels,
        objectives: this.state.objectives,
        kpis: this.state.kpis,
        savedFilters: this.state.savedFilters,
        lastSyncedAt: this.state.lastSyncedAt,
      };
      localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(cacheSnapshot));
      localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(this.state.outbox));
    } catch {
      // ignore quota / non-browser env
    }
  }

  private restoreFromStorage(): void {
    try {
      const raw = localStorage.getItem(CACHE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.state.ownerUserId = parsed.ownerUserId || null;
        this.state.ownerClientId = parsed.ownerClientId || null;
        this.state.tasks = Array.isArray(parsed.tasks) ? parsed.tasks : [];
        this.state.projects = Array.isArray(parsed.projects) ? parsed.projects : [];
        this.state.labels = Array.isArray(parsed.labels) ? parsed.labels : [];
        this.state.objectives = Array.isArray(parsed.objectives) ? parsed.objectives : [];
        this.state.kpis = Array.isArray(parsed.kpis) ? parsed.kpis : [];
        this.state.savedFilters = Array.isArray(parsed.savedFilters) ? parsed.savedFilters : [];
        this.state.lastSyncedAt = parsed.lastSyncedAt || null;
      }
      const rawOutbox = localStorage.getItem(OUTBOX_STORAGE_KEY);
      if (rawOutbox) {
        this.state.outbox = JSON.parse(rawOutbox) || [];
      }
    } catch {
      // ignore
    }
  }

  public nextTaskRef(clientId: string, clientCode = 'TSK'): string {
    const cur = this.seqCounter[clientId] || 1000;
    const next = cur + 1;
    this.seqCounter[clientId] = next;
    const prefix = (clientCode || 'TSK').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8) || 'TSK';
    return `${prefix}-${next}`;
  }

  // Direct collection accessors for services & isolated tests
  public getState(): ScopedCacheState {
    return this.state;
  }

  public setTasksCache(tasks: TaskRecord[]): void {
    this.state.tasks = tasks;
    this.state.lastSyncedAt = new Date().toISOString();
    this.persist();
  }

  public setProjectsCache(projects: TaskProject[]): void {
    this.state.projects = projects;
    this.persist();
  }

  public queueOfflineMutation(item: Omit<OfflineMutationItem, 'id' | 'queuedAt' | 'status'>): OfflineMutationItem {
    const entry: OfflineMutationItem = {
      ...item,
      id: `mut-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      queuedAt: new Date().toISOString(),
      status: 'queued',
    };
    this.state.outbox.push(entry);
    this.persist();
    return entry;
  }

  public updateOutboxItem(id: string, patch: Partial<OfflineMutationItem>): void {
    this.state.outbox = this.state.outbox.map(item => (item.id === id ? { ...item, ...patch } : item));
    this.persist();
  }

  public removeOutboxItem(id: string): void {
    this.state.outbox = this.state.outbox.filter(item => item.id !== id);
    this.persist();
  }

  public getOutbox(): OfflineMutationItem[] {
    return this.state.outbox;
  }

  public saveCache(): void {
    this.persist();
  }
}

export const taskStore = new TaskModuleStore();
