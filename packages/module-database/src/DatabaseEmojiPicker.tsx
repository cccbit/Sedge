import React from 'react';
import { EmojiPicker } from '@sedge/ui';

export const DatabaseEmojiPicker: React.FC<{
  selectedEmoji: string;
  styleMode?: 'fluent' | 'system';
  onSelect: (emoji: string) => void;
  onRemove?: () => void;
}> = ({ selectedEmoji, styleMode, onSelect, onRemove }) => (
  <EmojiPicker
    selectedEmoji={selectedEmoji}
    styleMode={styleMode}
    onSelect={onSelect}
    onRemove={onRemove}
  />
);
