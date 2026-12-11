# Service Layer Documentation (Module 02)

**Document:** `docs/task-management/08_SERVICE_LAYER_DOCUMENTATION.md`  

All Module 02 services reside in `src/modules/task-management/services/` and adhere to `ServiceResponse<T>` (`{ data, error, success }`) and `handleSupabaseError()` conventions:

1. **`taskService.ts`**: `getTasks`, `createTask`, `updateTask`, `bulkUpdateTasks`, `duplicateTask`, `softDeleteTask`, `getChecklistItems`, `addChecklistItem`, `toggleChecklistItem`, `getDependencies`, `addDependency`, `requestDeadlineExtension`, `syncOfflineOutbox`.
2. **`projectService.ts`**: `getProjects`, `createProject`, `updateProject`, `duplicateProject`, `getSections`, `createSection`, `getFolders`, `getProjectMembers`, `addProjectMember`, `getMilestones`, `createMilestone`.
3. **`objectiveKpiService.ts`**: `evaluateKpiAchievement`, `getObjectives`, `createObjective`, `updateObjective`, `getKPIs`, `createKPI`, `getKPIMeasurements`, `recordKPIMeasurement`, `getObjectiveReviews`, `createObjectiveReview`.
4. **`taskApprovalService.ts`**: `getApprovals`, `submitForApproval`, `decideApproval` (calls `review_task_approval_atomic`), `getEscalationRules`, `createEscalationRule`, `getEscalationLogs`.
5. **`taskCollaborationService.ts`**: `getComments`, `addComment`, `editComment`, `deleteComment`, `getAttachments` (generates signed URLs), `uploadAttachment` (MIME & size validation), `deleteAttachment`, `getActivityLogs`.
6. **`taskFilterLabelService.ts`**: `getLabels`, `createLabel`, `getSavedFilters`, `createSavedFilter`, `getTemplates`, `createTemplate`, `instantiateTaskTemplate`, `getUserPreferences`, `saveUserPreferences`, `createRecurrenceRule`, `getOccurrences`, `completeRecurringTaskAndAdvance`.
7. **`taskNotificationAnalyticsService.ts`**: `getNotifications`, `markNotificationRead`, `createNotification`, `getRemindersForTask`, `createReminder`, `getNotificationPreferences`, `saveNotificationPreferences`, `computeExecutiveSummary`, `computeWorkloadWithLeave`, `getModuleSettings`, `saveModuleSettings`, `getRolePermissions`, `getIntegrations`, `saveIntegration`.
