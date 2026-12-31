/**
 * Avencis WFM — Automated Functional Test Suite for Multi-Client Upgrade
 * Exercises:
 * - Milestone 1: Role architecture & system owner vs operational staff separation
 * - Milestone 2: Client-wise module config & Payroll -> Attendance dependency guard
 * - Milestone 3: Attendance Master Panel mock batch matrix & Super Admin override guard
 * - Milestone 4: MOM service creation, internal vs client-visible confidentiality & employee block
 * - Milestone 5: Cross-client tasks (Avencis staff on Sumang client), Personal task isolation & cross-client assignment block
 * - Milestone 6: Recurring task cross-client/personal creation parity
 */

import { store } from '../data/store';
import { taskStore } from '../modules/task-management/stores/taskStore';
import { policyService } from '../services/policyService';
import { attendanceService } from '../services/attendanceService';
import { aggregateMonthlyAttendance } from '../services/payrollCalculationHelper';
import { momService } from '../services/momService';
import { taskService } from '../modules/task-management/services/taskService';
import { recurringScheduleService } from '../modules/task-management/services/recurringScheduleService';

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`TEST FAILURE: ${msg}`);
}

export async function runMultiClientUpgradeTests() {
  // Ensure mock/local deterministic mode for automated Node verification
  if (typeof globalThis.localStorage === 'undefined') {
    const mem = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => mem.set(k, String(v)),
        removeItem: (k: string) => mem.delete(k),
        clear: () => mem.clear(),
      },
      configurable: true,
    });
  }
  if (typeof (globalThis as any).process !== 'undefined' && (globalThis as any).process.env) {
    (globalThis as any).process.env.VITE_DATA_SOURCE_MODE = 'mock';
  }
  Object.defineProperty(globalThis, 'navigator', {
    value: { onLine: false },
    configurable: true,
  });

  // 1. Verify Milestone 2 dependency validation in policyService
  const badModRes = await policyService.setClientModuleSubscriptions('client-sumang', {
    attendance_workforce: false,
    payroll: true,
    task_management: true,
    mom: true,
  });
  assert(!badModRes.success && badModRes.error, 'Payroll without Attendance must be rejected');

  const okModRes = await policyService.setClientModuleSubscriptions('client-sumang', {
    attendance_workforce: false,
    payroll: false,
    task_management: false,
    mom: true,
  });
  assert(okModRes.success && okModRes.data?.mom === true && okModRes.data?.attendance_workforce === false, 'Consultancy + MOM-only config accepted');

  // 2. Verify Milestone 3 Attendance Master Panel matrix & RBAC
  const seedClients = store.getClients();
  const sampleClient =
    seedClients[0] ||
    store.createClient({
      name: 'Test Sumang Consultancy',
      code: 'SUMANGTST',
      industry: 'Consulting',
      status: 'active',
      contactPerson: 'Ops Head',
      contactEmail: 'ops@sumang.test',
      contactPhone: '+91 90000 00000',
    });
  assert(sampleClient, 'Sample test client created');

  const matrixRes = await attendanceService.getMonthlyAttendanceMatrix(
    sampleClient.id,
    2026,
    2, // Feb non-leap year 28 days
    { role: 'super_admin', clientId: sampleClient.id }
  );
  assert(matrixRes.success && matrixRes.data?.daysInMonth === 28, 'February non-leap year renders 28 days');

  const leapMatrixRes = await attendanceService.getMonthlyAttendanceMatrix(
    sampleClient.id,
    2024,
    2, // Leap year 29 days
    { role: 'super_admin', clientId: sampleClient.id }
  );
  assert(leapMatrixRes.success && leapMatrixRes.data?.daysInMonth === 29, 'February leap year renders 29 days');

  // Client Manager rejected from Master Panel override
  const mgrOverride = await attendanceService.superadminCorrectAttendance(
    {
      employeeId: matrixRes.data!.rows[0]?.employeeId || 'emp-1',
      date: '2026-02-10',
      newStatus: 'PRESENT',
      reason: 'Manager attempt',
    },
    { role: 'client_manager', clientId: sampleClient.id }
  );
  assert(!mgrOverride.success, 'Client manager cannot override attendance via Master Panel');

  // Missing reason rejected for Super Admin
  const noReasonOverride = await attendanceService.superadminCorrectAttendance(
    {
      employeeId: matrixRes.data!.rows[0]?.employeeId || 'emp-1',
      date: '2026-02-10',
      newStatus: 'WORK_FROM_HOME',
      reason: '  ',
    },
    { role: 'super_admin', clientId: sampleClient.id }
  );
  assert(!noReasonOverride.success, 'Reason is mandatory for attendance correction');

  const validOverride = await attendanceService.superadminCorrectAttendance(
    {
      employeeId: matrixRes.data!.rows[0]?.employeeId || 'emp-1',
      date: '2026-02-10',
      newStatus: 'WORK_FROM_HOME',
      reason: 'Approved remote audit day',
    },
    { role: 'super_admin', clientId: sampleClient.id }
  );
  assert(validOverride.success && validOverride.data?.newStatus === 'WORK_FROM_HOME', 'Super Admin override records WFH cleanly');

  // 3. Verify Milestone 4 MOM Module Confidentiality & Line Break Preservation
  const superMomInt = await momService.createMomRecord(
    {
      clientId: sampleClient.id,
      contextType: 'client',
      title: 'Avencis Internal Consultancy Sync',
      meetingDate: '2026-12-30',
      content: 'Line 1: Confidential margin review\n- Bullet 2: Next steps',
      visibility: 'avencis_internal',
    },
    { role: 'super_admin', userId: 'sa-1', fullName: 'Tauqir' }
  );
  assert(superMomInt.success && superMomInt.data?.visibility === 'avencis_internal', 'Super Admin creates internal MOM');
  assert(superMomInt.data?.content.includes('\n- Bullet 2'), 'MOM preserves line breaks');

  const mgrAttempt = await momService.createMomRecord(
    {
      clientId: sampleClient.id,
      contextType: 'avencis',
      title: 'Client Manager MOM',
      meetingDate: '2026-12-30',
      content: 'Operational review',
      visibility: 'avencis_internal', // Service must force client_visible for client manager
    },
    { role: 'client_manager', clientId: sampleClient.id, userId: 'cm-1', fullName: 'Manager' }
  );
  assert(mgrAttempt.success && mgrAttempt.data?.visibility === 'client_visible', 'Client Manager MOM forced to client_visible');

  const mgrList = await momService.getMomRecords(
    { clientId: sampleClient.id },
    { role: 'client_manager', clientId: sampleClient.id }
  );
  assert(
    mgrList.success &&
      mgrList.data!.every(m => m.visibility === 'client_visible') &&
      !mgrList.data!.some(m => m.id === superMomInt.data!.id),
    'Client Manager cannot see avencis_internal MOMs'
  );

  const empMomBlocked = await momService.getMomRecords(
    { clientId: sampleClient.id },
    { role: 'employee', clientId: sampleClient.id }
  );
  assert(!empMomBlocked.success, 'Ordinary Client Employee blocked from MOM');

  // 4. Verify Milestone 5 Cross-Client Tasks & Personal Context
  taskStore.clearAll();
  taskStore.bindSession('tauqir-uid', null);

  const personalTask = await taskService.createTask(
    {
      clientId: sampleClient.id,
      contextType: 'personal',
      title: 'Prepare personal annual goal checklist',
      assignmentScope: 'personal',
      assigneeUserId: 'tauqir-uid',
      visibility: 'private_personal',
      creatorUserId: 'tauqir-uid',
      creatorName: 'Tauqir',
    },
    { role: 'super_admin', clientId: null }
  );
  assert(personalTask.success && personalTask.data?.contextType === 'personal', 'Personal task created');

  const crossClientSelfTask = await taskService.createTask(
    {
      clientId: 'client-sumang',
      contextType: 'client',
      title: 'Download and analyse lead generation data for Sumang',
      assignmentScope: 'individual',
      assigneeUserId: 'tauqir-uid',
      visibility: 'avencis_internal',
      creatorUserId: 'tauqir-uid',
      creatorName: 'Tauqir',
    },
    { role: 'super_admin', clientId: null }
  );
  assert(crossClientSelfTask.success && crossClientSelfTask.data?.clientId === 'client-sumang', 'Avencis staff self-assigned task for Sumang');

  // Client employee cross-tenant assignment rejected
  const tenantEmp = store.getEmployees(sampleClient.id)[0];
  if (tenantEmp) {
    const crossClientEmp = await taskService.createTask(
      {
        clientId: 'client-other-tenant',
        contextType: 'client',
        title: 'Invalid cross-client assignment',
        assignmentScope: 'individual',
        primaryAssigneeId: tenantEmp.id,
        creatorUserId: 'tauqir-uid',
      },
      { role: 'super_admin', clientId: null }
    );
    assert(!crossClientEmp.success, 'Assigning Client A employee to Client B task rejected');
  }

  // Recurring schedule cross-client creation
  const recSumang = await recurringScheduleService.createRecurringSchedule(
    {
      clientId: 'client-sumang',
      contextType: 'client',
      assigneeUserId: 'tauqir-uid',
      title: 'Weekly Sumang Lead Funnel Call',
      assignmentScope: 'individual',
      priority: 'p2',
      visibility: 'avencis_internal',
      frequency: 'weekly',
      intervalValue: 1,
      weekdays: [1],
      scheduleMode: 'fixed',
      startDate: '2026-12-21',
    },
    { userId: 'tauqir-uid', name: 'Tauqir', role: 'super_admin' },
    { role: 'super_admin', clientId: null },
    '2026-12-21'
  );
  assert(recSumang.success && recSumang.data?.rule.contextType === 'client', 'Cross-client recurring schedule works');

  // Verify WORK_FROM_HOME pays 1.0 full day in payroll calculation helper
  const wfhPayroll = aggregateMonthlyAttendance(
    [
      {
        id: 'att-wfh-1',
        clientId: sampleClient.id,
        employeeId: 'emp-test-1',
        date: '2026-12-01',
        status: 'WORK_FROM_HOME',
        isRegularised: true,
        locationName: 'Work From Home',
      } as any,
      {
        id: 'att-pres-2',
        clientId: sampleClient.id,
        employeeId: 'emp-test-1',
        date: '2026-12-02',
        status: 'PRESENT',
        isRegularised: false,
      } as any,
    ],
    12,
    2026
  );
  assert(wfhPayroll.paidDays === 2 && wfhPayroll.unpaidDays === 0, 'WORK_FROM_HOME counts as 1.0 paid day');

  // Verify lastWorkingDay prevents post-exit absence marking in matrix
  const exitEmp = store.getEmployees(sampleClient.id)[0];
  if (exitEmp) {
    (exitEmp as any).lastWorkingDay = '2026-02-10';
    const postExitMatrix = await attendanceService.getMonthlyAttendanceMatrix(
      sampleClient.id,
      2026,
      2,
      { role: 'super_admin', clientId: sampleClient.id }
    );
    const row = postExitMatrix.data?.rows.find(r => r.employeeId === exitEmp.id);
    assert(row?.cells['2026-02-15']?.status === 'AFTER_EXIT', 'Dates after lastWorkingDay render as AFTER_EXIT instead of absent');
    delete (exitEmp as any).lastWorkingDay;
  }

  console.log('ALL_MULTI_CLIENT_UPGRADE_TESTS_PASSED');
}

runMultiClientUpgradeTests().catch(err => {
  console.error(err);
  (globalThis as any).process?.exit?.(1);
});
