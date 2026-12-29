import {
  Corner,
  FurnitureItem,
  RoofSlope,
  Wall,
  WallFixture,
  WallOpening,
} from './types';
import { segmentInteriorIntersection2D } from './geometry2d';
import { getEntityLevelId } from './levels';
import { clampOffsetToWall } from './wallGeometry';

export interface SplitWallExtras {
  fixtures?: WallFixture[];
  roofSlopes?: RoofSlope[];
  furniture?: FurnitureItem[];
}

function reassignOpeningsOnSplit(
  openings: WallOpening[],
  wallId: string,
  secondId: string,
  splitDistCm: number,
  wallLenCm: number
): WallOpening[] {
  const len1 = Math.max(1, splitDistCm);
  const len2 = Math.max(1, wallLenCm - splitDistCm);

  return openings.map((op) => {
    if (op.wallId !== wallId) return op;

    const opStart = Math.max(0, op.offsetFromStartCm);
    const opEnd = opStart + op.widthCm;

    if (opEnd <= splitDistCm) {
      return { ...op, wallId };
    } else if (opStart >= splitDistCm) {
      const rawOffset = Number((opStart - splitDistCm).toFixed(2));
      const widthCm = Number(Math.max(1, Math.min(op.widthCm, len2)).toFixed(2));
      const offsetFromStartCm = Number(
        Math.max(0, Math.min(rawOffset, len2 - widthCm)).toFixed(2)
      );
      return {
        ...op,
        wallId: secondId,
        offsetFromStartCm,
        widthCm,
      };
    } else {
      // Straddles junction: assign to whichever half has the larger share, bounded to that half's length
      const share1 = Math.max(0, splitDistCm - opStart);
      const share2 = Math.max(0, Math.min(opEnd, wallLenCm) - splitDistCm);
      if (share1 >= share2) {
        const widthCm = Number(Math.max(1, Math.min(op.widthCm, len1)).toFixed(2));
        const offsetFromStartCm = Number(
          Math.max(0, Math.min(opStart, len1 - widthCm)).toFixed(2)
        );
        return {
          ...op,
          wallId,
          offsetFromStartCm,
          widthCm,
        };
      } else {
        const widthCm = Number(Math.max(1, Math.min(op.widthCm, len2)).toFixed(2));
        return {
          ...op,
          wallId: secondId,
          offsetFromStartCm: 0,
          widthCm,
        };
      }
    }
  });
}

function reassignFixturesOnSplit(
  fixtures: WallFixture[],
  wallId: string,
  secondId: string,
  splitDistCm: number,
  wallLenCm: number
): WallFixture[] {
  if (fixtures.length === 0) return fixtures;
  const len1 = Math.max(1, splitDistCm);
  const len2 = Math.max(1, wallLenCm - splitDistCm);

  return fixtures.map((fx) => {
    if (fx.wallId !== wallId) return fx;
    const onFirstHalf = fx.offsetFromStartCm < splitDistCm;
    const halfLenCm = onFirstHalf ? len1 : len2;
    const offsetOnHalfCm = onFirstHalf
      ? fx.offsetFromStartCm
      : fx.offsetFromStartCm - splitDistCm;
    const widthCm = Number(Math.min(fx.widthCm, halfLenCm).toFixed(2));
    return {
      ...fx,
      wallId: onFirstHalf ? wallId : secondId,
      widthCm,
      offsetFromStartCm: Number(
        clampOffsetToWall(offsetOnHalfCm, widthCm / 2, halfLenCm).toFixed(2)
      ),
    };
  });
}

function duplicateRoofSlopesOnSplit(
  roofSlopes: RoofSlope[],
  wallId: string,
  secondId: string,
  makeSlopeId: () => string
): RoofSlope[] {
  if (roofSlopes.length === 0) return roofSlopes;
  const next: RoofSlope[] = [];
  for (const rs of roofSlopes) {
    next.push(rs);
    if (rs.wallId === wallId) {
      next.push({
        ...rs,
        id: makeSlopeId(),
        wallId: secondId,
      });
    }
  }
  return next;
}

function reassignSnappedFurnitureOnSplit(
  furniture: FurnitureItem[],
  wallId: string,
  secondId: string,
  start: Corner,
  ux: number,
  uz: number,
  splitDistCm: number
): FurnitureItem[] {
  if (furniture.length === 0) return furniture;
  return furniture.map((item) => {
    if (item.snappedWallId !== wallId) return item;
    const along = (item.x - start.x) * ux + (item.z - start.z) * uz;
    const targetWallId = along < splitDistCm ? wallId : secondId;
    if (targetWallId === item.snappedWallId) return item;
    return {
      ...item,
      snappedWallId: targetWallId,
    };
  });
}

interface WallNetwork {
  walls: Wall[];
  openings: WallOpening[];
  fixtures: WallFixture[];
  roofSlopes: RoofSlope[];
  furniture: FurnitureItem[];
}

function copyWallNetwork(
  walls: Wall[],
  openings: WallOpening[],
  extras?: SplitWallExtras
): WallNetwork {
  return {
    walls: [...walls],
    openings: [...openings],
    fixtures: [...(extras?.fixtures ?? [])],
    roofSlopes: [...(extras?.roofSlopes ?? [])],
    furniture: [...(extras?.furniture ?? [])],
  };
}

/**
 * Splits `network.walls[wallIndex]` at `cornerId`: the first half keeps the wall id, the second
 * half is inserted right after it. Everything attached to the wall moves to the matching half.
 * Updates `network` in place, which must be the caller's own copy.
 */
function splitWallInNetwork(
  network: WallNetwork,
  wallIndex: number,
  cornerId: string,
  split: {
    /** Without a start corner, snapped furniture cannot be assigned and keeps its wall. */
    start: Corner | undefined;
    ux: number;
    uz: number;
    distCm: number;
    wallLenCm: number;
  },
  makeId: (prefix: string) => string
): void {
  const wall = network.walls[wallIndex];
  const { start, ux, uz, distCm, wallLenCm } = split;
  const secondId = makeId('w');
  network.walls.splice(
    wallIndex,
    1,
    { ...wall, endCornerId: cornerId },
    { ...wall, id: secondId, startCornerId: cornerId }
  );
  network.openings = reassignOpeningsOnSplit(
    network.openings,
    wall.id,
    secondId,
    distCm,
    wallLenCm
  );
  network.fixtures = reassignFixturesOnSplit(
    network.fixtures,
    wall.id,
    secondId,
    distCm,
    wallLenCm
  );
  network.roofSlopes = duplicateRoofSlopesOnSplit(
    network.roofSlopes,
    wall.id,
    secondId,
    () => makeId('roof')
  );
  if (start) {
    network.furniture = reassignSnappedFurnitureOnSplit(
      network.furniture,
      wall.id,
      secondId,
      start,
      ux,
      uz,
      distCm
    );
  }
}

/**
 * Splits existing walls at a corner that lands mid-span (T-junction),
 * moving wall openings, fixtures, roof slopes, and snapped furniture
 * to the appropriate half of the split wall.
 * Never mutates input corners, walls, openings, or extras.
 */
export function splitWallsAtCorner(
  corners: Corner[],
  walls: Wall[],
  openings: WallOpening[],
  corner: Corner,
  generateId?: (prefix: string) => string,
  extras?: SplitWallExtras
): {
  corners: Corner[];
  walls: Wall[];
  openings: WallOpening[];
  fixtures: WallFixture[];
  roofSlopes: RoofSlope[];
  furniture: FurnitureItem[];
  didSplit: boolean;
} {
  let currentCorners = corners.map((c) => ({ ...c }));
  let currentCorner = { ...corner };
  const cornerMap = new Map(currentCorners.map((c) => [c.id, c]));
  const network = copyWallNetwork(walls, openings, extras);
  let didSplit = false;
  const makeId = (prefix: string) =>
    generateId
      ? generateId(prefix)
      : `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  const cornerLevelId = getEntityLevelId(currentCorner);
  for (let i = 0; i < network.walls.length; i++) {
    const wall = network.walls[i];
    if (getEntityLevelId(wall) !== cornerLevelId) {
      continue;
    }
    if (wall.startCornerId === currentCorner.id || wall.endCornerId === currentCorner.id) {
      continue;
    }

    const start = cornerMap.get(wall.startCornerId);
    const end = cornerMap.get(wall.endCornerId);
    if (!start || !end) continue;

    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const len = Math.hypot(dx, dz);
    if (len < 10) continue;

    const ux = dx / len;
    const uz = dz / len;
    const vx = currentCorner.x - start.x;
    const vz = currentCorner.z - start.z;

    const t = vx * ux + vz * uz;
    const distPerp = Math.abs(vx * -uz + vz * ux);

    // If corner is within 2 cm of wall centerline and strictly mid-span (>= 5 cm from endpoints)
    if (distPerp <= 2.0 && t >= 5 && t <= len - 5) {
      didSplit = true;
      currentCorner = {
        ...currentCorner,
        x: Number((start.x + t * ux).toFixed(2)),
        z: Number((start.z + t * uz).toFixed(2)),
      };
      currentCorners = currentCorners.map((c) =>
        c.id === currentCorner.id ? currentCorner : c
      );
      cornerMap.set(currentCorner.id, currentCorner);

      splitWallInNetwork(
        network,
        i,
        currentCorner.id,
        { start, ux, uz, distCm: t, wallLenCm: len },
        makeId
      );

      i++;
    }
  }

  return { corners: currentCorners, ...network, didSplit };
}

/**
 * Splits any existing walls crossed strictly mid-span by a newly added wall (X-junction),
 * and splits the new wall into connected segments at each intersection point.
 */
export function splitCrossingWalls(
  corners: Corner[],
  walls: Wall[],
  openings: WallOpening[],
  newWall: Wall,
  generateId: (prefix: string) => string,
  extras?: SplitWallExtras
): {
  corners: Corner[];
  walls: Wall[];
  openings: WallOpening[];
  fixtures: WallFixture[];
  roofSlopes: RoofSlope[];
  furniture: FurnitureItem[];
  createdWallIds: string[];
} {
  const currentCorners = [...corners];
  const network = copyWallNetwork(walls, openings, extras);
  const appendUnsplit = () => {
    network.walls.push(newWall);
    return { corners: currentCorners, ...network, createdWallIds: [newWall.id] };
  };

  const startCorner = currentCorners.find((c) => c.id === newWall.startCornerId);
  const endCorner = currentCorners.find((c) => c.id === newWall.endCornerId);
  if (!startCorner || !endCorner) return appendUnsplit();

  interface CrossingHit {
    wallId: string;
    tNew: number;
    distAlongExistingCm: number;
    x: number;
    z: number;
  }

  const newWallLevelId = getEntityLevelId(newWall);
  const hits: CrossingHit[] = [];
  const cornerMap = new Map(currentCorners.map((c) => [c.id, c]));

  for (const w of network.walls) {
    if (getEntityLevelId(w) !== newWallLevelId) {
      continue;
    }
    if (
      w.startCornerId === newWall.startCornerId ||
      w.startCornerId === newWall.endCornerId ||
      w.endCornerId === newWall.startCornerId ||
      w.endCornerId === newWall.endCornerId
    ) {
      continue;
    }
    const wStart = cornerMap.get(w.startCornerId);
    const wEnd = cornerMap.get(w.endCornerId);
    if (!wStart || !wEnd) continue;

    const hit = segmentInteriorIntersection2D(startCorner, endCorner, wStart, wEnd, 5);
    if (!hit) continue;

    const existingLen = Math.hypot(wEnd.x - wStart.x, wEnd.z - wStart.z);
    hits.push({
      wallId: w.id,
      tNew: hit.t,
      distAlongExistingCm: hit.u * existingLen,
      x: hit.x,
      z: hit.z,
    });
  }

  if (hits.length === 0) return appendUnsplit();

  hits.sort((a, b) => a.tNew - b.tNew);

  const chainCornerIds: string[] = [newWall.startCornerId];

  for (const hit of hits) {
    const existingCorner = currentCorners.find(
      (c) =>
        getEntityLevelId(c) === newWallLevelId &&
        Math.hypot(c.x - hit.x, c.z - hit.z) < 0.5
    );
    const junctionCorner: Corner = existingCorner ?? {
      id: generateId('c'),
      x: hit.x,
      z: hit.z,
      ...(newWall.levelId ? { levelId: newWall.levelId } : {}),
    };
    if (!existingCorner) {
      currentCorners.push(junctionCorner);
      cornerMap.set(junctionCorner.id, junctionCorner);
    }

    if (chainCornerIds[chainCornerIds.length - 1] !== junctionCorner.id) {
      chainCornerIds.push(junctionCorner.id);
    }

    const wallIdx = network.walls.findIndex((w) => w.id === hit.wallId);
    if (wallIdx >= 0) {
      const targetWall = network.walls[wallIdx];
      if (
        targetWall.startCornerId !== junctionCorner.id &&
        targetWall.endCornerId !== junctionCorner.id
      ) {
        const tStart = cornerMap.get(targetWall.startCornerId);
        const tEnd = cornerMap.get(targetWall.endCornerId);
        const dx = tStart && tEnd ? tEnd.x - tStart.x : 1;
        const dz = tStart && tEnd ? tEnd.z - tStart.z : 0;
        const existingLen = Math.max(1, Math.hypot(dx, dz));
        const ux = dx / existingLen;
        const uz = dz / existingLen;
        const splitDistCm =
          tStart
            ? (junctionCorner.x - tStart.x) * ux + (junctionCorner.z - tStart.z) * uz
            : hit.distAlongExistingCm;

        splitWallInNetwork(
          network,
          wallIdx,
          junctionCorner.id,
          { start: tStart, ux, uz, distCm: splitDistCm, wallLenCm: existingLen },
          generateId
        );
      }
    }
  }

  if (chainCornerIds[chainCornerIds.length - 1] !== newWall.endCornerId) {
    chainCornerIds.push(newWall.endCornerId);
  }

  const createdWallIds: string[] = [];
  for (let i = 0; i < chainCornerIds.length - 1; i++) {
    const segId = i === 0 ? newWall.id : generateId('w');
    createdWallIds.push(segId);
    network.walls.push({
      ...newWall,
      id: segId,
      startCornerId: chainCornerIds[i],
      endCornerId: chainCornerIds[i + 1],
    });
  }

  return { corners: currentCorners, ...network, createdWallIds };
}

