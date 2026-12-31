/**
 * Avencis Workforce Management (WFM)
 * Module 02 — Task, Project, Objective & Performance Domain Types
 */

import { UserRole } from '../../../types';

export type TaskPriority = 'p1' | 'p2' | 'p3' | 'p4';

export type TaskStatusKey =
  | 'inbox'
  | 'todo'
  | 'in_progress'
  | 'waiting'
  | 'blocked'
  | 'in_review'
  | 'completed'
  | 'cancelled';

export type TaskType =
  | 'operational'
  | 'project'
  | 'personal'
  | 'company_initiative'
  | 'kpi_action'
  | 'approval_item';

export type AssignmentScope = 'individual' | 'department' | 'company' | 'personal';

export type TaskContextType = 'personal' | 'avencis' | 'client';

export type TaskVisibility =
  | 'company'
  | 'department'
  | 'project'
  | 'private_personal'
  | 'avencis_internal'
  | 'client_visible';

export type ApprovalStatus =
  | 'not_required'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'changes_requested';

export type TaskLayout = 'list' | 'board' | 'calendar' | 'table';

export type ExtendedTaskRole =
  | UserRole
  | 'project_manager'
  | 'reviewer'
  | 'external_guest'
  | 'auditor'
  | 'department_coordinator'
  | 'objective_owner';

export interface TaskWorkflowStatus {
  id: string;
  clientId: string;
  workflowId: string;
  statusKey: TaskStatusKey;
  label: string;
  color: string;
  category: 'backlog' | 'active' | 'blocked' | 'review' | 'done' | 'cancelled';
  sortOrder: number;
  isTerminal: boolean;
}

export interface TaskWorkflow {
  id: string;
  clientId: string;
  name: string;
  description?: string;
  isDefault: boolean;
  isActive: boolean;
  statuses: TaskWorkflowStatus[];
}

export type RecurrenceFrequency =
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'quarterly'
  | 'yearly'
  | 'every_n_days'
  | 'every_n_weeks'
  | 'working_days'
  | 'custom';

export type RecurrenceScheduleMode = 'fixed' | 'flexible_period' | 'from_completion';
export type RecurrenceMonthlyRule =
  | 'specific_date'
  | 'first_day'
  | 'last_day'
  | 'first_working_day'
  | 'last_working_day'
  | 'nth_weekday'
  | 'flexible_month';
export type RecurrenceMissedPolicy = 'record_as_missed' | 'carry_forward' | 'require_completion';
export type RecurrenceScheduleStatus = 'active' | 'paused' | 'discontinued' | 'archived' | 'deleted';

export interface TaskRecurrenceRule {
  id: string;
  clientId: string;
  clientName?: string;
  contextType?: TaskContextType;
  assigneeUserId?: string | null;
  sourceTaskId?: string | null;
  title: string;
  description?: string | null;
  assignmentScope: AssignmentScope;
  primaryAssigneeId?: string | null;
  primaryAssigneeName?: string;
  departmentId?: string | null;
  departmentName?: string;
  projectId?: string | null;
  projectName?: string;
  priority: TaskPriority;
  visibility: TaskVisibility;
  labelIds?: string[];
  requiresApproval: boolean;
  frequency: RecurrenceFrequency;
  intervalValue: number;
  weekdays?: number[]; // 0=Sun..6=Sat
  monthDay?: number | null;
  monthWeekdayOrdinal?: 1 | 2 | 3 | 4 | -1 | null;
  monthWeekday?: number | null;
  monthlyRule?: RecurrenceMonthlyRule;
  monthEndPolicy?: 'clamp_to_last_day' | 'skip_month';
  useWorkingDaysOnly: boolean;
  scheduleMode: RecurrenceScheduleMode;
  weekStartDay?: number; // 0=Sun..6=Sat (default 1 = Monday)
  startDate: string; // YYYY-MM-DD
  endType: 'never' | 'on_date' | 'after_occurrences';
  endDate?: string | null;
  maxOccurrences?: number | null;
  occurrencesGenerated: number;
  scheduledTime?: string | null; // HH:mm
  deadlineTime?: string | null; // HH:mm
  deadlineOffsetHours?: number | null;
  missedPolicy: RecurrenceMissedPolicy;
  scheduleStatus: RecurrenceScheduleStatus;
  pausedAt?: string | null;
  pausedUntil?: string | null;
  pausedPeriodsRemaining?: number | null;
  discontinuedAt?: string | null;
  discontinuedBy?: string | null;
  archivedAt?: string | null;
  deletedAt?: string | null;
  nextOccurrenceDate?: string | null;
  lastReconciledAt?: string | null;
  lastGenerationError?: string | null;
  reminderMinutesBefore?: number | null;
  reminderTime?: string | null;
  timezone: string;
  ruleSummary?: string | null;
  isActive: boolean;
  version: number;
  createdBy?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export type TaskOccurrenceStatus =
  | 'scheduled'
  | 'pending'
  | 'in_progress'
  | 'in_review'
  | 'completed'
  | 'skipped'
  | 'missed'
  | 'overdue'
  | 'rescheduled'
  | 'cancelled';

export interface TaskOccurrence {
  id: string;
  clientId: string;
  recurrenceRuleId: string;
  seriesId: string;
  taskId?: string | null;
  occurrenceIndex: number;
  occurrenceDate: string; // YYYY-MM-DD
  occurrenceKey: string;
  periodStart?: string;
  periodEnd?: string;
  scheduledTime?: string | null;
  dueAt?: string | null;
  status: TaskOccurrenceStatus;
  assigneeId?: string | null;
  assigneeNameSnapshot?: string | null;
  rescheduledTo?: string | null;
  completedAt?: string | null;
  completedBy?: string | null;
  completedByName?: string | null;
  isLate?: boolean;
  reopenedAt?: string | null;
  reopenedBy?: string | null;
  skippedBy?: string | null;
  skippedAt?: string | null;
  skippedReason?: string | null;
  missedAt?: string | null;
  approvalStatus?: ApprovalStatus;
  isEditedSingle?: boolean;
  notes?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface RecurringComplianceMetrics {
  totalActiveSchedules: number;
  dailySchedules: number;
  weeklySchedules: number;
  monthlySchedules: number;
  pausedSchedules: number;
  completedOccurrences: number;
  onTimeCompletedCount: number;
  lateCompletedCount: number;
  pendingOccurrences: number;
  missedOccurrences: number;
  overdueOccurrences: number;
  skippedOccurrences: number;
  applicableFinishedPeriods: number;
  completionRatePercent: number;
  onTimeRatePercent: number;
}

export interface TaskChecklistItem {
  id: string;
  clientId: string;
  taskId: string;
  title: string;
  isCompleted: boolean;
  completedBy?: string;
  completedAt?: string;
  sortOrder: number;
}

export interface TaskCollaborator {
  id: string;
  clientId: string;
  taskId: string;
  userId: string;
  employeeId?: string;
  fullName?: string;
  role: 'collaborator' | 'follower' | 'contributor';
}

export interface TaskDependency {
  id: string;
  clientId: string;
  sourceTaskId: string;
  targetTaskId: string;
  dependencyType: 'blocks' | 'blocked_by' | 'related_to' | 'duplicate_of';
  overrideAllowed: boolean;
  overrideReason?: string;
  overriddenBy?: string;
  overriddenAt?: string;
  targetTaskTitle?: string;
  targetTaskRef?: string;
  targetTaskStatus?: TaskStatusKey;
}

export interface TaskLabel {
  id: string;
  clientId: string;
  name: string;
  color: string;
  description?: string;
  scope: 'company' | 'shared' | 'personal';
  ownerUserId?: string;
  isFavorite: boolean;
}

export interface TaskRecord {
  id: string;
  clientId: string;
  clientName?: string;
  contextType?: TaskContextType;
  taskRef: string;
  title: string;
  description?: string;
  taskType: TaskType;
  assignmentScope: AssignmentScope;
  primaryAssigneeId?: string | null; // employee_id
  assigneeUserId?: string | null; // user_profiles.id
  primaryAssigneeName?: string;
  creatorUserId: string;
  creatorName?: string;
  creatorEmployeeId?: string | null;
  departmentId?: string | null;
  departmentName?: string;
  projectId?: string | null;
  projectName?: string;
  sectionId?: string | null;
  sectionName?: string;
  parentTaskId?: string | null;
  rootTaskId?: string | null;
  nestingDepth: number;
  objectiveId?: string | null;
  objectiveTitle?: string;
  kpiId?: string | null;
  kpiName?: string;
  workflowStatusId?: string | null;
  statusKey: TaskStatusKey;
  priority: TaskPriority;
  startDate?: string | null;
  scheduledDate?: string | null; // Planned work date
  scheduledTime?: string | null; // HH:mm
  hardDeadline?: string | null; // ISO timestamp or YYYY-MM-DDTHH:mm
  timezone: string;
  estimatedMinutes?: number | null;
  actualMinutes?: number | null;
  completionPercent: number;
  recurrenceRuleId?: string | null;
  recurrenceSeriesId?: string | null;
  occurrenceId?: string | null;
  occurrence?: TaskOccurrence | null;
  recurrenceRule?: TaskRecurrenceRule | null;
  isProjectedOccurrence?: boolean;
  requiresApproval: boolean;
  reviewerUserId?: string | null;
  approvalStatus: ApprovalStatus;
  visibility: TaskVisibility;
  sortPosition: number;
  isArchived: boolean;
  isDeleted: boolean;
  completedAt?: string | null;
  completedByUserId?: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  // Hydrated client helpers
  labelIds: string[];
  labels?: TaskLabel[];
  checklist?: TaskChecklistItem[];
  collaborators?: TaskCollaborator[];
  dependencies?: TaskDependency[];
  subtaskCount?: number;
  completedSubtaskCount?: number;
}

export interface TaskProjectFolder {
  id: string;
  clientId: string;
  name: string;
  color: string;
  sortOrder: number;
}

export interface TaskSection {
  id: string;
  clientId: string;
  projectId: string;
  name: string;
  sortOrder: number;
  wipLimit?: number | null;
  isCollapsed: boolean;
}

export interface TaskProjectMember {
  id: string;
  clientId: string;
  projectId: string;
  userId: string;
  employeeId?: string | null;
  fullName?: string;
  email?: string;
  projectRole: 'owner' | 'project_manager' | 'member' | 'reviewer' | 'external_guest' | 'auditor';
}

export interface TaskProjectMilestone {
  id: string;
  clientId: string;
  projectId: string;
  title: string;
  description?: string;
  targetDate: string;
  status: 'upcoming' | 'completed' | 'missed';
  completedAt?: string;
}

export interface TaskProject {
  id: string;
  clientId: string;
  clientName?: string;
  folderId?: string | null;
  parentProjectId?: string | null;
  departmentId?: string | null;
  objectiveId?: string | null;
  kpiId?: string | null;
  workflowId?: string | null;
  name: string;
  description?: string;
  icon: string;
  color: string;
  ownerEmployeeId?: string | null;
  createdBy?: string | null;
  visibility: 'company_public' | 'restricted' | 'personal';
  status: 'active' | 'on_hold' | 'completed' | 'archived';
  defaultLayout: TaskLayout;
  startDate?: string | null;
  targetDate?: string | null;
  progressPercent: number;
  isTemplate: boolean;
  isArchived: boolean;
  sortOrder: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  sections?: TaskSection[];
  members?: TaskProjectMember[];
  milestones?: TaskProjectMilestone[];
}

export interface CompanyObjective {
  id: string;
  clientId: string;
  clientName?: string;
  departmentId?: string | null;
  departmentName?: string;
  ownerEmployeeId?: string | null;
  ownerName?: string;
  title: string;
  description?: string;
  strategicCategory: string;
  priority: TaskPriority;
  status: 'draft' | 'active' | 'at_risk' | 'achieved' | 'missed' | 'archived';
  reviewFrequency: 'weekly' | 'monthly' | 'quarterly' | 'annually';
  startDate?: string | null;
  targetDate?: string | null;
  progressPercent: number;
  progressFormula: 'KPI_AVERAGE' | 'MANUAL' | 'WEIGHTED_KPI_AND_MANUAL';
  supportingEvidenceNotes?: string;
  createdBy?: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyKPI {
  id: string;
  clientId: string;
  clientName?: string;
  objectiveId?: string | null;
  objectiveTitle?: string;
  departmentId?: string | null;
  responsibleEmployeeId?: string | null;
  responsibleName?: string;
  name: string;
  description?: string;
  unit: string;
  kpiType: 'increasing' | 'decreasing' | 'threshold' | 'milestone';
  baselineValue: number;
  currentValue: number;
  targetValue: number;
  thresholdMin?: number | null;
  thresholdMax?: number | null;
  weight: number;
  reportingFrequency: 'weekly' | 'monthly' | 'quarterly' | 'annually';
  measurementPeriod?: string;
  dataSource?: string;
  targetDate?: string | null;
  nextReviewDate?: string | null;
  reviewStatus: 'on_target' | 'below_target' | 'at_risk' | 'pending_review' | 'achieved';
  requiresEvidence: boolean;
  status: 'active' | 'archived';
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyKPIMeasurement {
  id: string;
  clientId: string;
  kpiId: string;
  measuredValue: number;
  measurementDate: string;
  notes?: string;
  evidenceUrl?: string;
  submittedByUserId: string;
  submittedByName?: string;
  reviewStatus: 'submitted' | 'verified' | 'disputed';
  reviewedByUserId?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface CompanyObjectiveReview {
  id: string;
  clientId: string;
  objectiveId: string;
  reviewerUserId: string;
  reviewerName?: string;
  reviewDate: string;
  statusSnapshot: string;
  progressSnapshot: number;
  summary: string;
  correctiveActions?: string;
  nextReviewDate?: string;
  createdAt: string;
}

export interface TaskComment {
  id: string;
  clientId: string;
  taskId?: string | null;
  projectId?: string | null;
  parentCommentId?: string | null;
  authorUserId: string;
  authorName?: string;
  body: string;
  mentions: { userId: string; name: string }[];
  voiceNotePath?: string | null;
  voiceNoteUrl?: string | null;
  isEdited: boolean;
  editedAt?: string | null;
  isDeleted: boolean;
  createdAt: string;
}

export interface TaskAttachment {
  id: string;
  clientId: string;
  taskId?: string | null;
  projectId?: string | null;
  commentId?: string | null;
  bucketName: string;
  storagePath: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  isCompletionEvidence: boolean;
  uploadedByUserId: string;
  uploadedByName?: string;
  signedUrl?: string;
  createdAt: string;
}

export interface TaskApproval {
  id: string;
  clientId: string;
  taskId: string;
  taskRef?: string;
  taskTitle?: string;
  submittedByUserId: string;
  submittedByName?: string;
  submittedAt: string;
  submissionNotes?: string;
  evidenceAttachmentId?: string | null;
  reviewerUserId?: string | null;
  reviewerName?: string;
  decision: 'pending' | 'approved' | 'rejected' | 'changes_requested';
  decisionNotes?: string;
  decidedAt?: string | null;
}

export interface TaskExtensionRequest {
  id: string;
  clientId: string;
  taskId: string;
  taskTitle?: string;
  requestedByUserId: string;
  requestedByName?: string;
  currentDeadline?: string | null;
  requestedDeadline: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedByUserId?: string | null;
  reviewNotes?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
}

export interface TaskReminder {
  id: string;
  clientId: string;
  taskId: string;
  userId: string;
  reminderType: 'scheduled' | 'relative' | 'recurring' | 'urgent' | 'location';
  remindAt?: string | null;
  relativeMinutesBefore?: number | null;
  isUrgent: boolean;
  channel: 'in_app' | 'email' | 'push';
  deliveryStatus: 'pending' | 'sent' | 'acknowledged' | 'cancelled' | 'failed' | 'deferred';
  retryCount: number;
  lastError?: string | null;
  idempotencyKey?: string;
  sentAt?: string | null;
  createdAt: string;
}

export interface TaskNotification {
  id: string;
  clientId: string;
  recipientUserId: string;
  eventType: string;
  title: string;
  message: string;
  entityType: string;
  entityId: string;
  deepLink: string;
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
}

export interface TaskNotificationPreferences {
  userId: string;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  pushEnabled: boolean;
  quietHoursStart?: string | null;
  quietHoursEnd?: string | null;
  eventsConfig: Record<string, boolean>;
}

export interface TaskEscalationRule {
  id: string;
  clientId: string;
  name: string;
  triggerCondition:
    | 'before_deadline_hours'
    | 'overdue_days'
    | 'urgent_blocked_hours'
    | 'kpi_review_overdue_days';
  thresholdValue: number;
  notifyRole: 'assignee' | 'department_head' | 'client_manager' | 'client_admin' | 'super_admin';
  throttleHours: number;
  isActive: boolean;
  createdAt: string;
}

export interface TaskEscalationLog {
  id: string;
  clientId: string;
  ruleId: string;
  entityType: string;
  entityId: string;
  notifiedUserId?: string;
  message: string;
  triggeredAt: string;
}

export interface FilterCondition {
  id: string;
  field:
    | 'clientId'
    | 'departmentId'
    | 'primaryAssigneeId'
    | 'creatorUserId'
    | 'projectId'
    | 'sectionId'
    | 'priority'
    | 'labelId'
    | 'statusKey'
    | 'scheduledDate'
    | 'hardDeadline'
    | 'isOverdue'
    | 'isRecurring'
    | 'isCompleted'
    | 'objectiveId'
    | 'kpiId'
    | 'requiresApproval'
    | 'keyword';
  operator: 'eq' | 'neq' | 'in' | 'contains' | 'lt' | 'lte' | 'gt' | 'gte' | 'is_true' | 'is_false' | 'is_empty';
  value?: string | string[] | boolean;
  negate?: boolean;
}

export interface FilterGroup {
  id: string;
  logic: 'AND' | 'OR';
  negate?: boolean;
  conditions: (FilterCondition | FilterGroup)[];
}

export interface TaskSavedFilter {
  id: string;
  clientId?: string | null;
  ownerUserId: string;
  name: string;
  description?: string;
  queryExpression?: string;
  filterAst: FilterGroup;
  preferredLayout: TaskLayout;
  scope: 'personal' | 'company_shared' | 'platform_shared';
  isFavorite: boolean;
  createdAt: string;
}

export interface TaskTemplate {
  id: string;
  clientId?: string | null;
  templateType: 'task' | 'recurring_task' | 'project' | 'checklist' | 'objective' | 'kpi';
  name: string;
  description?: string;
  scope: 'platform' | 'company' | 'personal';
  payload: Record<string, any>;
  createdAt: string;
}

export interface TaskUserPreferences {
  userId: string;
  dailyGoal: number;
  weeklyGoal: number;
  currentStreak: number;
  longestStreak: number;
  vacationMode: boolean;
  defaultLayout: TaskLayout;
  favoriteItems: { type: 'project' | 'label' | 'filter' | 'view'; id: string; label: string; route: string }[];
  recentSearches: string[];
  tableColumnConfigs: Record<string, { visible: string[]; widths: Record<string, number>; order: string[] }>;
  keyboardShortcutsEnabled: boolean;
}

export interface TaskActivityLog {
  id: string;
  clientId: string;
  entityType: string;
  entityId: string;
  action: string;
  actorUserId?: string;
  actorName: string;
  previousValues?: Record<string, any> | null;
  newValues?: Record<string, any> | null;
  reason?: string | null;
  createdAt: string;
}

export interface TaskModuleSettings {
  id: string;
  clientId: string;
  defaultPriority: TaskPriority;
  requireApprovalByDefault: boolean;
  allowSelfApproval: boolean;
  defaultReviewerRole: string;
  workingDays: string[];
  maxSubtaskDepth: number;
  maxAttachmentSizeMb: number;
  allowEmployeeTaskCreation: boolean;
  allowEmployeeReassignment: boolean;
  allowGuestAccess: boolean;
  personalTaskVisibilityPolicy: 'PRIVATE_TO_CREATOR' | 'VISIBLE_TO_MANAGERS_WITH_DISCLOSURE';
  defaultKpiReviewFrequency: 'weekly' | 'monthly' | 'quarterly' | 'annually';
  escalationThrottlingMinutes: number;
  enabledFeatures: Record<string, boolean>;
}

export interface TaskRolePermission {
  id: string;
  clientId: string;
  roleName: ExtendedTaskRole;
  canViewCompanyTasks: boolean;
  canCreateTasks: boolean;
  canAssignTasks: boolean;
  canAssignCompanyWide: boolean;
  canApproveTasks: boolean;
  canManageProjects: boolean;
  canManageObjectives: boolean;
  canManageKpis: boolean;
  canRecordKpiMeasurements: boolean;
  canManageTemplates: boolean;
  canManageWorkflows: boolean;
  canViewReports: boolean;
  canExportData: boolean;
}

export interface TaskExternalIntegration {
  id: string;
  clientId: string;
  provider: 'google_calendar' | 'outlook_calendar' | 'email_to_task' | 'webhook' | 'ai_assist';
  displayName: string;
  status: 'active' | 'disabled' | 'configured_pending_credentials' | 'error';
  configMetadata: Record<string, any>;
  updatedAt: string;
}

export interface TaskFilterParams {
  clientId?: string | 'ALL';
  contextType?: TaskContextType;
  departmentId?: string;
  workLocationId?: string;
  primaryAssigneeId?: string;
  assigneeUserId?: string;
  creatorUserId?: string;
  projectId?: string;
  objectiveId?: string;
  kpiId?: string;
  statusKeys?: TaskStatusKey[];
  priorities?: TaskPriority[];
  labelIds?: string[];
  scheduledFrom?: string;
  scheduledTo?: string;
  includeCompleted?: boolean;
  includeArchived?: boolean;
  onlyRecurring?: boolean;
  onlyOverdue?: boolean;
  onlyUnassigned?: boolean;
  keyword?: string;
}
