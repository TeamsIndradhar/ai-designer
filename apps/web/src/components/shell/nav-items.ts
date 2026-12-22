import {
  ActivityIcon,
  CreditCardIcon,
  FileImageIcon,
  FolderKanbanIcon,
  ImagesIcon,
  LayersIcon,
  PackageIcon,
  RulerIcon,
  HomeIcon,
  LibraryIcon,
  type LucideIcon,
  SettingsIcon,
  ShieldIcon,
} from 'lucide-react';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Iteration that fills the page (shown on placeholders). */
  arrives?: string;
}

export const PRIMARY_NAV: NavItem[] = [
  { href: '/', label: 'Home', icon: HomeIcon },
  { href: '/projects', label: 'Projects', icon: FolderKanbanIcon },
  { href: '/library', label: 'Library', icon: LibraryIcon },
  // ADR-125: every size standard, and the libraries of uploads.
  { href: '/body-measurements', label: 'Body measurements', icon: RulerIcon },
  { href: '/photos', label: 'Photo library', icon: ImagesIcon },
  { href: '/fabrics', label: 'Fabric library', icon: LayersIcon },
  { href: '/materials', label: 'Material library', icon: PackageIcon },
  // I09 dev page; merged into project sources in I10.
  { href: '/files', label: 'Files', icon: FileImageIcon },
];

export const SECONDARY_NAV: NavItem[] = [
  { href: '/billing', label: 'Billing', icon: CreditCardIcon, arrives: 'I30' },
  { href: '/settings', label: 'Settings', icon: SettingsIcon },
  { href: '/admin', label: 'Admin', icon: ShieldIcon, arrives: 'I45' },
  { href: '/system', label: 'System status', icon: ActivityIcon },
];

export const ALL_NAV = [...PRIMARY_NAV, ...SECONDARY_NAV];

export function isActive(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}
