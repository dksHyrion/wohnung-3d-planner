import * as THREE from 'three';
import { OBB } from 'three/addons/math/OBB.js';
import {
  checkOBBsAgainstRoofSlopes,
  computeDoorSwingSector,
  computeFurnitureClearanceOBB,
  computeFurnitureOBBs,
  computeOpeningThresholdOBB,
  computeStairObstaclesForLevel,
  computeWallOBB,
  computeWallSegmentOBBs,
  obbIntersectsDoorSector,
  type DoorSwingSector,
  type StairObstacleEntry,
} from './collisionEngine';
import { openingHasSwingArc } from './doorLeaf';
import { DEFAULT_LEVEL_ID } from './levels';
import {
  computeWallFixtureBoxes,
  doesFurnitureBlockFixture,
  type ResolvedWallFixtureBox,
} from './mepFixtures';
import {
  resolveRoofSlopePlanes,
  type RoofSlopePlane,
} from './roofSlopeMath';
import { computeFloorPolygons, isPointInRoom } from './roomPolygons';
import {
  EPSILON_CM,
  type AreaRug,
  type BuildingLevel,
  type Corner,
  type FurnitureItem,
  type FurnitureVisualType,
  type RoofSlope,
  type RoomPolygon,
  type Staircase,
  type Wall,
  type WallFixture,
  type WallOpening,
} from './types';
import { getWallGeometry } from './wallMath';

export const FREE_PLACEMENT_STEP_CM = 20;
export const FREE_PLACEMENT_MAX_CANDIDATES = 400;

export interface FreePlacementItemSpec {
  kind: 'furniture' | 'rug';
  widthCm: number;
  depthCm: number;
  heightCm?: number;
  elevationCm?: number;
  rotationYDeg?: number;
  visual?: FurnitureVisualType;
  hasNightstands?: boolean;
  pose?: 'closed' | 'open';
  clearanceZoneCm?: number;
}

export interface FreePlacementContext {
  corners: Corner[];
  walls: Wall[];
  openings: WallOpening[];
  furniture: FurnitureItem[];
  rugs?: AreaRug[];
  stairs?: Staircase[];
  levels?: BuildingLevel[];
  activeLevelId?: string;
  fixtures?: WallFixture[];
  roofSlopes?: RoofSlope[];
  rooms?: RoomPolygon[];
  selectedRoomId?: string | null;
  stepCm?: number;
  maxCandidates?: number;
}

export interface FreePlacementResult {
  x: number;
  z: number;
  rotationYDeg: number;
  found: boolean;
  roomId: string | null;
  candidatesTested: number;
}

interface BoundedOBB {
  obb: OBB;
  box: THREE.Box3;
}

function obbEnclosingBox(obbs: OBB[]): THREE.Box3 {
  const box = new THREE.Box3();
  for (const obb of obbs) {
    const e = obb.rotation.elements;
    const h = obb.halfSize;
    const ex = Math.abs(e[0]) * h.x + Math.abs(e[3]) * h.y + Math.abs(e[6]) * h.z;
    const ey = Math.abs(e[1]) * h.x + Math.abs(e[4]) * h.y + Math.abs(e[7]) * h.z;
    const ez = Math.abs(e[2]) * h.x + Math.abs(e[5]) * h.y + Math.abs(e[8]) * h.z;
    box.expandByPoint(
      new THREE.Vector3(obb.center.x - ex, obb.center.y - ey, obb.center.z - ez)
    );
    box.expandByPoint(
      new THREE.Vector3(obb.center.x + ex, obb.center.y + ey, obb.center.z + ez)
    );
  }
  return box.expandByScalar(0.01);
}

function computeRugOBB(
  x: number,
  z: number,
  widthCm: number,
  depthCm: number,
  rotationYDeg = 0
): OBB {
  const rotRad = THREE.MathUtils.degToRad(rotationYDeg);
  const rotMatrix = new THREE.Matrix4().makeRotationY(rotRad);
  const basis = new THREE.Matrix3().setFromMatrix4(rotMatrix);
  return new OBB(
    new THREE.Vector3(x, 1, z),
    new THREE.Vector3(
      Math.max(0.5, widthCm / 2 - EPSILON_CM),
      1,
      Math.max(0.5, depthCm / 2 - EPSILON_CM)
    ),
    basis
  );
}

function selectTargetRoom(
  rooms: RoomPolygon[],
  selectedRoomId?: string | null
): RoomPolygon | null {
  if (rooms.length === 0) return null;
  if (selectedRoomId) {
    const selected = rooms.find((r) => r.id === selectedRoomId);
    if (selected) return selected;
  }
  let largest = rooms[0];
  let largestArea = largest.netAreaSqM ?? largest.areaSqM;
  for (let i = 1; i < rooms.length; i++) {
    const area = rooms[i].netAreaSqM ?? rooms[i].areaSqM;
    if (area > largestArea) {
      largest = rooms[i];
      largestArea = area;
    }
  }
  return largest;
}

function generateRingOffsets(ring: number): Array<{ ix: number; iz: number }> {
  if (ring === 0) return [{ ix: 0, iz: 0 }];
  const offsets: Array<{ ix: number; iz: number }> = [];
  for (let ix = -ring; ix <= ring; ix++) {
    for (let iz = -ring; iz <= ring; iz++) {
      if (Math.max(Math.abs(ix), Math.abs(iz)) === ring) {
        offsets.push({ ix, iz });
      }
    }
  }
  // Visit closer points (cardinal axes) before diagonals, deterministic tie-break
  offsets.sort((a, b) => {
    const da = a.ix * a.ix + a.iz * a.iz;
    const db = b.ix * b.ix + b.iz * b.iz;
    if (da !== db) return da - db;
    if (a.iz !== b.iz) return a.iz - b.iz;
    return a.ix - b.ix;
  });
  return offsets;
}

function computeCornersFallback(corners: Corner[]): { x: number; z: number } {
  if (corners.length === 0) return { x: 200, z: 200 };
  const sumX = corners.reduce((acc, c) => acc + c.x, 0);
  const sumZ = corners.reduce((acc, c) => acc + c.z, 0);
  return {
    x: Math.round(sumX / corners.length),
    z: Math.round(sumZ / corners.length),
  };
}

/**
 * Finds the first collision-free placement for a new furniture item or rug inside
 * the selected room (or the largest room on the active level), searching outward
 * from the room centroid in concentric rings of 20 cm (up to 400 candidates per
 * orientation).
 *
 * Priority order:
 * 1. base rotation (0°) with zero collisions (body + clearance zones)
 * 2. +90° rotation with zero collisions (body + clearance zones)
 * 3. base rotation (0°) without body collisions (clearance fallback)
 * 4. +90° rotation without body collisions (clearance fallback)
 * 5. room centroid fallback
 *
 * Precomputes all obstacle OBBs and door swing sectors once rather than re-evaluating
 * the full floorplan per candidate.
 */
export function findFreePlacement(
  item: FreePlacementItemSpec,
  context: FreePlacementContext
): FreePlacementResult {
  const stepCm = Math.max(1, context.stepCm ?? FREE_PLACEMENT_STEP_CM);
  const maxCandidates = Math.max(
    1,
    context.maxCandidates ?? FREE_PLACEMENT_MAX_CANDIDATES
  );

  const rooms =
    context.rooms ?? computeFloorPolygons(context.corners, context.walls);
  const targetRoom = selectTargetRoom(rooms, context.selectedRoomId);
  const origin = targetRoom
    ? {
        x: Number(targetRoom.centroid.x.toFixed(1)),
        z: Number(targetRoom.centroid.z.toFixed(1)),
      }
    : computeCornersFallback(context.corners);

  const cornerMap = new Map(context.corners.map((c) => [c.id, c]));
  const wallMap = new Map(context.walls.map((w) => [w.id, w]));

  // Precompute wall obstacles once
  const wallObstacles: BoundedOBB[] = [];
  const openingThresholdObstacles: BoundedOBB[] = [];
  if (item.kind === 'rug') {
    for (const wall of context.walls) {
      const start = cornerMap.get(wall.startCornerId);
      const end = cornerMap.get(wall.endCornerId);
      if (!start || !end) continue;
      if (getWallGeometry(start, end).lengthCm < 1) continue;
      const obb = computeWallOBB(start, end, wall, EPSILON_CM);
      wallObstacles.push({ obb, box: obbEnclosingBox([obb]) });
    }
  } else {
    const openingsByWall = new Map<string, WallOpening[]>();
    for (const op of context.openings) {
      const list = openingsByWall.get(op.wallId);
      if (list) list.push(op);
      else openingsByWall.set(op.wallId, [op]);
    }
    for (const wall of context.walls) {
      const start = cornerMap.get(wall.startCornerId);
      const end = cornerMap.get(wall.endCornerId);
      if (!start || !end) continue;
      if (getWallGeometry(start, end).lengthCm < 1) continue;
      const wallOpenings = openingsByWall.get(wall.id) ?? [];
      const segOBBs = computeWallSegmentOBBs(
        start,
        end,
        wall,
        wallOpenings,
        EPSILON_CM
      );
      for (const obb of segOBBs) {
        wallObstacles.push({ obb, box: obbEnclosingBox([obb]) });
      }
    }
    for (const op of context.openings) {
      if (op.type === 'passage') continue;
      const wall = wallMap.get(op.wallId);
      if (!wall) continue;
      const start = cornerMap.get(wall.startCornerId);
      const end = cornerMap.get(wall.endCornerId);
      if (!start || !end) continue;
      const obb = computeOpeningThresholdOBB(start, end, wall, op, EPSILON_CM);
      if (obb) {
        openingThresholdObstacles.push({ obb, box: obbEnclosingBox([obb]) });
      }
    }
  }

  // Precompute furniture / rug obstacles, clearance zones, door swing sectors,
  // stairs, MEP fixtures, and roof slopes once
  const entityObstacles: BoundedOBB[] = [];
  const existingClearanceObstacles: BoundedOBB[] = [];
  const doorSwingSectors: DoorSwingSector[] = [];
  let stairObstacles: StairObstacleEntry[] = [];
  const fixtureObstacles: Array<{ fbox: ResolvedWallFixtureBox; box: THREE.Box3 }> = [];
  let roofPlanes: RoofSlopePlane[] = [];
  const maxCeilingCm =
    context.walls.length > 0
      ? Math.max(250, ...context.walls.map((w) => w.heightCm))
      : 250;

  if (item.kind === 'rug') {
    for (const otherRug of context.rugs ?? []) {
      const obb = computeRugOBB(
        otherRug.x,
        otherRug.z,
        otherRug.widthCm,
        otherRug.depthCm,
        otherRug.rotationYDeg ?? 0
      );
      entityObstacles.push({ obb, box: obbEnclosingBox([obb]) });
    }
  } else {
    for (const existing of context.furniture) {
      const obbs = computeFurnitureOBBs(existing, EPSILON_CM);
      for (const obb of obbs) {
        entityObstacles.push({ obb, box: obbEnclosingBox([obb]) });
      }
      const clearanceOBB = computeFurnitureClearanceOBB(existing, EPSILON_CM);
      if (clearanceOBB) {
        existingClearanceObstacles.push({
          obb: clearanceOBB,
          box: obbEnclosingBox([clearanceOBB]),
        });
      }
    }
    for (const op of context.openings) {
      if (!openingHasSwingArc(op.type)) continue;
      const wall = wallMap.get(op.wallId);
      if (!wall) continue;
      const start = cornerMap.get(wall.startCornerId);
      const end = cornerMap.get(wall.endCornerId);
      if (!start || !end) continue;
      const sector = computeDoorSwingSector(start, end, wall, op);
      if (sector) doorSwingSectors.push(sector);
    }
    if ((context.stairs?.length ?? 0) > 0) {
      const activeLevelId =
        context.activeLevelId ??
        context.corners[0]?.levelId ??
        context.walls[0]?.levelId ??
        context.levels?.[0]?.id ??
        DEFAULT_LEVEL_ID;
      stairObstacles = computeStairObstaclesForLevel(
        { levels: context.levels, stairs: context.stairs },
        activeLevelId
      );
    }
    if ((context.fixtures?.length ?? 0) > 0) {
      const resolvedFixtures = computeWallFixtureBoxes(
        context.corners,
        context.walls,
        context.fixtures,
        rooms
      );
      for (const fbox of resolvedFixtures) {
        fixtureObstacles.push({
          fbox,
          box: obbEnclosingBox(
            fbox.clearanceZoneObb ? [fbox.obb, fbox.clearanceZoneObb] : [fbox.obb]
          ),
        });
      }
    }
    if ((context.roofSlopes?.length ?? 0) > 0) {
      roofPlanes = resolveRoofSlopePlanes(
        context.corners,
        context.walls,
        context.roofSlopes,
        rooms
      );
    }
  }

  const hasClearanceConstraints =
    item.kind === 'furniture' &&
    (existingClearanceObstacles.length > 0 ||
      Boolean(item.clearanceZoneCm && item.clearanceZoneCm > 0));

  const evaluateAt = (
    cx: number,
    cz: number,
    rotationYDeg: number
  ): 'free' | 'body-only' | 'blocked' => {
    if (item.kind === 'rug') {
      const candOBB = computeRugOBB(
        cx,
        cz,
        item.widthCm,
        item.depthCm,
        rotationYDeg
      );
      const candBox = obbEnclosingBox([candOBB]);
      for (const wallEntry of wallObstacles) {
        if (!candBox.intersectsBox(wallEntry.box)) continue;
        if (candOBB.intersectsOBB(wallEntry.obb)) return 'blocked';
      }
      for (const rugEntry of entityObstacles) {
        if (!candBox.intersectsBox(rugEntry.box)) continue;
        if (candOBB.intersectsOBB(rugEntry.obb)) return 'blocked';
      }
      return 'free';
    }

    const probeItem: FurnitureItem = {
      id: '__placement_probe__',
      name: '',
      category: 'custom',
      widthCm: Math.max(1, item.widthCm),
      depthCm: Math.max(1, item.depthCm),
      heightCm: Math.max(1, item.heightCm ?? 80),
      elevationCm: Math.max(0, item.elevationCm ?? 0),
      x: cx,
      z: cz,
      rotationYDeg,
      color: '#000000',
      visual: item.visual,
      hasNightstands: item.hasNightstands,
      pose: item.pose,
      clearanceZoneCm: item.clearanceZoneCm,
    };

    const candOBBs = computeFurnitureOBBs(probeItem, EPSILON_CM);
    const candBox = obbEnclosingBox(candOBBs);

    for (const wallEntry of wallObstacles) {
      if (!candBox.intersectsBox(wallEntry.box)) continue;
      if (candOBBs.some((obb) => obb.intersectsOBB(wallEntry.obb))) {
        return 'blocked';
      }
    }

    for (const opEntry of openingThresholdObstacles) {
      if (!candBox.intersectsBox(opEntry.box)) continue;
      if (candOBBs.some((obb) => obb.intersectsOBB(opEntry.obb))) {
        return 'blocked';
      }
    }

    for (const furnEntry of entityObstacles) {
      if (!candBox.intersectsBox(furnEntry.box)) continue;
      if (candOBBs.some((obb) => obb.intersectsOBB(furnEntry.obb))) {
        return 'blocked';
      }
    }

    for (const sector of doorSwingSectors) {
      if (candOBBs.some((obb) => obbIntersectsDoorSector(obb, sector))) {
        return 'blocked';
      }
    }

    if (
      roofPlanes.length > 0 &&
      checkOBBsAgainstRoofSlopes(candOBBs, roofPlanes, maxCeilingCm) !== null
    ) {
      return 'blocked';
    }

    for (const fxEntry of fixtureObstacles) {
      if (!candBox.intersectsBox(fxEntry.box)) continue;
      if (doesFurnitureBlockFixture(probeItem, fxEntry.fbox, candOBBs)) {
        return 'blocked';
      }
    }

    for (const stEntry of stairObstacles) {
      if (!candBox.intersectsBox(stEntry.box)) continue;
      if (candOBBs.some((obb) => obb.intersectsOBB(stEntry.obb))) {
        return 'blocked';
      }
    }

    if (!hasClearanceConstraints) {
      return 'free';
    }

    // Check candidate body against existing furniture clearance zones
    for (const clearanceEntry of existingClearanceObstacles) {
      if (!candBox.intersectsBox(clearanceEntry.box)) continue;
      if (candOBBs.some((obb) => obb.intersectsOBB(clearanceEntry.obb))) {
        return 'body-only';
      }
    }

    // Check candidate's own clearance zone against walls, furniture, and door swings
    const candClearanceOBB = computeFurnitureClearanceOBB(probeItem, EPSILON_CM);
    if (candClearanceOBB) {
      const candClearanceBox = obbEnclosingBox([candClearanceOBB]);
      for (const wallEntry of wallObstacles) {
        if (!candClearanceBox.intersectsBox(wallEntry.box)) continue;
        if (candClearanceOBB.intersectsOBB(wallEntry.obb)) {
          return 'body-only';
        }
      }
      for (const furnEntry of entityObstacles) {
        if (!candClearanceBox.intersectsBox(furnEntry.box)) continue;
        if (candClearanceOBB.intersectsOBB(furnEntry.obb)) {
          return 'body-only';
        }
      }
      for (const sector of doorSwingSectors) {
        if (obbIntersectsDoorSector(candClearanceOBB, sector)) {
          return 'body-only';
        }
      }
    }

    return 'free';
  };

  let minX = -Infinity;
  let maxX = Infinity;
  let minZ = -Infinity;
  let maxZ = Infinity;
  let maxRing = Math.ceil(Math.sqrt(maxCandidates) / 2) + 1;

  if (targetRoom) {
    minX = Infinity;
    maxX = -Infinity;
    minZ = Infinity;
    maxZ = -Infinity;
    for (const c of targetRoom.corners) {
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.z < minZ) minZ = c.z;
      if (c.z > maxZ) maxZ = c.z;
    }
    const maxSpan = Math.max(
      origin.x - minX,
      maxX - origin.x,
      origin.z - minZ,
      maxZ - origin.z
    );
    maxRing = Math.ceil(maxSpan / stepCm);
  }

  const baseRotation = item.rotationYDeg ?? 0;
  const altRotation = (((baseRotation + 90) % 360) + 360) % 360;

  const searchOrientation = (
    rotationYDeg: number
  ): {
    free: { x: number; z: number } | null;
    bodyOnly: { x: number; z: number } | null;
    tested: number;
  } => {
    let tested = 0;
    let firstBodyOnly: { x: number; z: number } | null = null;

    for (let ring = 0; ring <= maxRing; ring++) {
      const offsets = generateRingOffsets(ring);
      for (const { ix, iz } of offsets) {
        const cx = Number((origin.x + ix * stepCm).toFixed(1));
        const cz = Number((origin.z + iz * stepCm).toFixed(1));

        if (targetRoom) {
          if (cx < minX || cx > maxX || cz < minZ || cz > maxZ) continue;
          if (!isPointInRoom(cx, cz, targetRoom)) continue;
        }

        if (tested >= maxCandidates) {
          return { free: null, bodyOnly: firstBodyOnly, tested };
        }

        tested++;
        const status = evaluateAt(cx, cz, rotationYDeg);
        if (status === 'free') {
          return { free: { x: cx, z: cz }, bodyOnly: firstBodyOnly, tested };
        }
        if (status === 'body-only' && firstBodyOnly === null) {
          firstBodyOnly = { x: cx, z: cz };
        }
      }
    }

    return { free: null, bodyOnly: firstBodyOnly, tested };
  };

  const pass0 = searchOrientation(baseRotation);
  if (pass0.free) {
    return {
      x: pass0.free.x,
      z: pass0.free.z,
      rotationYDeg: baseRotation,
      found: true,
      roomId: targetRoom?.id ?? null,
      candidatesTested: pass0.tested,
    };
  }

  const pass90 = searchOrientation(altRotation);
  const totalTested = pass0.tested + pass90.tested;

  if (pass90.free) {
    return {
      x: pass90.free.x,
      z: pass90.free.z,
      rotationYDeg: altRotation,
      found: true,
      roomId: targetRoom?.id ?? null,
      candidatesTested: totalTested,
    };
  }

  if (pass0.bodyOnly) {
    return {
      x: pass0.bodyOnly.x,
      z: pass0.bodyOnly.z,
      rotationYDeg: baseRotation,
      found: true,
      roomId: targetRoom?.id ?? null,
      candidatesTested: totalTested,
    };
  }

  if (pass90.bodyOnly) {
    return {
      x: pass90.bodyOnly.x,
      z: pass90.bodyOnly.z,
      rotationYDeg: altRotation,
      found: true,
      roomId: targetRoom?.id ?? null,
      candidatesTested: totalTested,
    };
  }

  return {
    x: origin.x,
    z: origin.z,
    rotationYDeg: baseRotation,
    found: false,
    roomId: targetRoom?.id ?? null,
    candidatesTested: totalTested,
  };
}
