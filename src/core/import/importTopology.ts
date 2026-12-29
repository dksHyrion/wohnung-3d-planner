import { boundsOfPointsXZ } from '../geometry2d';
import { EPSILON_CM, type Corner, type Point2D, type Wall } from '../types';
import { splitCrossingWalls } from '../wallMath';

export const WALL_QUAD_MIN_THICKNESS_CM = 5;
export const WALL_QUAD_MAX_THICKNESS_CM = 45;
export const WALL_QUAD_MIN_ASPECT_RATIO = 2;

export interface RawWallSegment {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  thicknessCm?: number;
  heightCm?: number;
}

function normalizeClosedPolygonPoints(
  pts: Point2D[],
  closed: boolean
): { points: Point2D[]; isClosed: boolean } {
  const deduped: Point2D[] = [];
  for (const p of pts) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
    const prev = deduped[deduped.length - 1];
    if (prev && Math.hypot(p.x - prev.x, p.z - prev.z) < EPSILON_CM) {
      continue;
    }
    deduped.push(p);
  }
  let isClosed = closed;
  if (deduped.length >= 2) {
    const first = deduped[0];
    const last = deduped[deduped.length - 1];
    if (Math.hypot(first.x - last.x, first.z - last.z) < EPSILON_CM) {
      deduped.pop();
      isClosed = true;
    }
  }
  return { points: deduped, isClosed };
}

function evaluateWallQuadPair(
  uStart: Point2D,
  uEnd: Point2D,
  vStart: Point2D,
  vEnd: Point2D,
  allowMiteredStub: boolean
): RawWallSegment | null {
  const uxRaw = uEnd.x - uStart.x;
  const uzRaw = uEnd.z - uStart.z;
  const lu = Math.hypot(uxRaw, uzRaw);

  const vxRaw = vEnd.x - vStart.x;
  const vzRaw = vEnd.z - vStart.z;
  const lv = Math.hypot(vxRaw, vzRaw);

  if (lu < 1e-3 || lv < 1e-3) return null;

  const ux = uxRaw / lu;
  const uz = uzRaw / lu;
  const vx = vxRaw / lv;
  const vz = vzRaw / lv;

  // Opposite cyclic edges of a wall quad run anti-parallel (~180° apart)
  const dot = ux * vx + uz * vz;
  if (dot > -0.985) return null;

  // Perpendicular distance between the two parallel wall faces = wall thickness
  const nx = -uz;
  const nz = ux;
  const d1 = (vStart.x - uStart.x) * nx + (vStart.z - uStart.z) * nz;
  const d2 = (vEnd.x - uStart.x) * nx + (vEnd.z - uStart.z) * nz;
  if (d1 * d2 <= 0) return null;

  const thickness = (Math.abs(d1) + Math.abs(d2)) / 2;
  if (
    thickness < WALL_QUAD_MIN_THICKNESS_CM - EPSILON_CM ||
    thickness > WALL_QUAD_MAX_THICKNESS_CM + EPSILON_CM
  ) {
    return null;
  }
  if (Math.abs(Math.abs(d1) - Math.abs(d2)) > Math.max(1.5, thickness * 0.15)) {
    return null;
  }

  // Endcap lengths (can be diagonal at mitered corners, e.g., thickness * sqrt(2) at 45°)
  const end1Len = Math.hypot(uStart.x - vEnd.x, uStart.z - vEnd.z);
  const end2Len = Math.hypot(uEnd.x - vStart.x, uEnd.z - vStart.z);
  const maxEndLen = Math.max(thickness * 3, WALL_QUAD_MAX_THICKNESS_CM * 2.5);
  if (end1Len > maxEndLen || end2Len > maxEndLen) return null;

  const startMidX = (uStart.x + vEnd.x) / 2;
  const startMidZ = (uStart.z + vEnd.z) / 2;
  const endMidX = (uEnd.x + vStart.x) / 2;
  const endMidZ = (uEnd.z + vStart.z) / 2;

  const dx = endMidX - startMidX;
  const dz = endMidZ - startMidZ;
  if (dx * ux + dz * uz <= 0) return null;

  const centerLen = Math.hypot(dx, dz);
  const effectiveLen = Math.max(centerLen, lu, lv);
  const minAspect = allowMiteredStub ? 1.2 : WALL_QUAD_MIN_ASPECT_RATIO;
  if (effectiveLen < thickness * minAspect - EPSILON_CM) {
    return null;
  }
  if (allowMiteredStub && centerLen < 10) {
    return null;
  }

  return {
    x1: Number(startMidX.toFixed(2)),
    z1: Number(startMidZ.toFixed(2)),
    x2: Number(endMidX.toFixed(2)),
    z2: Number(endMidZ.toFixed(2)),
    thicknessCm: Number(thickness.toFixed(2)),
  };
}

function areOppositeEdgesAntiParallel(
  uStart: Point2D,
  uEnd: Point2D,
  vStart: Point2D,
  vEnd: Point2D
): boolean {
  const lu = Math.hypot(uEnd.x - uStart.x, uEnd.z - uStart.z);
  const lv = Math.hypot(vEnd.x - vStart.x, vEnd.z - vStart.z);
  if (lu < 1e-3 || lv < 1e-3) return false;
  const dot =
    ((uEnd.x - uStart.x) / lu) * ((vEnd.x - vStart.x) / lv) +
    ((uEnd.z - uStart.z) / lu) * ((vEnd.z - vStart.z) / lv);
  return dot <= -0.985;
}

/**
 * Collapses a closed wall-outline quadrilateral (straight or mitered ends) whose
 * thickness is 5..45 cm and length >= 2 * thickness (or a mitered trapezoidal wall stub)
 * into a single centerline wall segment.
 */
export function tryCollapseWallQuad(pts: Point2D[]): RawWallSegment | null {
  const { points } = normalizeClosedPolygonPoints(pts, true);
  if (points.length !== 4) return null;

  const [p0, p1, p2, p3] = points;
  const pairAParallel = areOppositeEdgesAntiParallel(p0, p1, p2, p3);
  const pairBParallel = areOppositeEdgesAntiParallel(p1, p2, p3, p0);
  const isMiteredTrapezoid = pairAParallel !== pairBParallel;

  if (pairAParallel) {
    const pairA = evaluateWallQuadPair(p0, p1, p2, p3, isMiteredTrapezoid);
    if (pairA) return pairA;
  }
  if (pairBParallel) {
    return evaluateWallQuadPair(p1, p2, p3, p0, isMiteredTrapezoid);
  }
  return null;
}

/**
 * Converts a polyline or closed polygon into raw wall segments.
 * Closed 4-vertex wall outlines collapse to a single centerline wall with thickness;
 * all other polylines/polygons emit their individual edges.
 */
export function extractWallSegmentsFromPolygon(
  pts: Point2D[],
  closed: boolean
): RawWallSegment[] {
  const { points, isClosed } = normalizeClosedPolygonPoints(pts, closed);
  if (points.length < 2) return [];

  if (isClosed && points.length === 4) {
    const collapsed = tryCollapseWallQuad(points);
    if (collapsed) return [collapsed];
  }

  const segments: RawWallSegment[] = [];
  for (let k = 0; k + 1 < points.length; k++) {
    segments.push({
      x1: points[k].x,
      z1: points[k].z,
      x2: points[k + 1].x,
      z2: points[k + 1].z,
    });
  }
  if (isClosed && points.length >= 3) {
    segments.push({
      x1: points[points.length - 1].x,
      z1: points[points.length - 1].z,
      x2: points[0].x,
      z2: points[0].z,
    });
  }
  return segments;
}

export interface BuildWallGraphOptions {
  weldToleranceCm?: number;
  minWallLengthCm?: number;
  defaultThicknessCm?: number;
  defaultHeightCm?: number;
  paddingCm?: number;
  preserveCoordinates?: boolean;
}

export function buildWallGraphFromSegments(
  segments: RawWallSegment[],
  options: BuildWallGraphOptions = {}
): { corners: Corner[]; walls: Wall[] } {
  const weldTol = options.weldToleranceCm ?? 5;
  const minLen = options.minWallLengthCm ?? 10;
  const defaultThickness = options.defaultThicknessCm ?? 15;
  const defaultHeight = options.defaultHeightCm ?? 250;
  const paddingCm = options.paddingCm ?? 50;

  const corners: Corner[] = [];
  let cornerSeq = 1;

  const findOrCreateCorner = (x: number, z: number): string => {
    let bestIdx = -1;
    let bestDist = weldTol;
    for (let i = 0; i < corners.length; i++) {
      const d = Math.hypot(corners[i].x - x, corners[i].z - z);
      if (d <= bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      return corners[bestIdx].id;
    }
    const id = `imp-c-${cornerSeq++}`;
    corners.push({
      id,
      x: Number(x.toFixed(2)),
      z: Number(z.toFixed(2)),
    });
    return id;
  };

  const walls: Wall[] = [];
  const edgeKeys = new Set<string>();
  let wallSeq = 1;

  for (const seg of segments) {
    if (
      !Number.isFinite(seg.x1) ||
      !Number.isFinite(seg.z1) ||
      !Number.isFinite(seg.x2) ||
      !Number.isFinite(seg.z2)
    ) {
      continue;
    }
    const len = Math.hypot(seg.x2 - seg.x1, seg.z2 - seg.z1);
    if (len < minLen) continue;

    const startId = findOrCreateCorner(seg.x1, seg.z1);
    const endId = findOrCreateCorner(seg.x2, seg.z2);
    if (startId === endId) continue;

    const cStart = corners.find((c) => c.id === startId)!;
    const cEnd = corners.find((c) => c.id === endId)!;
    if (Math.hypot(cEnd.x - cStart.x, cEnd.z - cStart.z) < minLen) continue;

    const pairKey = startId < endId ? `${startId}|${endId}` : `${endId}|${startId}`;
    if (edgeKeys.has(pairKey)) continue;
    edgeKeys.add(pairKey);

    walls.push({
      id: `imp-w-${wallSeq++}`,
      startCornerId: startId,
      endCornerId: endId,
      thicknessCm: Math.max(5, seg.thicknessCm ?? defaultThickness),
      heightCm: Math.max(50, seg.heightCm ?? defaultHeight),
    });
  }

  // Remove orphaned corners
  const usedCornerIds = new Set<string>();
  for (const w of walls) {
    usedCornerIds.add(w.startCornerId);
    usedCornerIds.add(w.endCornerId);
  }
  let cleanCorners = corners.filter((c) => usedCornerIds.has(c.id));

  if (!options.preserveCoordinates && cleanCorners.length > 0) {
    const { minX, minZ } = boundsOfPointsXZ(cleanCorners);
    const shiftX = paddingCm - minX;
    const shiftZ = paddingCm - minZ;
    cleanCorners = cleanCorners.map((c) => ({
      ...c,
      x: Number((c.x + shiftX).toFixed(2)),
      z: Number((c.z + shiftZ).toFixed(2)),
    }));
  }

  let accCorners = cleanCorners;
  let accWalls: Wall[] = [];
  let splitSeq = 1;
  const makeSplitId = (prefix: string) => `imp-${prefix}-x${splitSeq++}`;

  for (const w of walls) {
    const res = splitCrossingWalls(accCorners, accWalls, [], w, makeSplitId);
    accCorners = res.corners;
    accWalls = res.walls;
  }

  return {
    corners: accCorners,
    walls: accWalls,
  };
}
