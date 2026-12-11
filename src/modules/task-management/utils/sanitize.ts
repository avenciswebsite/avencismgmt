/**
 * Avencis Workforce Management (WFM)
 * Security Sanitization, Safe Rich Text, CSV/Excel & ICS Export Utilities
 */

/**
 * Escapes HTML special characters to prevent Stored XSS.
 */
export function escapeHtml(input: string): string {
  return (input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Renders safe minimal rich text tokens (**bold**, *italic*, `code`, @mentions)
 * from escaped text so no arbitrary HTML or javascript: URIs can ever execute.
 */
export function sanitizeAndFormatComment(raw: string): string {
  const escaped = escapeHtml(raw);
  return escaped
    .replace(/\*\*([^*]+)\*\*/g, '<strong class="font-semibold text-primary">$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code class="px-1 py-0.5 rounded bg-surface-container text-[11px] font-mono">$1</code>')
    .replace(/@([A-Za-z0-9_.-]+)/g, '<span class="px-1 py-0.5 rounded bg-accent/10 text-accent font-semibold">@$1</span>')
    .replace(/\n/g, '<br />');
}

/**
 * Neutralizes CSV/Excel formula injection (OWASP CSV Injection mitigation).
 */
export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const trimmed = str.trimStart();
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function downloadCsvFile(filename: string, headers: string[], rows: unknown[][]): void {
  const csv = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map(r => r.map(sanitizeCsvCell).join(',')),
  ].join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Generates an RFC 5545 .ics calendar feed for Google/Outlook Calendar subscription/import.
 */
export function generateIcsFromTasks(
  tasks: { id: string; taskRef: string; title: string; description?: string; scheduledDate?: string | null; scheduledTime?: string | null; hardDeadline?: string | null }[]
): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Avencis Workforce Management//Task Module//EN',
    'CALSCALE:GREGORIAN',
  ];

  for (const t of tasks) {
    const dateStr = t.scheduledDate || (t.hardDeadline ? t.hardDeadline.slice(0, 10) : null);
    if (!dateStr) continue;
    const compactDate = dateStr.replace(/-/g, '');
    const timePart = t.scheduledTime ? `T${t.scheduledTime.replace(/:/g, '').slice(0, 4)}00` : '';
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${t.id}@avencis.wfm`);
    lines.push(timePart ? `DTSTART:${compactDate}${timePart}` : `DTSTART;VALUE=DATE:${compactDate}`);
    lines.push(`SUMMARY:[${t.taskRef}] ${t.title.replace(/[\r\n]+/g, ' ')}`);
    if (t.description) {
      lines.push(`DESCRIPTION:${t.description.replace(/[\r\n]+/g, ' ').slice(0, 400)}`);
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
