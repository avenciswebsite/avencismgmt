# Button & Interaction Audit (Module 02)

**Document:** `docs/task-management/16_BUTTON_AND_INTERACTION_AUDIT.md`  

Every interactive control introduced in Module 02 was audited against its handler, permission gate, loading/error state, and persistence call:

| Component | Interactive Control | Handler & Persistence | Permission / Validation Gate |
| :--- | :--- | :--- | :--- |
| `TopNav.tsx` | Module Switcher (`Attendance & Payroll` / `Tasks & KPIs`) | `switchModule()` via `ModuleContext` | Role & client subscription check |
| `TopNav.tsx` | Company Context Dropdown | `setTaskCompanyScope()` | `super_admin` only for `ALL` / multi-client |
| `TopNav.tsx` | Quick Add button & Search input | `openQuickAdd()`, `setCommandPaletteOpen(true)` | Authenticated session |
| `TopNav.tsx` | Notifications Bell & Items | `markNotificationRead()` + deep link `navigate()` | Recipient-scoped |
| `QuickAddModal.tsx` | Parse Fields / Voice Dictate / Single & Bulk Create | `parseNaturalLanguageTask`, `createTask()` | Explicit `clientId` required; ambiguity error on multi-match `+assignee` |
| `TaskCollectionPage.tsx` | 4-Layout Switcher, Filters, Undo Toast | `setActiveLayout()`, `executeUndo()` | Preserves `expectedVersion` |
| `TaskListLayout.tsx` | Complete Checkbox, Inline Title Edit, Reorder | `toggleCompleteTask()`, `updateTask()` | `canUserEditTask()` |
| `TaskKanbanLayout.tsx` | Drag Drop & Accessible Move `<select>` | `updateTask()` | Blocks cross-tenant column transfer |
| `TaskCalendarLayout.tsx` | Prev/Today/Next, Mode Switch, Drag Reschedule | `updateTask({ scheduledDate })` | Preserves `hardDeadline` unchanged |
| `TaskTableLayout.tsx` | Columns Menu, Resize, Reorder, Inline Edit, Export CSV | `saveUserPreferences()`, `updateTask()`, `downloadCsvFile()` | `canUserEditTask()`, CSV formula escaping |
| `TaskDetailDrawer.tsx` | Title/Desc/Meta Edit, Subtask, Checklist, Dependency, Reminder, Comment, Voice Note, Evidence Upload, Submit Approval, Request Extension | `taskService`, `taskCollaborationService`, `taskApprovalService`, `taskNotificationAnalyticsService` | MIME/size checks, cycle check, signed URLs |
| `ProjectsDirectoryPage.tsx` | Create Project, Duplicate, Archive, Sections, Milestones, Members, Comments | `projectService`, `taskCollaborationService` | `manage_projects` capability |
| `ObjectivesKpisPage.tsx` | Create Objective, Create KPI, Record Measurement, Log Review | `objectiveKpiService` | `manage_objectives`, `manage_kpis`, `record_kpi_measurements` |
| `ApprovalsEscalationsPage.tsx` | Approve / Request Changes / Reject, Create Escalation Rule | `taskApprovalService` | Anti-self-approval + mandatory rejection reason |
| `PerformanceWorkloadPage.tsx` | Dept Filter, Export CSV, Export .ICS, Print Report | `computeWorkloadWithLeave()`, `downloadCsvFile()`, `generateIcsFromTasks()`, `window.print()` | Manager/Admin roles |
| `FiltersLabelsTemplatesPage.tsx` | Run Query/Visual Filter, Save Filter, Add Label, Create/Use Template, CSV Import | `taskFilterLabelService`, `createTask()` | Explicit destination company required on CSV import |
| `TaskSettingsPage.tsx` | Save Policies, Save Notification/Goal Prefs, Toggle Client Module Availability | `taskNotificationAnalyticsService`, `taskFilterLabelService`, `setClientModuleEnabled()` | `manage_module_settings`, `super_admin` for client modules |
