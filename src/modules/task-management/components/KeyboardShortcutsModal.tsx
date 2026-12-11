import React from 'react';
import { Keyboard, X } from 'lucide-react';
import { useModule } from '../../../context/ModuleContext';

const SHORTCUTS = [
  { keys: 'Q', desc: 'Open Quick Add Task (with natural language)' },
  { keys: 'Ctrl/Cmd + K or /', desc: 'Open Global Search & Command Palette' },
  { keys: '1 / 2 / 3 / 4', desc: 'Switch layout: List, Kanban Board, Calendar, Table' },
  { keys: 'J / K', desc: 'Navigate down / up through task rows' },
  { keys: 'Enter or E', desc: 'Open Task Detail Drawer for focused task' },
  { keys: 'C', desc: 'Toggle Complete / Reopen focused task' },
  { keys: 'Shift + 1..4', desc: 'Set Priority P1..P4 on focused task' },
  { keys: '?', desc: 'Show / Hide this Keyboard Shortcuts Reference' },
];

export const KeyboardShortcutsModal: React.FC = () => {
  const { isShortcutsModalOpen, setShortcutsModalOpen } = useModule();
  if (!isShortcutsModalOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary-dark/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-md bg-surface-container-lowest rounded-2xl border border-surface-container-high shadow-elevated overflow-hidden">
        <div className="px-5 py-3.5 bg-primary text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-accent-light" />
            <h2 className="font-serif text-base font-normal text-white">Keyboard Shortcuts</h2>
          </div>
          <button
            type="button"
            onClick={() => setShortcutsModalOpen(false)}
            className="p-1 rounded hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 divide-y divide-surface-container-high">
          {SHORTCUTS.map(s => (
            <div key={s.keys} className="py-2.5 flex items-center justify-between gap-4 text-xs">
              <span className="text-on-surface">{s.desc}</span>
              <kbd className="px-2 py-0.5 rounded bg-surface-container border border-outline-variant/60 font-mono text-[11px] font-bold text-primary shrink-0">
                {s.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
