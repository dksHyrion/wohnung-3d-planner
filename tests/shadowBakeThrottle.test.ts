import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  ShadowBakeThrottle,
  computeFloorShadowSignature,
  computePlinthShadowSignature,
} from '../src/core/shadowBakeThrottle';
import {
  collisionReportsEqual,
  stabilizeCollisionReports,
} from '../src/core/stabilizeCollisionReports';
import type {
  AreaRug,
  BuildingLevel,
  Corner,
  FurnitureCollisionReport,
  FurnitureItem,
  RoofSlope,
  Staircase,
  Wall,
  WallFixture,
  WallOpening,
} from '../src/core/types';
import { useFloorplanStore } from '../src/store/useFloorplanStore';

function makeFurniture(overrides: Partial<FurnitureItem> = {}): FurnitureItem {
  return {
    id: 'f-1',
    name: 'Sofa',
    category: 'living',
    widthCm: 200,
    heightCm: 80,
    depthCm: 90,
    x: 200,
    z: 200,
    elevationCm: 0,
    rotationYDeg: 0,
    color: '#78716c',
    visual: 'sofa',
    levelId: 'level-0',
    ...overrides,
  };
}

function makeReport(
  furnitureId: string,
  overrides: Partial<FurnitureCollisionReport> = {}
): FurnitureCollisionReport {
  return {
    furnitureId,
    hasCollision: false,
    issues: [],
    clearancesCm: { leftCm: null, rightCm: null },
    ...overrides,
  };
}

describe('ShadowBakeThrottle (Point 1)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('bakes immediately on first frame and skips subsequent idle frames (e.g. camera orbit)', () => {
    let now = 1000;
    const onWake = vi.fn();
    const throttle = new ShadowBakeThrottle({
      intervalMs: 200,
      now: () => now,
      onWake,
    });

    expect(throttle.consumeFrame()).toBe(true);
    expect(throttle.isDirty()).toBe(false);

    // Repeated frames without changes must never re-bake
    now += 16;
    expect(throttle.consumeFrame()).toBe(false);
    now += 500;
    expect(throttle.consumeFrame()).toBe(false);
    expect(onWake).not.toHaveBeenCalled();

    throttle.dispose();
  });

  it('throttles continuous changes to at most once per 200ms and guarantees one final trailing bake', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    const onWake = vi.fn();
    const throttle = new ShadowBakeThrottle({
      intervalMs: 200,
      now: () => Date.now(),
      onWake,
    });

    // Initial bake at t = 1000
    expect(throttle.consumeFrame()).toBe(true);

    // Rapid drag changes every 40 ms within cooldown window
    let bakes = 0;
    for (let step = 1; step <= 4; step++) {
      vi.advanceTimersByTime(40); // t = 1040, 1080, 1120, 1160
      throttle.requestBake();
      if (throttle.consumeFrame()) bakes++;
    }
    expect(bakes).toBe(0);
    expect(onWake).not.toHaveBeenCalled();
    expect(throttle.hasPendingTimer()).toBe(true);

    // At t = 1200 (200 ms after initial bake), timer fires and wakes demand loop
    vi.advanceTimersByTime(40);
    expect(onWake).toHaveBeenCalledTimes(1);
    expect(throttle.consumeFrame()).toBe(true);

    // One last change at t = 1250, then user releases pointer (no further frames until timer wakes)
    vi.advanceTimersByTime(50);
    throttle.requestBake();
    expect(throttle.consumeFrame()).toBe(false);
    expect(onWake).toHaveBeenCalledTimes(1);

    // Remaining 150 ms elapses -> trailing timer wakes demand loop for the final bake
    vi.advanceTimersByTime(150);
    expect(onWake).toHaveBeenCalledTimes(2);
    expect(throttle.consumeFrame()).toBe(true);
    expect(throttle.isDirty()).toBe(false);
    expect(throttle.hasPendingTimer()).toBe(false);

    throttle.dispose();
  });

  it('cancels pending trailing timer on dispose so unmount never wakes a dead renderer', () => {
    vi.useFakeTimers();
    vi.setSystemTime(2000);
    const onWake = vi.fn();
    const throttle = new ShadowBakeThrottle({
      intervalMs: 200,
      now: () => Date.now(),
      onWake,
    });

    expect(throttle.consumeFrame()).toBe(true);
    vi.advanceTimersByTime(50);
    throttle.requestBake();
    expect(throttle.hasPendingTimer()).toBe(true);

    throttle.dispose();
    expect(throttle.hasPendingTimer()).toBe(false);

    vi.advanceTimersByTime(500);
    expect(onWake).not.toHaveBeenCalled();
    expect(throttle.consumeFrame()).toBe(false);
  });

  it('forceBake bypasses cooldown immediately (e.g. after recreating blank render targets)', () => {
    let now = 5000;
    const onWake = vi.fn();
    const throttle = new ShadowBakeThrottle({
      intervalMs: 200,
      now: () => now,
      onWake,
    });

    expect(throttle.consumeFrame()).toBe(true);
    now += 10;
    throttle.forceBake();
    expect(onWake).toHaveBeenCalledTimes(1);
    expect(throttle.consumeFrame()).toBe(true);

    throttle.dispose();
  });
});

describe('Shadow Signatures (Point 1)', () => {
  const baseCorners: Corner[] = [
    { id: 'c1', x: 0, z: 0, levelId: 'level-0' },
    { id: 'c2', x: 400, z: 0, levelId: 'level-0' },
  ];
  const baseWalls: Wall[] = [
    {
      id: 'w1',
      startCornerId: 'c1',
      endCornerId: 'c2',
      thicknessCm: 15,
      heightCm: 250,
      levelId: 'level-0',
    },
  ];
  const baseOpenings: WallOpening[] = [
    {
      id: 'o1',
      wallId: 'w1',
      type: 'window',
      offsetFromStartCm: 100,
      widthCm: 120,
      heightCm: 120,
      sillHeightCm: 90,
      levelId: 'level-0',
    },
  ];

  it('floor signature reacts to active-level furniture geometry, walls, openings, and ignores other levels or metadata', () => {
    const fActive = makeFurniture({ id: 'f1', levelId: 'level-0' });
    const fUpper = makeFurniture({ id: 'f2', levelId: 'level-1', x: 100 });

    const baseSig = computeFloorShadowSignature({
      activeLevelId: 'level-0',
      furniture: [fActive, fUpper],
      corners: baseCorners,
      walls: baseWalls,
      openings: baseOpenings,
    });

    // Moving furniture on another level must NOT change active floor signature
    expect(
      computeFloorShadowSignature({
        activeLevelId: 'level-0',
        furniture: [fActive, { ...fUpper, x: 350, rotationYDeg: 90 }],
        corners: baseCorners,
        walls: baseWalls,
        openings: baseOpenings,
      })
    ).toBe(baseSig);

    // Changing non-shadow metadata (name, notes, snappedWallId, color) must NOT change signature
    expect(
      computeFloorShadowSignature({
        activeLevelId: 'level-0',
        furniture: [
          { ...fActive, name: 'Renamed', notes: 'Note', snappedWallId: 'w1', color: '#111111' },
          fUpper,
        ],
        corners: baseCorners,
        walls: baseWalls,
        openings: baseOpenings,
      })
    ).toBe(baseSig);

    // Changing position, elevation, rotation, size, or visual on active level MUST change signature
    expect(
      computeFloorShadowSignature({
        activeLevelId: 'level-0',
        furniture: [{ ...fActive, x: 205 }, fUpper],
        corners: baseCorners,
        walls: baseWalls,
        openings: baseOpenings,
      })
    ).not.toBe(baseSig);

    expect(
      computeFloorShadowSignature({
        activeLevelId: 'level-0',
        furniture: [{ ...fActive, elevationCm: 20 }, fUpper],
        corners: baseCorners,
        walls: baseWalls,
        openings: baseOpenings,
      })
    ).not.toBe(baseSig);

    expect(
      computeFloorShadowSignature({
        activeLevelId: 'level-0',
        furniture: [{ ...fActive, rotationYDeg: 45 }, fUpper],
        corners: baseCorners,
        walls: baseWalls,
        openings: baseOpenings,
      })
    ).not.toBe(baseSig);

    expect(
      computeFloorShadowSignature({
        activeLevelId: 'level-0',
        furniture: [{ ...fActive, widthCm: 220 }, fUpper],
        corners: baseCorners,
        walls: baseWalls,
        openings: baseOpenings,
      })
    ).not.toBe(baseSig);

    expect(
      computeFloorShadowSignature({
        activeLevelId: 'level-0',
        furniture: [{ ...fActive, visual: 'bed' }, fUpper],
        corners: baseCorners,
        walls: baseWalls,
        openings: baseOpenings,
      })
    ).not.toBe(baseSig);

    // Changing a wall corner or opening MUST change signature
    expect(
      computeFloorShadowSignature({
        activeLevelId: 'level-0',
        furniture: [fActive, fUpper],
        corners: [baseCorners[0], { ...baseCorners[1], x: 450 }],
        walls: baseWalls,
        openings: baseOpenings,
      })
    ).not.toBe(baseSig);

    expect(
      computeFloorShadowSignature({
        activeLevelId: 'level-0',
        furniture: [fActive, fUpper],
        corners: baseCorners,
        walls: baseWalls,
        openings: [{ ...baseOpenings[0], widthCm: 150 }],
      })
    ).not.toBe(baseSig);
  });

  it('plinth signature depends only on room bounds and quality mode', () => {
    const bounds = { cx: 250, cz: 200, minX: 0, maxX: 500, minZ: 0, maxZ: 400 };
    const sigPerf = computePlinthShadowSignature(bounds, false);
    const sigBeauty = computePlinthShadowSignature(bounds, true);
    const sigMoved = computePlinthShadowSignature({ ...bounds, maxX: 600 }, false);

    expect(sigPerf).toBe(computePlinthShadowSignature({ ...bounds }, false));
    expect(sigBeauty).not.toBe(sigPerf);
    expect(sigMoved).not.toBe(sigPerf);
  });

  it('floor signature reacts to active-level rugs, outgoing & arriving stairs, MEP fixtures, roof slopes, and view flags while ignoring non-shadow fields and other levels', () => {
    const levels: BuildingLevel[] = [
      { id: 'level-0', name: 'EG', index: 0, elevationCm: 0, ceilingHeightCm: 250, slabThicknessCm: 20 },
      { id: 'level-1', name: 'OG', index: 1, elevationCm: 270, ceilingHeightCm: 250, slabThicknessCm: 20 },
      { id: 'level-2', name: 'DG', index: 2, elevationCm: 540, ceilingHeightCm: 250, slabThicknessCm: 20 },
    ];
    const rugActive: AreaRug = {
      id: 'rug-1',
      name: 'Wohnzimmer',
      widthCm: 200,
      depthCm: 150,
      x: 200,
      z: 180,
      rotationYDeg: 0,
      color: '#edece8',
      levelId: 'level-0',
    };
    const rugOther: AreaRug = {
      id: 'rug-2',
      widthCm: 160,
      depthCm: 120,
      x: 150,
      z: 150,
      rotationYDeg: 0,
      levelId: 'level-1',
    };
    const stairOutgoing: Staircase = {
      id: 'st-out',
      fromLevelId: 'level-0',
      toLevelId: 'level-1',
      type: 'l-shaped',
      x: 250,
      z: 200,
      rotationYDeg: 0,
      widthCm: 100,
      treadDepthCm: 27,
      riserCount: 15,
      turnDirection: 'right',
      landingLengthCm: 100,
      hasRailing: true,
      color: '#cbd5e1',
    };
    const stairOther: Staircase = {
      id: 'st-other',
      fromLevelId: 'level-1',
      toLevelId: 'level-2',
      type: 'straight',
      x: 100,
      z: 100,
      rotationYDeg: 0,
      widthCm: 100,
      treadDepthCm: 27,
    };
    const fixtureActive: WallFixture = {
      id: 'fx-1',
      wallId: 'w1',
      type: 'radiator',
      offsetFromStartCm: 150,
      widthCm: 100,
      heightCm: 60,
      depthCm: 12,
      elevationCm: 15,
      side: 'pos',
      label: 'Heizung',
      levelId: 'level-0',
    };
    const roofActive: RoofSlope = {
      id: 'rs-1',
      wallId: 'w1',
      kneeWallHeightCm: 80,
      pitchDeg: 40,
      side: 'pos',
      levelId: 'level-0',
    };

    const baseInput = {
      activeLevelId: 'level-0',
      levels,
      furniture: [],
      corners: baseCorners,
      walls: baseWalls,
      openings: baseOpenings,
      rugs: [rugActive, rugOther],
      stairs: [stairOutgoing, stairOther],
      fixtures: [fixtureActive],
      roofSlopes: [roofActive],
      showDecor: true,
      cutawayEnabled: false,
      cutawayRevision: 0,
      levelViewMode: 'active-only' as const,
    };
    const baseSig = computeFloorShadowSignature(baseInput);

    // Non-shadow metadata & other-level entities must NOT change signature
    expect(
      computeFloorShadowSignature({
        ...baseInput,
        rugs: [{ ...rugActive, color: '#000000', name: 'Other' }, { ...rugOther, x: 400 }],
        stairs: [{ ...stairOutgoing, color: '#ffffff' }, { ...stairOther, x: 350 }],
        fixtures: [{ ...fixtureActive, label: 'Renamed' }],
      })
    ).toBe(baseSig);

    // Rug position, size, rotation on active level MUST change signature
    expect(computeFloorShadowSignature({ ...baseInput, rugs: [{ ...rugActive, x: 240 }, rugOther] })).not.toBe(baseSig);
    expect(computeFloorShadowSignature({ ...baseInput, rugs: [{ ...rugActive, widthCm: 240 }, rugOther] })).not.toBe(baseSig);
    expect(computeFloorShadowSignature({ ...baseInput, rugs: [{ ...rugActive, rotationYDeg: 45 }, rugOther] })).not.toBe(baseSig);

    // Outgoing stair geometry fields and connected level height MUST change signature
    expect(computeFloorShadowSignature({ ...baseInput, stairs: [{ ...stairOutgoing, x: 280 }, stairOther] })).not.toBe(baseSig);
    expect(computeFloorShadowSignature({ ...baseInput, stairs: [{ ...stairOutgoing, type: 'u-shaped' }, stairOther] })).not.toBe(baseSig);
    expect(computeFloorShadowSignature({ ...baseInput, stairs: [{ ...stairOutgoing, riserCount: 14 }, stairOther] })).not.toBe(baseSig);
    expect(computeFloorShadowSignature({ ...baseInput, stairs: [{ ...stairOutgoing, turnDirection: 'left' }, stairOther] })).not.toBe(baseSig);
    expect(computeFloorShadowSignature({ ...baseInput, stairs: [{ ...stairOutgoing, landingLengthCm: 130 }, stairOther] })).not.toBe(baseSig);
    expect(computeFloorShadowSignature({ ...baseInput, stairs: [{ ...stairOutgoing, hasRailing: false }, stairOther] })).not.toBe(baseSig);
    expect(
      computeFloorShadowSignature({
        ...baseInput,
        levels: [levels[0], { ...levels[1], elevationCm: 300 }, levels[2]],
      })
    ).not.toBe(baseSig);

    // Arriving stair on active level-1 MUST also affect level-1 signature
    const level1BaseSig = computeFloorShadowSignature({
      ...baseInput,
      activeLevelId: 'level-1',
    });
    expect(
      computeFloorShadowSignature({
        ...baseInput,
        activeLevelId: 'level-1',
        stairs: [{ ...stairOutgoing, z: 260 }, stairOther],
      })
    ).not.toBe(level1BaseSig);

    // Fixture position/shape/side/type MUST change signature
    expect(computeFloorShadowSignature({ ...baseInput, fixtures: [{ ...fixtureActive, offsetFromStartCm: 200 }] })).not.toBe(baseSig);
    expect(computeFloorShadowSignature({ ...baseInput, fixtures: [{ ...fixtureActive, depthCm: 18 }] })).not.toBe(baseSig);
    expect(computeFloorShadowSignature({ ...baseInput, fixtures: [{ ...fixtureActive, side: 'neg' }] })).not.toBe(baseSig);
    expect(computeFloorShadowSignature({ ...baseInput, fixtures: [{ ...fixtureActive, type: 'shaft' }] })).not.toBe(baseSig);

    // Roof slope knee wall / pitch / side MUST change signature
    expect(computeFloorShadowSignature({ ...baseInput, roofSlopes: [{ ...roofActive, kneeWallHeightCm: 60 }] })).not.toBe(baseSig);
    expect(computeFloorShadowSignature({ ...baseInput, roofSlopes: [{ ...roofActive, pitchDeg: 35 }] })).not.toBe(baseSig);
    expect(computeFloorShadowSignature({ ...baseInput, roofSlopes: [{ ...roofActive, side: 'neg' }] })).not.toBe(baseSig);

    // View flags (showDecor, cutawayEnabled, cutawayRevision, levelViewMode) MUST change signature
    expect(computeFloorShadowSignature({ ...baseInput, showDecor: false })).not.toBe(baseSig);
    expect(computeFloorShadowSignature({ ...baseInput, cutawayEnabled: true })).not.toBe(baseSig);
    expect(computeFloorShadowSignature({ ...baseInput, cutawayRevision: 1 })).not.toBe(baseSig);
    expect(computeFloorShadowSignature({ ...baseInput, levelViewMode: 'all-stacked' })).not.toBe(baseSig);
  });
});

describe('stabilizeCollisionReports and Store Stability (Point 2)', () => {
  it('returns the exact previous collection and entry references when contents match', () => {
    const prev: Record<string, FurnitureCollisionReport> = {
      a: makeReport('a'),
      b: makeReport('b', {
        hasCollision: true,
        issues: [{ type: 'wall-intersection', targetId: 'w1', message: 'Hits wall' }],
        clearancesCm: { leftCm: 12, rightCm: 45 },
      }),
    };
    const next: Record<string, FurnitureCollisionReport> = {
      a: makeReport('a'),
      b: makeReport('b', {
        hasCollision: true,
        issues: [{ type: 'wall-intersection', targetId: 'w1', message: 'Hits wall' }],
        clearancesCm: { leftCm: 12, rightCm: 45 },
      }),
    };

    expect(collisionReportsEqual(prev.a, next.a)).toBe(true);
    expect(collisionReportsEqual(prev.b, next.b)).toBe(true);

    const stabilized = stabilizeCollisionReports(prev, next);
    expect(stabilized).toBe(prev);
    expect(stabilized.a).toBe(prev.a);
    expect(stabilized.b).toBe(prev.b);
  });

  it('preserves references of unchanged items when only one report changes or an item is added/removed', () => {
    const prev: Record<string, FurnitureCollisionReport> = {
      a: makeReport('a'),
      b: makeReport('b'),
    };
    const nextChangedA: Record<string, FurnitureCollisionReport> = {
      a: makeReport('a', {
        hasCollision: true,
        issues: [{ type: 'wall-intersection', targetId: 'w1', message: 'Hits wall' }],
      }),
      b: makeReport('b'),
    };

    const stabilized = stabilizeCollisionReports(prev, nextChangedA);
    expect(stabilized).not.toBe(prev);
    expect(stabilized.a).toBe(nextChangedA.a);
    expect(stabilized.b).toBe(prev.b);

    // Adding item c preserves references of a and b
    const nextAddedC: Record<string, FurnitureCollisionReport> = {
      a: makeReport('a', {
        hasCollision: true,
        issues: [{ type: 'wall-intersection', targetId: 'w1', message: 'Hits wall' }],
      }),
      b: makeReport('b'),
      c: makeReport('c'),
    };
    const stabilizedAdded = stabilizeCollisionReports(stabilized, nextAddedC);
    expect(stabilizedAdded).not.toBe(stabilized);
    expect(stabilizedAdded.a).toBe(stabilized.a);
    expect(stabilizedAdded.b).toBe(prev.b);
    expect(stabilizedAdded.c).toBe(nextAddedC.c);

    // Removing item c preserves references of a and b
    const stabilizedRemoved = stabilizeCollisionReports(stabilizedAdded, {
      a: makeReport('a', {
        hasCollision: true,
        issues: [{ type: 'wall-intersection', targetId: 'w1', message: 'Hits wall' }],
      }),
      b: makeReport('b'),
    });
    expect(stabilizedRemoved).not.toBe(stabilizedAdded);
    expect(stabilizedRemoved.a).toBe(stabilized.a);
    expect(stabilizedRemoved.b).toBe(prev.b);
  });

  it('keeps collisionReports collection and entry references stable in useFloorplanStore during drag', () => {
    const store = useFloorplanStore.getState();
    store.loadPreset('rectangular-room');
    const idA = useFloorplanStore.getState().addFurniture({
      name: 'Chair A',
      category: 'living',
      widthCm: 60,
      heightCm: 80,
      depthCm: 60,
      x: 150,
      z: 150,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
      visual: 'box',
      snappedWallId: null,
    });
    const idB = useFloorplanStore.getState().addFurniture({
      name: 'Chair B',
      category: 'living',
      widthCm: 60,
      heightCm: 80,
      depthCm: 60,
      x: 350,
      z: 250,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
      visual: 'box',
      snappedWallId: null,
    });

    const reportsBefore = useFloorplanStore.getState().collisionReports;
    const reportABefore = reportsBefore[idA];
    const reportBBefore = reportsBefore[idB];

    // Move Chair A in open space (no collision state change)
    useFloorplanStore
      .getState()
      .moveFurniture(idA, 165, 165, { recordHistory: false });

    const reportsAfterFreeMove = useFloorplanStore.getState().collisionReports;
    expect(reportsAfterFreeMove).toBe(reportsBefore);
    expect(reportsAfterFreeMove[idA]).toBe(reportABefore);
    expect(reportsAfterFreeMove[idB]).toBe(reportBBefore);

    // Move Chair A directly onto a wall so ONLY Chair A's report changes
    useFloorplanStore
      .getState()
      .moveFurniture(idA, 0, 0, { recordHistory: false });

    const reportsAfterWallHit = useFloorplanStore.getState().collisionReports;
    expect(reportsAfterWallHit).not.toBe(reportsBefore);
    expect(reportsAfterWallHit[idA].hasCollision).toBe(true);
    expect(reportsAfterWallHit[idA]).not.toBe(reportABefore);
    // Chair B's report reference MUST remain unchanged
    expect(reportsAfterWallHit[idB]).toBe(reportBBefore);
  });
});
