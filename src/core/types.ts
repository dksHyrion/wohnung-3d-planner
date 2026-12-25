export const EPSILON_CM = 0.05;

export type ViewMode = '2d' | 'split' | '3d-iso' | '3d-persp';
export type EditorTool = 'select' | 'draw-wall' | 'add-door' | 'add-window' | 'measure' | 'calibrate-scale';

export interface Point2D {
  x: number;
  z: number;
}

export interface MeasureResult {
  start: { x: number; z: number };
  end: { x: number; z: number };
  distanceCm: number;
  dxCm: number;
  dzCm: number;
  formattedDistance: string;
}

export interface FurnitureClearanceResult {
  clearanceCm: number;
  isOverlapping: boolean;
  closestPoint1: { x: number; z: number };
  closestPoint2: { x: number; z: number };
}

export type LevelViewMode = 'active-only' | 'all-stacked' | 'ghost-below';

export interface BuildingLevel {
  id: string;
  name: string;
  index: number;
  elevationCm: number;
  ceilingHeightCm: number;
  slabThicknessCm: number;
}

export type StaircaseType = 'straight' | 'l-shaped' | 'u-shaped';

export interface Staircase {
  id: string;
  fromLevelId: string;
  toLevelId: string;
  type: StaircaseType;
  x: number;
  z: number;
  rotationYDeg: number;
  widthCm: number;
  treadDepthCm: number;
  riserCount?: number;
  turnDirection?: 'left' | 'right';
  landingLengthCm?: number;
  hasRailing?: boolean;
  color?: string;
}

export interface Corner {
  id: string;
  x: number; // cm
  z: number; // cm
  levelId?: string;
}

export type WallFinishType =
  | 'plaster'
  | 'accent-paint'
  | 'wood-slats'
  | 'tile'
  | 'microcement'
  | 'marble';

export interface WallSideFinish {
  finish: WallFinishType;
  color?: string;
}

export interface Wall {
  id: string;
  startCornerId: string;
  endCornerId: string;
  thicknessCm: number;
  heightCm: number;
  levelId?: string;
  posFinish?: WallSideFinish;
  negFinish?: WallSideFinish;
}

export type OpeningType =
  | 'door'
  | 'window'
  | 'sliding-door'
  | 'passage'
  | 'balcony-door';

export type AlignmentGuideKind = 'flush' | 'center' | 'edge';

export interface AlignmentGuide {
  id: string;
  axis: 'x' | 'z' | 'wall';
  kind: AlignmentGuideKind;
  start: { x: number; z: number };
  end: { x: number; z: number };
  targetFurnitureId: string;
  label: string;
}

export interface WallOpening {
  id: string;
  wallId: string;
  type: OpeningType;
  offsetFromStartCm: number;
  widthCm: number;
  heightCm: number;
  sillHeightCm: number;
  swingDirection?: 'in-left' | 'in-right' | 'out-left' | 'out-right';
  levelId?: string;
}

export type FurnitureCategory =
  | 'living'
  | 'bedroom'
  | 'kitchen'
  | 'office'
  | 'storage'
  | 'bathroom'
  | 'decor'
  | 'custom';

export type FurnitureVisualType =
  | 'sofa'
  | 'sectional-sofa'
  | 'dining-table'
  | 'bed'
  | 'wardrobe'
  | 'desk'
  | 'coffee-table'
  | 'bookcase'
  | 'sideboard'
  | 'vanity'
  | 'kitchen-unit'
  | 'kitchen-island'
  | 'bathtub'
  | 'shower'
  | 'toilet'
  | 'washing-machine'
  | 'plant'
  | 'wall-picture'
  | 'picture-rail'
  | 'boconcept-osaka'
  | 'vitsoe-606'
  | 'artemide-tolomeo'
  | 'musterring-sorrent'
  | 'inwerk-masterlift'
  | 'steelcase-gesture'
  | 'desk-monitor'
  | 'regalraum-lium'
  | 'neona-viva'
  | 'generic-seating'
  | 'generic-table'
  | 'generic-storage'
  | 'generic-bed'
  | 'box';

export interface FurnitureItem {
  id: string;
  name: string;
  category: FurnitureCategory;
  widthCm: number;
  heightCm: number;
  depthCm: number;
  x: number;
  z: number;
  elevationCm: number;
  rotationYDeg: number;
  color: string;
  snappedWallId?: string | null;
  isRealFurniture?: boolean;
  brand?: string;
  modelName?: string;
  articleNumber?: string;
  notes?: string;
  visual?: FurnitureVisualType;
  catalogWidthCm?: number;
  catalogHeightCm?: number;
  catalogDepthCm?: number;
  clearanceZoneCm?: number;
  hasNightstands?: boolean;
  /** Zugeklappt oder ausgeklappt. Fehlt das Feld, gilt der zugeklappte Zustand. */
  pose?: 'closed' | 'open';
  /** Optionale Verknüpfung mit einem Träger-Möbel (z. B. Monitor steht auf Schreibtisch). */
  attachedToId?: string | null;
  /** Lokale IndexedDB-Referenz auf ein hochgeladenes Custom-.glb-Modell. */
  customModelId?: string;
  customModelFilename?: string;
  levelId?: string;
}

export type CollisionIssueType =
  | 'wall-exceeded'
  | 'corner-overflow'
  | 'wall-intersection'
  | 'furniture-intersection'
  | 'opening-blocked'
  | 'clearance-blocked'
  | 'roof-slope-exceeded'
  | 'fixture-blocked';

export type WallFixtureType =
  | 'radiator'
  | 'socket'
  | 'switch'
  | 'data-outlet'
  | 'water-outlet'
  | 'shaft';

export interface WallFixture {
  id: string;
  wallId: string;
  type: WallFixtureType;
  offsetFromStartCm: number;
  widthCm: number;
  heightCm: number;
  depthCm: number;
  elevationCm: number;
  side?: 'pos' | 'neg';
  label?: string;
  levelId?: string;
}

export interface LayoutVariant {
  id: string;
  name: string;
  createdAt: string;
  furniture: FurnitureItem[];
  rugs: AreaRug[];
}

export interface RoofSlope {
  id: string;
  wallId: string;
  kneeWallHeightCm: number;
  pitchDeg: number;
  side?: 'pos' | 'neg';
  levelId?: string;
}

export type CollisionMessageKey =
  | 'wallExceeded'
  | 'cornerOverflowLeft'
  | 'cornerOverflowRight'
  | 'blocksDoorBy'
  | 'blocksSlidingDoorBy'
  | 'blocksPassageBy'
  | 'blocksBalconyDoorBy'
  | 'coversWindowBy'
  | 'wallIntersection'
  | 'inDoorSwing'
  | 'blocksDoor'
  | 'blocksSlidingDoor'
  | 'blocksBalconyDoor'
  | 'coversWindow'
  | 'clearanceBlockedByFurniture'
  | 'clearanceBlockedByDoorSwing'
  | 'clearanceBlockedByWall'
  | 'roofSlopeExceeded'
  | 'fixtureBlockedRadiator'
  | 'fixtureBlockedSwitch'
  | 'fixtureBlockedSocket'
  | 'fixtureBlockedDataOutlet'
  | 'fixtureBlockedWaterOutlet'
  | 'fixtureBlockedShaft'
  | 'blocksStairOpening'
  | 'furnitureIntersection';

export interface CollisionIssue {
  type: CollisionIssueType;
  message: string;
  messageKey?: CollisionMessageKey;
  messageParams?: Record<string, string | number>;
  overflowCm?: number;
  targetId?: string;
}

export interface FurnitureCollisionReport {
  furnitureId: string;
  hasCollision: boolean;
  issues: CollisionIssue[];
  clearancesCm: {
    leftCm: number | null;
    rightCm: number | null;
  };
}

export type FlooringType = 'microcement' | 'parquet' | 'tile';

export interface RoomPolygon {
  id: string;
  corners: Corner[];
  areaSqM: number;
  centroid: { x: number; z: number };
  netCorners: { x: number; z: number }[];
  netAreaSqM: number;
  holes?: Corner[][];
  netHoles?: { x: number; z: number }[][];
  flooringType?: FlooringType;
  name?: string;
}

/** A name anchored inside a room. The point decides which computed room receives it. */
export interface RoomLabel {
  name: string;
  x: number;
  z: number;
  flooringType?: FlooringType;
  levelId?: string;
}

export interface AreaRug {
  id: string;
  name?: string;
  widthCm: number;
  depthCm: number;
  x: number;
  z: number;
  rotationYDeg?: number;
  color?: string;
  levelId?: string;
}

export interface BackgroundImageOverlay {
  id: string;
  /** Laufzeit-Adresse. Pixel liegen unter imageId, nicht in dieser Zeichenkette. */
  url: string;
  imageId?: string;
  filename: string;
  xCm: number;
  zCm: number;
  widthCm: number;
  heightCm: number;
  rotationDeg: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
  naturalWidthPx: number;
  naturalHeightPx: number;
}

export type {
  PassageSeverity,
  PassageClearance,
  PassageClearanceReport,
} from './ergonomicsEngine';

export interface FloorplanData {
  levels?: BuildingLevel[];
  stairs?: Staircase[];
  corners: Corner[];
  walls: Wall[];
  openings: WallOpening[];
  furniture: FurnitureItem[];
  rugs?: AreaRug[];
  roomLabels?: RoomLabel[];
  roofSlopes?: RoofSlope[];
  fixtures?: WallFixture[];
  variants?: LayoutVariant[];
  activeVariantId?: string | null;
  backgroundImage?: BackgroundImageOverlay | null;
}

