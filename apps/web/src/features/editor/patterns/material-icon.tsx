import type { Material } from '@ai-designer/garment-model';
import {
  CircleDotIcon,
  LayersIcon,
  type LucideIcon,
  PackageIcon,
  RibbonIcon,
  ScissorsLineDashedIcon,
  SpoolIcon,
  TagIcon,
  UnfoldVerticalIcon,
} from 'lucide-react';

/** One icon per kind of material, the same on the canvas and in the sidebar. */
export const MATERIAL_ICONS: Record<Material['type'], LucideIcon> = {
  fabric: LayersIcon,
  button: CircleDotIcon,
  zip: UnfoldVerticalIcon,
  label: TagIcon,
  thread: SpoolIcon,
  interfacing: ScissorsLineDashedIcon,
  trim: RibbonIcon,
  other: PackageIcon,
};
