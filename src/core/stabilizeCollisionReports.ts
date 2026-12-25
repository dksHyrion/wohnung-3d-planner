import type { CollisionIssue, FurnitureCollisionReport } from './types';

function messageParamsEqual(
  a?: Record<string, string | number>,
  b?: Record<string, string | number>
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(b, key) || !Object.is(a[key], b[key])) {
      return false;
    }
  }
  return true;
}

function collisionIssuesEqual(a: CollisionIssue, b: CollisionIssue): boolean {
  return (
    a.type === b.type &&
    a.message === b.message &&
    a.messageKey === b.messageKey &&
    messageParamsEqual(a.messageParams, b.messageParams) &&
    Object.is(a.overflowCm, b.overflowCm) &&
    a.targetId === b.targetId
  );
}

/**
 * Deep structural equality check for two FurnitureCollisionReport objects.
 */
export function collisionReportsEqual(
  a: FurnitureCollisionReport,
  b: FurnitureCollisionReport
): boolean {
  if (a === b) return true;
  if (
    a.furnitureId !== b.furnitureId ||
    a.hasCollision !== b.hasCollision ||
    !Object.is(a.clearancesCm.leftCm, b.clearancesCm.leftCm) ||
    !Object.is(a.clearancesCm.rightCm, b.clearancesCm.rightCm) ||
    a.issues.length !== b.issues.length
  ) {
    return false;
  }
  for (let i = 0; i < a.issues.length; i++) {
    if (!collisionIssuesEqual(a.issues[i], b.issues[i])) {
      return false;
    }
  }
  return true;
}

/**
 * Preserves object references for unchanged furniture collision reports, and
 * returns the previous collection reference itself when all entries match.
 */
export function stabilizeCollisionReports(
  prev: Record<string, FurnitureCollisionReport>,
  next: Record<string, FurnitureCollisionReport>
): Record<string, FurnitureCollisionReport> {
  if (prev === next) return prev;
  const prevKeys = Object.keys(prev);
  const nextKeys = Object.keys(next);

  let anyChanged = prevKeys.length !== nextKeys.length;
  const stabilized: Record<string, FurnitureCollisionReport> = {};

  for (const key of nextKeys) {
    const nextReport = next[key];
    const prevReport = Object.prototype.hasOwnProperty.call(prev, key)
      ? prev[key]
      : undefined;
    if (prevReport && collisionReportsEqual(prevReport, nextReport)) {
      stabilized[key] = prevReport;
    } else {
      stabilized[key] = nextReport;
      anyChanged = true;
    }
  }

  return anyChanged ? stabilized : prev;
}
