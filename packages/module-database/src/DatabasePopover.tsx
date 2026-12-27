import React from 'react';
import {
  Calendar,
  CheckSquare,
  CircleChevronDown,
  CircleDot,
  Clock,
  Coins,
  Gauge,
  Globe,
  Hash,
  Link2,
  ListChecks,
  ListOrdered,
  Mail,
  MapPin,
  Paperclip,
  Phone,
  QrCode,
  Sigma,
  Star,
} from 'lucide-react';
import {
  AnchoredPopover,
  Select,
  type AnchorRectLike,
  type AnchoredPopoverProps,
  type SelectOption,
  type SelectProps,
} from '@sedge/ui';
import type { DatabaseColumnType } from './types';

export { AnchoredPopover, type AnchorRectLike, type AnchoredPopoverProps };

export type DatabaseSelectOption<T extends string = string> = SelectOption<T>;
export type DatabaseSelectProps<T extends string = string> = SelectProps<T>;

/**
 * 复用 @sedge/ui 统一 Portal 版 Select（保留 DatabaseSelect 别名兼容模块内部调用）
 */
export function DatabaseSelect<T extends string = string>(props: DatabaseSelectProps<T>) {
  return <Select<T> {...props} />;
}

const TextTypeIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M3.5 18 7.5 6l4 12" />
    <path d="M4.9 14h5.2" />
    <path d="M14.5 7.5h6" />
    <path d="M15.5 12h5" />
    <path d="M17 16.5h3.5" />
  </svg>
);

export const ColumnTypeIcon: React.FC<{
  type: DatabaseColumnType;
  className?: string;
}> = ({ type, className = 'h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]' }) => {
  switch (type) {
    case 'title':
    case 'text':
      return <TextTypeIcon className={className} />;
    case 'number':
      return <Hash className={className} />;
    case 'select':
      return <CircleChevronDown className={className} />;
    case 'multi_select':
      return <ListChecks className={className} />;
    case 'status':
      return <CircleDot className={className} />;
    case 'date':
      return <Calendar className={className} />;
    case 'checkbox':
      return <CheckSquare className={className} />;
    case 'url':
      return <Globe className={className} />;
    case 'email':
      return <Mail className={className} />;
    case 'phone':
      return <Phone className={className} />;
    case 'rating':
      return <Star className={className} />;
    case 'created_time':
    case 'updated_time':
      return <Clock className={className} />;
    case 'attachment':
      return <Paperclip className={className} />;
    case 'relation':
      return <Link2 className={className} />;
    case 'formula':
      return <Sigma className={className} />;
    case 'auto_number':
      return <ListOrdered className={className} />;
    case 'location':
      return <MapPin className={className} />;
    case 'barcode':
      return <QrCode className={className} />;
    case 'progress':
      return <Gauge className={className} />;
    case 'currency':
      return <Coins className={className} />;
  }
};
