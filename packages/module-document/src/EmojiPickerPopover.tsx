import React from 'react';
import { DocEmojiView, EmojiPicker } from '@sedge/ui';

export { DocEmojiView };

export function EmojiPickerPopover({
  selectedEmoji,
  styleMode,
  onSelect,
  onRemove,
}: {
  selectedEmoji: string;
  styleMode?: 'fluent' | 'system';
  onSelect: (emoji: string) => void;
  onRemove?: () => void;
}) {
  return (
    <EmojiPicker
      floating
      selectedEmoji={selectedEmoji}
      styleMode={styleMode}
      onSelect={onSelect}
      onRemove={onRemove}
    />
  );
}
