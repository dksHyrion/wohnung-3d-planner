import { scopeFloorplanToLevel } from './levels';
import type {
  AreaRug,
  BuildingLevel,
  Corner,
  FurnitureItem,
  LevelViewMode,
  RoofSlope,
  Staircase,
  Wall,
  WallFixture,
  WallOpening,
} from './types';

export interface ShadowBakeThrottleOptions {
  /** Minimum interval in milliseconds between consecutive bakes during continuous changes. */
  intervalMs?: number;
  /** Clock source returning current timestamp in milliseconds. */
  now?: () => number;
  /** Callback invoked to wake the on-demand render loop (e.g. R3F invalidate). */
  onWake?: () => void;
}

/**
 * Pure, framework-independent throttle controller for on-demand contact shadow baking.
 *
 * - First bake runs immediately on the first frame.
 * - While changes stream in, bakes at most once per `intervalMs` (default 200 ms).
 * - Guarantees a trailing wakeup via timer + `onWake` after the final change so
 *   `frameloop="demand"` renders one final accurate shadow pass.
 * - `dispose()` cancels any active timer and silences future wakeups.
 */
export class ShadowBakeThrottle {
  private readonly intervalMs: number;
  private readonly now: () => number;
  private readonly onWake: () => void;
  private lastBakeAt = -Infinity;
  private dirty = true;
  private timerId: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(options: ShadowBakeThrottleOptions = {}) {
    this.intervalMs = options.intervalMs ?? 200;
    this.now = options.now ?? (() => Date.now());
    this.onWake = options.onWake ?? (() => {});
  }

  /** Marks the shadow dirty due to a scene signature change. */
  requestBake(): void {
    if (this.disposed) return;
    this.dirty = true;
    const elapsed = this.now() - this.lastBakeAt;
    if (elapsed >= this.intervalMs) {
      this.clearTimer();
      this.onWake();
    } else {
      this.scheduleTimer(this.intervalMs - elapsed);
    }
  }

  /** Marks the shadow dirty and bypasses cooldown (e.g. after recreating blank render targets). */
  forceBake(): void {
    if (this.disposed) return;
    this.dirty = true;
    this.lastBakeAt = -Infinity;
    this.clearTimer();
    this.onWake();
  }

  /**
   * Checks inside the render frame whether a bake should run now.
   * Returns `true` and consumes the dirty flag if ready; otherwise ensures
   * a trailing timer is armed when dirty and returns `false`.
   */
  consumeFrame(): boolean {
    if (this.disposed || !this.dirty) return false;
    const current = this.now();
    const elapsed = current - this.lastBakeAt;
    if (elapsed >= this.intervalMs) {
      this.clearTimer();
      this.dirty = false;
      this.lastBakeAt = current;
      return true;
    }
    this.scheduleTimer(this.intervalMs - elapsed);
    return false;
  }

  isDirty(): boolean {
    return this.dirty;
  }

  hasPendingTimer(): boolean {
    return this.timerId !== null;
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimer();
  }

  private scheduleTimer(delayMs: number): void {
    if (this.timerId !== null || this.disposed) return;
    const waitMs = Math.max(1, Math.ceil(delayMs));
    this.timerId = setTimeout(() => {
      this.timerId = null;
      if (!this.disposed && this.dirty) {
        this.onWake();
      }
    }, waitMs);
  }

  private clearTimer(): void {
    if (this.timerId !== null) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
  }
}

export interface FloorShadowSignatureInput {
  activeLevelId: string;
  levels?: BuildingLevel[];
  furniture: FurnitureItem[];
  corners: Corner[];
  walls: Wall[];
  openings: WallOpening[];
  rugs?: AreaRug[];
  stairs?: Staircase[];
  fixtures?: WallFixture[];
  roofSlopes?: RoofSlope[];
  showDecor?: boolean;
  cutawayEnabled?: boolean;
  cutawayRevision?: number;
  levelViewMode?: LevelViewMode;
}

/**
 * Deterministic signature for floor-level contact shadows on the active level.
 * Captures active-level furniture, walls, openings (incl. door leaves/curtains),
 * rugs, outgoing & arriving stairs, MEP wall fixtures, roof slopes, and view flags
 * that visibly affect meshes inside the contact shadow camera frustum.
 */
export function computeFloorShadowSignature(
  input: FloorShadowSignatureInput
): string {
  const {
    activeLevelId,
    levels,
    stairs,
    showDecor,
    cutawayEnabled,
    cutawayRevision,
    levelViewMode,
  } = input;
  const { corners, walls, openings, furniture, rugs, fixtures, roofSlopes } =
    scopeFloorplanToLevel(input, activeLevelId);

  const cornerMap = new Map<string, Corner>(corners.map((c) => [c.id, c]));

  const furnParts = furniture.map(
    (f) =>
      `${f.id}:${f.x},${f.z},${f.elevationCm},${f.rotationYDeg},${f.widthCm},${f.heightCm},${f.depthCm},${f.visual ?? ''},${f.pose ?? ''},${f.hasNightstands ?? ''},${f.customModelId ?? ''}`
  );

  const wallParts = walls.map((w) => {
    const start = cornerMap.get(w.startCornerId);
    const end = cornerMap.get(w.endCornerId);
    return `${w.id}:${start ? `${start.x},${start.z}` : ''}-${end ? `${end.x},${end.z}` : ''},${w.thicknessCm},${w.heightCm}`;
  });

  const openingParts = openings.map(
    (o) =>
      `${o.id}:${o.wallId},${o.type},${o.offsetFromStartCm},${o.widthCm},${o.heightCm},${o.sillHeightCm},${o.swingDirection ?? ''}`
  );

  const rugParts = (rugs ?? []).map(
    (r) => `${r.id}:${r.x},${r.z},${r.widthCm},${r.depthCm},${r.rotationYDeg ?? 0}`
  );

  const levelMap = new Map<string, BuildingLevel>();
  for (const l of levels ?? []) {
    levelMap.set(l.id, l);
  }

  const stairParts: string[] = [];
  for (const st of stairs ?? []) {
    if (st.fromLevelId !== activeLevelId && st.toLevelId !== activeLevelId) {
      continue;
    }
    const fromLvl = levelMap.get(st.fromLevelId);
    const toLvl = levelMap.get(st.toLevelId);
    const fromKey = fromLvl
      ? `${fromLvl.elevationCm},${fromLvl.ceilingHeightCm},${fromLvl.slabThicknessCm}`
      : '';
    const toKey = toLvl ? `${toLvl.elevationCm}` : '';
    stairParts.push(
      `${st.id}:${st.fromLevelId}->${st.toLevelId},${st.type},${st.x},${st.z},${st.rotationYDeg},${st.widthCm},${st.treadDepthCm},${st.riserCount ?? ''},${st.turnDirection ?? ''},${st.landingLengthCm ?? ''},${st.hasRailing !== false ? '1' : '0'},${fromKey},${toKey}`
    );
  }

  const fixtureParts = (fixtures ?? []).map(
    (fx) =>
      `${fx.id}:${fx.wallId},${fx.type},${fx.offsetFromStartCm},${fx.widthCm},${fx.heightCm},${fx.depthCm},${fx.elevationCm},${fx.side ?? ''}`
  );

  const roofSlopeParts = (roofSlopes ?? []).map(
    (rs) =>
      `${rs.id}:${rs.wallId},${rs.kneeWallHeightCm},${rs.pitchDeg},${rs.side ?? ''}`
  );

  const showDecorKey =
    showDecor === undefined ? '' : showDecor ? '1' : '0';
  const cutawayKey =
    cutawayEnabled === undefined ? '' : cutawayEnabled ? '1' : '0';
  const cutawayRevKey = cutawayRevision ?? '';
  const levelViewKey = levelViewMode ?? '';

  return `${activeLevelId}|F:${furnParts.join(';')}|W:${wallParts.join(';')}|O:${openingParts.join(';')}|R:${rugParts.join(';')}|S:${stairParts.join(';')}|X:${fixtureParts.join(';')}|RS:${roofSlopeParts.join(';')}|D:${showDecorKey}|C:${cutawayKey},${cutawayRevKey}|LV:${levelViewKey}`;
}

export interface PlinthShadowBoundsInput {
  cx: number;
  cz: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * Deterministic signature for plinth contact shadows: depends strictly on
 * room bounds and quality mode, never on furniture.
 */
export function computePlinthShadowSignature(
  bounds: PlinthShadowBoundsInput,
  isBeauty: boolean
): string {
  return `${bounds.cx},${bounds.cz},${bounds.minX},${bounds.maxX},${bounds.minZ},${bounds.maxZ},${isBeauty ? 'beauty' : 'performance'}`;
}
