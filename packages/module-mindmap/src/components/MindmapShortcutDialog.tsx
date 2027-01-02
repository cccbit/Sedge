import React from 'react';
import { useTranslation } from '@sedge/i18n';
import { Dialog, DialogContent, Kbd } from '@sedge/ui';

export interface MindmapShortcutDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

const SHORTCUT_GROUPS: readonly {
  titleKey: 'common' | 'nodeStyle' | 'nodeActions';
  items: readonly { keys: readonly string[]; descKey: string }[];
}[] = [
  {
    titleKey: 'common',
    items: [
      { keys: ['Tab'], descKey: 'tab' },
      { keys: ['Shift', 'Tab'], descKey: 'shiftTab' },
      { keys: ['Enter'], descKey: 'enter' },
      { keys: ['Ctrl', 'Z'], descKey: 'undo' },
      { keys: ['Ctrl', 'Y'], descKey: 'redo' },
    ],
  },
  {
    titleKey: 'nodeStyle',
    items: [
      { keys: ['Alt', 'R/Y/P/B/C/O/G'], descKey: 'highlight' },
      { keys: ['Ctrl', 'B'], descKey: 'bold' },
      { keys: ['Ctrl', 'I'], descKey: 'italic' },
      { keys: ['Ctrl', 'U'], descKey: 'underline' },
      { keys: ['Ctrl', 'Alt', '1 / 2 / 3'], descKey: 'heading' },
      { keys: ['Ctrl', 'Alt', '4'], descKey: 'bodyText' },
    ],
  },
  {
    titleKey: 'nodeActions',
    items: [
      { keys: ['Ctrl', 'Enter'], descKey: 'toggleTask' },
      { keys: ['Shift', 'Enter'], descKey: 'toggleNote' },
      { keys: ['Ctrl', 'Shift', 'Backspace'], descKey: 'deleteNode' },
      { keys: ['Ctrl', 'D'], descKey: 'duplicate' },
      { keys: ['Ctrl', 'Shift', '↑ / ↓'], descKey: 'reorder' },
      { keys: ['Alt', '.'], descKey: 'toggleCollapse' },
      { keys: ['Alt', 'Shift', '.'], descKey: 'toggleAllCollapse' },
      { keys: ['Ctrl', ']'], descKey: 'focusBranch' },
      { keys: ['Ctrl', 'A'], descKey: 'selectAll' },
      { keys: ['Shift', '↑ / ↓'], descKey: 'multiSelectArrow' },
      { keys: ['Shift', '__CLICK__'], descKey: 'multiSelectClick' },
      { keys: ['Ctrl', 'F'], descKey: 'search' },
    ],
  },
];

export const MindmapShortcutDialog: React.FC<MindmapShortcutDialogProps> = ({
  open,
  onOpenChange,
}) => {
  const { t } = useTranslation('mindmap');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t('shortcuts.title')} className="max-w-lg">
        <div className="sedge-scroll -mr-5 max-h-[70vh] space-y-4 overflow-y-auto pr-5 text-xs">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.titleKey}>
              <div className="mb-1.5 font-semibold text-[var(--fg-muted)]">
                {t(`shortcuts.groups.${group.titleKey}`)}
              </div>
              <div className="divide-y divide-[var(--border-subtle)]/60 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)]/50">
                {group.items.map((item) => (
                  <div
                    key={item.descKey}
                    className="flex items-center justify-between gap-4 px-3 py-2"
                  >
                    <span className="min-w-0 break-words text-[var(--fg-primary)]">
                      {t(`shortcuts.items.${item.descKey}`)}
                    </span>
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                      {item.keys.map((k) => (
                        <Kbd key={k}>{k === '__CLICK__' ? t('shortcuts.clickKey') : k}</Kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
};
