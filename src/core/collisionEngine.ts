import * as THREE from 'three';
import { OBB } from 'three/addons/math/OBB.js';
import {
  CollisionIssue,
  Corner,
  Wall,
  WallOpening,
  FurnitureItem,
  FloorplanData,
  FurnitureCollisionReport,
  RoofSlope,
  RoomPolygon,
  WallFixture,
  EPSILON_CM,
} from './types';
import {
  DEFAULT_LEVEL_ID,
  getEntityLevelId,
  normalizeLevels,
  scopeFloorplanToLevel,
} from './levels';
import { computeStairGeometry } from './stairsMath';
import { getWallGeometry, checkWallFitCm, computeFloorPolygons } from './wallMath';
import { doorHingeOnRight, doorSwingsInward, openingHasSwingArc } from './doorLeaf';
import { layoutFurnitureParts } from './furnitureShapes';
import { segmentsIntersect2D } from './geometry2d';
import { computeWallSubSegments } from './wallSubSegments';
import {
  getEffectiveCeilingHeightAt,
  resolveRoofSlopePlanes,
  type RoofSlopePlane,
} from './roofSlopeMath';
import {
  computeWallFixtureBoxes,
  doesFurnitureBlockFixture,
  formatFixtureCollisionMessage,
  getFixtureCollisionMessageKey,
  type ResolvedWallFixtureBox,
} from './mepFixtures';

export { segmentsIntersect2D };

export function computeFurnitureClearanceOBB(
  item: FurnitureItem,
  shrinkCm: number = EPSILON_CM
): OBB | null {
  if (!item.clearanceZoneCm || item.clearanceZoneCm <= 0) {
    return null;
  }

  const rotRad = THREE.MathUtils.degToRad(item.rotationYDeg);
  const rotMatrix = new THREE.Matrix4().makeRotationY(rotRad);
  const basis = new THREE.Matrix3().setFromMatrix4(rotMatrix);

  const localZ = item.depthCm / 2 + item.clearanceZoneCm / 2;
  const localOffset = new THREE.Vector3(0, 0, localZ).applyMatrix4(rotMatrix);

  const center = new THREE.Vector3(
    item.x + localOffset.x,
    item.elevationCm + item.heightCm / 2,
    item.z + localOffset.z
  );

  const halfW = Math.max(0.5, item.widthCm / 2 - shrinkCm);
  const halfH = Math.max(0.5, item.heightCm / 2 - shrinkCm);
  const halfD = Math.max(0.5, item.clearanceZoneCm / 2 - shrinkCm);
  const halfSize = new THREE.Vector3(halfW, halfH, halfD);

  return new OBB(center, halfSize, basis);
}

export function computeFurnitureOBBs(
  item: FurnitureItem,
  shrinkCm: number = EPSILON_CM
): OBB[] {
  const rotRad = THREE.MathUtils.degToRad(item.rotationYDeg);
  const rotMatrix = new THREE.Matrix4().makeRotationY(rotRad);
  const basis = new THREE.Matrix3().setFromMatrix4(rotMatrix);

  return layoutFurnitureParts(item).map((part) => {
    const local = new THREE.Vector3(part.cx, 0, part.cz).applyMatrix4(rotMatrix);
    const center = new THREE.Vector3(
      item.x + local.x,
      item.elevationCm + item.heightCm / 2 + part.cy,
      item.z + local.z
    );
    const halfSize = new THREE.Vector3(
      Math.max(0.5, part.widthCm / 2 - shrinkCm),
      Math.max(0.5, part.heightCm / 2 - shrinkCm),
      Math.max(0.5, part.depthCm / 2 - shrinkCm)
    );
    return new OBB(center, halfSize, basis);
  });
}

export function computeWallOBB(
  start: Corner,
  end: Corner,
  wall: Wall,
  shrinkCm: number = EPSILON_CM
): OBB {
  const geom = getWallGeometry(start, end);
  const halfLength = Math.max(0.5, geom.lengthCm / 2 - shrinkCm);
  const halfHeight = Math.max(0.5, wall.heightCm / 2 - shrinkCm);
  const halfThickness = Math.max(0.5, wall.thicknessCm / 2 - shrinkCm);

  const center = new THREE.Vector3(
    geom.centerX,
    wall.heightCm / 2,
    geom.centerZ
  );
  const halfSize = new THREE.Vector3(halfLength, halfHeight, halfThickness);
  const rotMatrix = new THREE.Matrix4().makeRotationY(-geom.angleRad);
  const basis = new THREE.Matrix3().setFromMatrix4(rotMatrix);

  return new OBB(center, halfSize, basis);
}

/**
 * Computes 3D OBBs for the solid masonry sub-segments of a wall,
 * leaving openings (doors, windows, passages) hollow.
 */
export function computeWallSegmentOBBs(
  start: Corner,
  end: Corner,
  wall: Wall,
  wallOpenings: WallOpening[],
  shrinkCm: number = EPSILON_CM
): OBB[] {
  const geom = getWallGeometry(start, end);
  if (geom.lengthCm < 1) return [];

  const rotMatrix = new THREE.Matrix4().makeRotationY(-geom.angleRad);
  const basis = new THREE.Matrix3().setFromMatrix4(rotMatrix);
  const halfThickness = Math.max(0.5, wall.thicknessCm / 2 - shrinkCm);

  const subSegments = computeWallSubSegments(geom.lengthCm, wall.heightCm, wallOpenings);
  const obbs: OBB[] = [];

  for (const seg of subSegments) {
    if (seg.widthCm <= 2 * shrinkCm || seg.heightCm <= 2 * shrinkCm) continue;
    const center = new THREE.Vector3(
      start.x + geom.tangent.x * seg.centerAlongCm,
      seg.centerYCm,
      start.z + geom.tangent.z * seg.centerAlongCm
    );
    const halfSize = new THREE.Vector3(
      Math.max(0.25, seg.widthCm / 2 - shrinkCm),
      Math.max(0.25, seg.heightCm / 2 - shrinkCm),
      halfThickness
    );
    obbs.push(new OBB(center, halfSize, basis));
  }

  return obbs;
}

/**
 * Computes the 3D OBB occupying the opening aperture itself (inside the wall thickness)
 * for non-passage openings (doors, sliding doors, balcony doors, windows).
 */
export function computeOpeningThresholdOBB(
  start: Corner,
  end: Corner,
  wall: Wall,
  opening: WallOpening,
  shrinkCm: number = EPSILON_CM
): OBB | null {
  if (opening.type === 'passage') return null;
  const geom = getWallGeometry(start, end);
  if (geom.lengthCm < 1) return null;

  const opStart = Math.max(0, Math.min(geom.lengthCm, opening.offsetFromStartCm));
  const opEnd = Math.max(0, Math.min(geom.lengthCm, opening.offsetFromStartCm + opening.widthCm));
  const opWidth = opEnd - opStart;
  if (opWidth <= 1) return null;

  const opTop = Math.min(wall.heightCm, opening.sillHeightCm + opening.heightCm);
  const opHeight = opTop - opening.sillHeightCm;
  if (opHeight <= 1) return null;

  const centerAlong = opStart + opWidth / 2;
  const center = new THREE.Vector3(
    start.x + geom.tangent.x * centerAlong,
    opening.sillHeightCm + opHeight / 2,
    start.z + geom.tangent.z * centerAlong
  );
  const halfSize = new THREE.Vector3(
    Math.max(0.25, opWidth / 2 - shrinkCm),
    Math.max(0.25, opHeight / 2 - shrinkCm),
    Math.max(0.5, wall.thicknessCm / 2 - shrinkCm)
  );
  const rotMatrix = new THREE.Matrix4().makeRotationY(-geom.angleRad);
  const basis = new THREE.Matrix3().setFromMatrix4(rotMatrix);

  return new OBB(center, halfSize, basis);
}

export function computeDoorSwingOBB(
  start: Corner,
  end: Corner,
  wall: Wall,
  opening: WallOpening
): OBB | null {
  if (!openingHasSwingArc(opening.type)) return null;
  const geom = getWallGeometry(start, end);
  if (geom.lengthCm < 1) return null;

  const swingSign = doorSwingsInward(opening.swingDirection) ? 1 : -1;

  const centerAlong = opening.offsetFromStartCm + opening.widthCm / 2;
  const normalOffset =
    swingSign * (wall.thicknessCm / 2 + opening.widthCm / 2);

  const centerX =
    start.x + geom.tangent.x * centerAlong + geom.normal.x * normalOffset;
  const centerZ =
    start.z + geom.tangent.z * centerAlong + geom.normal.z * normalOffset;

  const center = new THREE.Vector3(
    centerX,
    opening.sillHeightCm + opening.heightCm / 2,
    centerZ
  );
  const halfSize = new THREE.Vector3(
    Math.max(1, opening.widthCm / 2 - EPSILON_CM),
    Math.max(1, opening.heightCm / 2 - EPSILON_CM),
    Math.max(1, opening.widthCm / 2 - EPSILON_CM)
  );
  const rotMatrix = new THREE.Matrix4().makeRotationY(-geom.angleRad);
  const basis = new THREE.Matrix3().setFromMatrix4(rotMatrix);

  return new OBB(center, halfSize, basis);
}

export interface DoorSwingSector {
  hinge: { x: number; z: number };
  radiusCm: number;
  uClosed: { x: number; z: number }; // unit vector along closed door
  uOpen: { x: number; z: number };   // unit vector along fully open door (normal * swingSign)
  minY: number;
  maxY: number;
  openingId: string;
  widthCm: number;
}

export function computeDoorSwingSector(
  start: Corner,
  end: Corner,
  wall: Wall,
  opening: WallOpening
): DoorSwingSector | null {
  if (!openingHasSwingArc(opening.type)) return null;
  const geom = getWallGeometry(start, end);
  if (geom.lengthCm < 1 || opening.widthCm < 1) return null;

  const swingSign = doorSwingsInward(opening.swingDirection) ? 1 : -1;

  const hingeOnRight = doorHingeOnRight(opening.swingDirection);

  const hingeOffset = hingeOnRight
    ? opening.offsetFromStartCm + opening.widthCm
    : opening.offsetFromStartCm;

  const cleanZero = (n: number) => (n === 0 ? 0 : n);

  const hx = cleanZero(
    start.x +
      geom.tangent.x * hingeOffset +
      geom.normal.x * ((swingSign * wall.thicknessCm) / 2)
  );
  const hz = cleanZero(
    start.z +
      geom.tangent.z * hingeOffset +
      geom.normal.z * ((swingSign * wall.thicknessCm) / 2)
  );

  const uClosed = hingeOnRight
    ? { x: cleanZero(-geom.tangent.x), z: cleanZero(-geom.tangent.z) }
    : { x: cleanZero(geom.tangent.x), z: cleanZero(geom.tangent.z) };

  const uOpen = {
    x: cleanZero(geom.normal.x * swingSign),
    z: cleanZero(geom.normal.z * swingSign),
  };

  return {
    hinge: { x: hx, z: hz },
    radiusCm: opening.widthCm,
    uClosed,
    uOpen,
    minY: opening.sillHeightCm,
    maxY: opening.sillHeightCm + opening.heightCm,
    openingId: opening.id,
    widthCm: opening.widthCm,
  };
}

export function obbIntersectsDoorSector(
  obb: OBB,
  sector: DoorSwingSector
): boolean {
  // Vertical overlap check
  const obbMinY = obb.center.y - obb.halfSize.y;
  const obbMaxY = obb.center.y + obb.halfSize.y;
  if (obbMaxY <= sector.minY + 1e-4 || obbMinY >= sector.maxY - 1e-4) {
    return false;
  }

  // 2D horizontal projection: 4 corners in XZ plane
  const elements = obb.rotation.elements;
  const axisX = {
    x: elements[0] * obb.halfSize.x,
    z: elements[2] * obb.halfSize.x,
  };
  const axisZ = {
    x: elements[6] * obb.halfSize.z,
    z: elements[8] * obb.halfSize.z,
  };
  const cx = obb.center.x;
  const cz = obb.center.z;

  const corners = [
    { x: cx + axisX.x + axisZ.x, z: cz + axisX.z + axisZ.z },
    { x: cx - axisX.x + axisZ.x, z: cz - axisX.z + axisZ.z },
    { x: cx - axisX.x - axisZ.x, z: cz - axisX.z - axisZ.z },
    { x: cx + axisX.x - axisZ.x, z: cz + axisX.z - axisZ.z },
  ];

  const tol = 1e-4;
  const R2 = sector.radiusCm * sector.radiusCm;

  // 1. Any of the rectangle's 4 vertices lies inside the sector
  for (const pt of corners) {
    const vx = pt.x - sector.hinge.x;
    const vz = pt.z - sector.hinge.z;
    const a = vx * sector.uClosed.x + vz * sector.uClosed.z;
    const b = vx * sector.uOpen.x + vz * sector.uOpen.z;
    if (a >= -tol && b >= -tol && a * a + b * b <= R2 + tol) {
      return true;
    }
  }

  // 2. The hinge (hx, hz) is inside the rectangle
  const hdx = sector.hinge.x - cx;
  const hdz = sector.hinge.z - cz;
  const uX_len = Math.hypot(elements[0], elements[2]);
  const uZ_len = Math.hypot(elements[6], elements[8]);
  const localX = (hdx * elements[0] + hdz * elements[2]) / (uX_len || 1);
  const localZ = (hdx * elements[6] + hdz * elements[8]) / (uZ_len || 1);
  if (
    Math.abs(localX) <= obb.halfSize.x + tol &&
    Math.abs(localZ) <= obb.halfSize.z + tol
  ) {
    return true;
  }

  // 3. Any of the rectangle's 4 boundary edges intersects the straight closed segment H -> H + R * uClosed
  const closedEnd = {
    x: sector.hinge.x + sector.radiusCm * sector.uClosed.x,
    z: sector.hinge.z + sector.radiusCm * sector.uClosed.z,
  };
  for (let i = 0; i < 4; i++) {
    const c1 = corners[i];
    const c2 = corners[(i + 1) % 4];
    if (segmentsIntersect2D(c1, c2, sector.hinge, closedEnd)) {
      return true;
    }
  }

  // 4. Any of the rectangle's 4 boundary edges intersects the straight open segment H -> H + R * uOpen
  const openEnd = {
    x: sector.hinge.x + sector.radiusCm * sector.uOpen.x,
    z: sector.hinge.z + sector.radiusCm * sector.uOpen.z,
  };
  for (let i = 0; i < 4; i++) {
    const c1 = corners[i];
    const c2 = corners[(i + 1) % 4];
    if (segmentsIntersect2D(c1, c2, sector.hinge, openEnd)) {
      return true;
    }
  }

  // 5. Any of the rectangle's 4 boundary edges intersects the circular arc
  for (let i = 0; i < 4; i++) {
    const c1 = corners[i];
    const c2 = corners[(i + 1) % 4];

    const dx = c2.x - c1.x;
    const dz = c2.z - c1.z;
    const fx = c1.x - sector.hinge.x;
    const fz = c1.z - sector.hinge.z;

    const alpha = dx * dx + dz * dz;
    if (alpha < 1e-9) continue;

    const beta = 2 * (fx * dx + fz * dz);
    const gamma = fx * fx + fz * fz - R2;
    const discr = beta * beta - 4 * alpha * gamma;

    if (discr >= 0) {
      const sqrtDiscr = Math.sqrt(discr);
      const roots = [
        (-beta - sqrtDiscr) / (2 * alpha),
        (-beta + sqrtDiscr) / (2 * alpha),
      ];
      for (const t of roots) {
        if (t >= -tol && t <= 1 + tol) {
          const ix = c1.x + t * dx;
          const iz = c1.z + t * dz;
          const vx = ix - sector.hinge.x;
          const vz = iz - sector.hinge.z;
          const a = vx * sector.uClosed.x + vz * sector.uClosed.z;
          const b = vx * sector.uOpen.x + vz * sector.uOpen.z;
          if (a >= -tol && b >= -tol) {
            return true;
          }
        }
      }
    }
  }

  return false;
}

/** Axis-aligned box that encloses the OBBs. Broad phase: disjoint boxes cannot intersect. */
export function enclosingBox(obbs: OBB[]): THREE.Box3 {
  const box = new THREE.Box3();
  for (const obb of obbs) {
    const e = obb.rotation.elements;
    const h = obb.halfSize;
    const ex = Math.abs(e[0]) * h.x + Math.abs(e[3]) * h.y + Math.abs(e[6]) * h.z;
    const ey = Math.abs(e[1]) * h.x + Math.abs(e[4]) * h.y + Math.abs(e[7]) * h.z;
    const ez = Math.abs(e[2]) * h.x + Math.abs(e[5]) * h.y + Math.abs(e[8]) * h.z;
    box.expandByPoint(new THREE.Vector3(obb.center.x - ex, obb.center.y - ey, obb.center.z - ez));
    box.expandByPoint(new THREE.Vector3(obb.center.x + ex, obb.center.y + ey, obb.center.z + ez));
  }
  return box.expandByScalar(0.01);
}

/**
 * The exact sector test accepts edge parameters up to 1e-4 outside an edge, so its slack grows
 * with the edge length. 10 cm covers pieces of up to 1000 m; the plan import allows 500 m.
 */
const DOOR_SWING_BOX_MARGIN_CM = 10;

/** Axis-aligned box around the full circle of a door swing, as broad phase for the sector test. */
export function doorSwingBox(sector: DoorSwingSector): THREE.Box3 {
  const { hinge, radiusCm, minY, maxY } = sector;
  return new THREE.Box3(
    new THREE.Vector3(hinge.x - radiusCm, minY, hinge.z - radiusCm),
    new THREE.Vector3(hinge.x + radiusCm, maxY, hinge.z + radiusCm)
  ).expandByScalar(DOOR_SWING_BOX_MARGIN_CM);
}

export interface StairObstacleEntry {
  stairId: string;
  obb: OBB;
  box: THREE.Box3;
}

export function computeStairObstaclesForLevel(
  data: Pick<FloorplanData, 'levels' | 'stairs'>,
  levelId: string
): StairObstacleEntry[] {
  const stairs = data.stairs ?? [];
  if (stairs.length === 0) return [];
  const levels = normalizeLevels(data.levels);
  const levelMap = new Map(levels.map((l) => [l.id, l]));
  const entries: StairObstacleEntry[] = [];

  for (const st of stairs) {
    if (st.fromLevelId !== levelId && st.toLevelId !== levelId) continue;
    const fromLevel = levelMap.get(st.fromLevelId);
    const toLevel = levelMap.get(st.toLevelId);
    const geom = computeStairGeometry(st, fromLevel, toLevel);

    if (st.fromLevelId === levelId) {
      for (const box of [...geom.steps, ...geom.landings]) {
        // Steps block walking height from floor (0) up to step top so floor furniture cannot sit under low stair clearance
        const maxH = Math.min(220, Math.max(20, box.yTopCm));
        const rotMatrix = new THREE.Matrix4().makeRotationY(
          THREE.MathUtils.degToRad(box.rotationYDeg)
        );
        const basis = new THREE.Matrix3().setFromMatrix4(rotMatrix);
        const obb = new OBB(
          new THREE.Vector3(box.x, maxH / 2, box.z),
          new THREE.Vector3(box.widthCm / 2, maxH / 2, box.depthCm / 2),
          basis
        );
        entries.push({ stairId: st.id, obb, box: enclosingBox([obb]) });
      }
    }

    if (st.toLevelId === levelId && st.toLevelId !== st.fromLevelId) {
      // Reserve rotated stairwell shaft OBBs on arriving upper floor so angled/L-shaped stairs
      // do not over-block adjacent free floor space.
      const ceilH = toLevel?.ceilingHeightCm ?? 250;
      for (const box of [...geom.steps, ...geom.landings]) {
        const rotMatrix = new THREE.Matrix4().makeRotationY(
          THREE.MathUtils.degToRad(box.rotationYDeg)
        );
        const basis = new THREE.Matrix3().setFromMatrix4(rotMatrix);
        const obb = new OBB(
          new THREE.Vector3(box.x, ceilH / 2, box.z),
          new THREE.Vector3(
            Math.max(1, box.widthCm / 2),
            ceilH / 2,
            Math.max(1, box.depthCm / 2)
          ),
          basis
        );
        entries.push({ stairId: st.id, obb, box: enclosingBox([obb]) });
      }
    }
  }
  return entries;
}

export interface LevelStaticGeometry {
  cornerMap: Map<string, Corner>;
  wallMap: Map<string, Wall>;
  openings: WallOpening[];
  wallEntries: Array<{ wall: Wall; start: Corner; end: Corner; obb: OBB; box: THREE.Box3 }>;
  openingThresholdEntries: Array<{
    opening: WallOpening;
    wall: Wall;
    obb: OBB;
    box: THREE.Box3;
  }>;
  doorSwingEntries: Array<{
    opening: WallOpening;
    sector: DoorSwingSector;
    box: THREE.Box3;
  }>;
  roofPlanes: RoofSlopePlane[];
  fixtureBoxes: ResolvedWallFixtureBox[];
  maxCeilingCm: number;
}

interface LevelStaticCacheEntry {
  isSingleLevel: boolean;
  rawCorners: Corner[];
  rawWalls: Wall[];
  rawOpenings: WallOpening[];
  rawRoofSlopes: RoofSlope[] | undefined;
  rawFixtures: WallFixture[] | undefined;
  geometry: LevelStaticGeometry;
}

export const MAX_LEVEL_STATIC_CACHE_ENTRIES = 16;

const levelStaticGeometryCache = new Map<string, LevelStaticCacheEntry>();

export function clearCollisionStaticCache(): void {
  levelStaticGeometryCache.clear();
}

export function getCollisionStaticCacheSize(): number {
  return levelStaticGeometryCache.size;
}

/** Obstacles of one level that do not depend on its furniture. Pass `rooms` if already computed. */
export function buildLevelStaticGeometry(
  scoped: {
    corners: Corner[];
    walls: Wall[];
    openings: WallOpening[];
    roofSlopes?: RoofSlope[];
    fixtures?: WallFixture[];
  },
  rooms?: RoomPolygon[]
): LevelStaticGeometry {
  const cornerMap = new Map(scoped.corners.map((c) => [c.id, c]));
  const wallMap = new Map(scoped.walls.map((w) => [w.id, w]));

  const openingsByWall = new Map<string, WallOpening[]>();
  for (const op of scoped.openings) {
    const list = openingsByWall.get(op.wallId);
    if (list) list.push(op);
    else openingsByWall.set(op.wallId, [op]);
  }

  const wallEntries: Array<{ wall: Wall; start: Corner; end: Corner; obb: OBB; box: THREE.Box3 }> = [];
  for (const wall of scoped.walls) {
    const start = cornerMap.get(wall.startCornerId);
    const end = cornerMap.get(wall.endCornerId);
    if (!start || !end) continue;
    const geom = getWallGeometry(start, end);
    if (geom.lengthCm < 1) continue;
    const wallOpenings = openingsByWall.get(wall.id) ?? [];
    const obbs = computeWallSegmentOBBs(start, end, wall, wallOpenings, EPSILON_CM);
    for (const obb of obbs) {
      wallEntries.push({ wall, start, end, obb, box: enclosingBox([obb]) });
    }
  }

  const openingThresholdEntries: Array<{
    opening: WallOpening;
    wall: Wall;
    obb: OBB;
    box: THREE.Box3;
  }> = [];
  for (const op of scoped.openings) {
    if (op.type === 'passage') continue;
    const wall = wallMap.get(op.wallId);
    if (!wall) continue;
    const start = cornerMap.get(wall.startCornerId);
    const end = cornerMap.get(wall.endCornerId);
    if (!start || !end) continue;
    const obb = computeOpeningThresholdOBB(start, end, wall, op, EPSILON_CM);
    if (obb) {
      openingThresholdEntries.push({ opening: op, wall, obb, box: enclosingBox([obb]) });
    }
  }

  const doorSwingEntries: LevelStaticGeometry['doorSwingEntries'] = [];
  for (const op of scoped.openings) {
    if (!openingHasSwingArc(op.type)) continue;
    const wall = wallMap.get(op.wallId);
    if (!wall) continue;
    const start = cornerMap.get(wall.startCornerId);
    const end = cornerMap.get(wall.endCornerId);
    if (!start || !end) continue;
    const sector = computeDoorSwingSector(start, end, wall, op);
    if (sector) doorSwingEntries.push({ opening: op, sector, box: doorSwingBox(sector) });
  }

  const roofSlopes = scoped.roofSlopes ?? [];
  const fixtures = scoped.fixtures ?? [];
  const computedRooms =
    roofSlopes.length > 0 || fixtures.length > 0
      ? (rooms ?? computeFloorPolygons(scoped.corners, scoped.walls))
      : [];
  const roofPlanes =
    roofSlopes.length > 0
      ? resolveRoofSlopePlanes(
          scoped.corners,
          scoped.walls,
          roofSlopes,
          computedRooms
        )
      : [];
  const fixtureBoxes =
    fixtures.length > 0
      ? computeWallFixtureBoxes(
          scoped.corners,
          scoped.walls,
          fixtures,
          computedRooms
        )
      : [];
  const maxCeilingCm =
    scoped.walls.length > 0
      ? Math.max(250, ...scoped.walls.map((w) => w.heightCm))
      : 250;

  return {
    cornerMap,
    wallMap,
    openings: scoped.openings,
    wallEntries,
    openingThresholdEntries,
    doorSwingEntries,
    roofPlanes,
    fixtureBoxes,
    maxCeilingCm,
  };
}

function getOrBuildLevelStaticGeometry(
  levelId: string,
  isSingleLevel: boolean,
  rawData: FloorplanData
): LevelStaticGeometry {
  const existing = levelStaticGeometryCache.get(levelId);
  if (
    existing &&
    existing.isSingleLevel === isSingleLevel &&
    existing.rawCorners === rawData.corners &&
    existing.rawWalls === rawData.walls &&
    existing.rawOpenings === rawData.openings &&
    existing.rawRoofSlopes === rawData.roofSlopes &&
    existing.rawFixtures === rawData.fixtures
  ) {
    levelStaticGeometryCache.delete(levelId);
    levelStaticGeometryCache.set(levelId, existing);
    return existing.geometry;
  }

  const scoped = isSingleLevel ? rawData : scopeFloorplanToLevel(rawData, levelId);
  const geometry = buildLevelStaticGeometry(scoped);

  levelStaticGeometryCache.delete(levelId);
  levelStaticGeometryCache.set(levelId, {
    isSingleLevel,
    rawCorners: rawData.corners,
    rawWalls: rawData.walls,
    rawOpenings: rawData.openings,
    rawRoofSlopes: rawData.roofSlopes,
    rawFixtures: rawData.fixtures,
    geometry,
  });

  while (levelStaticGeometryCache.size > MAX_LEVEL_STATIC_CACHE_ENTRIES) {
    const oldestKey = levelStaticGeometryCache.keys().next().value;
    if (oldestKey === undefined) break;
    levelStaticGeometryCache.delete(oldestKey);
  }

  return geometry;
}

export function evaluateFloorplanCollisions(
  data: FloorplanData
): Record<string, FurnitureCollisionReport> {
  const levelIds = new Set<string>(
    normalizeLevels(data.levels).map((l) => l.id)
  );
  for (const f of data.furniture) levelIds.add(getEntityLevelId(f));
  for (const w of data.walls) levelIds.add(getEntityLevelId(w));
  for (const st of data.stairs ?? []) {
    levelIds.add(st.fromLevelId);
    levelIds.add(st.toLevelId);
  }

  if (levelIds.size <= 1 && (data.stairs ?? []).length === 0) {
    const soleLevelId = levelIds.values().next().value ?? DEFAULT_LEVEL_ID;
    const staticGeom = getOrBuildLevelStaticGeometry(soleLevelId, true, data);
    return evaluateSingleLevelCollisions(data.furniture, staticGeom, []);
  }

  const furnitureByLevel = new Map<string, FurnitureItem[]>();
  for (const item of data.furniture) {
    const lid = getEntityLevelId(item);
    const list = furnitureByLevel.get(lid);
    if (list) list.push(item);
    else furnitureByLevel.set(lid, [item]);
  }

  const combined: Record<string, FurnitureCollisionReport> = {};
  for (const levelId of levelIds) {
    const levelFurniture = furnitureByLevel.get(levelId);
    if (!levelFurniture || levelFurniture.length === 0) continue;
    const staticGeom = getOrBuildLevelStaticGeometry(levelId, false, data);
    const stairEntries = computeStairObstaclesForLevel(data, levelId);
    Object.assign(
      combined,
      evaluateSingleLevelCollisions(levelFurniture, staticGeom, stairEntries)
    );
  }
  return combined;
}

export interface RoofSlopeExceedance {
  slopeId: string;
  overflowCm: number;
  topYCm: number;
  ceilingYCm: number;
}

export function checkOBBsAgainstRoofSlopes(
  itemOBBs: OBB[],
  roofPlanes: RoofSlopePlane[],
  maxCeilingCm: number
): RoofSlopeExceedance | null {
  if (roofPlanes.length === 0) return null;
  let maxOverflow = 0;
  let worstCeilingY = maxCeilingCm;
  let worstTopY = 0;
  let worstSlopeId: string | null = null;

  for (const obb of itemOBBs) {
    const topY = obb.center.y + obb.halfSize.y;
    const e = obb.rotation.elements;
    const hx = obb.halfSize.x;
    const hz = obb.halfSize.z;
    const samplePts = [
      { x: obb.center.x, z: obb.center.z },
      { x: obb.center.x + hx * e[0] + hz * e[6], z: obb.center.z + hx * e[2] + hz * e[8] },
      { x: obb.center.x - hx * e[0] + hz * e[6], z: obb.center.z - hx * e[2] + hz * e[8] },
      { x: obb.center.x + hx * e[0] - hz * e[6], z: obb.center.z + hx * e[2] - hz * e[8] },
      { x: obb.center.x - hx * e[0] - hz * e[6], z: obb.center.z - hx * e[2] - hz * e[8] },
    ];
    for (const pt of samplePts) {
      const { ceilingYCm, limitingSlopeId } = getEffectiveCeilingHeightAt(
        pt.x,
        pt.z,
        roofPlanes,
        maxCeilingCm
      );
      const overflow = topY - ceilingYCm;
      if (limitingSlopeId && overflow > EPSILON_CM && overflow > maxOverflow) {
        maxOverflow = overflow;
        worstCeilingY = ceilingYCm;
        worstTopY = topY;
        worstSlopeId = limitingSlopeId;
      }
    }
  }

  if (!worstSlopeId || maxOverflow <= EPSILON_CM) {
    return null;
  }

  return {
    slopeId: worstSlopeId,
    overflowCm: maxOverflow,
    topYCm: worstTopY,
    ceilingYCm: worstCeilingY,
  };
}

function evaluateSingleLevelCollisions(
  furniture: FurnitureItem[],
  staticGeom: LevelStaticGeometry,
  stairEntries: StairObstacleEntry[]
): Record<string, FurnitureCollisionReport> {
  const {
    cornerMap,
    wallMap,
    openings,
    wallEntries,
    openingThresholdEntries,
    doorSwingEntries,
    roofPlanes,
    fixtureBoxes,
    maxCeilingCm,
  } = staticGeom;

  const furnitureOBBs = new Map<string, OBB[]>();
  const furnitureBoxes = new Map<string, THREE.Box3>();
  for (const item of furniture) {
    const obbs = computeFurnitureOBBs(item, EPSILON_CM);
    furnitureOBBs.set(item.id, obbs);
    furnitureBoxes.set(item.id, enclosingBox(obbs));
  }

  const reports: Record<string, FurnitureCollisionReport> = {};

  for (const item of furniture) {
    const itemOBBs = furnitureOBBs.get(item.id)!;
    const itemBox = furnitureBoxes.get(item.id)!;
    const report: FurnitureCollisionReport = {
      furnitureId: item.id,
      hasCollision: false,
      issues: [],
      clearancesCm: { leftCm: null, rightCm: null },
    };

    // 1. If snapped to a wall, run 1D dot-product wall fit check
    if (item.snappedWallId) {
      const snappedWall = wallMap.get(item.snappedWallId);
      if (snappedWall) {
        const start = cornerMap.get(snappedWall.startCornerId);
        const end = cornerMap.get(snappedWall.endCornerId);
        if (start && end) {
          const fit = checkWallFitCm(
            start,
            end,
            snappedWall,
            openings,
            item,
            EPSILON_CM
          );
          report.issues.push(...fit.issues);
          report.clearancesCm = fit.clearancesCm;
        }
      }
    }

    // 2. Check 3D OBB intersections against all walls
    for (const entry of wallEntries) {
      if (!itemBox.intersectsBox(entry.box)) continue;
      if (itemOBBs.some((obb) => obb.intersectsOBB(entry.obb))) {
        // Avoid duplicate message if already reported via snappedWallId
        const alreadyReported = report.issues.some(
          (i) => i.targetId === entry.wall.id
        );
        if (!alreadyReported) {
          report.issues.push({
            type: 'wall-intersection',
            targetId: entry.wall.id,
            message: `Schneidet Wand (${entry.wall.id}).`,
            messageKey: 'wallIntersection',
          });
        }
      }
    }

    // 3. Check intersections against exact 90° circular door swing sectors
    for (const swing of doorSwingEntries) {
      if (!itemBox.intersectsBox(swing.box)) continue;
      if (itemOBBs.some((obb) => obbIntersectsDoorSector(obb, swing.sector))) {
        const alreadyBlocked = report.issues.some(
          (i) => i.type === 'opening-blocked' && i.targetId === swing.opening.id
        );
        if (!alreadyBlocked) {
          report.issues.push({
            type: 'opening-blocked',
            targetId: swing.opening.id,
            message: `Steht im Schwenkbereich der Tür (${swing.opening.widthCm} cm).`,
            messageKey: 'inDoorSwing',
            messageParams: { widthCm: swing.opening.widthCm },
          });
        }
      }
    }

    // 3b. Check intersections against non-passage opening apertures inside the wall thickness
    for (const entry of openingThresholdEntries) {
      const op = entry.opening;
      if (
        op.type === 'window' &&
        item.category === 'decor' &&
        item.elevationCm >= op.sillHeightCm - EPSILON_CM
      ) {
        continue;
      }
      if (!itemBox.intersectsBox(entry.box)) continue;
      if (itemOBBs.some((obb) => obb.intersectsOBB(entry.obb))) {
        const alreadyBlocked = report.issues.some(
          (i) => i.type === 'opening-blocked' && i.targetId === op.id
        );
        if (!alreadyBlocked) {
          const openingIssue: Pick<
            CollisionIssue,
            'message' | 'messageKey' | 'messageParams'
          > =
            op.type === 'door'
              ? {
                  message: `Blockiert Türöffnung (${op.widthCm} cm).`,
                  messageKey: 'blocksDoor',
                  messageParams: { widthCm: op.widthCm },
                }
              : op.type === 'sliding-door'
              ? {
                  message: `Blockiert Schiebetür (${op.widthCm} cm).`,
                  messageKey: 'blocksSlidingDoor',
                  messageParams: { widthCm: op.widthCm },
                }
              : op.type === 'balcony-door'
              ? {
                  message: `Blockiert Balkontür (${op.widthCm} cm).`,
                  messageKey: 'blocksBalconyDoor',
                  messageParams: { widthCm: op.widthCm },
                }
              : {
                  message: `Verdeckt Fenster (Brüstung ${op.sillHeightCm} cm).`,
                  messageKey: 'coversWindow',
                  messageParams: { sillHeightCm: op.sillHeightCm },
                };
          report.issues.push({
            type: 'opening-blocked',
            targetId: op.id,
            ...openingIssue,
          });
        }
      }
    }

    // 4. Check clearance zone intersections
    const clearanceOBB = computeFurnitureClearanceOBB(item, EPSILON_CM);
    if (clearanceOBB) {
      const clearanceBox = enclosingBox([clearanceOBB]);
      // 4a. Check intersection against all OTHER furniture items' OBBs
      for (const other of furniture) {
        if (other.id === item.id) continue;
        const otherOBBs = furnitureOBBs.get(other.id);
        if (!otherOBBs || !clearanceBox.intersectsBox(furnitureBoxes.get(other.id)!)) continue;
        if (otherOBBs.some((obb) => clearanceOBB.intersectsOBB(obb))) {
          const alreadyReported = report.issues.some(
            (i) => i.type === 'clearance-blocked' && i.targetId === other.id
          );
          if (!alreadyReported) {
            report.issues.push({
              type: 'clearance-blocked',
              targetId: other.id,
              message: `Auszugszone vor "${item.name}" (${item.clearanceZoneCm} cm) blockiert durch "${other.name}".`,
              messageKey: 'clearanceBlockedByFurniture',
              messageParams: {
                name: item.name,
                clearanceCm: item.clearanceZoneCm!,
                otherName: other.name,
              },
            });
            report.hasCollision = true;
          }
        }
      }

      // 4b. Check intersection against door swing sectors
      for (const swing of doorSwingEntries) {
        if (!clearanceBox.intersectsBox(swing.box)) continue;
        if (obbIntersectsDoorSector(clearanceOBB, swing.sector)) {
          const alreadyReported = report.issues.some(
            (i) => i.type === 'clearance-blocked' && i.targetId === swing.opening.id
          );
          if (!alreadyReported) {
            report.issues.push({
              type: 'clearance-blocked',
              targetId: swing.opening.id,
              message: `Auszugszone vor "${item.name}" (${item.clearanceZoneCm} cm) blockiert durch Türschwenkbereich.`,
              messageKey: 'clearanceBlockedByDoorSwing',
              messageParams: {
                name: item.name,
                clearanceCm: item.clearanceZoneCm!,
              },
            });
            report.hasCollision = true;
          }
        }
      }

      // 4c. Check intersection against walls
      for (const entry of wallEntries) {
        if (!clearanceBox.intersectsBox(entry.box)) continue;
        if (clearanceOBB.intersectsOBB(entry.obb)) {
          const alreadyReported = report.issues.some(
            (i) => i.type === 'clearance-blocked' && i.targetId === entry.wall.id
          );
          if (!alreadyReported) {
            report.issues.push({
              type: 'clearance-blocked',
              targetId: entry.wall.id,
              message: `Auszugszone vor "${item.name}" (${item.clearanceZoneCm} cm) ragt in Wand hinein.`,
              messageKey: 'clearanceBlockedByWall',
              messageParams: {
                name: item.name,
                clearanceCm: item.clearanceZoneCm!,
              },
            });
            report.hasCollision = true;
          }
        }
      }
    }

    if (roofPlanes.length > 0) {
      const exceedance = checkOBBsAgainstRoofSlopes(
        itemOBBs,
        roofPlanes,
        maxCeilingCm
      );
      if (exceedance) {
        const roundedOverflow = Math.round(exceedance.overflowCm);
        const roundedTop = Math.round(exceedance.topYCm);
        const roundedCeiling = Math.round(exceedance.ceilingYCm);
        report.issues.push({
          type: 'roof-slope-exceeded',
          targetId: exceedance.slopeId,
          overflowCm: Math.round(exceedance.overflowCm * 10) / 10,
          message: `"${item.name}" ragt ${roundedOverflow} cm in die Dachschräge (${roundedTop} cm > ${roundedCeiling} cm).`,
          messageKey: 'roofSlopeExceeded',
          messageParams: {
            name: item.name,
            overflowCm: roundedOverflow,
            topCm: roundedTop,
            ceilingCm: roundedCeiling,
          },
        });
        report.hasCollision = true;
      }
    }

    if (fixtureBoxes.length > 0) {
      for (const fbox of fixtureBoxes) {
        if (doesFurnitureBlockFixture(item, fbox, itemOBBs)) {
          report.issues.push({
            type: 'fixture-blocked',
            targetId: fbox.fixtureId,
            message: formatFixtureCollisionMessage(item.name, fbox.type),
            messageKey: getFixtureCollisionMessageKey(fbox.type),
            messageParams: { name: item.name },
          });
          report.hasCollision = true;
        }
      }
    }

    if (stairEntries.length > 0) {
      for (const stEntry of stairEntries) {
        if (!itemBox.intersectsBox(stEntry.box)) continue;
        if (itemOBBs.some((obb) => obb.intersectsOBB(stEntry.obb))) {
          if (!report.issues.some((i) => i.targetId === stEntry.stairId)) {
            report.issues.push({
              type: 'opening-blocked',
              targetId: stEntry.stairId,
              message: `"${item.name}" blockiert Treppen- / Deckenöffnungsbereich.`,
              messageKey: 'blocksStairOpening',
              messageParams: { name: item.name },
            });
            report.hasCollision = true;
          }
        }
      }
    }

    reports[item.id] = report;
  }

  // 4. Pairwise 3D OBB intersections between furniture items (tests each pair once)
  const nFurniture = furniture.length;
  for (let i = 0; i < nFurniture; i++) {
    const itemA = furniture[i];
    const obbsA = furnitureOBBs.get(itemA.id)!;
    const boxA = furnitureBoxes.get(itemA.id)!;
    for (let j = i + 1; j < nFurniture; j++) {
      const itemB = furniture[j];
      if (!boxA.intersectsBox(furnitureBoxes.get(itemB.id)!)) continue;
      const obbsB = furnitureOBBs.get(itemB.id)!;
      const intersects = obbsA.some((obbA) =>
        obbsB.some((obbB) => obbA.intersectsOBB(obbB))
      );
      if (intersects) {
        reports[itemA.id].issues.push({
          type: 'furniture-intersection',
          targetId: itemB.id,
          message: `Kollidiert mit Möbelstück „${itemB.name}“.`,
          messageKey: 'furnitureIntersection',
          messageParams: { otherName: itemB.name },
        });
        reports[itemB.id].issues.push({
          type: 'furniture-intersection',
          targetId: itemA.id,
          message: `Kollidiert mit Möbelstück „${itemA.name}“.`,
          messageKey: 'furnitureIntersection',
          messageParams: { otherName: itemA.name },
        });
      }
    }
  }

  for (const rep of Object.values(reports)) {
    rep.hasCollision = rep.issues.length > 0;
  }

  return reports;
}
