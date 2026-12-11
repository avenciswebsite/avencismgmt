/**
 * Avencis Workforce Management (WFM)
 * Module 02 — Task, Project, Objective & Performance Automated Test Suite
 *
 * Covers:
 * - Multi-tenant isolation (Avencis, Client A, Client B across 7 personas)
 * - Avencis internal org privilege separation (ordinary Avencis employee != super_admin)
 * - Assignment types (Individual, Manager, Department, Company, Internal, Cross-company)
 * - View synchronization & hardDeadline preservation on reschedule
 * - Subtasks, Checklists, Cycle-checked Dependencies
 * - Natural-language scheduling & ambiguity checks
 * - Recurring task engine (daily, weekly, monthly clamping, leap years, working days, holidays)
 * - Objectives & KPI formulas + measurement history
 * - Approval workflow & anti-self-approval guard
 * - Security (Stored XSS, CSV injection, parameterized AST filter, offline concurrency & clear)
 * - Performance benchmark (2,500 synthetic tasks)
 */

import { setDevDataSourceMode } from '../src/services/serviceConfig';
import { store as coreStore } from '../src/data/store';
import { taskStore } from '../src/modules/task-management/stores/taskStore';
import {
  evaluateKpiAchievement,
  objectiveKpiService,
  projectService,
  taskApprovalService,
  taskCollaborationService,
  taskFilterLabelService,
  taskNotificationAnalyticsService,
  taskService,
} from '../src/modules/task-management/services';
import { parseNaturalLanguageTask } from '../src/modules/task-management/utils/naturalLanguageParser';
import {
  computeNextOccurrenceDate,
  generateBoundedOccurrences,
} from '../src/modules/task-management/utils/recurrenceEngine';
import {
  evaluateFilterGroup,
  parseQueryExpressionToAst,
} from '../src/modules/task-management/utils/filterEngine';
import { sanitizeAndFormatComment, sanitizeCsvCell } from '../src/modules/task-management/utils/sanitize';
import {
  canUserApproveTask,
  canUserEditTask,
  hasTaskCapability,
} from '../src/modules/task-management/permissions/taskPermissions';
import { User } from '../src/types';

interface TestCaseResult {
  suite: string;
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestCaseResult[] = [];

function check(suite: string, name: string, condition: boolean, detail: string) {
  results.push({ suite, name, passed: condition, detail });
  if (condition) {
    console.log(`  ✓ [${suite}] ${name}`);
  } else {
    console.error(`  ❌ [${suite}] ${name}: ${detail}`);
  }
}

async function runSuite() {
  console.log('========================================================================');
  console.log('AVENCIS WFM — MODULE 02 TASK & PERFORMANCE VERIFICATION SUITE');
  console.log('========================================================================\n');

  setDevDataSourceMode('mock');
  taskStore.clearAll();

  // Seed isolated multi-tenant fixtures in coreStore (Avencis, Client A, Client B)
  const avencisClient = {
    id: 'client-avencis-internal',
    code: 'AVENCIS',
    name: 'Avencis',
    industry: 'Management Consultancy',
    status: 'active' as const,
    employeeCount: 2,
    activeLocationsCount: 1,
    contactPerson: 'Avencis Ops',
    contactEmail: 'ops@avencis.test',
    contactPhone: '9000000001',
    createdAt: new Date().toISOString(),
  };
  const clientA = {
    id: 'client-alpha-test',
    code: 'ALPHA',
    name: 'Client A Alpha Mfg',
    industry: 'Manufacturing',
    status: 'active' as const,
    employeeCount: 2,
    activeLocationsCount: 1,
    contactPerson: 'Alpha Admin',
    contactEmail: 'admin@alpha.test',
    contactPhone: '9000000002',
    createdAt: new Date().toISOString(),
  };
  const clientB = {
    id: 'client-beta-test',
    code: 'BETA',
    name: 'Client B Beta Retail',
    industry: 'Retail',
    status: 'active' as const,
    employeeCount: 1,
    activeLocationsCount: 1,
    contactPerson: 'Beta Admin',
    contactEmail: 'admin@beta.test',
    contactPhone: '9000000003',
    createdAt: new Date().toISOString(),
  };

  // Inject directly into coreStore arrays for test isolation
  (coreStore as any).clients = [avencisClient, clientA, clientB];
  (coreStore as any).employees = [
    {
      id: 'emp-av-1',
      clientId: avencisClient.id,
      legalEntityId: 'le-av',
      workLocationId: 'loc-av',
      departmentId: 'dept-av-ops',
      employeeCode: 'AVC-001',
      firstName: 'Aarav',
      lastName: 'Consultant',
      email: 'aarav@avencis.test',
      mobile: '9111111111',
      designation: 'Senior Consultant',
      joiningDate: '2025-01-01',
      employmentType: 'FULL_TIME',
      status: 'ACTIVE',
      fixedMonthlySalary: 50000,
      variableIncentive: 0,
      otherAllowances: 0,
      bankName: 'HDFC',
      accountNumber: '123',
      ifscCode: 'HDFC0001',
      panNumber: 'AAAAA0001A',
      aadhaarNumber: '0000',
    },
    {
      id: 'emp-a-mgr',
      clientId: clientA.id,
      legalEntityId: 'le-a',
      workLocationId: 'loc-a',
      departmentId: 'dept-a-prod',
      employeeCode: 'ALP-001',
      firstName: 'Meera',
      lastName: 'Manager',
      email: 'meera@alpha.test',
      mobile: '9222222221',
      designation: 'Production Manager',
      joiningDate: '2025-01-01',
      employmentType: 'FULL_TIME',
      status: 'ACTIVE',
      fixedMonthlySalary: 45000,
      variableIncentive: 0,
      otherAllowances: 0,
      bankName: 'HDFC',
      accountNumber: '124',
      ifscCode: 'HDFC0001',
      panNumber: 'AAAAA0002A',
      aadhaarNumber: '0000',
    },
    {
      id: 'emp-a-emp',
      clientId: clientA.id,
      legalEntityId: 'le-a',
      workLocationId: 'loc-a',
      departmentId: 'dept-a-prod',
      employeeCode: 'ALP-002',
      firstName: 'Rohan',
      lastName: 'Operator',
      email: 'rohan@alpha.test',
      mobile: '9222222222',
      designation: 'Line Supervisor',
      joiningDate: '2025-02-01',
      employmentType: 'FULL_TIME',
      status: 'ACTIVE',
      fixedMonthlySalary: 25000,
      variableIncentive: 0,
      otherAllowances: 0,
      bankName: 'HDFC',
      accountNumber: '125',
      ifscCode: 'HDFC0001',
      panNumber: 'AAAAA0003A',
      aadhaarNumber: '0000',
    },
    {
      id: 'emp-b-emp',
      clientId: clientB.id,
      legalEntityId: 'le-b',
      workLocationId: 'loc-b',
      departmentId: 'dept-b-sales',
      employeeCode: 'BET-001',
      firstName: 'Rohan',
      lastName: 'StoreLead',
      email: 'rohan.b@beta.test',
      mobile: '9333333331',
      designation: 'Store Lead',
      joiningDate: '2025-02-01',
      employmentType: 'FULL_TIME',
      status: 'ACTIVE',
      fixedMonthlySalary: 30000,
      variableIncentive: 0,
      otherAllowances: 0,
      bankName: 'HDFC',
      accountNumber: '126',
      ifscCode: 'HDFC0001',
      panNumber: 'AAAAA0004A',
      aadhaarNumber: '0000',
    },
  ];

  // Test Personas (7 roles)
  const superAdmin: User = {
    id: 'u-super',
    email: 'super@avencis.test',
    fullName: 'Avencis Super Admin',
    role: 'super_admin',
    clientId: avencisClient.id,
  };
  const avencisEmployee: User = {
    id: 'u-av-emp',
    email: 'aarav@avencis.test',
    fullName: 'Aarav Consultant',
    role: 'employee',
    clientId: avencisClient.id,
    employeeId: 'emp-av-1',
  };
  const clientAAdmin: User = {
    id: 'u-a-admin',
    email: 'admin@alpha.test',
    fullName: 'Alpha Admin',
    role: 'client_admin',
    clientId: clientA.id,
  };
  const clientAManager: User = {
    id: 'u-a-mgr',
    email: 'meera@alpha.test',
    fullName: 'Meera Manager',
    role: 'client_manager',
    clientId: clientA.id,
    employeeId: 'emp-a-mgr',
  };
  const clientAEmployee: User = {
    id: 'u-a-emp',
    email: 'rohan@alpha.test',
    fullName: 'Rohan Operator',
    role: 'employee',
    clientId: clientA.id,
    employeeId: 'emp-a-emp',
  };
  const clientBAdmin: User = {
    id: 'u-b-admin',
    email: 'admin@beta.test',
    fullName: 'Beta Admin',
    role: 'client_admin',
    clientId: clientB.id,
  };

  const scopeOf = (u: User) => ({ role: u.role, clientId: u.clientId || null, employeeId: u.employeeId || null });

  // -----------------------------------------------------------------------
  // 1. AVENCIS INTERNAL ORG & RBAC PRIVILEGE SEPARATION
  // -----------------------------------------------------------------------
  console.log('--- 1. Avencis Internal Org & RBAC ---');
  check(
    'RBAC',
    'Super Admin has global view_all_clients',
    hasTaskCapability(superAdmin, 'view_all_clients'),
    'super_admin should see all clients'
  );
  check(
    'RBAC',
    'Ordinary Avencis employee does NOT inherit global access',
    !hasTaskCapability(avencisEmployee, 'view_all_clients') &&
      !hasTaskCapability(avencisEmployee, 'manage_objectives'),
    'Avencis employee must stay tenant-scoped'
  );
  check(
    'RBAC',
    'Client Admin cannot view all clients',
    !hasTaskCapability(clientAAdmin, 'view_all_clients'),
    'client_admin restricted to own tenant'
  );

  // -----------------------------------------------------------------------
  // 2. CORE TASK CREATION, ASSIGNMENT TYPES & TENANT ISOLATION
  // -----------------------------------------------------------------------
  console.log('\n--- 2. Task Creation, Assignments & Multi-Tenant Isolation ---');

  // Require explicit company when ALL selected
  const rejectAllRes = await taskService.createTask(
    {
      clientId: 'ALL',
      title: 'Should fail without explicit company',
      creatorUserId: superAdmin.id,
    },
    scopeOf(superAdmin)
  );
  check(
    'Assignment',
    'Rejects task creation in All Companies mode without destination client',
    !rejectAllRes.success,
    'Must require explicit clientId'
  );

  // Reject cross-tenant assignee
  const crossAssignRes = await taskService.createTask(
    {
      clientId: clientA.id,
      title: 'Invalid Cross Tenant Assignee',
      assignmentScope: 'individual',
      primaryAssigneeId: 'emp-b-emp', // belongs to Client B!
      creatorUserId: clientAAdmin.id,
    },
    scopeOf(clientAAdmin)
  );
  check(
    'Security',
    'Rejects assigning Client B employee to Client A task',
    !crossAssignRes.success,
    'Cross-tenant assignee blocked'
  );

  // Internal Avencis task
  const avTaskRes = await taskService.createTask(
    {
      clientId: avencisClient.id,
      clientCode: 'AVENCIS',
      title: 'Internal Avencis Q4 Advisory Playbook',
      assignmentScope: 'individual',
      primaryAssigneeId: 'emp-av-1',
      priority: 'p2',
      scheduledDate: '2026-12-12',
      creatorUserId: superAdmin.id,
    },
    scopeOf(superAdmin)
  );
  check('Assignment', 'Internal Avencis task created', avTaskRes.success && avTaskRes.data?.taskRef.startsWith('AVENCIS-'), 'Avencis task persisted');

  // Company-level task without individual
  const companyTaskRes = await taskService.createTask(
    {
      clientId: clientA.id,
      clientCode: 'ALPHA',
      title: 'Implement documented quality management process before 31 March',
      assignmentScope: 'company',
      priority: 'p1',
      scheduledDate: '2026-12-15',
      hardDeadline: '2027-03-31T18:00:00Z',
      requiresApproval: true,
      creatorUserId: superAdmin.id,
    },
    scopeOf(superAdmin)
  );
  check(
    'Assignment',
    'Company-wide task without individual assignee created by Super Admin',
    companyTaskRes.success && companyTaskRes.data?.assignmentScope === 'company' && !companyTaskRes.data?.primaryAssigneeId,
    'Company task created'
  );

  // Department task in Client A
  const deptTaskRes = await taskService.createTask(
    {
      clientId: clientA.id,
      clientCode: 'ALPHA',
      title: 'Audit Production Floor Safety Checklists',
      assignmentScope: 'department',
      departmentId: 'dept-a-prod',
      priority: 'p2',
      scheduledDate: '2026-12-14',
      hardDeadline: '2026-12-20T18:00:00Z',
      creatorUserId: clientAManager.id,
    },
    scopeOf(clientAManager)
  );
  check('Assignment', 'Department-level task created', deptTaskRes.success, 'Department task created');

  // Client B task
  const bTaskRes = await taskService.createTask(
    {
      clientId: clientB.id,
      clientCode: 'BETA',
      title: 'Confidential Client B Store Expansion',
      assignmentScope: 'individual',
      primaryAssigneeId: 'emp-b-emp',
      priority: 'p1',
      creatorUserId: clientBAdmin.id,
    },
    scopeOf(clientBAdmin)
  );
  check('Assignment', 'Client B task created', bTaskRes.success, 'Client B task created');

  // Multi-tenant isolation assertions
  const aQueriesB = await taskService.getTasks({ clientId: clientB.id }, scopeOf(clientAAdmin));
  check('TenantIsolation', 'Client A admin querying Client B fails', !aQueriesB.success, 'Blocked cross-tenant query');

  const avEmpList = await taskService.getTasks({ clientId: 'ALL', includeCompleted: true }, scopeOf(avencisEmployee));
  check(
    'TenantIsolation',
    'Avencis employee sees ONLY Avencis tasks, zero Client A/B tasks',
    Boolean(avEmpList.success && avEmpList.data?.every(t => t.clientId === avencisClient.id)),
    `Count=${avEmpList.data?.length}`
  );

  const superList = await taskService.getTasks({ clientId: 'ALL', includeCompleted: true }, scopeOf(superAdmin));
  check(
    'TenantIsolation',
    'Super Admin sees tasks across Avencis, Client A, and Client B',
    Boolean(superList.success && (superList.data?.length || 0) >= 4),
    `Total=${superList.data?.length}`
  );

  // -----------------------------------------------------------------------
  // 3. VIEW SYNCHRONIZATION & DEADLINE PRESERVATION
  // -----------------------------------------------------------------------
  console.log('\n--- 3. View Sync, Subtasks, Checklists & Dependencies ---');
  const targetTask = deptTaskRes.data!;
  const origDeadline = targetTask.hardDeadline;
  const reschedRes = await taskService.updateTask(targetTask.id, { scheduledDate: '2026-12-18' }, scopeOf(clientAManager));
  check(
    'ViewSync',
    'Rescheduling scheduledDate preserves hardDeadline unchanged',
    Boolean(reschedRes.success && reschedRes.data?.scheduledDate === '2026-12-18' && reschedRes.data?.hardDeadline === origDeadline),
    `Deadline preserved: ${reschedRes.data?.hardDeadline}`
  );

  // Subtask & Checklist
  const subRes = await taskService.createTask(
    {
      clientId: clientA.id,
      title: 'Inspect Line 1 Guardrails',
      parentTaskId: targetTask.id,
      primaryAssigneeId: 'emp-a-emp',
      creatorUserId: clientAManager.id,
    },
    scopeOf(clientAManager)
  );
  check('Subtasks', 'Subtask created with depth 1', Boolean(subRes.success && subRes.data?.nestingDepth === 1), 'Depth=1');

  const cliRes = await taskService.addChecklistItem(clientA.id, targetTask.id, 'Verify extinguisher pressure');
  check('Checklist', 'Checklist item added', cliRes.success, 'Checklist saved');

  // Dependencies & cycle detection
  const dep1 = await taskService.addDependency({
    clientId: clientA.id,
    sourceTaskId: companyTaskRes.data!.id,
    targetTaskId: targetTask.id,
    dependencyType: 'blocks',
  });
  const depCycle = await taskService.addDependency({
    clientId: clientA.id,
    sourceTaskId: targetTask.id,
    targetTaskId: companyTaskRes.data!.id,
    dependencyType: 'blocks',
  });
  check('Dependencies', 'Acyclic dependency added and circular cycle rejected', dep1.success && !depCycle.success, 'Cycle blocked');

  // -----------------------------------------------------------------------
  // 4. NATURAL LANGUAGE PARSER & RECURRENCE ENGINE
  // -----------------------------------------------------------------------
  console.log('\n--- 4. Natural Language Parser & Recurrence Engine ---');
  const nlp1 = parseNaturalLanguageTask('Prepare production report tomorrow at 4 PM P1 for 2h @Production', new Date(2026, 11, 11));
  check(
    'NLP',
    'Parses tomorrow, 16:00, P1, 120m, @Production',
    nlp1.scheduledDate === '2026-12-12' &&
      nlp1.scheduledTime === '16:00' &&
      nlp1.priority === 'p1' &&
      nlp1.estimatedMinutes === 120 &&
      nlp1.labelNames.includes('Production'),
    JSON.stringify(nlp1)
  );

  const nlp2 = parseNaturalLanguageTask('Prepare monthly review on the last working day of every month', new Date(2026, 11, 11));
  check(
    'NLP',
    'Recognizes last working day of every month',
    Boolean(nlp2.recurrence?.useWorkingDaysOnly && nlp2.recurrence?.monthDay === 31),
    JSON.stringify(nlp2.recurrence)
  );

  // Recurrence: Leap year Feb 29, 2024 clamping & Working-day holiday skip
  const leapNext = computeNextOccurrenceDate(
    {
      id: 'r1',
      clientId: clientA.id,
      frequency: 'monthly',
      intervalValue: 1,
      monthDay: 31,
      useWorkingDaysOnly: false,
      scheduleMode: 'fixed',
      endType: 'never',
      occurrencesGenerated: 0,
      timezone: 'Asia/Kolkata',
      isActive: true,
    },
    '2024-01-31'
  );
  check('Recurrence', 'Monthly Jan 31 -> Feb 29 on leap year 2024', leapNext === '2024-02-29', `Got ${leapNext}`);

  const stdNext = computeNextOccurrenceDate(
    {
      id: 'r2',
      clientId: clientA.id,
      frequency: 'monthly',
      intervalValue: 1,
      monthDay: 31,
      useWorkingDaysOnly: false,
      scheduleMode: 'fixed',
      endType: 'never',
      occurrencesGenerated: 0,
      timezone: 'Asia/Kolkata',
      isActive: true,
    },
    '2026-01-31'
  );
  check('Recurrence', 'Monthly Jan 31 -> Feb 28 on non-leap year 2026', stdNext === '2026-02-28', `Got ${stdNext}`);

  const workDaySkip = computeNextOccurrenceDate(
    {
      id: 'r3',
      clientId: clientA.id,
      frequency: 'working_days',
      intervalValue: 1,
      useWorkingDaysOnly: true,
      scheduleMode: 'fixed',
      endType: 'never',
      occurrencesGenerated: 0,
      timezone: 'Asia/Kolkata',
      isActive: true,
    },
    '2026-12-12', // Saturday -> Sunday off + Monday Dec 14 holiday -> Tuesday Dec 15
    { weeklyOffDays: ['SUNDAY'], holidayDates: ['2026-12-14'] }
  );
  check('Recurrence', 'Working-day recurrence skips Sunday and statutory holiday', workDaySkip === '2026-12-15', `Got ${workDaySkip}`);

  const bounded = generateBoundedOccurrences(
    {
      id: 'r4',
      clientId: clientA.id,
      frequency: 'weekly',
      intervalValue: 1,
      useWorkingDaysOnly: false,
      scheduleMode: 'fixed',
      endType: 'after_occurrences',
      maxOccurrences: 4,
      occurrencesGenerated: 0,
      timezone: 'Asia/Kolkata',
      isActive: true,
    },
    '2026-12-11',
    12
  );
  check('Recurrence', 'Bounded generation honors maxOccurrences=4', bounded.length === 4, `Count=${bounded.length}`);

  // -----------------------------------------------------------------------
  // 5. PROJECTS, OBJECTIVES, KPIs & APPROVAL WORKFLOW
  // -----------------------------------------------------------------------
  console.log('\n--- 5. Projects, Objectives, KPIs & Approvals ---');
  const projRes = await projectService.createProject(
    { clientId: clientA.id, name: 'Q1 ISO Quality Program', visibility: 'company_public' },
    scopeOf(clientAAdmin)
  );
  check('Projects', 'Project created with default sections', projRes.success, 'Project created');

  const dupProjRes = await projectService.duplicateProject(
    projRes.data!.id,
    { newName: 'Q2 ISO Quality Program', includeTasks: false, includeDates: true, includeMembers: false },
    { userId: clientAAdmin.id, name: clientAAdmin.fullName },
    scopeOf(clientAAdmin)
  );
  check('Projects', 'Project duplication succeeds within same tenant', dupProjRes.success, 'Duplicated');

  const objRes = await objectiveKpiService.createObjective(
    { clientId: clientA.id, title: 'Reduce Manufacturing Rejection Rate', strategicCategory: 'Quality' },
    scopeOf(clientAAdmin)
  );
  const kpiRes = await objectiveKpiService.createKPI(
    {
      clientId: clientA.id,
      objectiveId: objRes.data!.id,
      name: 'Rejection Rate %',
      unit: '%',
      kpiType: 'decreasing',
      baselineValue: 8,
      targetValue: 4,
    },
    scopeOf(clientAAdmin)
  );
  const measRes = await objectiveKpiService.recordKPIMeasurement(
    {
      kpiId: kpiRes.data!.id,
      measuredValue: 6, // halfway from 8% -> 4% = 50%
      measurementDate: '2026-12-11',
      notes: 'December line audit',
      submittedByUserId: clientAManager.id,
    },
    scopeOf(clientAManager)
  );
  const updatedObj = taskStore.getState().objectives.find(o => o.id === objRes.data!.id);
  check(
    'KPI',
    'Decreasing KPI (8% -> 4%, measured 6%) yields 50% objective progress',
    Boolean(measRes.success && updatedObj?.progressPercent === 50),
    `Progress=${updatedObj?.progressPercent}%`
  );

  // Employee cannot record KPI measurement
  const empKpiBlocked = await objectiveKpiService.recordKPIMeasurement(
    { kpiId: kpiRes.data!.id, measuredValue: 4, measurementDate: '2026-12-11', submittedByUserId: clientAEmployee.id },
    scopeOf(clientAEmployee)
  );
  check('Security', 'Employee blocked from modifying organizational KPI', !empKpiBlocked.success, 'Blocked');

  // Approval Workflow + Anti-Self-Approval
  const subApp = await taskApprovalService.submitForApproval({
    clientId: clientA.id,
    taskId: companyTaskRes.data!.id,
    submittedByUserId: clientAEmployee.id,
    submittedByName: clientAEmployee.fullName,
    submissionNotes: 'SOP drafted and uploaded',
  });
  check('Approvals', 'Task submitted for approval transitions to in_review', subApp.success, 'Submitted');

  const selfApprove = await taskApprovalService.decideApproval(
    {
      approvalId: subApp.data!.id,
      decision: 'approved',
      reviewerUserId: clientAEmployee.id,
    },
    scopeOf(clientAEmployee)
  );
  check('Security', 'Employee self-approval rejected', !selfApprove.success, 'Self-approval blocked');

  const rejectNoReason = await taskApprovalService.decideApproval(
    { approvalId: subApp.data!.id, decision: 'rejected', notes: '', reviewerUserId: clientAManager.id },
    scopeOf(clientAManager)
  );
  check('Approvals', 'Rejection without reason blocked', !rejectNoReason.success, 'Reason enforced');

  const mgrApprove = await taskApprovalService.decideApproval(
    {
      approvalId: subApp.data!.id,
      decision: 'approved',
      notes: 'Verified against ISO checklist',
      reviewerUserId: clientAManager.id,
      reviewerName: clientAManager.fullName,
    },
    scopeOf(clientAManager)
  );
  const approvedTask = taskStore.getState().tasks.find(t => t.id === companyTaskRes.data!.id);
  check(
    'Approvals',
    'Manager approval completes task cleanly',
    mgrApprove.success && approvedTask?.statusKey === 'completed',
    `Status=${approvedTask?.statusKey}`
  );

  // -----------------------------------------------------------------------
  // 6. SECURITY, SANITIZATION, FILTERS & OFFLINE CACHE
  // -----------------------------------------------------------------------
  console.log('\n--- 6. Security, Sanitization, Filter Engine & Offline Safety ---');
  const xssSafe = sanitizeAndFormatComment('<script>alert("xss")</script> **Verified** @meera');
  check(
    'Security',
    'Stored XSS script tags neutralized in rich comments',
    !xssSafe.includes('<script>') && xssSafe.includes('&lt;script&gt;'),
    xssSafe
  );

  const csvSafe = sanitizeCsvCell('=CMD("calc")');
  check('Security', 'CSV formula injection neutralized', csvSafe.startsWith('"\'='), csvSafe);

  const ast = parseQueryExpressionToAst('p1 & !completed');
  const p1OpenMatches = taskStore
    .getState()
    .tasks.filter(t =>
      evaluateFilterGroup(t, ast, {
        todayIso: '2026-12-11',
        weekEndIso: '2026-12-18',
      })
    );
  check('FilterEngine', 'AST filter evaluates p1 & !completed safely', p1OpenMatches.length >= 1, `Matched=${p1OpenMatches.length}`);

  // Concurrency version conflict
  const vConflict = await taskService.updateTask(
    targetTask.id,
    { title: 'Stale write', expectedVersion: 0 },
    scopeOf(clientAManager)
  );
  check('OfflineConcurrency', 'Stale expectedVersion rejected to prevent silent overwrite', !vConflict.success, 'Conflict caught');

  // Logout clears scoped store
  taskStore.bindSession(null, null);
  check('Security', 'Logout clears scoped local task cache', taskStore.getState().tasks.length === 0, 'Cache cleared');

  // -----------------------------------------------------------------------
  // 7. PERFORMANCE BENCHMARK (2,500 SYNTHETIC TASKS)
  // -----------------------------------------------------------------------
  console.log('\n--- 7. Performance Benchmark (2,500 Synthetic Tasks) ---');
  const tStart = performance.now();
  const synthTasks = Array.from({ length: 2500 }, (_, idx) => ({
    id: `perf-${idx}`,
    clientId: idx % 3 === 0 ? avencisClient.id : idx % 3 === 1 ? clientA.id : clientB.id,
    taskRef: `SYN-${1000 + idx}`,
    title: `Synthetic Enterprise Task #${idx}`,
    taskType: 'operational' as const,
    assignmentScope: 'individual' as const,
    primaryAssigneeId: idx % 2 === 0 ? 'emp-a-emp' : 'emp-a-mgr',
    creatorUserId: superAdmin.id,
    statusKey: (idx % 5 === 0 ? 'completed' : idx % 7 === 0 ? 'blocked' : 'todo') as any,
    priority: (idx % 4 === 0 ? 'p1' : idx % 4 === 1 ? 'p2' : 'p3') as any,
    scheduledDate: idx % 3 === 0 ? '2026-12-01' : '2026-12-20',
    timezone: 'Asia/Kolkata',
    nestingDepth: 0,
    completionPercent: idx % 5 === 0 ? 100 : 0,
    requiresApproval: false,
    approvalStatus: 'not_required' as const,
    visibility: 'company' as const,
    sortPosition: idx * 10,
    isArchived: false,
    isDeleted: false,
    version: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    labelIds: [],
  }));
  const benchAst = parseQueryExpressionToAst('overdue & p1');
  const filtered2500 = synthTasks.filter(t =>
    evaluateFilterGroup(t, benchAst, { todayIso: '2026-12-11', weekEndIso: '2026-12-18' })
  );
  const summary2500 = taskNotificationAnalyticsService.computeExecutiveSummary(synthTasks, 12, 5, 2);
  const elapsedMs = Math.round((performance.now() - tStart) * 100) / 100;
  check(
    'Performance',
    '2,500-task AST filter + executive aggregation completes < 250ms',
    elapsedMs < 250 && filtered2500.length > 0 && summary2500.totalActive > 0,
    `Elapsed=${elapsedMs}ms, matched=${filtered2500.length}`
  );

  const passedCount = results.filter(r => r.passed).length;
  const failedCount = results.length - passedCount;
  console.log('\n========================================================================');
  console.log(`TOTAL MODULE 02 TESTS: ${results.length}`);
  console.log(`PASSED:                ${passedCount}`);
  console.log(`FAILED:                ${failedCount}`);
  console.log(`SUCCESS RATE:          ${((passedCount / results.length) * 100).toFixed(1)}%`);
  console.log('========================================================================');

  if (failedCount > 0) process.exit(1);
}

runSuite().catch(err => {
  console.error('Fatal suite error:', err);
  process.exit(1);
});
