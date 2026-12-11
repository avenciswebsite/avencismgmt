/**
 * Avencis Workforce Management (WFM)
 * Deterministic Recurring Task Engine
 *
 * Supports daily, weekly, monthly (with month-end/leap-year clamping),
 * quarterly, yearly, every N days/weeks, first/last weekday of month,
 * working-day schedules honoring weekly offs & statutory holidays,
 * fixed vs completion-relative recurrence, and bounded future generation.
 */

import { TaskRecurrenceRule } from '../types';

const DAY_NAMES = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

export function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function daysInMonth(year: number, monthIndex0: number): number {
  return new Date(year, monthIndex0 + 1, 0).getDate();
}

export function isWorkingDay(
  date: Date,
  weeklyOffDays: string[] = ['SUNDAY'],
  holidayDates: Set<string> = new Set()
): boolean {
  const dayName = DAY_NAMES[date.getDay()];
  if (weeklyOffDays.map(d => d.toUpperCase()).includes(dayName)) return false;
  if (holidayDates.has(toIsoDate(date))) return false;
  return true;
}

export function adjustToWorkingDay(
  date: Date,
  weeklyOffDays: string[] = ['SUNDAY'],
  holidayDates: Set<string> = new Set(),
  direction: 'forward' | 'backward' = 'forward'
): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  let guard = 0;
  while (!isWorkingDay(d, weeklyOffDays, holidayDates) && guard < 31) {
    d.setDate(d.getDate() + (direction === 'forward' ? 1 : -1));
    guard++;
  }
  return d;
}

export function getNthWeekdayOfMonth(
  year: number,
  monthIndex0: number,
  weekday0to6: number,
  ordinal: 1 | 2 | 3 | 4 | -1
): Date {
  const totalDays = daysInMonth(year, monthIndex0);
  if (ordinal === -1) {
    for (let day = totalDays; day >= 1; day--) {
      const candidate = new Date(year, monthIndex0, day);
      if (candidate.getDay() === weekday0to6) return candidate;
    }
  }
  let count = 0;
  for (let day = 1; day <= totalDays; day++) {
    const candidate = new Date(year, monthIndex0, day);
    if (candidate.getDay() === weekday0to6) {
      count++;
      if (count === ordinal) return candidate;
    }
  }
  return new Date(year, monthIndex0, totalDays);
}

export interface RecurrenceCalcOptions {
  weeklyOffDays?: string[];
  holidayDates?: string[];
}

/**
 * Computes the next occurrence date strictly after `anchorDateIso`.
 * Returns null if the rule has reached its end condition.
 */
export function computeNextOccurrenceDate(
  rule: TaskRecurrenceRule,
  anchorDateIso: string,
  options: RecurrenceCalcOptions = {}
): string | null {
  if (!rule.isActive) return null;
  if (
    rule.endType === 'after_occurrences' &&
    rule.maxOccurrences &&
    rule.occurrencesGenerated >= rule.maxOccurrences
  ) {
    return null;
  }

  const weeklyOffs = options.weeklyOffDays || ['SUNDAY'];
  const holidaySet = new Set(options.holidayDates || []);
  const base = parseIsoDate(anchorDateIso);
  const interval = Math.max(1, rule.intervalValue || 1);
  let next = new Date(base.getFullYear(), base.getMonth(), base.getDate());

  switch (rule.frequency) {
    case 'daily':
    case 'every_n_days': {
      next.setDate(next.getDate() + interval);
      if (rule.useWorkingDaysOnly) {
        next = adjustToWorkingDay(next, weeklyOffs, holidaySet, 'forward');
      }
      break;
    }

    case 'working_days': {
      next.setDate(next.getDate() + 1);
      next = adjustToWorkingDay(next, weeklyOffs, holidaySet, 'forward');
      break;
    }

    case 'weekly':
    case 'every_n_weeks': {
      if (rule.weekdays && rule.weekdays.length > 0) {
        const sorted = [...new Set(rule.weekdays)].sort((a, b) => a - b);
        const curDay = next.getDay();
        const laterThisWeek = sorted.find(d => d > curDay);
        if (laterThisWeek !== undefined) {
          next.setDate(next.getDate() + (laterThisWeek - curDay));
        } else {
          // Jump interval weeks back to first weekday
          const daysUntilNextWeekFirst = 7 * interval - curDay + sorted[0];
          next.setDate(next.getDate() + daysUntilNextWeekFirst);
        }
      } else {
        next.setDate(next.getDate() + 7 * interval);
      }
      break;
    }

    case 'monthly':
    case 'quarterly': {
      const monthsStep = rule.frequency === 'quarterly' ? 3 * interval : interval;
      const targetMonthRaw = base.getMonth() + monthsStep;
      const targetYear = base.getFullYear() + Math.floor(targetMonthRaw / 12);
      const targetMonth = ((targetMonthRaw % 12) + 12) % 12;
      const maxD = daysInMonth(targetYear, targetMonth);

      if (rule.monthWeekdayOrdinal !== undefined && rule.monthWeekday !== undefined) {
        next = getNthWeekdayOfMonth(targetYear, targetMonth, rule.monthWeekday, rule.monthWeekdayOrdinal);
      } else if (rule.useWorkingDaysOnly && rule.monthDay && rule.monthDay >= 28) {
        // Last working day of month
        next = adjustToWorkingDay(new Date(targetYear, targetMonth, maxD), weeklyOffs, holidaySet, 'backward');
      } else {
        const desiredDay = rule.monthDay || base.getDate();
        next = new Date(targetYear, targetMonth, Math.min(desiredDay, maxD));
        if (rule.useWorkingDaysOnly) {
          next = adjustToWorkingDay(next, weeklyOffs, holidaySet, 'forward');
        }
      }
      break;
    }

    case 'yearly': {
      const targetYear = base.getFullYear() + interval;
      const targetMonth = base.getMonth();
      const maxD = daysInMonth(targetYear, targetMonth);
      next = new Date(targetYear, targetMonth, Math.min(base.getDate(), maxD));
      if (rule.useWorkingDaysOnly) {
        next = adjustToWorkingDay(next, weeklyOffs, holidaySet, 'forward');
      }
      break;
    }

    default: {
      next.setDate(next.getDate() + interval);
    }
  }

  const nextIso = toIsoDate(next);
  if (rule.endType === 'on_date' && rule.endDate && nextIso > rule.endDate) {
    return null;
  }

  return nextIso;
}

/**
 * Generates up to `horizonCount` bounded future occurrence dates (idempotently).
 */
export function generateBoundedOccurrences(
  rule: TaskRecurrenceRule,
  startDateIso: string,
  horizonCount = 12,
  options: RecurrenceCalcOptions = {}
): string[] {
  const dates: string[] = [];
  const cap = Math.min(
    horizonCount,
    rule.endType === 'after_occurrences' && rule.maxOccurrences
      ? Math.max(0, rule.maxOccurrences - rule.occurrencesGenerated)
      : horizonCount
  );

  let cursor = startDateIso;
  const seen = new Set<string>();
  for (let i = 0; i < cap; i++) {
    const next = i === 0 ? startDateIso : computeNextOccurrenceDate(rule, cursor, options);
    if (!next) break;
    if (rule.endType === 'on_date' && rule.endDate && next > rule.endDate) break;
    if (seen.has(next)) break;
    seen.add(next);
    dates.push(next);
    cursor = next;
  }
  return dates;
}
