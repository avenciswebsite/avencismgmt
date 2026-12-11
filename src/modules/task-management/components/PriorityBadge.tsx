import React from 'react';
import { AlertCircle, ArrowUp, Flag, Minus, Clock, CheckCircle2, PauseCircle, Ban, Eye, Inbox } from 'lucide-react';
import { TaskPriority, TaskStatusKey } from '../types';

export const PRIORITY_META: Record<
  TaskPriority,
  { label: string; short: string; classes: string; icon: React.ComponentType<{ className?: string }> }
> = {
  p1: {
    label: 'P1 — Urgent',
    short: 'P1',
    classes: 'bg-red-50 text-red-700 border-red-200',
    icon: AlertCircle,
  },
  p2: {
    label: 'P2 — High',
    short: 'P2',
    classes: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: ArrowUp,
  },
  p3: {
    label: 'P3 — Medium',
    short: 'P3',
    classes: 'bg-sky-50 text-sky-800 border-sky-200',
    icon: Flag,
  },
  p4: {
    label: 'P4 — Normal',
    short: 'P4',
    classes: 'bg-surface-container text-on-surface-variant border-surface-container-high',
    icon: Minus,
  },
};

export const STATUS_META: Record<
  TaskStatusKey,
  { label: string; classes: string; dotColor: string; icon: React.ComponentType<{ className?: string }> }
> = {
  inbox: {
    label: 'Inbox',
    classes: 'bg-surface-container text-on-surface-variant border-outline-variant/40',
    dotColor: '#757683',
    icon: Inbox,
  },
  todo: {
    label: 'To Do',
    classes: 'bg-secondary/10 text-secondary border-secondary/30',
    dotColor: '#515c88',
    icon: Clock,
  },
  in_progress: {
    label: 'In Progress',
    classes: 'bg-sky-50 text-sky-800 border-sky-200',
    dotColor: '#0284c7',
    icon: Clock,
  },
  waiting: {
    label: 'Waiting',
    classes: 'bg-amber-50 text-amber-800 border-amber-200',
    dotColor: '#d97706',
    icon: PauseCircle,
  },
  blocked: {
    label: 'Blocked',
    classes: 'bg-red-50 text-red-700 border-red-200',
    dotColor: '#ba1a1a',
    icon: Ban,
  },
  in_review: {
    label: 'In Review',
    classes: 'bg-accent/10 text-accent-hover border-accent/30',
    dotColor: '#e4692d',
    icon: Eye,
  },
  completed: {
    label: 'Completed',
    classes: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dotColor: '#1e7e34',
    icon: CheckCircle2,
  },
  cancelled: {
    label: 'Cancelled',
    classes: 'bg-surface-container-high text-on-surface-variant border-outline-variant/40',
    dotColor: '#454651',
    icon: Ban,
  },
};

export const PriorityBadge: React.FC<{ priority: TaskPriority; compact?: boolean }> = ({ priority, compact }) => {
  const meta = PRIORITY_META[priority] || PRIORITY_META.p3;
  const Icon = meta.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wide ${meta.classes}`}
      title={meta.label}
    >
      <Icon className="w-3 h-3 shrink-0" />
      <span>{compact ? meta.short : meta.label}</span>
    </span>
  );
};

export const StatusBadge: React.FC<{ statusKey: TaskStatusKey }> = ({ statusKey }) => {
  const meta = STATUS_META[statusKey] || STATUS_META.todo;
  const Icon = meta.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold ${meta.classes}`}
    >
      <Icon className="w-3 h-3 shrink-0" />
      <span>{meta.label}</span>
    </span>
  );
};
