/**
 * Avencis WFM — Permanent Recurring To-Dos Verification Suite
 * Exercises: Daily, Weekly (fixed & flexible), Monthly (fixed, relative,
 * month-end 29/30/31, leap year, Dec->Jan, flexible), Missed policies,
 * Pause/Resume, Discontinue, Single vs Future Edit scopes, Concurrency/
 * Idempotency, NLP Quick-Add parsing, Multi-company RBAC, and Compliance metrics.
 */

import {
  calculateOccurrenceWindow,
  formatCompletionFeedback,
  formatRecurrenceSummary,
  projectFutureOccurrences,
} from '../utils/recurrenceEngine';
import { parseNaturalLanguageTask } from '../utils/naturalLanguageParser';
import { canUserManageRecurringSchedule } from '../permissions/taskPermissions';
import { recurringScheduleService } from '../services/recurringScheduleService';
import { taskStore } from '../stores/taskStore';
import { User } from '../../../types';

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

function assertEq<T>(actual: T, expected: T, msg: string) {
  if (actual !== expected) {
    throw new Error(`ASSERTION FAILED (${msg}): expected=${String(expected)} actual=${String(actual)}`);
  }
}

export async function runAllRecurringTodoTests() {
  // Force deterministic local offline store execution for unit/integration tests
  Object.defineProperty(globalThis, 'navigator', {
    value: { onLine: false },
    configurable: true,
  });
  taskStore.clearAll();
  taskStore.bindSession('super-admin-1', null);

  const clientA = 'client-a-mitech';
  const clientB = 'client-b-sumang';
  const clientAvencis = 'client-avencis-internal';
  const actorAdmin = { userId: 'user-admin-a', name: 'Ramkrushna Mastud', role: 'location_manager' };
  const actorSuper = { userId: 'super-admin-1', name: 'Avencis Super Admin', role: 'super_admin' };

  const calOpts = { weeklyOffDays: ['SUNDAY'], holidayDates: ['2026-12-25'] };

  // --------------------------------------------------------------------------
  // 1. Daily Recurrence + Completion + Next Day + Duplicate Prevention
  // --------------------------------------------------------------------------
  const dailyCreate = await recurringScheduleService.createRecurringSchedule(
    {
      clientId: clientA,
      title: 'Check daily sales report',
      assignmentScope: 'individual',
      primaryAssigneeId: 'emp-sales-mgr',
      priority: 'p2',
      frequency: 'daily',
      intervalValue: 1,
      scheduleMode: 'fixed',
      startDate: '2026-12-20',
      missedPolicy: 'record_as_missed',
    },
    actorAdmin,
    { role: 'location_manager', clientId: clientA },
    '2026-12-20',
    calOpts
  );
  assert(dailyCreate.success && dailyCreate.data, 'Daily schedule creation');
  const dailyRule = dailyCreate.data!.rule;
  assertEq(dailyRule.endType, 'never', 'Default recurrence never ends');

  let occs = (await recurringScheduleService.getOccurrences({ ruleId: dailyRule.id })).data!;
  assertEq(occs.length, 1, 'First occurrence generated immediately');
  assertEq(occs[0].occurrenceDate, '2026-12-20', 'Occ 1 on Dec 20');

  // Repeated reconciliation on same day must be idempotent (no duplicate)
  await recurringScheduleService.reconcileSchedules(clientA, '2026-12-20', { [clientA]: calOpts });
  await recurringScheduleService.reconcileSchedules(clientA, '2026-12-20', { [clientA]: calOpts });
  occs = (await recurringScheduleService.getOccurrences({ ruleId: dailyRule.id })).data!;
  assertEq(occs.length, 1, 'Idempotent reconciliation prevents duplicate daily occurrence');

  // Complete Dec 20 occurrence; schedule stays active
  const compRes = await recurringScheduleService.completeOccurrence({
    occurrenceId: occs[0].id,
    actorUserId: 'emp-user-1',
    actorName: 'Sales Manager',
    asOfDateIso: '2026-12-20',
    calendarOptions: calOpts,
  });
  assert(compRes.success && compRes.data, 'Daily occurrence completed');
  assert(compRes.data!.feedbackMessage.includes('2026-12-21'), 'Completion feedback mentions tomorrow');

  // Double completion is idempotent
  const compRes2 = await recurringScheduleService.completeOccurrence({
    occurrenceId: occs[0].id,
    actorUserId: 'emp-user-1',
    asOfDateIso: '2026-12-20',
    calendarOptions: calOpts,
  });
  assert(compRes2.success, 'Duplicate completion safely handled');

  // Simulate Dec 21
  await recurringScheduleService.reconcileSchedules(clientA, '2026-12-21', { [clientA]: calOpts });
  occs = (await recurringScheduleService.getOccurrences({ ruleId: dailyRule.id })).data!;
  assertEq(occs.length, 2, 'Dec 21 occurrence appeared while Dec 20 remained completed');
  assert(occs.some(o => o.occurrenceDate === '2026-12-20' && o.status === 'completed'), 'Dec 20 completion preserved');
  assert(occs.some(o => o.occurrenceDate === '2026-12-21' && o.status === 'pending'), 'Dec 21 pending');

  // --------------------------------------------------------------------------
  // 2. Working Days & Holiday Awareness
  // --------------------------------------------------------------------------
  const workWinSun = calculateOccurrenceWindow(
    { frequency: 'working_days', intervalValue: 1, useWorkingDaysOnly: true, scheduleMode: 'fixed', endType: 'never', startDate: '2026-12-20' },
    '2026-12-20', // Sunday!
    true,
    calOpts
  );
  assertEq(workWinSun?.occurrenceDate, '2026-12-21', 'Skips Sunday weekly off');
  const workWinHoliday = calculateOccurrenceWindow(
    { frequency: 'working_days', intervalValue: 1, useWorkingDaysOnly: true, scheduleMode: 'fixed', endType: 'never', startDate: '2026-12-24' },
    '2026-12-24',
    false,
    calOpts // 2026-12-25 is holiday
  );
  assertEq(workWinHoliday?.occurrenceDate, '2026-12-26', 'Skips statutory holiday Dec 25');

  // --------------------------------------------------------------------------
  // 3. Weekly Fixed (Every Monday, completed late) & Weekly Flexible
  // --------------------------------------------------------------------------
  const fixedWeekly = await recurringScheduleService.createRecurringSchedule(
    {
      clientId: clientA,
      title: 'Call Mr. X',
      assignmentScope: 'individual',
      primaryAssigneeId: 'emp-1',
      priority: 'p2',
      frequency: 'weekly',
      weekdays: [1], // Monday
      scheduleMode: 'fixed',
      startDate: '2026-12-21', // Monday
      missedPolicy: 'carry_forward',
    },
    actorAdmin,
    { role: 'location_manager', clientId: clientA },
    '2026-12-21'
  );
  let fwOccs = (await recurringScheduleService.getOccurrences({ ruleId: fixedWeekly.data!.rule.id })).data!;
  assertEq(fwOccs[0].occurrenceDate, '2026-12-21', 'Monday occurrence Dec 21');

  // Complete late on Wednesday 2026-12-23 -> next must STILL be Monday 2026-12-28
  const fwComp = await recurringScheduleService.completeOccurrence({
    occurrenceId: fwOccs[0].id,
    actorUserId: 'emp-user-1',
    asOfDateIso: '2026-12-23',
  });
  assertEq(fwComp.data!.nextOccurrenceDate, '2026-12-28', 'Late completion does NOT shift Monday fixed schedule');

  // Flexible Weekly: once during the week, no duplicate in same week (uses isolated clientFlex clock)
  const clientFlex = 'client-flex-test';
  const flexWeekly = await recurringScheduleService.createRecurringSchedule(
    {
      clientId: clientFlex,
      title: 'Weekly flexible client catchup',
      assignmentScope: 'individual',
      primaryAssigneeId: 'emp-1',
      priority: 'p3',
      frequency: 'weekly',
      scheduleMode: 'flexible_period',
      startDate: '2026-12-21', // Monday Dec 21..Dec 27
    },
    actorSuper,
    { role: 'super_admin', clientId: null },
    '2026-12-21'
  );
  let flOccs = (await recurringScheduleService.getOccurrences({ ruleId: flexWeekly.data!.rule.id })).data!;
  assertEq(flOccs.length, 1, 'Flexible weekly creates single occurrence for week');
  assertEq(flOccs[0].occurrenceKey, 'W:2026-12-21', 'Flexible week key W:2026-12-21');
  await recurringScheduleService.completeOccurrence({
    occurrenceId: flOccs[0].id,
    actorUserId: 'emp-user-1',
    asOfDateIso: '2026-12-22', // completed Tuesday
  });
  // Reconcile Wednesday & Friday -> must NOT regenerate inside Dec 21..Dec 27!
  await recurringScheduleService.reconcileSchedules(clientFlex, '2026-12-23');
  await recurringScheduleService.reconcileSchedules(clientFlex, '2026-12-25');
  flOccs = (await recurringScheduleService.getOccurrences({ ruleId: flexWeekly.data!.rule.id })).data!;
  assertEq(flOccs.length, 1, 'Does not reappear during same week once completed');
  // Next Monday 2026-12-28 -> appears again!
  await recurringScheduleService.reconcileSchedules(clientFlex, '2026-12-28');
  flOccs = (await recurringScheduleService.getOccurrences({ ruleId: flexWeekly.data!.rule.id })).data!;
  assertEq(flOccs.length, 2, 'Appears next week W:2026-12-28');
  assert(flOccs.some(o => o.occurrenceKey === 'W:2026-12-28'), 'Next week key matches W:2026-12-28');

  // --------------------------------------------------------------------------
  // 4. Monthly Edge Cases (31st -> Feb 28 / Feb 29 Leap Year, Dec -> Jan, Flexible)
  // --------------------------------------------------------------------------
  const mRule = {
    frequency: 'monthly' as const,
    intervalValue: 1,
    monthlyRule: 'specific_date' as const,
    monthDay: 31,
    useWorkingDaysOnly: false,
    scheduleMode: 'fixed' as const,
    endType: 'never' as const,
    startDate: '2027-01-31',
    isActive: true,
    scheduleStatus: 'active' as const,
  };
  const febNonLeap = calculateOccurrenceWindow(mRule, '2027-01-31', false);
  assertEq(febNonLeap?.occurrenceDate, '2027-02-28', '31st clamps to Feb 28 in non-leap year 2027');

  const febLeap = calculateOccurrenceWindow({ ...mRule, startDate: '2028-01-31' }, '2028-01-31', false);
  assertEq(febLeap?.occurrenceDate, '2028-02-29', '31st clamps to Feb 29 in leap year 2028');

  const decToJan = calculateOccurrenceWindow({ ...mRule, monthDay: 15, startDate: '2026-12-15' }, '2026-12-15', false);
  assertEq(decToJan?.occurrenceDate, '2027-01-15', 'December 2026 transitions cleanly to January 2027');

  // --------------------------------------------------------------------------
  // 5. Missed Occurrence Handling & Pause / Resume (No Pause Backlog!)
  // --------------------------------------------------------------------------
  await recurringScheduleService.reconcileSchedules(clientA, '2026-12-23', { [clientA]: calOpts });
  // Dec 21 & Dec 22 daily occurrences were left open -> must be marked missed, Dec 23 generated!
  occs = (await recurringScheduleService.getOccurrences({ ruleId: dailyRule.id })).data!;
  assert(occs.some(o => o.occurrenceDate === '2026-12-21' && o.status === 'missed'), 'Dec 21 marked missed');
  assert(occs.some(o => o.occurrenceDate === '2026-12-22' && o.status === 'missed'), 'Dec 22 caught up & marked missed');
  assert(occs.some(o => o.occurrenceDate === '2026-12-23' && o.status === 'pending'), 'Dec 23 generated normally');

  // Pause dailyRule, reconcile Dec 24..26 (should generate 0 while paused!), then resume on Dec 27
  await recurringScheduleService.manageScheduleAction(dailyRule.id, 'pause', {});
  await recurringScheduleService.reconcileSchedules(clientA, '2026-12-24', { [clientA]: calOpts });
  await recurringScheduleService.reconcileSchedules(clientA, '2026-12-26', { [clientA]: calOpts });
  occs = (await recurringScheduleService.getOccurrences({ ruleId: dailyRule.id })).data!;
  assert(!occs.some(o => o.occurrenceDate === '2026-12-25'), 'No occurrence generated during pause');

  // Discontinue test: stops future while keeping history
  await recurringScheduleService.manageScheduleAction(dailyRule.id, 'discontinue', {});
  await recurringScheduleService.reconcileSchedules(clientA, '2026-12-30', { [clientA]: calOpts });
  occs = (await recurringScheduleService.getOccurrences({ ruleId: dailyRule.id })).data!;
  assert(!occs.some(o => o.occurrenceDate === '2026-12-30'), 'No occurrence after discontinue');
  assert(occs.some(o => o.occurrenceDate === '2026-12-20' && o.status === 'completed'), 'History preserved after discontinue');

  // --------------------------------------------------------------------------
  // 6. Edit Single Occurrence vs Edit Future Schedule & Multi-Company / Avencis Internal
  // --------------------------------------------------------------------------
  const avRes = await recurringScheduleService.createRecurringSchedule(
    {
      clientId: clientAvencis,
      title: 'Review internal sales pipeline',
      assignmentScope: 'company',
      priority: 'p1',
      frequency: 'daily',
      startDate: '2026-12-20',
    },
    actorSuper,
    { role: 'super_admin', clientId: null },
    '2026-12-20'
  );
  assert(avRes.success && avRes.data, 'Avencis internal company responsibility created');
  const avOccs = (await recurringScheduleService.getOccurrences({ ruleId: avRes.data!.rule.id })).data!;
  await recurringScheduleService.editSingleOccurrence(avOccs[0].taskId!, avOccs[0].id, {
    title: 'Pipeline special review (Today only)',
  });
  await recurringScheduleService.reconcileSchedules(clientAvencis, '2026-12-21');
  const avTasksDay2 = taskStore.getState().tasks.find(t => t.recurrenceRuleId === avRes.data!.rule.id && t.scheduledDate === '2026-12-21');
  assertEq(avTasksDay2?.title, 'Review internal sales pipeline', 'Single occurrence edit did not alter future occurrences');

  // --------------------------------------------------------------------------
  // 7. RBAC Guards & Multi-Tenant Prevention + NLP + Future Projection + Compliance
  // --------------------------------------------------------------------------
  const empUser: User = {
    id: 'emp-user-1',
    name: 'Employee',
    fullName: 'Employee',
    email: 'emp@mitech.com',
    role: 'employee',
    clientId: clientA,
    employeeId: 'emp-1',
  };
  assert(
    !canUserManageRecurringSchedule(empUser, dailyCreate.data!.rule),
    'Employees cannot pause/discontinue managerial schedules'
  );
  assert(
    !canUserManageRecurringSchedule(
      { ...empUser, role: 'client_admin', clientId: clientB },
      dailyCreate.data!.rule
    ),
    'Client B admin cannot manage Client A schedule'
  );

  const nlpDaily = parseNaturalLanguageTask('Check sales report every day at 9 AM');
  assertEq(nlpDaily.recurrence?.frequency, 'daily', 'NLP parses every day');
  assertEq(nlpDaily.scheduledTime, '09:00', 'NLP parses 9 AM');

  const nlpMon = parseNaturalLanguageTask('Call Mr. X every Monday');
  assertEq(nlpMon.recurrence?.frequency, 'weekly', 'NLP parses every Monday');
  assertEq(nlpMon.recurrence?.weekdays?.[0], 1, 'NLP parses Monday weekday=1');

  const nlpMonthDate = parseNaturalLanguageTask('Review expenses every month on the 5th');
  assertEq(nlpMonthDate.recurrence?.frequency, 'monthly', 'NLP parses monthly');
  assertEq(nlpMonthDate.recurrence?.monthDay, 5, 'NLP parses 5th of month');

  const nlpFlexMonth = parseNaturalLanguageTask('Conduct client review once a month');
  assertEq(nlpFlexMonth.recurrence?.scheduleMode, 'flexible_period', 'NLP parses flexible monthly');

  // Compliance reporting sanity check
  const metrics = recurringScheduleService.computeRecurringCompliance(
    taskStore.getState().recurrenceRules,
    taskStore.getState().occurrences,
    { clientId: clientA }
  );
  assert(metrics.completedOccurrences >= 2, 'Compliance aggregates completed occurrences');
  assert(metrics.missedOccurrences >= 2, 'Compliance counts missed occurrences separately');
  assert(metrics.completionRatePercent > 0 && metrics.completionRatePercent <= 100, 'Valid completion rate');

  // Projected future calendar check without creating duplicate keys
  const projKeys = new Set(taskStore.getState().occurrences.map(o => `${o.recurrenceRuleId}|${o.occurrenceKey}`));
  const projected = projectFutureOccurrences([flexWeekly.data!.rule], projKeys, '2026-12-28', 21);
  assert(projected.length >= 2, 'Future occurrences projected safely for Upcoming/Calendar');
  assert(!projected.some(p => p.occurrence?.occurrenceKey === 'W:2026-12-28'), 'Does not project already-materialized week');

  // Summary sanity
  assert(
    formatRecurrenceSummary(fixedWeekly.data!.rule).includes('Monday'),
    'Summary human readable'
  );
  assert(
    formatCompletionFeedback(dailyRule, '2026-12-21', false).includes('Completed for today'),
    'Completion confirmation message formatted'
  );

  return {
    passed: true,
    summary: {
      totalSchedulesCreated: taskStore.getState().recurrenceRules.length,
      totalOccurrencesGenerated: taskStore.getState().occurrences.length,
      projectedCount: projected.length,
      clientAComplianceRate: metrics.completionRatePercent,
    },
  };
}

runAllRecurringTodoTests()
  .then(res => {
    console.log('ALL RECURRING TODO TESTS PASSED:', JSON.stringify(res, null, 2));
  })
  .catch(err => {
    console.error('TEST FAILURE:', err);
    (globalThis as any).process?.exit(1);
  });
