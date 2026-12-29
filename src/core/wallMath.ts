import type { FlooringType, RoomPolygon } from './types';

export type { FlooringType, RoomPolygon };

export {
  type WallGeometryInfo,
  getWallGeometry,
  setWallLengthCm,
  clampOffsetToWall,
  checkWallFitCm,
  findWallSnap,
  shouldCutawayWall,
  computeFitViewBox,
  snapAngleToOrthogonal,
  snapValueToGrid,
} from './wallGeometry';

export {
  computeFloorPolygons,
  pointInPolygon,
  isPointInRoom,
  applyRoomLabels,
  getInteriorWallIds,
} from './roomPolygons';

export {
  type SplitWallExtras,
  splitWallsAtCorner,
  splitCrossingWalls,
} from './wallTopology';
