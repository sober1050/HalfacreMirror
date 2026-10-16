import {
  BookOpen,
  Building2,
  Check,
  CircleCheck,
  ClipboardCheck,
  Download,
  FileText,
  Folder,
  GraduationCap,
  KeyRound,
  LayoutGrid,
  List,
  Pencil,
  Play,
  Plus,
  Power,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Shuffle,
  Trash2,
  Upload,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { IconKey, Resource } from '@halfacre/contracts';

export const resourceIcons: Record<IconKey, LucideIcon> = {
  folder: Folder,
  'layout-grid': LayoutGrid,
  'graduation-cap': GraduationCap,
  users: Users,
  'user-round': UserRound,
  'shield-check': ShieldCheck,
  'book-open': BookOpen,
  'clipboard-check': ClipboardCheck,
  shuffle: Shuffle,
  settings: Settings,
  plus: Plus,
  pencil: Pencil,
  'trash-2': Trash2,
  upload: Upload,
  download: Download,
  play: Play,
  check: Check,
  search: Search,
  list: List,
  'key-round': KeyRound,
  power: Power,
  'file-text': FileText,
  'building-2': Building2,
  'circle-check': CircleCheck,
  'rotate-ccw': RotateCcw,
};

export function ResourceIcon({
  resource,
  size = 17,
}: {
  resource: Pick<Resource, 'iconKey' | 'type'>;
  size?: number;
}) {
  if (resource.type === 'api' || !resource.iconKey) return null;
  const key = resource.iconKey;
  const Icon = resourceIcons[key];
  return <Icon size={size} aria-hidden="true" data-resource-icon={key} />;
}
