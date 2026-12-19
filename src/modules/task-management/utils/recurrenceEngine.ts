/**
 * Avencis Workforce Management (WFM)
 * Deterministic Timezone-Safe & Tenant-Policy-Aware Recurrence Engine
 *
 * Mirrors PostgreSQL `calculate_occurrence_window` / `resolve_month_target_date`
 * for offline mode, optimistic validation, UI summary previews, and tests.
 */

import { TaskRecurrenceRule, TaskRecord } from '../types';

export interface WorkingCalendarOptions {
  weeklyOffDays?: string[]; // e.g. ['SUNDAY']
  holidayDates?: string[];  // YYYY-MM-DD
}

export interface OccurrenceWindow {
  occurrenceDate: string; // YYYY-MM-DD
  occurrenceKey: string;  // 'YYYY-MM-DD' | 'W:YYYY-MM-DD' | 'M:YYYY-MM'
  periodStart: string;    // YYYY-MM-DD
  periodEnd: string;      // YYYY-MM-DD
}

const WEEKDAY_NAMES = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const WEEKDAY_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHORT_WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ORDINAL_LABELS: Record<number, string> = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', '-1': 'last' };

export function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function addDaysIso(iso: string, days: number): string {
  const d = parseIsoDate(iso);
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
}

export function diffDaysIso(aIso: string, bIso: string): number {
  const a = parseIsoDate(aIso);
  const b = parseIsoDate(bIso);
  return Math.round((a.getTime() - b.getTime()) / 86400000);
}

export function todayInTimezone(timezone = 'Asia/Kolkata', now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return toIsoDate(now);
  }
}

export function daysInMonth(year: number, monthIndex0: number): number {
  return new Date(year, monthIndex0 + 1, 0).getDate();
}

export function isWorkingDay(dateIso: string, options: WorkingCalendarOptions = {}): boolean {
  const weeklyOff = (options.weeklyOffDays && options.weeklyOffDays.length > 0
    ? options.weeklyOffDays
    : ['SUNDAY']
  ).map(w => w.toUpperCase());
  const d = parseIsoDate(dateIso);
  const dayName = WEEKDAY_NAMES[d.getDay()];
  if (weeklyOff.includes(dayName)) return false;
  if (options.holidayDates?.includes(dateIso)) return false;
  return true;
}

export function adjustToWorkingDay(dateIso: string, options: WorkingCalendarOptions = {}): string {
  let cursor = parseIsoDate(dateIso);
  let guards = 0;
  while (!isWorkingDay(toIsoDate(cursor), options) && guards < 31) {
    cursor.setDate(cursor.getDate() + 1);
    guards++;
  }
  return toIsoDate(cursor);
}

export function getNthWeekdayOfMonth(
  year: number,
  monthIndex0: number,
  weekday: number,
  ordinal: 1 | 2 | 3 | 4 | -1
): string {
  const maxDay = daysInMonth(year, monthIndex0);
  if (ordinal === -1) {
    for (let day = maxDay; day >= 1; day--) {
      const dt = new Date(year, monthIndex0, day, 12, 0, 0);
      if (dt.getDay() === weekday) return toIsoDate(dt);
    }
    return toIsoDate(new Date(year, monthIndex0, maxDay, 12, 0, 0));
  }

  let count = 0;
  for (let day = 1; day <= maxDay; day++) {
    const dt = new Date(year, monthIndex0, day, 12, 0, 0);
    if (dt.getDay() === weekday) {
      count++;
      if (count === ordinal) return toIsoDate(dt);
    }
  }
  return toIsoDate(new Date(year, monthIndex0, maxDay, 12, 0, 0));
}

export function resolveMonthTargetDate(
  year: number,
  monthIndex0: number,
  rule: Pick<TaskRecurrenceRule, 'monthlyRule' | 'monthDay' | 'monthWeekdayOrdinal' | 'monthWeekday' | 'monthEndPolicy' | 'useWorkingDaysOnly'>,
  options: WorkingCalendarOptions = {}
): string | null {
  const maxDay = daysInMonth(year, monthIndex0);
  const firstIso = toIsoDate(new Date(year, monthIndex0, 1, 12, 0, 0));
  const lastIso = toIsoDate(new Date(year, monthIndex0, maxDay, 12, 0, 0));
  const mRule = rule.monthlyRule || (
    rule.monthWeekdayOrdinal != null
      ? 'nth_weekday'
      : rule.monthDay === -1
      ? (rule.useWorkingDaysOnly ? 'last_working_day' : 'last_day')
      : 'specific_date'
  );

  if (mRule === 'first_day') return firstIso;
  if (mRule === 'last_day') return lastIso;
  if (mRule === 'first_working_day') {
    for (let day = 1; day <= maxDay; day++) {
      const iso = toIsoDate(new Date(year, monthIndex0, day, 12, 0, 0));
      if (isWorkingDay(iso, options)) return iso;
    }
    return firstIso;
  }
  if (mRule === 'last_working_day') {
    for (let day = maxDay; day >= 1; day--) {
      const iso = toIsoDate(new Date(year, monthIndex0, day, 12, 0, 0));
      if (isWorkingDay(iso, options)) return iso;
    }
    return lastIso;
  }
  if (mRule === 'nth_weekday') {
    return getNthWeekdayOfMonth(
      year,
      monthIndex0,
      rule.monthWeekday ?? 1,
      (rule.monthWeekdayOrdinal ?? 1) as 1 | 2 | 3 | 4 | -1
    );
  }
  if (mRule === 'flexible_month') return firstIso;

  const targetDom = Math.max(1, rule.monthDay ?? 1);
  if (rule.monthEndPolicy === 'skip_month' && targetDom > maxDay) {
    return null;
  }
  const clamped = Math.min(targetDom, maxDay);
  return toIsoDate(new Date(year, monthIndex0, clamped, 12, 0, 0));
}

export function getWeekStartIso(dateIso: string, weekStartDay = 1): string {
  const d = parseIsoDate(dateIso);
  const offset = (d.getDay() - weekStartDay + 7) % 7;
  d.setDate(d.getDate() - offset);
  return toIsoDate(d);
}

/**
 * Deterministic occurrence window calculator mirroring PostgreSQL `calculate_occurrence_window`.
 */
export function calculateOccurrenceWindow(
  rule: Partial<TaskRecurrenceRule> & Pick<TaskRecurrenceRule, 'frequency' | 'intervalValue' | 'useWorkingDaysOnly' | 'scheduleMode' | 'endType'>,
  afterDateIso: string,
  includeOnOrAfter = false,
  options: WorkingCalendarOptions = {}
): OccurrenceWindow | null {
  if (!rule.isActive && rule.scheduleStatus && rule.scheduleStatus !== 'active') return null;

  const startIso = rule.startDate || afterDateIso;
  const interval = Math.max(1, rule.intervalValue || 1);
  const weekStartDay = rule.weekStartDay ?? 1;
  let cursorIso = includeOnOrAfter ? afterDateIso : addDaysIso(afterDateIso, 1);
  if (cursorIso < startIso) cursorIso = startIso;

  // Flexible Weekly Period
  if ((rule.frequency === 'weekly' || rule.frequency === 'every_n_weeks') && rule.scheduleMode === 'flexible_period') {
    const startWeekMon = getWeekStartIso(startIso, weekStartDay);
    let weekStart = getWeekStartIso(cursorIso, weekStartDay);

    for (let step = 0; step < 400; step++) {
      const weeksDiff = Math.round(diffDaysIso(weekStart, startWeekMon) / 7);
      if (weeksDiff >= 0 && weeksDiff % interval === 0) {
        const weekEnd = addDaysIso(weekStart, 6);
        const matches = includeOnOrAfter
          ? weekEnd >= afterDateIso && weekEnd >= startIso
          : weekStart > afterDateIso;
        if (matches) {
          const occDate = weekStart < startIso ? startIso : weekStart;
          if (rule.endType === 'on_date' && rule.endDate && occDate > rule.endDate) return null;
          return {
            occurrenceDate: occDate,
            occurrenceKey: `W:${weekStart}`,
            periodStart: weekStart,
            periodEnd: weekEnd,
          };
        }
      }
      weekStart = addDaysIso(weekStart, 7);
    }
    return null;
  }

  // Monthly (flexible_month or fixed/relative)
  if (rule.frequency === 'monthly') {
    const anchorStart = parseIsoDate(startIso);
    const cursorDt = parseIsoDate(cursorIso);
    let y = cursorDt.getFullYear();
    let m = cursorDt.getMonth();

    for (let step = 0; step < 120; step++) {
      const monthsDiff = (y - anchorStart.getFullYear()) * 12 + (m - anchorStart.getMonth());
      const monthFirstIso = toIsoDate(new Date(y, m, 1, 12, 0, 0));
      const monthEndIso = toIsoDate(new Date(y, m, daysInMonth(y, m), 12, 0, 0));

      if (monthsDiff >= 0 && monthsDiff % interval === 0) {
        if (rule.scheduleMode === 'flexible_period' || rule.monthlyRule === 'flexible_month') {
          const candidate = monthFirstIso < startIso ? startIso : monthFirstIso;
          const matches = includeOnOrAfter ? monthEndIso >= cursorIso : monthFirstIso > afterDateIso;
          if (matches) {
            if (rule.endType === 'on_date' && rule.endDate && candidate > rule.endDate) return null;
            return {
              occurrenceDate: candidate,
              occurrenceKey: `M:${y}-${String(m + 1).padStart(2, '0')}`,
              periodStart: monthFirstIso,
              periodEnd: monthEndIso,
            };
          }
        } else {
          let candidate = resolveMonthTargetDate(
            y,
            m,
            {
              monthlyRule: rule.monthlyRule,
              monthDay: rule.monthDay ?? anchorStart.getDate(),
              monthWeekdayOrdinal: rule.monthWeekdayOrdinal,
              monthWeekday: rule.monthWeekday,
              monthEndPolicy: rule.monthEndPolicy,
              useWorkingDaysOnly: rule.useWorkingDaysOnly,
            },
            options
          );
          if (candidate && candidate >= cursorIso && candidate >= startIso) {
            if (
              rule.useWorkingDaysOnly &&
              rule.monthlyRule !== 'first_working_day' &&
              rule.monthlyRule !== 'last_working_day'
            ) {
              candidate = adjustToWorkingDay(candidate, options);
            }
            if (rule.endType === 'on_date' && rule.endDate && candidate > rule.endDate) return null;
            return {
              occurrenceDate: candidate,
              occurrenceKey: candidate,
              periodStart: candidate,
              periodEnd: candidate,
            };
          }
        }
      }

      if (m === 11) {
        m = 0;
        y += 1;
      } else {
        m += 1;
      }
    }
    return null;
  }

  // Daily / working_days / every_n_days / fixed weekly / quarterly / yearly
  for (let step = 0; step < 730; step++) {
    if (rule.endType === 'on_date' && rule.endDate && cursorIso > rule.endDate) return null;
    const d = parseIsoDate(cursorIso);
    const dow = d.getDay();

    if (rule.frequency === 'daily') {
      if (rule.weekdays && rule.weekdays.length > 0) {
        if (rule.weekdays.includes(dow) && (!rule.useWorkingDaysOnly || isWorkingDay(cursorIso, options))) {
          return { occurrenceDate: cursorIso, occurrenceKey: cursorIso, periodStart: cursorIso, periodEnd: cursorIso };
        }
      } else if (
        (!rule.useWorkingDaysOnly || isWorkingDay(cursorIso, options)) &&
        (rule.useWorkingDaysOnly || diffDaysIso(cursorIso, startIso) % interval === 0)
      ) {
        return { occurrenceDate: cursorIso, occurrenceKey: cursorIso, periodStart: cursorIso, periodEnd: cursorIso };
      }
    } else if (rule.frequency === 'working_days') {
      if (isWorkingDay(cursorIso, options)) {
        return { occurrenceDate: cursorIso, occurrenceKey: cursorIso, periodStart: cursorIso, periodEnd: cursorIso };
      }
    } else if (rule.frequency === 'every_n_days') {
      if (diffDaysIso(cursorIso, startIso) % interval === 0 && (!rule.useWorkingDaysOnly || isWorkingDay(cursorIso, options))) {
        return { occurrenceDate: cursorIso, occurrenceKey: cursorIso, periodStart: cursorIso, periodEnd: cursorIso };
      }
    } else if (rule.frequency === 'weekly' || rule.frequency === 'every_n_weeks') {
      const startWeekMon = getWeekStartIso(startIso, weekStartDay);
      const curWeekMon = getWeekStartIso(cursorIso, weekStartDay);
      const weeksDiff = Math.round(diffDaysIso(curWeekMon, startWeekMon) / 7);
      const targetDays = rule.weekdays && rule.weekdays.length > 0 ? rule.weekdays : [parseIsoDate(startIso).getDay()];

      if (
        weeksDiff >= 0 &&
        weeksDiff % interval === 0 &&
        targetDays.includes(dow) &&
        (!rule.useWorkingDaysOnly || isWorkingDay(cursorIso, options))
      ) {
        return { occurrenceDate: cursorIso, occurrenceKey: cursorIso, periodStart: cursorIso, periodEnd: cursorIso };
      }
    } else if (rule.frequency === 'quarterly' || rule.frequency === 'yearly') {
      const startDt = parseIsoDate(startIso);
      const monthsDiff = (d.getFullYear() - startDt.getFullYear()) * 12 + (d.getMonth() - startDt.getMonth());
      const mult = rule.frequency === 'quarterly' ? 3 * interval : 12 * interval;
      const expectedDom = Math.min(startDt.getDate(), daysInMonth(d.getFullYear(), d.getMonth()));
      if (monthsDiff >= 0 && monthsDiff % mult === 0 && d.getDate() === expectedDom) {
        return { occurrenceDate: cursorIso, occurrenceKey: cursorIso, periodStart: cursorIso, periodEnd: cursorIso };
      }
    }

    cursorIso = addDaysIso(cursorIso, 1);
  }
  return null;
}

export function computeNextOccurrenceDate(
  rule: Partial<TaskRecurrenceRule> & Pick<TaskRecurrenceRule, 'frequency' | 'intervalValue' | 'useWorkingDaysOnly' | 'scheduleMode' | 'endType'>,
  anchorDateIso: string,
  options: WorkingCalendarOptions = {}
): string | null {
  const win = calculateOccurrenceWindow(rule, anchorDateIso, false, options);
  return win ? win.occurrenceDate : null;
}

export function generateBoundedOccurrences(
  rule: TaskRecurrenceRule,
  startDateIso: string,
  horizonCount = 12,
  options: WorkingCalendarOptions = {}
): string[] {
  const windows = generateBoundedOccurrenceWindows(rule, startDateIso, horizonCount, options);
  return windows.map(w => w.occurrenceDate);
}

export function generateBoundedOccurrenceWindows(
  rule: Partial<TaskRecurrenceRule> & Pick<TaskRecurrenceRule, 'frequency' | 'intervalValue' | 'useWorkingDaysOnly' | 'scheduleMode' | 'endType'>,
  startDateIso: string,
  horizonCount = 12,
  options: WorkingCalendarOptions = {}
): OccurrenceWindow[] {
  const limit =
    rule.endType === 'after_occurrences' && rule.maxOccurrences
      ? Math.min(horizonCount, Math.max(0, rule.maxOccurrences - (rule.occurrencesGenerated || 0)))
      : horizonCount;

  const list: OccurrenceWindow[] = [];
  let cursor = startDateIso;
  let first = true;

  for (let i = 0; i < limit; i++) {
    const win = calculateOccurrenceWindow(rule, cursor, first, options);
    if (!win) break;
    list.push(win);
    first = false;
    cursor = win.periodEnd;
  }
  return list;
}

/**
 * Projects virtual upcoming calendar/Upcoming view tasks without inserting DB duplicates.
 */
export function projectFutureOccurrences(
  rules: TaskRecurrenceRule[],
  existingOccurrenceKeys: Set<string>, // format: `${ruleId}|${occurrenceKey}`
  fromDateIso: string,
  horizonDays = 35,
  optionsByClient: Record<string, WorkingCalendarOptions> = {}
): TaskRecord[] {
  const cutoffIso = addDaysIso(fromDateIso, horizonDays);
  const projected: TaskRecord[] = [];

  for (const rule of rules) {
    if (rule.scheduleStatus !== 'active' || rule.deletedAt) continue;
    if (rule.endType === 'on_date' && rule.endDate && rule.endDate < fromDateIso) continue;
    const calOpts = optionsByClient[rule.clientId] || {};

    let cursor = rule.nextOccurrenceDate && rule.nextOccurrenceDate >= fromDateIso
      ? rule.nextOccurrenceDate
      : fromDateIso;
    let first = true;
    let guard = 0;

    while (guard < 40) {
      guard++;
      const win = calculateOccurrenceWindow(rule, cursor, first, calOpts);
      first = false;
      if (!win || win.occurrenceDate > cutoffIso) break;
      cursor = win.periodEnd;

      const composite = `${rule.id}|${win.occurrenceKey}`;
      if (existingOccurrenceKeys.has(composite)) continue;

      projected.push({
        id: `proj-${rule.id}-${win.occurrenceKey}`,
        clientId: rule.clientId,
        clientName: rule.clientName,
        taskRef: 'PROJ',
        title: rule.title,
        description: rule.description || '',
        taskType: 'operational',
        assignmentScope: rule.assignmentScope,
        primaryAssigneeId: rule.primaryAssigneeId,
        primaryAssigneeName: rule.primaryAssigneeName,
        creatorUserId: rule.createdBy || '',
        departmentId: rule.departmentId,
        departmentName: rule.departmentName,
        projectId: rule.projectId,
        projectName: rule.projectName,
        nestingDepth: 0,
        statusKey: 'todo',
        priority: rule.priority,
        startDate: win.periodStart,
        scheduledDate: win.occurrenceDate,
        scheduledTime: rule.scheduledTime || null,
        hardDeadline: rule.deadlineTime ? `${win.periodEnd}T${rule.deadlineTime}` : null,
        timezone: rule.timezone || 'Asia/Kolkata',
        completionPercent: 0,
        recurrenceRuleId: rule.id,
        recurrenceRule: rule,
        requiresApproval: rule.requiresApproval,
        approvalStatus: 'not_required',
        visibility: rule.visibility,
        sortPosition: 9999,
        isArchived: false,
        isDeleted: false,
        version: 1,
        createdAt: rule.createdAt || '',
        updatedAt: rule.updatedAt || '',
        labelIds: rule.labelIds || [],
        isProjectedOccurrence: true,
        occurrence: {
          id: `proj-occ-${rule.id}-${win.occurrenceKey}`,
          clientId: rule.clientId,
          recurrenceRuleId: rule.id,
          seriesId: rule.id,
          occurrenceIndex: 0,
          occurrenceDate: win.occurrenceDate,
          occurrenceKey: win.occurrenceKey,
          periodStart: win.periodStart,
          periodEnd: win.periodEnd,
          status: 'scheduled',
        },
      });
    }
  }

  return projected;
}

function formatTime12h(hhmm?: string | null): string {
  if (!hhmm) return '';
  const [hStr, mStr] = hhmm.slice(0, 5).split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m || 0).padStart(2, '0')} ${suffix}`;
}

export function formatRecurrenceSummary(
  rule: Partial<TaskRecurrenceRule>
): string {
  const interval = Math.max(1, rule.intervalValue || 1);
  const timePart = rule.scheduledTime ? ` at ${formatTime12h(rule.scheduledTime)}` : '';
  const deadlinePart = rule.deadlineTime ? ` before ${formatTime12h(rule.deadlineTime)}` : '';
  const endPart =
    rule.endType === 'on_date' && rule.endDate
      ? ` until ${rule.endDate}`
      : rule.endType === 'after_occurrences' && rule.maxOccurrences
      ? ` (${rule.maxOccurrences} times)`
      : ' until stopped';

  let base = '';

  if (rule.frequency === 'working_days' || (rule.frequency === 'daily' && rule.useWorkingDaysOnly)) {
    base = 'Repeats every working day';
  } else if (rule.frequency === 'daily') {
    if (rule.weekdays && rule.weekdays.length > 0 && rule.weekdays.length < 7) {
      base = `Repeats every ${rule.weekdays.map(d => SHORT_WEEKDAY_LABELS[d]).join(', ')}`;
    } else if (interval === 1) {
      base = 'Repeats every day';
    } else {
      base = `Repeats every ${interval} days`;
    }
  } else if (rule.frequency === 'every_n_days') {
    base = `Repeats every ${interval} days`;
  } else if (rule.frequency === 'weekly' || rule.frequency === 'every_n_weeks') {
    if (rule.scheduleMode === 'flexible_period') {
      base = interval === 1
        ? 'Must be completed once every week'
        : `Must be completed once every ${interval} weeks`;
      return `${base}${deadlinePart}${rule.endType && rule.endType !== 'never' ? endPart : ''}`;
    }
    const days = rule.weekdays && rule.weekdays.length > 0
      ? rule.weekdays.map(d => WEEKDAY_LABELS[d]).join(', ')
      : WEEKDAY_LABELS[parseIsoDate(rule.startDate || toIsoDate(new Date())).getDay()];
    base = interval === 1 ? `Repeats every ${days}` : `Repeats every ${interval} weeks on ${days}`;
  } else if (rule.frequency === 'monthly') {
    if (rule.scheduleMode === 'flexible_period' || rule.monthlyRule === 'flexible_month') {
      base = interval === 1
        ? 'Must be completed once every month'
        : `Must be completed once every ${interval} months`;
      return `${base}${deadlinePart}${rule.endType && rule.endType !== 'never' ? endPart : ''}`;
    }
    const mRule = rule.monthlyRule || 'specific_date';
    const everyMonthTxt = interval === 1 ? 'every month' : `every ${interval} months`;
    if (mRule === 'first_day') base = `Repeats on the 1st day of ${everyMonthTxt}`;
    else if (mRule === 'last_day') base = `Repeats on the last day of ${everyMonthTxt}`;
    else if (mRule === 'first_working_day') base = `Repeats on the first working day of ${everyMonthTxt}`;
    else if (mRule === 'last_working_day') base = `Repeats on the last working day of ${everyMonthTxt}`;
    else if (mRule === 'nth_weekday') {
      const ord = ORDINAL_LABELS[rule.monthWeekdayOrdinal ?? 1] || '1st';
      const wk = WEEKDAY_LABELS[rule.monthWeekday ?? 1] || 'Monday';
      base = `Repeats on the ${ord} ${wk} of ${everyMonthTxt}`;
    } else {
      const dom = rule.monthDay || parseIsoDate(rule.startDate || toIsoDate(new Date())).getDate();
      const suffix =
        dom % 10 === 1 && dom !== 11
          ? 'st'
          : dom % 10 === 2 && dom !== 12
          ? 'nd'
          : dom % 10 === 3 && dom !== 13
          ? 'rd'
          : 'th';
      const clampNote = dom >= 29
        ? rule.monthEndPolicy === 'skip_month'
          ? ' (skips shorter months)'
          : ' (uses month-end in shorter months)'
        : '';
      base = `Repeats on the ${dom}${suffix} of ${everyMonthTxt}${clampNote}`;
    }
  } else if (rule.frequency === 'quarterly') {
    base = 'Repeats every quarter';
  } else if (rule.frequency === 'yearly') {
    base = 'Repeats every year';
  } else {
    base = `Repeats (${rule.frequency || 'custom'})`;
  }

  return `${base}${timePart}${deadlinePart}${endPart}.`;
}

export function formatCompletionFeedback(
  rule?: Partial<TaskRecurrenceRule> | null,
  nextDateIso?: string | null,
  submittedForApproval = false
): string {
  if (submittedForApproval) {
    return 'Submitted this occurrence for managerial approval. Your recurring schedule remains active.';
  }
  if (!rule) return 'Task completed.';
  if (rule.frequency === 'daily' || rule.frequency === 'working_days' || rule.frequency === 'every_n_days') {
    return nextDateIso
      ? `Completed for today. This task will repeat on ${nextDateIso}.`
      : 'Completed for today. This task will repeat on the next scheduled day.';
  }
  if (rule.frequency === 'weekly' || rule.frequency === 'every_n_weeks') {
    return nextDateIso
      ? `Completed for this week. Next occurrence is scheduled for ${nextDateIso}.`
      : 'Completed for this week. Your recurring schedule remains active.';
  }
  if (rule.frequency === 'monthly') {
    return nextDateIso
      ? `Completed for this month. The next occurrence will appear on ${nextDateIso}.`
      : 'Completed for this month. The next occurrence will appear next month.';
  }
  return nextDateIso
    ? `Completed this occurrence. Next occurrence is ${nextDateIso}.`
    : 'Completed this occurrence. Recurring schedule remains active.';
}
