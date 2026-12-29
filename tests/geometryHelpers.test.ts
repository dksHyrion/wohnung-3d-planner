import { describe, expect, it } from 'vitest';
import { boundsOfPointsXZ, normalizeDeg360 } from '../src/core/geometry2d';
import { createDefaultLevel, resolveLevelElevationCm } from '../src/core/levels';
import { clampOffsetToWall } from '../src/core/wallGeometry';

describe('boundsOfPointsXZ', () => {
  it('spans all points', () => {
    expect(
      boundsOfPointsXZ([
        { x: 3, z: -2 },
        { x: -1, z: 7 },
        { x: 2, z: 0 },
      ])
    ).toEqual({ minX: -1, maxX: 3, minZ: -2, maxZ: 7 });
  });

  it('returns inverted infinite bounds without points, so callers pick their own fallback', () => {
    expect(boundsOfPointsXZ([])).toEqual({
      minX: Infinity,
      maxX: -Infinity,
      minZ: Infinity,
      maxZ: -Infinity,
    });
  });
});

describe('normalizeDeg360', () => {
  it.each([
    [0, 0],
    [360, 0],
    [-90, 270],
    [725, 5],
    [-725, 355],
  ])('maps %s° to %s°', (input, expected) => {
    expect(normalizeDeg360(input)).toBe(expected);
  });
});

describe('clampOffsetToWall', () => {
  it.each([
    ['keeps a centre that fits', 100, 20, 300, 100],
    ['pulls it back from the wall end', 295, 20, 300, 280],
    ['pushes it away from the wall start', 5, 20, 300, 20],
    ['uses the half width when the fixture is wider than the wall', 40, 150, 100, 150],
  ])('%s', (_name, offset, halfWidth, wallLength, expected) => {
    expect(clampOffsetToWall(offset, halfWidth, wallLength)).toBe(expected);
  });
});

describe('resolveLevelElevationCm', () => {
  const ground = createDefaultLevel();
  const upper = { ...ground, id: 'level-1', index: 1, elevationCm: 270 };

  it("prefers the entity's level, then the active level, then the first one", () => {
    expect(resolveLevelElevationCm([ground, upper], 'level-1', ground.id)).toBe(270);
    expect(resolveLevelElevationCm([ground, upper], 'gone', 'level-1')).toBe(270);
    expect(resolveLevelElevationCm([upper], 'gone', 'gone too')).toBe(270);
    expect(resolveLevelElevationCm([], 'gone', 'gone too')).toBe(0);
  });
});
