import {
  ActivityIcon,
  CreditCardIcon,
  FileImageIcon,
  FolderKanbanIcon,
  ImagesIcon,
  LayersIcon,
  PackageIcon,
  RulerIcon,
  LayoutDashboardIcon,
  PuzzleIcon,
  RibbonIcon,
  type LucideIcon,
  SettingsIcon,
  ShirtIcon,
  ShieldIcon,
} from 'lucide-react';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Iteration that fills the page (shown on placeholders). */
  arrives?: string;
  /** Only for platform administrators (ADR-133). */
  platformAdmin?: boolean;
}

export const PRIMARY_NAV: NavItem[] = [
  { href: '/', label: 'Home dashboard', icon: LayoutDashboardIcon },
  { href: '/projects', label: 'Projects', icon: FolderKanbanIcon },
  // ADR-125: every size standard, and the libraries of uploads.
  { href: '/body-measurements', label: 'Body measurements', icon: RulerIcon },
  { href: '/photos', label: 'Photo library', icon: ImagesIcon },
  { href: '/fabrics', label: 'Fabric library', icon: LayersIcon },
  { href: '/materials', label: 'Material library', icon: PackageIcon },
  // ADR-134: what the Markings tools put on a garment.
  { href: '/accessories', label: 'Accessory library', icon: RibbonIcon },
  // ADR-129: parts of a garment, and whole garments, each in their own library.
  { href: '/library', label: 'Component library', icon: PuzzleIcon },
  { href: '/saved-patterns', label: 'Saved pattern library', icon: ShirtIcon },
  // Everything uploaded or generated, in one place.
  { href: '/files', label: 'Files', icon: FileImageIcon },
];

export const SECONDARY_NAV: NavItem[] = [
  { href: '/billing', label: 'Billing', icon: CreditCardIcon, arrives: 'I30' },
  { href: '/settings', label: 'Settings', icon: SettingsIcon },
  { href: '/admin', label: 'Admin', icon: ShieldIcon, platformAdmin: true },
];

/** Not in the sidebar (ADR-129): the Home dashboard shows it, and Ctrl+K finds it. */
const SYSTEM: NavItem = { href: '/system', label: 'System status', icon: ActivityIcon };

export const ALL_NAV = [...PRIMARY_NAV, ...SECONDARY_NAV, SYSTEM];

export function isActive(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}
