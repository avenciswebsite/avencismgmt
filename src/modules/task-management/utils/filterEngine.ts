/**
 * Avencis Workforce Management (WFM)
 * Validated Structured Filter Engine (Visual Builder + Query Expression)
 *
 * Never concatenates user expressions into SQL. Parses query expressions into a
 * validated AST (FilterGroup) and evaluates against authorized task records.
 */

import { FilterCondition, FilterGroup, TaskRecord } from '../types';
import { isTaskOverdue } from '../permissions/taskPermissions';

export function isFilterGroup(node: FilterCondition | FilterGroup): node is FilterGroup {
  return 'logic' in node && Array.isArray(node.conditions);
}

export function evaluateFilterCondition(
  task: TaskRecord,
  cond: FilterCondition,
  context: { todayIso: string; weekEndIso: string; currentUserId?: string; currentEmployeeId?: string }
): boolean {
  let result = false;

  switch (cond.field) {
    case 'clientId':
      result = compareString(task.clientId, cond.operator, cond.value);
      break;
    case 'departmentId':
      result = compareString(task.departmentId || '', cond.operator, cond.value);
      break;
    case 'primaryAssigneeId':
      if (cond.operator === 'is_empty') {
        result = !task.primaryAssigneeId;
      } else {
        const val = cond.value === 'ME' ? (context.currentEmployeeId || '') : cond.value;
        result = compareString(task.primaryAssigneeId || '', cond.operator, val);
      }
      break;
    case 'creatorUserId': {
      const val = cond.value === 'ME' ? (context.currentUserId || '') : cond.value;
      result = compareString(task.creatorUserId, cond.operator, val);
      break;
    }
    case 'projectId':
      result = compareString(task.projectId || '', cond.operator, cond.value);
      break;
    case 'sectionId':
      result = compareString(task.sectionId || '', cond.operator, cond.value);
      break;
    case 'priority':
      result = compareString(task.priority, cond.operator, cond.value);
      break;
    case 'labelId':
      if (Array.isArray(cond.value)) {
        result = cond.value.some(v => task.labelIds.includes(v));
      } else {
        result = task.labelIds.includes(String(cond.value || ''));
      }
      break;
    case 'statusKey':
      result = compareString(task.statusKey, cond.operator, cond.value);
      break;
    case 'scheduledDate':
      result = compareDate(task.scheduledDate || '', cond.operator, cond.value, context);
      break;
    case 'hardDeadline':
      result = compareDate(task.hardDeadline ? task.hardDeadline.slice(0, 10) : '', cond.operator, cond.value, context);
      break;
    case 'isOverdue':
      result = isTaskOverdue(task) === (cond.operator !== 'is_false');
      break;
    case 'isRecurring':
      result = Boolean(task.recurrenceRuleId) === (cond.operator !== 'is_false');
      break;
    case 'isCompleted':
      result = (task.statusKey === 'completed') === (cond.operator !== 'is_false');
      break;
    case 'objectiveId':
      result = compareString(task.objectiveId || '', cond.operator, cond.value);
      break;
    case 'kpiId':
      result = compareString(task.kpiId || '', cond.operator, cond.value);
      break;
    case 'requiresApproval':
      result = task.requiresApproval === (cond.operator !== 'is_false');
      break;
    case 'keyword': {
      const q = String(cond.value || '').toLowerCase();
      result =
        task.title.toLowerCase().includes(q) ||
        (task.description || '').toLowerCase().includes(q) ||
        task.taskRef.toLowerCase().includes(q);
      break;
    }
    default:
      result = true;
  }

  return cond.negate ? !result : result;
}

function compareString(actual: string, op: FilterCondition['operator'], rawVal: FilterCondition['value']): boolean {
  if (op === 'is_empty') return !actual;
  if (op === 'in' && Array.isArray(rawVal)) return rawVal.includes(actual);
  const val = String(rawVal || '');
  if (op === 'eq') return actual.toLowerCase() === val.toLowerCase();
  if (op === 'neq') return actual.toLowerCase() !== val.toLowerCase();
  if (op === 'contains') return actual.toLowerCase().includes(val.toLowerCase());
  return false;
}

function compareDate(
  actual: string,
  op: FilterCondition['operator'],
  rawVal: FilterCondition['value'],
  ctx: { todayIso: string; weekEndIso: string }
): boolean {
  if (op === 'is_empty') return !actual;
  if (!actual) return false;
  let target = String(rawVal || '');
  if (target === 'TODAY') target = ctx.todayIso;
  if (target === 'THIS_WEEK_END') target = ctx.weekEndIso;
  if (op === 'eq') return actual === target;
  if (op === 'lt') return actual < target;
  if (op === 'lte') return actual <= target;
  if (op === 'gt') return actual > target;
  if (op === 'gte') return actual >= target;
  return false;
}

export function evaluateFilterGroup(
  task: TaskRecord,
  group: FilterGroup,
  context: { todayIso: string; weekEndIso: string; currentUserId?: string; currentEmployeeId?: string }
): boolean {
  if (!group.conditions.length) return true;
  const check = (node: FilterCondition | FilterGroup) =>
    isFilterGroup(node)
      ? evaluateFilterGroup(task, node, context)
      : evaluateFilterCondition(task, node, context);

  const raw =
    group.logic === 'AND'
      ? group.conditions.every(check)
      : group.conditions.some(check);

  return group.negate ? !raw : raw;
}

/**
 * Parses a human query expression such as:
 *   "overdue & p1"
 *   "status:in_review | priority:p2"
 *   "!completed & assigned:me & due:this_week"
 * into a validated FilterGroup AST.
 */
export function parseQueryExpressionToAst(expr: string): FilterGroup {
  const trimmed = expr.trim();
  if (!trimmed) {
    return { id: 'root', logic: 'AND', conditions: [] };
  }

  // Split top-level OR (`|` or ` OR `)
  const orParts = trimmed.split(/\s*(?:\||\bOR\b)\s*/i).filter(Boolean);
  const orGroups: (FilterCondition | FilterGroup)[] = orParts.map((orChunk, idx) => {
    const andParts = orChunk.split(/\s*(?:&|\bAND\b)\s*/i).filter(Boolean);
    const andConds: FilterCondition[] = andParts.map((token, cIdx) => {
      let t = token.trim();
      let negate = false;
      if (t.startsWith('!') || /^NOT\s+/i.test(t)) {
        negate = true;
        t = t.replace(/^!|^NOT\s+/i, '').trim();
      }
      const lower = t.toLowerCase();
      const id = `c-${idx}-${cIdx}`;

      if (lower === 'overdue') return { id, field: 'isOverdue', operator: 'is_true', negate };
      if (lower === 'recurring') return { id, field: 'isRecurring', operator: 'is_true', negate };
      if (lower === 'completed') return { id, field: 'isCompleted', operator: 'is_true', negate };
      if (lower === 'unassigned') return { id, field: 'primaryAssigneeId', operator: 'is_empty', negate };
      if (lower === 'today' || lower === 'due:today') return { id, field: 'scheduledDate', operator: 'eq', value: 'TODAY', negate };
      if (lower === 'due:this_week' || lower === 'this_week') return { id, field: 'scheduledDate', operator: 'lte', value: 'THIS_WEEK_END', negate };
      if (/^p[1-4]$/.test(lower)) return { id, field: 'priority', operator: 'eq', value: lower, negate };
      if (lower === 'assigned:me') return { id, field: 'primaryAssigneeId', operator: 'eq', value: 'ME', negate };
      if (lower === 'created:me') return { id, field: 'creatorUserId', operator: 'eq', value: 'ME', negate };
      if (lower.startsWith('status:')) return { id, field: 'statusKey', operator: 'eq', value: lower.slice(7), negate };
      if (lower.startsWith('priority:')) return { id, field: 'priority', operator: 'eq', value: lower.slice(9), negate };
      if (lower.startsWith('approval:')) return { id, field: 'requiresApproval', operator: lower.slice(9) === 'false' ? 'is_false' : 'is_true', negate };
      return { id, field: 'keyword', operator: 'contains', value: t, negate };
    });

    if (andConds.length === 1) return andConds[0];
    return { id: `and-${idx}`, logic: 'AND', conditions: andConds };
  });

  if (orGroups.length === 1 && isFilterGroup(orGroups[0])) {
    return orGroups[0];
  }
  return { id: 'root', logic: orParts.length > 1 ? 'OR' : 'AND', conditions: orGroups };
}
