import {
  BrushIcon,
  EraserIcon,
  LassoIcon,
  RibbonIcon,
  RouteIcon,
  TypeIcon,
  CircleMinusIcon,
  CirclePlusIcon,
  AlignJustifyIcon,
  ChevronsLeftRightEllipsisIcon,
  CircleDotIcon,
  CombineIcon,
  CrosshairIcon,
  FlowerIcon,
  CornerDownRightIcon,
  FootprintsIcon,
  HammerIcon,
  LayersIcon,
  PanelLeftOpenIcon,
  TriangleRightIcon,
  WavesIcon,
  HandIcon,
  LayoutGridIcon,
  type LucideIcon,
  MousePointer2Icon,
  MoveHorizontalIcon,
  MoveVerticalIcon,
  NavigationIcon,
  PencilIcon,
  PencilLineIcon,
  PenIcon,
  PenToolIcon,
  RotateCwIcon,
  RulerDimensionLineIcon,
  RulerIcon,
  ScalingIcon,
  ScissorsIcon,
  SlidersHorizontalIcon,
  SplineIcon,
  SplinePointerIcon,
  SquareDashedBottomIcon,
  StampIcon,
  StickyNoteIcon,
  SquareMousePointerIcon,
  TriangleIcon,
  VectorSquareIcon,
  WaypointsIcon,
} from 'lucide-react';

/**
 * The pattern editor's tools (ADR-062), grouped in categories. A category is chosen in the bar
 * above the canvas; its tools appear in the rail on the left of the canvas. Exactly one tool is
 * active; switching tools cancels whatever the previous tool had started (a measurement, a spread,
 * a scale or rotation preview, a point selection).
 */

export type CadTool =
  | 'select'
  | 'pan'
  | 'point'
  | 'add-point'
  | 'delete-point'
  | 'convert'
  | 'scale'
  | 'lengthen'
  | 'widen'
  | 'fit'
  | 'rotate'
  | 'measure'
  | 'seam'
  | 'notch'
  | 'grain'
  | 'pencil'
  | 'pen'
  | 'cut'
  | 'join'
  | 'walk'
  | 'square'
  | 'blend'
  | 'dart'
  | 'pleat'
  | 'fullness'
  | 'facing'
  | 'extension'
  | 'ease'
  | 'mask'
  | 'mask-erase'
  | 'buttons'
  | 'drill'
  | 'placement'
  | 'motif'
  | 'note'
  | 'stitch'
  | 'sketch'
  | 'sketch-lines'
  | 'sketch-curve'
  | 'sketch-points'
  | 'sketch-area'
  | 'sketch-text'
  | 'sketch-trim'
  | 'sketch-erase';

export type ToolCategory =
  | 'select'
  | 'sketch'
  | 'draw'
  | 'match'
  | 'details'
  | 'build'
  | 'points'
  | 'size'
  | 'transform'
  | 'mark'
  | 'arrange';

export interface ToolDef {
  id: CadTool;
  label: string;
  /** Keyboard shortcut (single key, case-insensitive). */
  key: string;
  icon: LucideIcon;
  category: ToolCategory;
  /** Changes the pattern (disabled when the design is read-only). */
  edits: boolean;
  /** One line on how to use it (shown in the options strip). */
  hint: string;
}

export const TOOLS: Record<CadTool, ToolDef> = {
  // ── Sketch & AI (ADR-082): marks on the pattern that ask for a change ──
  sketch: {
    id: 'sketch',
    label: 'Sketch pencil',
    key: '',
    icon: BrushIcon,
    category: 'sketch',
    edits: true,
    hint: 'Draw freely on the pattern — the new collar, a deeper neckline. Marks change nothing until you apply them (Sketch tab: with AI, or as drawn).',
  },
  'sketch-lines': {
    id: 'sketch-lines',
    label: 'Point to point',
    key: '',
    icon: RouteIcon,
    category: 'sketch',
    edits: true,
    hint: 'Click points joined by straight lines (Shift: 45° steps; snaps to corners). Enter or double-click finishes; click the first point to close; Backspace removes the last. Drag a point later to move it.',
  },
  'sketch-points': {
    id: 'sketch-points',
    label: 'Point pencil',
    key: '',
    icon: WaypointsIcon,
    category: 'sketch',
    edits: true,
    hint: 'Click the points the line must pass through (numbered, no lines yet); double-click finishes and the curve is drawn through them. Right-click removes the last point; double right-click deletes the shape. Afterwards: drag points to move them, click the line to add one, change their order in the card — suggestions to improve the shape appear in Messages.',
  },
  'sketch-curve': {
    id: 'sketch-curve',
    label: 'Curve through points',
    key: '',
    icon: SplineIcon,
    category: 'sketch',
    edits: true,
    hint: 'Click points; a smooth curve runs through them. Enter or double-click finishes; click the first point to close.',
  },
  'sketch-area': {
    id: 'sketch-area',
    label: 'Select an area',
    key: '',
    icon: LassoIcon,
    category: 'sketch',
    edits: true,
    hint: 'Draw round an area. Then remove it, add it, fill it with a colour, or describe the change for the AI.',
  },
  'sketch-text': {
    id: 'sketch-text',
    label: 'Note',
    key: '',
    icon: TypeIcon,
    category: 'sketch',
    edits: true,
    hint: 'Click where it applies and write what you want in your own words ("rounder collar points, 1 cm shorter").',
  },
  'sketch-trim': {
    id: 'sketch-trim',
    label: 'Lace and trims',
    key: '',
    icon: RibbonIcon,
    category: 'sketch',
    edits: true,
    hint: 'Click a seam to run the lace, piping or ribbon along it, or click a mark to turn it into the trim. Choose the kind and its material here; its length is worked out from the pattern.',
  },
  'sketch-erase': {
    id: 'sketch-erase',
    label: 'Erase marks',
    key: '',
    icon: EraserIcon,
    category: 'sketch',
    edits: true,
    hint: 'Click a mark to remove it.',
  },
  select: {
    id: 'select',
    label: 'Select and move pieces',
    key: 'V',
    icon: MousePointer2Icon,
    category: 'select',
    edits: false,
    hint: 'Click a piece to select it, drag to move it (Shift: straight), arrows nudge 1 mm (Shift 10, Alt 0.1). Zoom with + and −; 0 shows everything.',
  },
  pan: {
    id: 'pan',
    label: 'Pan',
    key: 'H',
    icon: HandIcon,
    category: 'select',
    edits: false,
    hint: 'Drag to move the view. Hold Space with any tool to pan; scroll to zoom.',
  },
  pencil: {
    id: 'pencil',
    label: 'Pencil',
    key: 'B',
    icon: PencilLineIcon,
    category: 'draw',
    edits: true,
    hint: 'Draw by hand. Shaky lines come out straight, circles round; ends snap onto seams. Then pick what the line is for — the editor suggests the most likely first.',
  },
  pen: {
    id: 'pen',
    label: 'Line and curve pen',
    key: 'Y',
    icon: PenIcon,
    category: 'draw',
    edits: true,
    hint: 'Click to place points (drag for a curve). Snaps to corners, seams, seam middles, level and square lines. Enter or double-click finishes; click the first point to close a shape.',
  },
  cut: {
    id: 'cut',
    label: 'Cut along a line',
    key: 'K',
    icon: ScissorsIcon,
    category: 'draw',
    edits: true,
    hint: 'Drag a line across a piece to cut it in two (a yoke, a panel). It snaps level, upright, 45° and square to the seam you start on; both parts get the new seam and matching notches.',
  },
  join: {
    id: 'join',
    label: 'Join pieces',
    key: 'J',
    icon: CombineIcon,
    category: 'draw',
    edits: true,
    hint: 'Click a piece, then the piece to join to it. Pieces that fit are outlined in green; the editor finds the matching seam and lines them up.',
  },
  walk: {
    id: 'walk',
    label: 'Walk seams',
    key: 'Q',
    icon: FootprintsIcon,
    category: 'match',
    edits: false,
    hint: 'Click a seam: the seam it is sewn to lights up. Walk one along the other to compare lengths and notches; make them match or copy notches across.',
  },
  square: {
    id: 'square',
    label: 'Square corners',
    key: 'T',
    icon: CornerDownRightIcon,
    category: 'match',
    edits: true,
    hint: 'Corners where a curve should meet a seam at 90° (neckline at centre front, armhole at the side seam, hems) are marked with their angle. Click one, or square them all.',
  },
  blend: {
    id: 'blend',
    label: 'Blend curves across seams',
    key: 'I',
    icon: SplinePointerIcon,
    category: 'match',
    edits: true,
    hint: 'Where front and back curves meet at a seam (armhole, neckline, hem), the kink is marked. Click to make the curve run on smoothly across both pieces.',
  },
  dart: {
    id: 'dart',
    label: 'Darts',
    key: 'D',
    icon: TriangleRightIcon,
    category: 'build',
    edits: true,
    hint: 'Click a dart to move, split, resize, gather or remove it; click a seam to move a dart there (the fit stays) or add a new one.',
  },
  pleat: {
    id: 'pleat',
    label: 'Pleats and tucks',
    key: 'O',
    icon: AlignJustifyIcon,
    category: 'build',
    edits: true,
    hint: 'Click on a piece: choose knife, box or inverted pleat or a tuck and its depth. The piece is spread and the folds are marked.',
  },
  fullness: {
    id: 'fullness',
    label: 'Add fullness (flare or gathers)',
    key: 'U',
    icon: WavesIcon,
    category: 'build',
    edits: true,
    hint: 'Click the seam that should get fuller — a hem for flare, a waist for gathers. The opposite seam keeps its length.',
  },
  facing: {
    id: 'facing',
    label: 'Facing',
    key: 'Z',
    icon: LayersIcon,
    category: 'build',
    edits: true,
    hint: 'Click a neckline, armhole, hem or front edge: a facing piece is made from it.',
  },
  extension: {
    id: 'extension',
    label: 'Extension (button stand, placket, wrap)',
    key: '',
    icon: PanelLeftOpenIcon,
    category: 'build',
    edits: true,
    hint: 'Click a straight edge (centre front): add a button stand, a grown-on placket or a wrap overlap.',
  },
  ease: {
    id: 'ease',
    label: 'Ease a seam',
    key: '',
    icon: ChevronsLeftRightEllipsisIcon,
    category: 'build',
    edits: true,
    hint: 'Click a seam to let it out or in without moving its ends — e.g. a sleeve cap to ease into the armhole.',
  },
  mask: {
    id: 'mask',
    label: 'Masking pencil',
    key: '',
    icon: PencilLineIcon,
    category: 'details',
    edits: true,
    hint: 'Put what you chose anywhere on a piece: click for a button, an eyelet or a patch, draw for lace. Drag one to move it.',
  },
  'mask-erase': {
    id: 'mask-erase',
    label: 'Masking eraser',
    key: '',
    icon: EraserIcon,
    category: 'details',
    edits: true,
    hint: 'Click a button, a patch or a lace to take it off.',
  },
  buttons: {
    id: 'buttons',
    label: 'Buttons and buttonholes',
    key: '',
    icon: CircleDotIcon,
    category: 'details',
    edits: true,
    hint: 'Click a front piece: buttons are spaced evenly on the centre front with buttonholes; change the number or size.',
  },
  drill: {
    id: 'drill',
    label: 'Holes and eyelets',
    key: '',
    icon: CrosshairIcon,
    category: 'details',
    edits: true,
    hint: 'Click where a hole or an eyelet goes. Dart points without a drill hole are shown in orange.',
  },
  placement: {
    id: 'placement',
    label: 'Pocket and label placement',
    key: '',
    icon: SquareDashedBottomIcon,
    category: 'details',
    edits: true,
    hint: 'Click where a pocket, welt opening or label goes.',
  },
  motif: {
    id: 'motif',
    label: 'Design: embroidery, print or patch',
    key: '',
    icon: FlowerIcon,
    category: 'details',
    edits: true,
    hint: 'Click where the design goes, then set its size. Centre it on the piece, or type its distance from the edges in Masking.',
  },
  note: {
    id: 'note',
    label: 'Text note',
    key: '',
    icon: StickyNoteIcon,
    category: 'details',
    edits: true,
    hint: 'Click on a piece and write a note (or pick a common one).',
  },
  stitch: {
    id: 'stitch',
    label: 'Topstitch and gather',
    key: '',
    icon: RulerDimensionLineIcon,
    category: 'details',
    edits: true,
    hint: 'Click a seam: topstitch, edge stitch or gather it.',
  },
  point: {
    id: 'point',
    label: 'Edit points and curves',
    key: 'A',
    icon: PenToolIcon,
    category: 'points',
    edits: true,
    hint: 'Click a point (Shift adds), drag a box to select several; drag points or the round handles. Delete removes, arrows nudge.',
  },
  'add-point': {
    id: 'add-point',
    label: 'Add point',
    key: 'P',
    icon: CirclePlusIcon,
    category: 'points',
    edits: true,
    hint: 'Click on a seam line to add a point there.',
  },
  'delete-point': {
    id: 'delete-point',
    label: 'Delete point',
    key: 'X',
    icon: CircleMinusIcon,
    category: 'points',
    edits: true,
    hint: 'Click a point to remove it (a piece keeps at least 3 points).',
  },
  convert: {
    id: 'convert',
    label: 'Corner / smooth, curve / straight',
    key: 'C',
    icon: SplineIcon,
    category: 'points',
    edits: true,
    hint: 'Click a point to switch corner ↔ smooth; click a seam between points to switch curve ↔ straight.',
  },
  scale: {
    id: 'scale',
    label: 'Scale the whole piece',
    key: 'S',
    icon: ScalingIcon,
    category: 'size',
    edits: true,
    hint: 'Drag a corner handle to scale proportionally (Shift: free), a side handle for one direction, Alt: from the centre. Or type the new size.',
  },
  lengthen: {
    id: 'lengthen',
    label: 'Lengthen / shorten at lines',
    key: 'L',
    icon: MoveVerticalIcon,
    category: 'size',
    edits: true,
    hint: 'Click on the piece to place one or more lines, drag to set the amount or type it; it is shared between the lines.',
  },
  widen: {
    id: 'widen',
    label: 'Widen / narrow at lines',
    key: 'W',
    icon: MoveHorizontalIcon,
    category: 'size',
    edits: true,
    hint: 'Click on the piece to place one or more lines, drag to set the amount or type it; it is shared between the lines.',
  },
  fit: {
    id: 'fit',
    label: 'Size by measurement (redraft)',
    key: 'F',
    icon: SlidersHorizontalIcon,
    category: 'size',
    edits: true,
    hint: 'Select a piece, type the width or length you want: the measurement that drives it changes and every piece is redrafted.',
  },
  rotate: {
    id: 'rotate',
    label: 'Rotate',
    key: 'R',
    icon: RotateCwIcon,
    category: 'transform',
    edits: true,
    hint: 'Drag around the selected piece to rotate it (Shift: 15° steps), or type an angle. Flip and 90° turns are in the options.',
  },
  measure: {
    id: 'measure',
    label: 'Measure distance',
    key: 'M',
    icon: RulerIcon,
    category: 'mark',
    edits: false,
    hint: 'Click two points (snaps to pattern points). A third click starts a new measurement.',
  },
  seam: {
    id: 'seam',
    label: 'Seam: length and allowance',
    key: 'E',
    icon: WaypointsIcon,
    category: 'mark',
    edits: true,
    hint: 'Click a seam to select it, then type its exact length or its seam allowance.',
  },
  notch: {
    id: 'notch',
    label: 'Notches',
    key: 'N',
    icon: TriangleIcon,
    category: 'mark',
    edits: true,
    hint: 'Click on a seam line to add a notch; click a notch to remove it.',
  },
  grain: {
    id: 'grain',
    label: 'Grainline',
    key: 'G',
    icon: NavigationIcon,
    category: 'mark',
    edits: true,
    hint: 'Drag across the selected piece to draw its grainline (Shift: 45° steps).',
  },
};

export interface CategoryDef {
  id: ToolCategory;
  label: string;
  icon: LucideIcon;
  tools: CadTool[];
}

/**
 * Groups shown in the bar (ADR-129; Markings is back since ADR-133). The others are switched off there: their tools keep their keys,
 * and the `moreTools` flag brings the “More tools” menu back.
 */
export const MAIN_CATEGORIES: readonly ToolCategory[] = ['select', 'sketch', 'points', 'details'];

export const CATEGORIES: CategoryDef[] = [
  {
    id: 'select',
    label: 'Arrow for piece selection',
    icon: SquareMousePointerIcon,
    tools: ['select', 'pan'],
  },
  {
    id: 'sketch',
    label: 'Edit tool',
    icon: BrushIcon,
    tools: [
      'sketch',
      'sketch-points',
      'sketch-lines',
      'sketch-curve',
      'sketch-area',
      'sketch-text',
      'sketch-trim',
      'sketch-erase',
    ],
  },
  {
    id: 'draw',
    label: 'Draw & cut',
    icon: PencilIcon,
    tools: ['pencil', 'pen', 'cut', 'join'],
  },
  {
    id: 'match',
    label: 'Match seams',
    icon: FootprintsIcon,
    tools: ['walk', 'square', 'blend'],
  },
  {
    id: 'build',
    label: 'Construction',
    icon: HammerIcon,
    tools: ['dart', 'pleat', 'fullness', 'facing', 'extension', 'ease'],
  },
  {
    id: 'details',
    label: 'Masking',
    icon: StampIcon,
    // ADR-133: lace is one of the markings; it stays in the Edit tool as well.
    tools: [
      'mask',
      'mask-erase',
      'sketch-trim',
      'buttons',
      'drill',
      'placement',
      'motif',
      'stitch',
      'note',
    ],
  },
  {
    id: 'points',
    label: 'Points & curves',
    icon: VectorSquareIcon,
    tools: ['point', 'add-point', 'delete-point', 'convert'],
  },
  {
    id: 'size',
    label: 'Shape & Size',
    icon: ScalingIcon,
    tools: ['scale', 'lengthen', 'widen', 'fit'],
  },
  { id: 'transform', label: 'Transform', icon: RotateCwIcon, tools: ['rotate'] },
  {
    id: 'mark',
    label: 'Measure & mark',
    icon: RulerIcon,
    tools: ['measure', 'seam', 'notch', 'grain'],
  },
  { id: 'arrange', label: 'Arrange', icon: LayoutGridIcon, tools: ['select'] },
];

/** Tools that show the points of the selected piece. */
export const POINT_TOOLS: ReadonlySet<CadTool> = new Set(['point', 'delete-point', 'convert']);

export const TOOL_BY_KEY: Record<string, CadTool> = Object.fromEntries(
  Object.values(TOOLS)
    .filter((t) => t.key)
    .map((t) => [t.key.toLowerCase(), t.id]),
);
