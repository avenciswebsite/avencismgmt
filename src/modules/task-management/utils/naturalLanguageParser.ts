/**
 * Avencis Workforce Management (WFM)
 * Natural-Language Task Quick Add Parser
 *
 * Parses structured metadata from natural language input without
 * silently resolving ambiguous employee names across tenants.
 */

import { TaskPriority, TaskRecurrenceRule } from '../types';

export interface ParsedNaturalTask {
  cleanTitle: string;
  scheduledDate?: string;
  scheduledTime?: string;
  hardDeadline?: string;
  estimatedMinutes?: number;
  priority?: TaskPriority;
  labelNames: string[];
  projectName?: string;
  assigneeQuery?: string;
  companyQuery?: string;
  recurrence?: Partial<TaskRecurrenceRule>;
  parsedTokens: { label: string; kind: 'date' | 'time' | 'recurrence' | 'priority' | 'duration' | 'label' | 'project' | 'assignee' | 'company' | 'deadline' }[];
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function formatDateLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function nextWeekdayDate(targetDay: number, from: Date, forceNextWeek = false): Date {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const current = d.getDay();
  let diff = (targetDay - current + 7) % 7;
  if (diff === 0 || forceNextWeek) {
    diff = diff === 0 ? 7 : diff + (forceNextWeek ? 7 : 0);
  }
  d.setDate(d.getDate() + diff);
  return d;
}

export function parseNaturalLanguageTask(rawInput: string, referenceDate = new Date()): ParsedNaturalTask {
  let working = rawInput.trim();
  const parsedTokens: ParsedNaturalTask['parsedTokens'] = [];
  const labelNames: string[] = [];

  let scheduledDate: string | undefined;
  let scheduledTime: string | undefined;
  let hardDeadline: string | undefined;
  let estimatedMinutes: number | undefined;
  let priority: TaskPriority | undefined;
  let projectName: string | undefined;
  let assigneeQuery: string | undefined;
  let companyQuery: string | undefined;
  let recurrence: Partial<TaskRecurrenceRule> | undefined;

  // 1. Priority: P1..P4 or !p1
  const prioMatch = working.match(/\b(p[1-4])\b/i);
  if (prioMatch) {
    priority = prioMatch[1].toLowerCase() as TaskPriority;
    parsedTokens.push({ label: priority.toUpperCase(), kind: 'priority' });
    working = working.replace(prioMatch[0], ' ');
  }

  // 2. Duration: "for 2h", "for 30m", "for 1.5h"
  const durMatch = working.match(/\bfor\s+(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minutes)\b/i);
  if (durMatch) {
    const val = parseFloat(durMatch[1]);
    const unit = durMatch[2].toLowerCase();
    estimatedMinutes = unit.startsWith('h') ? Math.round(val * 60) : Math.round(val);
    parsedTokens.push({ label: `${estimatedMinutes}m`, kind: 'duration' });
    working = working.replace(durMatch[0], ' ');
  }

  // 3. Labels: @labelName
  const labelRegex = /@([A-Za-z0-9_-]+)/g;
  let lm: RegExpExecArray | null;
  while ((lm = labelRegex.exec(working)) !== null) {
    labelNames.push(lm[1]);
    parsedTokens.push({ label: `@${lm[1]}`, kind: 'label' });
  }
  working = working.replace(labelRegex, ' ');

  // 4. Project: #projectName (or #"multi word")
  const projQuoted = working.match(/#"([^"]+)"|#([A-Za-z0-9_-]+)/);
  if (projQuoted) {
    projectName = (projQuoted[1] || projQuoted[2]).trim();
    parsedTokens.push({ label: `#${projectName}`, kind: 'project' });
    working = working.replace(projQuoted[0], ' ');
  }

  // 5. Company context: /companyName or company:name
  const compMatch = working.match(/(?:^|\s)\/([A-Za-z0-9_-]+)/);
  if (compMatch) {
    companyQuery = compMatch[1].trim();
    parsedTokens.push({ label: `Company: ${companyQuery}`, kind: 'company' });
    working = working.replace(compMatch[0], ' ');
  }

  // 6. Assignee: +name or +"Full Name"
  const assignMatch = working.match(/\+"([^"]+)"|\+([A-Za-z0-9_.-]+)/);
  if (assignMatch) {
    assigneeQuery = (assignMatch[1] || assignMatch[2]).trim();
    parsedTokens.push({ label: `Assignee: ${assigneeQuery}`, kind: 'assignee' });
    working = working.replace(assignMatch[0], ' ');
  }

  // 7. Recurrence rules (daily, working days, fixed & flexible weekly/monthly)
  const lastWorkingMatch = working.match(/\b(?:on\s+the\s+)?last\s+working\s+day\s+of\s+every\s+month\b/i);
  const firstWorkingMatch = working.match(/\b(?:on\s+the\s+)?first\s+working\s+day\s+of\s+every\s+month\b/i);
  const lastDayMonthMatch = working.match(/\b(?:on\s+the\s+)?last\s+day\s+of\s+every\s+month\b/i);
  const firstDayMonthMatch = working.match(/\b(?:on\s+the\s+)?first\s+day\s+of\s+every\s+month\b/i);
  const monthDateMatch =
    working.match(/\bevery\s+month\s+on\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\b/i) ||
    working.match(/\bon\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+of\s+every\s+month\b/i);
  const onceWeekMatch = working.match(/\b(?:once\s+(?:a|every)\s+week|flexible\s+weekly)\b/i);
  const onceMonthMatch = working.match(/\b(?:once\s+(?:a|every)\s+month|flexible\s+monthly)\b/i);

  if (lastWorkingMatch) {
    recurrence = {
      frequency: 'monthly',
      intervalValue: 1,
      monthDay: -1,
      monthlyRule: 'last_working_day',
      useWorkingDaysOnly: true,
      scheduleMode: 'fixed',
      ruleSummary: 'Repeats on the last working day of every month',
    };
    parsedTokens.push({ label: 'Last working day monthly', kind: 'recurrence' });
    working = working.replace(lastWorkingMatch[0], ' ');
  } else if (firstWorkingMatch) {
    recurrence = {
      frequency: 'monthly',
      intervalValue: 1,
      monthDay: 1,
      monthlyRule: 'first_working_day',
      useWorkingDaysOnly: true,
      scheduleMode: 'fixed',
      ruleSummary: 'Repeats on the first working day of every month',
    };
    parsedTokens.push({ label: 'First working day monthly', kind: 'recurrence' });
    working = working.replace(firstWorkingMatch[0], ' ');
  } else if (lastDayMonthMatch) {
    recurrence = {
      frequency: 'monthly',
      intervalValue: 1,
      monthDay: -1,
      monthlyRule: 'last_day',
      scheduleMode: 'fixed',
      ruleSummary: 'Repeats on the last day of every month',
    };
    parsedTokens.push({ label: 'Last day monthly', kind: 'recurrence' });
    working = working.replace(lastDayMonthMatch[0], ' ');
  } else if (firstDayMonthMatch) {
    recurrence = {
      frequency: 'monthly',
      intervalValue: 1,
      monthDay: 1,
      monthlyRule: 'first_day',
      scheduleMode: 'fixed',
      ruleSummary: 'Repeats on the 1st day of every month',
    };
    parsedTokens.push({ label: 'First day monthly', kind: 'recurrence' });
    working = working.replace(firstDayMonthMatch[0], ' ');
  } else if (monthDateMatch) {
    const dom = Math.min(31, Math.max(1, parseInt(monthDateMatch[1], 10)));
    recurrence = {
      frequency: 'monthly',
      intervalValue: 1,
      monthDay: dom,
      monthlyRule: 'specific_date',
      scheduleMode: 'fixed',
      ruleSummary: `Repeats monthly on day ${dom}`,
    };
    parsedTokens.push({ label: `Monthly day ${dom}`, kind: 'recurrence' });
    working = working.replace(monthDateMatch[0], ' ');
  } else if (onceWeekMatch) {
    recurrence = {
      frequency: 'weekly',
      intervalValue: 1,
      scheduleMode: 'flexible_period',
      ruleSummary: 'Must be completed once every week',
    };
    parsedTokens.push({ label: 'Once every week (flexible)', kind: 'recurrence' });
    working = working.replace(onceWeekMatch[0], ' ');
  } else if (onceMonthMatch) {
    recurrence = {
      frequency: 'monthly',
      intervalValue: 1,
      monthlyRule: 'flexible_month',
      scheduleMode: 'flexible_period',
      ruleSummary: 'Must be completed once every month',
    };
    parsedTokens.push({ label: 'Once every month (flexible)', kind: 'recurrence' });
    working = working.replace(onceMonthMatch[0], ' ');
  } else {
    const everyNMatch = working.match(/\bevery\s+(\d+)\s+(days?|weeks?|months?)\b/i);
    const everyDayMatch = working.match(/\bevery\s+(day|daily|weekday|weekdays|working\s+day|working\s+days)\b/i);
    const everyWeekdayMatch = working.match(/\bevery\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i);
    const everyPeriodMatch = working.match(/\b(every\s+week|weekly|every\s+month|monthly|every\s+quarter|quarterly|every\s+year|yearly)\b/i);

    if (everyNMatch) {
      const n = Math.max(1, parseInt(everyNMatch[1], 10));
      const unit = everyNMatch[2].toLowerCase();
      if (unit.startsWith('day')) {
        recurrence = { frequency: 'every_n_days', intervalValue: n, scheduleMode: 'fixed', ruleSummary: `Every ${n} days` };
      } else if (unit.startsWith('week')) {
        recurrence = { frequency: 'every_n_weeks', intervalValue: n, scheduleMode: 'fixed', ruleSummary: `Every ${n} weeks` };
      } else {
        recurrence = { frequency: 'monthly', intervalValue: n, monthlyRule: 'specific_date', scheduleMode: 'fixed', ruleSummary: `Every ${n} months` };
      }
      parsedTokens.push({ label: recurrence.ruleSummary!, kind: 'recurrence' });
      working = working.replace(everyNMatch[0], ' ');
    } else if (everyDayMatch) {
      const term = everyDayMatch[1].toLowerCase();
      const workOnly = term.includes('weekday') || term.includes('working');
      recurrence = {
        frequency: workOnly ? 'working_days' : 'daily',
        intervalValue: 1,
        useWorkingDaysOnly: workOnly,
        scheduleMode: 'fixed',
        ruleSummary: workOnly ? 'Repeats every working day' : 'Repeats every day',
      };
      parsedTokens.push({ label: recurrence.ruleSummary!, kind: 'recurrence' });
      working = working.replace(everyDayMatch[0], ' ');
    } else if (everyWeekdayMatch) {
      const dayIdx = WEEKDAYS.indexOf(everyWeekdayMatch[1].toLowerCase());
      recurrence = {
        frequency: 'weekly',
        intervalValue: 1,
        weekdays: [dayIdx],
        scheduleMode: 'fixed',
        ruleSummary: `Repeats every ${everyWeekdayMatch[1]}`,
      };
      scheduledDate = formatDateLocal(nextWeekdayDate(dayIdx, referenceDate, false));
      parsedTokens.push({ label: recurrence.ruleSummary!, kind: 'recurrence' });
      working = working.replace(everyWeekdayMatch[0], ' ');
    } else if (everyPeriodMatch) {
      const rawP = everyPeriodMatch[1].toLowerCase();
      const freq = rawP.includes('week')
        ? 'weekly'
        : rawP.includes('month')
        ? 'monthly'
        : rawP.includes('quarter')
        ? 'quarterly'
        : 'yearly';
      recurrence = { frequency: freq, intervalValue: 1, scheduleMode: 'fixed', ruleSummary: `Every ${freq}` };
      parsedTokens.push({ label: recurrence.ruleSummary!, kind: 'recurrence' });
      working = working.replace(everyPeriodMatch[0], ' ');
    }
  }

  // 8. Time: "at 4 PM", "at 16:30", "at 9:15 am"
  const timeMatch = working.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b|\bat\s+(\d{1,2}):(\d{2})\b/i);
  if (timeMatch) {
    let h = parseInt(timeMatch[1] || timeMatch[4], 10);
    const m = parseInt(timeMatch[2] || timeMatch[5] || '0', 10);
    const ampm = timeMatch[3]?.toLowerCase();
    if (ampm === 'pm' && h < 12) h += 12;
    if (ampm === 'am' && h === 12) h = 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      scheduledTime = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      parsedTokens.push({ label: scheduledTime, kind: 'time' });
      working = working.replace(timeMatch[0], ' ');
    }
  }

  // 9. Explicit deadline: "deadline 2026-12-31" or "by 2026-12-31"
  const deadlineIso = working.match(/\b(?:deadline|due\s+by)\s+(\d{4}-\d{2}-\d{2})\b/i);
  if (deadlineIso) {
    hardDeadline = `${deadlineIso[1]}T18:00:00`;
    parsedTokens.push({ label: `Deadline ${deadlineIso[1]}`, kind: 'deadline' });
    working = working.replace(deadlineIso[0], ' ');
  }

  // 10. Dates: today, tomorrow, next <weekday>, YYYY-MM-DD, DD MMM
  const isoDateMatch = working.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  const todayMatch = working.match(/\btoday\b/i);
  const tomorrowMatch = working.match(/\btomorrow\b|\btmrw\b/i);
  const nextDayMatch = working.match(/\b(next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i);
  const dayMonthMatch = working.match(/\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i);

  if (isoDateMatch) {
    scheduledDate = isoDateMatch[1];
    parsedTokens.push({ label: scheduledDate, kind: 'date' });
    working = working.replace(isoDateMatch[0], ' ');
  } else if (todayMatch) {
    scheduledDate = formatDateLocal(referenceDate);
    parsedTokens.push({ label: 'Today', kind: 'date' });
    working = working.replace(todayMatch[0], ' ');
  } else if (tomorrowMatch) {
    const tmrw = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate() + 1);
    scheduledDate = formatDateLocal(tmrw);
    parsedTokens.push({ label: 'Tomorrow', kind: 'date' });
    working = working.replace(tomorrowMatch[0], ' ');
  } else if (nextDayMatch) {
    const dayIdx = WEEKDAYS.indexOf(nextDayMatch[2].toLowerCase());
    const forceNext = Boolean(nextDayMatch[1]);
    scheduledDate = formatDateLocal(nextWeekdayDate(dayIdx, referenceDate, forceNext));
    parsedTokens.push({ label: scheduledDate, kind: 'date' });
    working = working.replace(nextDayMatch[0], ' ');
  } else if (dayMonthMatch) {
    const dayNum = parseInt(dayMonthMatch[1], 10);
    const monthIdx = MONTHS.indexOf(dayMonthMatch[2].slice(0, 3).toLowerCase());
    if (monthIdx >= 0 && dayNum >= 1 && dayNum <= 31) {
      let yr = referenceDate.getFullYear();
      const candidate = new Date(yr, monthIdx, dayNum);
      if (candidate < new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate())) {
        yr += 1;
      }
      scheduledDate = formatDateLocal(new Date(yr, monthIdx, dayNum));
      parsedTokens.push({ label: scheduledDate, kind: 'date' });
      working = working.replace(dayMonthMatch[0], ' ');
    }
  }

  // If time or recurrence was set without a scheduled date, default to today
  if (!scheduledDate && (scheduledTime || recurrence)) {
    scheduledDate = formatDateLocal(referenceDate);
  }

  const cleanTitle = working.replace(/\s{2,}/g, ' ').trim();

  return {
    cleanTitle: cleanTitle || rawInput.trim(),
    scheduledDate,
    scheduledTime,
    hardDeadline,
    estimatedMinutes,
    priority,
    labelNames,
    projectName,
    assigneeQuery,
    companyQuery,
    recurrence,
    parsedTokens,
  };
}
