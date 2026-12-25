import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as THREE from 'three';

const spyCounts = vi.hoisted(() => ({
  computeFloorPolygons: 0,
  resolveRoofSlopePlanes: 0,
  computeWallFixtureBoxes: 0,
  computeWallSubSegments: 0,
}));

vi.mock('../src/core/wallMath', async () => {
  const actual = await vi.importActual<typeof import('../src/core/wallMath')>(
    '../src/core/wallMath'
  );
  return {
    ...actual,
    computeFloorPolygons: (...args: Parameters<typeof actual.computeFloorPolygons>) => {
      spyCounts.computeFloorPolygons += 1;
      return actual.computeFloorPolygons(...args);
    },
  };
});

vi.mock('../src/core/roofSlopeMath', async () => {
  const actual = await vi.importActual<typeof import('../src/core/roofSlopeMath')>(
    '../src/core/roofSlopeMath'
  );
  return {
    ...actual,
    resolveRoofSlopePlanes: (
      ...args: Parameters<typeof actual.resolveRoofSlopePlanes>
    ) => {
      spyCounts.resolveRoofSlopePlanes += 1;
      return actual.resolveRoofSlopePlanes(...args);
    },
  };
});

vi.mock('../src/core/mepFixtures', async () => {
  const actual = await vi.importActual<typeof import('../src/core/mepFixtures')>(
    '../src/core/mepFixtures'
  );
  return {
    ...actual,
    computeWallFixtureBoxes: (
      ...args: Parameters<typeof actual.computeWallFixtureBoxes>
    ) => {
      spyCounts.computeWallFixtureBoxes += 1;
      return actual.computeWallFixtureBoxes(...args);
    },
  };
});

vi.mock('../src/core/wallSubSegments', async () => {
  const actual = await vi.importActual<typeof import('../src/core/wallSubSegments')>(
    '../src/core/wallSubSegments'
  );
  return {
    ...actual,
    computeWallSubSegments: (
      ...args: Parameters<typeof actual.computeWallSubSegments>
    ) => {
      spyCounts.computeWallSubSegments += 1;
      return actual.computeWallSubSegments(...args);
    },
  };
});

import {
  clearCollisionStaticCache,
  evaluateFloorplanCollisions,
  getCollisionStaticCacheSize,
  MAX_LEVEL_STATIC_CACHE_ENTRIES,
} from '../src/core/collisionEngine';
import { checkWallFitCm } from '../src/core/wallGeometry';
import { getTranslation } from '../src/i18n/i18n';
import { formatCollisionIssueMessage } from '../src/i18n/collisionMessages';
import { de } from '../src/i18n/locales/de';
import { en } from '../src/i18n/locales/en';
import { computeFitCameraView } from '../src/components/viewer3d/CameraController3D';
import type {
  BuildingLevel,
  CollisionIssue,
  Corner,
  FurnitureItem,
  RoofSlope,
  Wall,
  WallFixture,
  WallFixtureType,
  WallOpening,
} from '../src/core/types';
import type { TranslationKey } from '../src/i18n/types';

function makeRoom(levelId?: string): {
  corners: Corner[];
  walls: Wall[];
  openings: WallOpening[];
} {
  const p = levelId ? `${levelId}-` : '';
  return {
    corners: [
      { id: `${p}c1`, x: 0, z: 0, levelId },
      { id: `${p}c2`, x: 400, z: 0, levelId },
      { id: `${p}c3`, x: 400, z: 300, levelId },
      { id: `${p}c4`, x: 0, z: 300, levelId },
    ],
    walls: [
      {
        id: `${p}w1`,
        startCornerId: `${p}c1`,
        endCornerId: `${p}c2`,
        thicknessCm: 15,
        heightCm: 250,
        levelId,
      },
      {
        id: `${p}w2`,
        startCornerId: `${p}c2`,
        endCornerId: `${p}c3`,
        thicknessCm: 15,
        heightCm: 250,
        levelId,
      },
      {
        id: `${p}w3`,
        startCornerId: `${p}c3`,
        endCornerId: `${p}c4`,
        thicknessCm: 15,
        heightCm: 250,
        levelId,
      },
      {
        id: `${p}w4`,
        startCornerId: `${p}c4`,
        endCornerId: `${p}c1`,
        thicknessCm: 15,
        heightCm: 250,
        levelId,
      },
    ],
    openings: [
      {
        id: `${p}door1`,
        wallId: `${p}w3`,
        type: 'door',
        offsetFromStartCm: 150,
        widthCm: 86,
        heightCm: 200,
        sillHeightCm: 0,
        swingDirection: 'in-left',
        levelId,
      },
    ],
  };
}

function makeItem(overrides: Partial<FurnitureItem> = {}): FurnitureItem {
  return {
    id: 'f1',
    name: 'Schrank',
    category: 'storage',
    widthCm: 100,
    heightCm: 200,
    depthCm: 60,
    x: 200,
    z: 150,
    elevationCm: 0,
    rotationYDeg: 0,
    color: '#64748b',
    visual: 'box',
    ...overrides,
  };
}

describe('Point 5: Localized Collision Messages & No Internal Wall IDs', () => {
  const tDe = (key: TranslationKey, params?: Record<string, string | number>) =>
    getTranslation('de', key, params);
  const tEn = (key: TranslationKey, params?: Record<string, string | number>) =>
    getTranslation('en', key, params);

  it('maintains 100% key parity in collisionMessages between de and en', () => {
    expect(Object.keys(en.collisionMessages).sort()).toEqual(
      Object.keys(de.collisionMessages).sort()
    );
  });

  it('populates messageKey and messageParams while keeping German message intact and hiding internal wall ID in localized wall-intersection output', () => {
    const room = makeRoom();
    // Place item intersecting wall w1 (z=0)
    const wallHitter = makeItem({ id: 'f-wall', x: 200, z: 5 });
    const reports = evaluateFloorplanCollisions({
      ...room,
      furniture: [wallHitter],
    });

    const wallIssue = reports['f-wall'].issues.find(
      (i) => i.type === 'wall-intersection'
    );
    expect(wallIssue).toBeDefined();
    expect(wallIssue!.message).toBe('Schneidet Wand (w1).');
    expect(wallIssue!.messageKey).toBe('wallIntersection');

    const localizedDe = formatCollisionIssueMessage(wallIssue!, tDe);
    const localizedEn = formatCollisionIssueMessage(wallIssue!, tEn);
    expect(localizedDe).toBe('Schneidet Wand.');
    expect(localizedDe).not.toContain('w1');
    expect(localizedEn).toBe('Intersects wall.');
    expect(localizedEn).not.toContain('w1');
  });

  it('translates wallGeometry checkWallFitCm issues (wall exceeded, corner overflow, openings) to English and German', () => {
    const start: Corner = { id: 'c1', x: 0, z: 0 };
    const end: Corner = { id: 'c2', x: 300, z: 0 };
    const wall: Wall = {
      id: 'w-main',
      startCornerId: 'c1',
      endCornerId: 'c2',
      thicknessCm: 15,
      heightCm: 250,
    };

    const tooWide = checkWallFitCm(
      start,
      end,
      wall,
      [],
      makeItem({ widthCm: 340, x: 150, z: 37.5 })
    );
    expect(tooWide.issues[0].message).toContain('länger als die Wand');
    expect(tooWide.issues[0].messageKey).toBe('wallExceeded');
    expect(formatCollisionIssueMessage(tooWide.issues[0], tEn)).toBe(
      'Furniture (340 cm) is 40 cm longer than the wall (300 cm).'
    );

    const overflowLeftRight = checkWallFitCm(
      start,
      end,
      wall,
      [],
      makeItem({ widthCm: 100, x: 20, z: 37.5 })
    );
    expect(overflowLeftRight.issues[0].messageKey).toBe('cornerOverflowLeft');
    expect(formatCollisionIssueMessage(overflowLeftRight.issues[0], tEn)).toBe(
      'Extends 30 cm past the left wall corner.'
    );

    const openingTypes: Array<{
      type: WallOpening['type'];
      expectedEn: string;
    }> = [
      { type: 'door', expectedEn: 'Blocks door opening by 50 cm.' },
      { type: 'sliding-door', expectedEn: 'Blocks sliding door by 50 cm.' },
      { type: 'passage', expectedEn: 'Blocks wall passage by 50 cm.' },
      { type: 'balcony-door', expectedEn: 'Blocks balcony door by 50 cm.' },
      { type: 'window', expectedEn: 'Covers window (sill 90 cm) by 50 cm.' },
    ];
    for (const entry of openingTypes) {
      const op: WallOpening = {
        id: `op-${entry.type}`,
        wallId: 'w-main',
        type: entry.type,
        offsetFromStartCm: 100,
        widthCm: 100,
        heightCm: 130,
        sillHeightCm: entry.type === 'window' ? 90 : 0,
      };
      const fit = checkWallFitCm(
        start,
        end,
        wall,
        [op],
        makeItem({ widthCm: 100, heightCm: 200, x: 100, z: 37.5 })
      );
      expect(fit.issues[0].messageKey).toBeDefined();
      expect(formatCollisionIssueMessage(fit.issues[0], tEn)).toBe(entry.expectedEn);
    }
  });

  it('translates collisionEngine issues (door swing, clearance, roof slope, MEP fixtures, furniture, stairs) to English', () => {
    const room = makeRoom();
    const roofSlopes: RoofSlope[] = [
      { id: 'rs1', wallId: 'w1', kneeWallHeightCm: 80, pitchDeg: 35 },
    ];
    const fixtureTypes: WallFixtureType[] = [
      'radiator',
      'switch',
      'socket',
      'data-outlet',
      'water-outlet',
      'shaft',
    ];
    const fixtures: WallFixture[] = fixtureTypes.map((type, idx) => ({
      id: `fx-${type}`,
      wallId: 'w2',
      type,
      offsetFromStartCm: 50 + idx * 35,
      widthCm: 20,
      heightCm: 40,
      depthCm: 15,
      elevationCm: 20,
      side: 'pos',
    }));

    const items: FurnitureItem[] = [
      // Stands in door swing
      makeItem({ id: 'f-door', name: 'Sessel', widthCm: 60, depthCm: 60, heightCm: 80, x: 210, z: 250 }),
      // Blocks all fixtures along w2 (x=400, inner face x=392.5)
      makeItem({ id: 'f-fx', name: 'Regal', widthCm: 30, depthCm: 260, heightCm: 200, x: 370, z: 150 }),
      // Exceeds roof slope near w1 (z=0)
      makeItem({ id: 'f-roof', name: 'Hochschrank', widthCm: 80, depthCm: 50, heightCm: 220, x: 100, z: 45 }),
      // Clearance zone blocked by f-blocker + furniture intersection
      makeItem({
        id: 'f-clear',
        name: 'Kommode',
        widthCm: 80,
        depthCm: 50,
        heightCm: 80,
        x: 200,
        z: 100,
        clearanceZoneCm: 60,
      }),
      makeItem({
        id: 'f-blocker',
        name: 'Tisch',
        widthCm: 80,
        depthCm: 50,
        heightCm: 75,
        x: 200,
        z: 165,
      }),
    ];

    const reports = evaluateFloorplanCollisions({
      ...room,
      roofSlopes,
      fixtures,
      furniture: items,
    });

    const doorIssue = reports['f-door'].issues.find((i) => i.type === 'opening-blocked');
    expect(doorIssue?.messageKey).toBe('inDoorSwing');
    expect(formatCollisionIssueMessage(doorIssue!, tEn)).toBe(
      'Stands in the door swing zone (86 cm).'
    );

    const roofIssue = reports['f-roof'].issues.find((i) => i.type === 'roof-slope-exceeded');
    expect(roofIssue?.messageKey).toBe('roofSlopeExceeded');
    expect(formatCollisionIssueMessage(roofIssue!, tEn)).toContain('into the roof slope');

    const clearanceIssue = reports['f-clear'].issues.find(
      (i) => i.type === 'clearance-blocked'
    );
    expect(clearanceIssue?.messageKey).toBe('clearanceBlockedByFurniture');
    expect(formatCollisionIssueMessage(clearanceIssue!, tEn)).toBe(
      'Clearance zone in front of "Kommode" (60 cm) blocked by "Tisch".'
    );

    const fxIssues = reports['f-fx'].issues.filter((i) => i.type === 'fixture-blocked');
    expect(fxIssues.length).toBe(6);
    for (const issue of fxIssues) {
      expect(issue.messageKey).toBeDefined();
      const enText = formatCollisionIssueMessage(issue, tEn);
      expect(enText).not.toBe(issue.message);
      expect(enText).toContain('"Regal"');
    }

    // Fallback when messageKey is missing
    const legacyIssue: CollisionIssue = {
      type: 'wall-intersection',
      message: 'Alttext',
    };
    expect(formatCollisionIssueMessage(legacyIssue, tEn)).toBe('Alttext');
  });
});

describe('Point 8: Per-Level Static Geometry Cache in collisionEngine', () => {
  beforeEach(() => {
    clearCollisionStaticCache();
    spyCounts.computeFloorPolygons = 0;
    spyCounts.resolveRoofSlopePlanes = 0;
    spyCounts.computeWallFixtureBoxes = 0;
    spyCounts.computeWallSubSegments = 0;
  });

  it('reuses static room, roof slope, fixture, and wall geometry across furniture drag steps on a single level', () => {
    const room = makeRoom();
    const roofSlopes: RoofSlope[] = [
      { id: 'rs1', wallId: 'w1', kneeWallHeightCm: 100, pitchDeg: 40 },
    ];
    const fixtures: WallFixture[] = [
      {
        id: 'fx1',
        wallId: 'w2',
        type: 'radiator',
        offsetFromStartCm: 150,
        widthCm: 100,
        heightCm: 60,
        depthCm: 12,
        elevationCm: 15,
      },
    ];
    const baseItem = makeItem({ id: 'drag-1', x: 150, z: 150 });

    const first = evaluateFloorplanCollisions({
      corners: room.corners,
      walls: room.walls,
      openings: room.openings,
      roofSlopes,
      fixtures,
      furniture: [baseItem],
    });
    expect(spyCounts.computeFloorPolygons).toBe(1);
    expect(spyCounts.resolveRoofSlopePlanes).toBe(1);
    expect(spyCounts.computeWallFixtureBoxes).toBe(1);
    expect(spyCounts.computeWallSubSegments).toBe(4);

    // 5 drag steps: new furniture array each step, identical static references
    for (let step = 1; step <= 5; step++) {
      evaluateFloorplanCollisions({
        corners: room.corners,
        walls: room.walls,
        openings: room.openings,
        roofSlopes,
        fixtures,
        furniture: [{ ...baseItem, x: 150 + step * 10 }],
      });
    }

    expect(spyCounts.computeFloorPolygons).toBe(1);
    expect(spyCounts.resolveRoofSlopePlanes).toBe(1);
    expect(spyCounts.computeWallFixtureBoxes).toBe(1);
    expect(spyCounts.computeWallSubSegments).toBe(4);

    // Verify bit-identical result between warm cache and cold computation
    const warmResult = evaluateFloorplanCollisions({
      corners: room.corners,
      walls: room.walls,
      openings: room.openings,
      roofSlopes,
      fixtures,
      furniture: [baseItem],
    });
    clearCollisionStaticCache();
    const coldResult = evaluateFloorplanCollisions({
      corners: room.corners,
      walls: room.walls,
      openings: room.openings,
      roofSlopes,
      fixtures,
      furniture: [baseItem],
    });
    expect(warmResult).toEqual(coldResult);
    expect(warmResult).toEqual(first);
  });

  it('reuses per-level static geometry in multi-level plans despite scopeFloorplanToLevel creating fresh arrays', () => {
    const levels: BuildingLevel[] = [
      { id: 'level-0', name: 'EG', index: 0, elevationCm: 0, ceilingHeightCm: 250, slabThicknessCm: 20 },
      { id: 'level-1', name: 'OG', index: 1, elevationCm: 270, ceilingHeightCm: 250, slabThicknessCm: 20 },
    ];
    const r0 = makeRoom('level-0');
    const r1 = makeRoom('level-1');
    const corners = [...r0.corners, ...r1.corners];
    const walls = [...r0.walls, ...r1.walls];
    const openings = [...r0.openings, ...r1.openings];
    const roofSlopes: RoofSlope[] = [
      { id: 'rs-l1', wallId: 'level-1-w1', kneeWallHeightCm: 90, pitchDeg: 35, levelId: 'level-1' },
    ];
    const fixtures: WallFixture[] = [
      {
        id: 'fx-l0',
        wallId: 'level-0-w2',
        type: 'radiator',
        offsetFromStartCm: 150,
        widthCm: 100,
        heightCm: 60,
        depthCm: 12,
        elevationCm: 15,
        levelId: 'level-0',
      },
    ];
    const item0 = makeItem({ id: 'f-l0', levelId: 'level-0', x: 200, z: 150 });
    const item1 = makeItem({ id: 'f-l1', levelId: 'level-1', x: 100, z: 45, heightCm: 220 });

    const first = evaluateFloorplanCollisions({
      levels,
      corners,
      walls,
      openings,
      roofSlopes,
      fixtures,
      furniture: [item0, item1],
    });
    expect(spyCounts.computeFloorPolygons).toBe(2);
    expect(spyCounts.resolveRoofSlopePlanes).toBe(1);
    expect(spyCounts.computeWallFixtureBoxes).toBe(1);
    expect(spyCounts.computeWallSubSegments).toBe(8);

    // Drag furniture on level-1 across 4 steps -> zero static recomputation
    for (let i = 1; i <= 4; i++) {
      evaluateFloorplanCollisions({
        levels,
        corners,
        walls,
        openings,
        roofSlopes,
        fixtures,
        furniture: [item0, { ...item1, x: 100 + i * 15 }],
      });
    }
    expect(spyCounts.computeFloorPolygons).toBe(2);
    expect(spyCounts.resolveRoofSlopePlanes).toBe(1);
    expect(spyCounts.computeWallFixtureBoxes).toBe(1);
    expect(spyCounts.computeWallSubSegments).toBe(8);

    // Bit-identical to cold run
    clearCollisionStaticCache();
    const cold = evaluateFloorplanCollisions({
      levels,
      corners,
      walls,
      openings,
      roofSlopes,
      fixtures,
      furniture: [item0, item1],
    });
    expect(first).toEqual(cold);

    // Replacing any static input reference invalidates cache
    spyCounts.computeFloorPolygons = 0;
    evaluateFloorplanCollisions({
      levels,
      corners: [...corners],
      walls,
      openings,
      roofSlopes,
      fixtures,
      furniture: [item0, item1],
    });
    expect(spyCounts.computeFloorPolygons).toBe(2);
  });

  it('bounds static cache memory when many distinct levels are evaluated', () => {
    for (let i = 0; i < MAX_LEVEL_STATIC_CACHE_ENTRIES + 20; i++) {
      const levelId = `lvl-${i}`;
      const r = makeRoom(levelId);
      evaluateFloorplanCollisions({
        levels: [
          {
            id: levelId,
            name: `Floor ${i}`,
            index: i,
            elevationCm: i * 270,
            ceilingHeightCm: 250,
            slabThicknessCm: 20,
          },
        ],
        ...r,
        furniture: [makeItem({ id: `f-${i}`, levelId })],
      });
    }
    expect(getCollisionStaticCacheSize()).toBeLessThanOrEqual(
      MAX_LEVEL_STATIC_CACHE_ENTRIES
    );
  });
});

describe('Point 9: Pure computeFitCameraView framing math (wide, narrow, tall, elevated)', () => {
  function projectBoxCornersNDC(
    bounds: {
      minX: number;
      maxX: number;
      minZ: number;
      maxZ: number;
      minY: number;
      maxY: number;
    },
    camera: THREE.Camera
  ): { maxAbsX: number; maxAbsY: number } {
    camera.updateMatrixWorld(true);
    let maxAbsX = 0;
    let maxAbsY = 0;
    for (const x of [bounds.minX, bounds.maxX]) {
      for (const y of [bounds.minY, bounds.maxY]) {
        for (const z of [bounds.minZ, bounds.maxZ]) {
          const v = new THREE.Vector3(x, y, z).project(camera);
          maxAbsX = Math.max(maxAbsX, Math.abs(v.x));
          maxAbsY = Math.max(maxAbsY, Math.abs(v.y));
        }
      }
    }
    return { maxAbsX, maxAbsY };
  }

  const cases: Array<{
    label: string;
    bounds: {
      minX: number;
      maxX: number;
      minZ: number;
      maxZ: number;
      minY: number;
      maxY: number;
    };
    viewportWidth: number;
    viewportHeight: number;
    preset: 'axonometric' | 'isometric' | 'top-down';
  }> = [
    {
      label: 'example apartment (860x710x250) in split view (600x700) axonometric',
      bounds: { minX: 0, maxX: 860, minZ: 0, maxZ: 710, minY: 0, maxY: 250 },
      viewportWidth: 600,
      viewportHeight: 700,
      preset: 'axonometric',
    },
    {
      label: 'wide viewport (1600x420) isometric',
      bounds: { minX: 0, maxX: 860, minZ: 0, maxZ: 710, minY: 0, maxY: 250 },
      viewportWidth: 1600,
      viewportHeight: 420,
      preset: 'isometric',
    },
    {
      label: 'narrow viewport (320x900) axonometric',
      bounds: { minX: 0, maxX: 860, minZ: 0, maxZ: 710, minY: 0, maxY: 250 },
      viewportWidth: 320,
      viewportHeight: 900,
      preset: 'axonometric',
    },
    {
      label: 'tall ceiling room (400x300x600) isometric',
      bounds: { minX: 0, maxX: 400, minZ: 0, maxZ: 300, minY: 0, maxY: 600 },
      viewportWidth: 800,
      viewportHeight: 600,
      preset: 'isometric',
    },
    {
      label: 'upper floor elevated (minY=270..520) top-down',
      bounds: { minX: -100, maxX: 700, minZ: 0, maxZ: 500, minY: 270, maxY: 520 },
      viewportWidth: 900,
      viewportHeight: 600,
      preset: 'top-down',
    },
  ];

  for (const tc of cases) {
    it(`fits all 8 corners with ~8% margin in orthographic mode: ${tc.label}`, () => {
      const fit = computeFitCameraView({
        bounds: tc.bounds,
        viewportWidth: tc.viewportWidth,
        viewportHeight: tc.viewportHeight,
        preset: tc.preset,
        projection: 'orthographic',
      });

      const cam = new THREE.OrthographicCamera(
        -tc.viewportWidth / 2,
        tc.viewportWidth / 2,
        tc.viewportHeight / 2,
        -tc.viewportHeight / 2,
        10,
        12000
      );
      cam.position.set(...fit.position);
      cam.zoom = fit.zoom;
      cam.lookAt(...fit.target);
      cam.updateProjectionMatrix();

      const { maxAbsX, maxAbsY } = projectBoxCornersNDC(tc.bounds, cam);
      const limitingExtent = Math.max(maxAbsX, maxAbsY);
      expect(maxAbsX).toBeLessThanOrEqual(0.845);
      expect(maxAbsY).toBeLessThanOrEqual(0.845);
      expect(limitingExtent).toBeCloseTo(0.84, 2);
    });

    it(`fits all 8 corners with ~8% margin in perspective mode: ${tc.label}`, () => {
      const fit = computeFitCameraView({
        bounds: tc.bounds,
        viewportWidth: tc.viewportWidth,
        viewportHeight: tc.viewportHeight,
        preset: tc.preset,
        projection: 'perspective',
        fovDeg: 42,
      });

      const cam = new THREE.PerspectiveCamera(
        42,
        tc.viewportWidth / tc.viewportHeight,
        5,
        12000
      );
      cam.position.set(...fit.position);
      cam.lookAt(...fit.target);
      cam.updateProjectionMatrix();

      const { maxAbsX, maxAbsY } = projectBoxCornersNDC(tc.bounds, cam);
      const limitingExtent = Math.max(maxAbsX, maxAbsY);
      expect(maxAbsX).toBeLessThanOrEqual(0.845);
      expect(maxAbsY).toBeLessThanOrEqual(0.845);
      expect(limitingExtent).toBeCloseTo(0.84, 2);
    });
  }

  it('reduces ortho zoom and increases perspective distance when walls are taller, and offsets target/position by elevationCm', () => {
    const lowOrtho = computeFitCameraView({
      bounds: { minX: 0, maxX: 400, minZ: 0, maxZ: 300, minY: 0, maxY: 250 },
      viewportWidth: 800,
      viewportHeight: 600,
      preset: 'isometric',
      projection: 'orthographic',
    });
    const tallOrtho = computeFitCameraView({
      bounds: { minX: 0, maxX: 400, minZ: 0, maxZ: 300, minY: 0, maxY: 600 },
      viewportWidth: 800,
      viewportHeight: 600,
      preset: 'isometric',
      projection: 'orthographic',
    });
    expect(tallOrtho.zoom).toBeLessThan(lowOrtho.zoom);

    const lowPersp = computeFitCameraView({
      bounds: { minX: 0, maxX: 400, minZ: 0, maxZ: 300, minY: 0, maxY: 250 },
      viewportWidth: 800,
      viewportHeight: 600,
      preset: 'isometric',
      projection: 'perspective',
    });
    const tallPersp = computeFitCameraView({
      bounds: { minX: 0, maxX: 400, minZ: 0, maxZ: 300, minY: 0, maxY: 600 },
      viewportWidth: 800,
      viewportHeight: 600,
      preset: 'isometric',
      projection: 'perspective',
    });
    expect(tallPersp.distance).toBeGreaterThan(lowPersp.distance);

    const elevatedOrtho = computeFitCameraView({
      bounds: { minX: 0, maxX: 400, minZ: 0, maxZ: 300, minY: 270, maxY: 520 },
      viewportWidth: 800,
      viewportHeight: 600,
      preset: 'isometric',
      projection: 'orthographic',
    });
    expect(elevatedOrtho.target[1] - lowOrtho.target[1]).toBeCloseTo(270, 5);
    expect(elevatedOrtho.position[1] - lowOrtho.position[1]).toBeCloseTo(270, 5);
    expect(elevatedOrtho.zoom).toBeCloseTo(lowOrtho.zoom, 5);
  });
});
