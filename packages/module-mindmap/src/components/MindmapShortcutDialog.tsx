import React from 'react';
import { Dialog, DialogContent, Kbd } from '@sedge/ui';

export interface MindmapShortcutDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

const SHORTCUT_GROUPS: readonly {
  title: string;
  items: readonly { keys: readonly string[]; desc: string }[];
}[] = [
  {
    title: '常用',
    items: [
      { keys: ['Tab'], desc: '插入子节点 / 大纲向右缩进一级' },
      { keys: ['Shift', 'Tab'], desc: '插入父节点 / 大纲向左提升一级' },
      { keys: ['Enter'], desc: '插入同级节点' },
      { keys: ['Ctrl', 'Z'], desc: '撤销' },
      { keys: ['Ctrl', 'Y'], desc: '重做' },
    ],
  },
  {
    title: '节点样式',
    items: [
      { keys: ['Alt', 'R/Y/P/B/C/O/G'], desc: '文字高亮色（G 清除高亮）' },
      { keys: ['Ctrl', 'B'], desc: '加粗' },
      { keys: ['Ctrl', 'I'], desc: '斜体' },
      { keys: ['Ctrl', 'U'], desc: '下划线' },
      { keys: ['Ctrl', 'Alt', '1 / 2 / 3'], desc: '设为一 / 二 / 三级标题' },
      { keys: ['Ctrl', 'Alt', '4'], desc: '设为正文' },
    ],
  },
  {
    title: '节点操作',
    items: [
      { keys: ['Ctrl', 'Enter'], desc: '切换完成状态（待办）' },
      { keys: ['Shift', 'Enter'], desc: '切换节点文本与描述' },
      { keys: ['Ctrl', 'Shift', 'Backspace'], desc: '删除节点（或 Delete）' },
      { keys: ['Ctrl', 'D'], desc: '创建节点副本' },
      { keys: ['Ctrl', 'Shift', '↑ / ↓'], desc: '向上 / 向下移动节点' },
      { keys: ['Alt', '.'], desc: '展开 / 折叠当前节点（或 Ctrl+/）' },
      { keys: ['Alt', 'Shift', '.'], desc: '全部展开 / 折叠' },
      { keys: ['Ctrl', ']'], desc: '进入 / 聚焦当前节点' },
      { keys: ['Ctrl', 'A'], desc: '全选节点' },
      { keys: ['Shift', '↑ / ↓'], desc: '向上 / 向下多选' },
      { keys: ['Shift', '点击'], desc: '多选节点' },
      { keys: ['Ctrl', 'F'], desc: '搜索与替换' },
    ],
  },
];

export const MindmapShortcutDialog: React.FC<MindmapShortcutDialogProps> = ({
  open,
  onOpenChange,
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent title="思维导图快捷键" className="max-w-lg">
      <div className="sedge-scroll -mr-5 max-h-[70vh] space-y-4 overflow-y-auto pr-5 text-xs">
        {SHORTCUT_GROUPS.map((group) => (
          <div key={group.title}>
            <div className="mb-1.5 font-semibold text-[var(--fg-muted)]">{group.title}</div>
            <div className="divide-y divide-[var(--border-subtle)]/60 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)]/50">
              {group.items.map((item) => (
                <div
                  key={item.desc}
                  className="flex items-center justify-between gap-4 px-3 py-2"
                >
                  <span className="text-[var(--fg-primary)]">{item.desc}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    {item.keys.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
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
