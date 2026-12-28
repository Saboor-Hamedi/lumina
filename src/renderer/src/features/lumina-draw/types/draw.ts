export interface Point {
  x: number;
  y: number;
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ShapeVariant = 'paper' | 'document' | 'parchment' | 'notebook' | 'paperStack' | 'speech' | 'cloud' | 'parallelogram' | 'trapezoid' | 'triangle' | 'hexagon' | 'cylinder' | 'rounded' | 'sketchBox' | 'sketchOval';
export type SketchConnectorTool = 'sketchLine' | 'sketchArrow';
export type ShapeDropType = 'rectangle' | 'diamond' | 'ellipse' | 'arrow' | 'line' | 'sticky' | 'card' | ShapeVariant | SketchConnectorTool;

export type ToolId =
  | ShapeVariant
  | SketchConnectorTool
  | 'hand'
  | 'select'
  | 'rectangle'
  | 'diamond'
  | 'ellipse'
  | 'frame'
  | 'sticky'
  | 'card'
  | 'table'
  | 'arrow'
  | 'line'
  | 'freedraw'
  | 'fill'
  | 'text'
  | 'eraser'
  | 'laser';

export type ElementType =
  | 'rectangle'
  | 'diamond'
  | 'ellipse'
  | 'frame'
  | 'sticky'
  | 'card'
  | 'table'
  | 'arrow'
  | 'line'
  | 'freedraw'
  | 'text'
  | 'image';

export type StrokeStyle = 'solid' | 'dashed' | 'dotted';
export type FillStyle = 'hachure' | 'cross-hatch' | 'solid' | 'tint';
export type RoughnessLevel = 0 | 1 | 2;
export type RoundnessType = 'sharp' | 'round';
export type ArrowheadType = 'none' | 'arrow' | 'triangle' | 'dot';
export type FontFamilyType = 'hand' | 'sans' | 'mono';
export type TextAlignType = 'left' | 'center' | 'right';
export type GridStyleMode = 'dots' | 'lines' | 'ruled';
export type DrawGridSettingMode = 'dots' | 'lines' | 'ruled' | 'clean';
export type BrushType = 'pen' | 'highlighter' | 'crayon' | 'rainbow';
export type SymmetryMode = 'none' | 'horizontal' | 'quad';
export type ResearchCardKind = 'paper' | 'claim' | 'query' | 'metric' | 'code';

export type AlignMode =
  | 'left'
  | 'centerX'
  | 'right'
  | 'top'
  | 'centerY'
  | 'bottom'
  | 'distH'
  | 'distV'
  | 'packH'
  | 'packV'
  | 'matchWidth'
  | 'matchHeight';

export interface BindingRef {
  elementId: string;
  focus: number;
  gap: number;
}

export interface DrawTableSource {
  noteId: string;
  index: number;
}

export interface StyleConfig {
  strokeColor: string;
  backgroundColor: string;
  textColor?: string;
  fillStyle: FillStyle;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  roughness: RoughnessLevel;
  roundness: RoundnessType;
  opacity: number;
  fontFamily: FontFamilyType;
  fontSize: number;
  textAlign: TextAlignType;
  startArrowhead: ArrowheadType;
  endArrowhead: ArrowheadType;
  elbowed: boolean;
  cardKind: ResearchCardKind;
  brushType: BrushType;
  symmetryMode: SymmetryMode;
}

export interface DrawElement {
  id: string;
  type: ElementType;
  /** Optional custom human-readable layer name (editable via F2, Layers panel, or Inspector). */
  name?: string;
  /** Optional independent text color override (frames, stickies, shapes, connectors, text). */
  textColor?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  seed: number;
  strokeColor: string;
  backgroundColor: string;
  fillStyle: FillStyle;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  roughness: RoughnessLevel;
  roundness: RoundnessType;
  opacity: number;
  /** Relative points to (x, y) for line, arrow, and freedraw strokes. */
  points?: Point[];
  /** Normalized pressure samples matching freedraw `points` (0..1). */
  pressures?: number[];
  /** Creative brush style for `type === 'freedraw'` (pen, highlighter, crayon, rainbow). */
  brushType?: BrushType;
  /** Relative quadratic control point from (x, y) when arrow/line is curved. */
  curvePoint?: Point | null;
  /** Embedded data URL for `type === 'image'`. */
  imageDataUrl?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  /** Text content for standalone text, shape labels, sticky notes, frame titles, or card body. */
  text?: string;
  /** A table uses tab separated cells and newline separated rows in `text`. */
  table?: boolean;
  shapeVariant?: ShapeVariant;
  tableSource?: DrawTableSource;
  /** Relative sizes, normalized to the element's width and height when drawn. */
  tableColumnWidths?: number[];
  tableRowHeights?: number[];
  /** Structured header & source metadata for Lumina Research Cards (`type === 'card'`). */
  cardTitle?: string;
  cardKind?: ResearchCardKind;
  cardSource?: string;
  cardRefId?: string;
  /** Workspace-relative path for live embedded PDF cards rendered as native scrollable PDFs. */
  pdfPath?: string;
  /** Workspace note ID for live scrollable embedded Markdown note cards on Canvas. */
  noteRefId?: string;
  fontFamily: FontFamilyType;
  fontSize: number;
  textAlign: TextAlignType;
  startArrowhead?: ArrowheadType;
  endArrowhead?: ArrowheadType;
  elbowed?: boolean;
  startBinding?: BindingRef | null;
  endBinding?: BindingRef | null;
  groupIds?: string[];
  isLocked?: boolean;
  isHidden?: boolean;
  /**
   * For `type === 'frame'` (Section Frame): when true, dragging/nudging the frame
   * also moves unlocked elements physically inside it. Defaults to `false` so shapes
   * never get stuck to a frame unless the user explicitly attaches them.
   */
  frameMoveChildren?: boolean;
  updatedAt: number;
}

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export type HandleId =
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w'
  | 'rotate'
  | 'start'
  | 'end'
  | 'curve';

export interface LaserPoint {
  x: number;
  y: number;
  createdAt: number;
}

export interface AlignmentGuide {
  orientation: 'vertical' | 'horizontal';
  pos: number;
  start: number;
  end: number;
  kind?: 'align' | 'spacing';
  label?: string;
}

export interface DrawBoard {
  id: string;
  name: string;
  elements: DrawElement[];
  groupNames?: Record<string, string>;
  gridEnabled: boolean;
  snapToGrid: boolean;
  gridStyle?: GridStyleMode;
  updatedAt: number;
}

export interface DrawScene {
  type: 'lumina-draw';
  version: 2;
  elements: DrawElement[];
  groupNames?: Record<string, string>;
  gridEnabled: boolean;
  snapToGrid: boolean;
  gridStyle?: GridStyleMode;
}

export interface EditingTextState {
  elementId: string;
  initialText: string;
  isNewTextElement: boolean;
}

export type AskLuminaMode = 'analyze' | 'implement' | 'papers';
