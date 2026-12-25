import { describe, it, expect } from 'vitest';
import { findFreePlacement } from '../src/core/freePlacement';
import { evaluateFloorplanCollisions } from '../src/core/collisionEngine';
import { computeFloorPolygons, isPointInRoom } from '../src/core/roomPolygons';
import { PRESET_FLOORPLANS, FURNITURE_CATALOG } from '../src/core/presets';
import type {
  AreaRug,
  BuildingLevel,
  Corner,
  FurnitureItem,
  RoofSlope,
  Staircase,
  Wall,
  WallFixture,
  WallOpening,
} from '../src/core/types';

function makeTwoRoomPlan(): {
  corners: Corner[];
  walls: Wall[];
  openings: WallOpening[];
} {
  // Small room on left: 0..200 x 0..300 (6 m²), Large room on right: 200..600 x 0..300 (12 m²)
  const corners: Corner[] = [
    { id: 'c1', x: 0, z: 0 },
    { id: 'c2', x: 200, z: 0 },
    { id: 'c3', x: 600, z: 0 },
    { id: 'c4', x: 600, z: 300 },
    { id: 'c5', x: 200, z: 300 },
    { id: 'c6', x: 0, z: 300 },
  ];
  const walls: Wall[] = [
    { id: 'w1', startCornerId: 'c1', endCornerId: 'c2', thicknessCm: 15, heightCm: 250 },
    { id: 'w2', startCornerId: 'c2', endCornerId: 'c3', thicknessCm: 15, heightCm: 250 },
    { id: 'w3', startCornerId: 'c3', endCornerId: 'c4', thicknessCm: 15, heightCm: 250 },
    { id: 'w4', startCornerId: 'c4', endCornerId: 'c5', thicknessCm: 15, heightCm: 250 },
    { id: 'w5', startCornerId: 'c5', endCornerId: 'c6', thicknessCm: 15, heightCm: 250 },
    { id: 'w6', startCornerId: 'c6', endCornerId: 'c1', thicknessCm: 15, heightCm: 250 },
    { id: 'w-mid', startCornerId: 'c2', endCornerId: 'c5', thicknessCm: 15, heightCm: 250 },
  ];
  return { corners, walls, openings: [] };
}

describe('Point 4: findFreePlacement', () => {
  it('picks selectedRoomId when provided, otherwise the largest room', () => {
    const plan = makeTwoRoomPlan();
    const rooms = computeFloorPolygons(plan.corners, plan.walls);
    expect(rooms).toHaveLength(2);
    const smallRoom = rooms.find((r) => r.centroid.x < 200)!;
    const largeRoom = rooms.find((r) => r.centroid.x > 200)!;

    // Without selection -> largest room
    const inLargest = findFreePlacement(
      { kind: 'furniture', widthCm: 80, depthCm: 80, heightCm: 80 },
      { ...plan, furniture: [], rooms }
    );
    expect(inLargest.found).toBe(true);
    expect(inLargest.roomId).toBe(largeRoom.id);
    expect(isPointInRoom(inLargest.x, inLargest.z, largeRoom)).toBe(true);

    // With selectedRoomId -> small room
    const inSelected = findFreePlacement(
      { kind: 'furniture', widthCm: 80, depthCm: 80, heightCm: 80 },
      { ...plan, furniture: [], rooms, selectedRoomId: smallRoom.id }
    );
    expect(inSelected.found).toBe(true);
    expect(inSelected.roomId).toBe(smallRoom.id);
    expect(isPointInRoom(inSelected.x, inSelected.z, smallRoom)).toBe(true);
  });

  it('places multiple newly added furniture items without overlapping each other, walls, or door swings', () => {
    const plan = makeTwoRoomPlan();
    // Door swinging inward into the large room near its center-left
    const openings: WallOpening[] = [
      {
        id: 'door-1',
        wallId: 'w-mid',
        type: 'door',
        offsetFromStartCm: 100,
        widthCm: 90,
        heightCm: 200,
        sillHeightCm: 0,
        swingDirection: 'out-left',
      },
    ];
    const placed: FurnitureItem[] = [];

    for (let i = 0; i < 4; i++) {
      const res = findFreePlacement(
        { kind: 'furniture', widthCm: 80, depthCm: 80, heightCm: 80 },
        { corners: plan.corners, walls: plan.walls, openings, furniture: placed }
      );
      expect(res.found).toBe(true);
      placed.push({
        id: `f-${i}`,
        name: `Möbel ${i}`,
        category: 'living',
        widthCm: 80,
        depthCm: 80,
        heightCm: 80,
        elevationCm: 0,
        x: res.x,
        z: res.z,
        rotationYDeg: 0,
        color: '#64748b',
      });
    }

    const reports = evaluateFloorplanCollisions({
      corners: plan.corners,
      walls: plan.walls,
      openings,
      furniture: placed,
    });
    for (const item of placed) {
      expect(reports[item.id].hasCollision).toBe(false);
    }
  });

  it('finds a collision-free spot in standard-55 instead of landing on the interior wall', () => {
    const std = PRESET_FLOORPLANS['standard-55'].data;
    const res = findFreePlacement(
      { kind: 'furniture', widthCm: 70, depthCm: 70, heightCm: 75 },
      {
        corners: std.corners,
        walls: std.walls,
        openings: std.openings,
        furniture: std.furniture,
      }
    );

    expect(res.found).toBe(true);
    expect(res.candidatesTested).toBeLessThanOrEqual(400);

    const probe: FurnitureItem = {
      id: 'new-chair',
      name: 'Neuer Sessel',
      category: 'living',
      widthCm: 70,
      depthCm: 70,
      heightCm: 75,
      elevationCm: 0,
      x: res.x,
      z: res.z,
      rotationYDeg: 0,
      color: '#64748b',
    };
    const reports = evaluateFloorplanCollisions({
      ...std,
      furniture: [...std.furniture, probe],
    });
    expect(reports['new-chair'].hasCollision).toBe(false);
  });

  it('caps search at 400 candidates per orientation (800 total) and falls back to the room centroid when no space is free', () => {
    // Huge room (1000x1000) with a giant furniture item that cannot fit anywhere without hitting walls
    const corners: Corner[] = [
      { id: 'c1', x: 0, z: 0 },
      { id: 'c2', x: 1000, z: 0 },
      { id: 'c3', x: 1000, z: 1000 },
      { id: 'c4', x: 0, z: 1000 },
    ];
    const walls: Wall[] = [
      { id: 'w1', startCornerId: 'c1', endCornerId: 'c2', thicknessCm: 15, heightCm: 250 },
      { id: 'w2', startCornerId: 'c2', endCornerId: 'c3', thicknessCm: 15, heightCm: 250 },
      { id: 'w3', startCornerId: 'c3', endCornerId: 'c4', thicknessCm: 15, heightCm: 250 },
      { id: 'w4', startCornerId: 'c4', endCornerId: 'c1', thicknessCm: 15, heightCm: 250 },
    ];

    const res = findFreePlacement(
      { kind: 'furniture', widthCm: 1200, depthCm: 1200, heightCm: 80 },
      { corners, walls, openings: [], furniture: [] }
    );

    expect(res.found).toBe(false);
    expect(res.rotationYDeg).toBe(0);
    expect(res.candidatesTested).toBeLessThanOrEqual(800);
    expect(res.x).toBe(500);
    expect(res.z).toBe(500);
  });

  it('for rugs, avoids walls and other rugs while allowing placement under furniture', () => {
    const corners: Corner[] = [
      { id: 'c1', x: 0, z: 0 },
      { id: 'c2', x: 500, z: 0 },
      { id: 'c3', x: 500, z: 400 },
      { id: 'c4', x: 0, z: 400 },
    ];
    const walls: Wall[] = [
      { id: 'w1', startCornerId: 'c1', endCornerId: 'c2', thicknessCm: 15, heightCm: 250 },
      { id: 'w2', startCornerId: 'c2', endCornerId: 'c3', thicknessCm: 15, heightCm: 250 },
      { id: 'w3', startCornerId: 'c3', endCornerId: 'c4', thicknessCm: 15, heightCm: 250 },
      { id: 'w4', startCornerId: 'c4', endCornerId: 'c1', thicknessCm: 15, heightCm: 250 },
    ];
    // Furniture sitting right on the room centroid (250, 200)
    const centerTable: FurnitureItem = {
      id: 'f-center',
      name: 'Couchtisch',
      category: 'living',
      widthCm: 120,
      depthCm: 80,
      heightCm: 45,
      elevationCm: 0,
      x: 250,
      z: 200,
      rotationYDeg: 0,
      color: '#64748b',
    };

    // First rug CAN be placed right under the center table at (250, 200)
    const firstRug = findFreePlacement(
      { kind: 'rug', widthCm: 160, depthCm: 120 },
      { corners, walls, openings: [], furniture: [centerTable], rugs: [] }
    );
    expect(firstRug.found).toBe(true);
    expect(firstRug.x).toBe(250);
    expect(firstRug.z).toBe(200);

    // Second rug must NOT overlap the first rug
    const existingRug: AreaRug = {
      id: 'rug-1',
      name: 'Teppich 1',
      widthCm: 160,
      depthCm: 120,
      x: firstRug.x,
      z: firstRug.z,
      rotationYDeg: 0,
    };
    const secondRug = findFreePlacement(
      { kind: 'rug', widthCm: 160, depthCm: 120 },
      { corners, walls, openings: [], furniture: [centerTable], rugs: [existingRug] }
    );
    expect(secondRug.found).toBe(true);
    expect(
      Math.abs(secondRug.x - existingRug.x) >= 160 ||
        Math.abs(secondRug.z - existingRug.z) >= 120
    ).toBe(true);
  });

  it('places the catalog 3-Sitzer Sofa in standard-55 rotated to 90° with 0 collisions across the entire apartment', () => {
    const std = PRESET_FLOORPLANS['standard-55'].data;
    const sofaTpl = FURNITURE_CATALOG.find((t) => t.name === '3-Sitzer Sofa');
    expect(sofaTpl).toBeDefined();

    // 1. Default call (0° base): no 220×95 spot fits at 0° without touching kitchen clearance,
    // so findFreePlacement rotates to 90° and achieves 0 collisions across the entire plan.
    const res0 = findFreePlacement(
      {
        kind: 'furniture',
        widthCm: sofaTpl!.widthCm,
        depthCm: sofaTpl!.depthCm,
        heightCm: sofaTpl!.heightCm,
        elevationCm: sofaTpl!.elevationCm,
        rotationYDeg: 0,
        visual: sofaTpl!.visual,
        clearanceZoneCm: sofaTpl!.clearanceZoneCm,
      },
      {
        corners: std.corners,
        walls: std.walls,
        openings: std.openings,
        furniture: std.furniture,
      }
    );

    expect(res0.found).toBe(true);
    expect(res0.rotationYDeg).toBe(90);
    const sofa0: FurnitureItem = {
      id: 'new-3-seater-sofa-0',
      name: sofaTpl!.name,
      category: sofaTpl!.category,
      widthCm: sofaTpl!.widthCm,
      heightCm: sofaTpl!.heightCm,
      depthCm: sofaTpl!.depthCm,
      elevationCm: sofaTpl!.elevationCm,
      x: res0.x,
      z: res0.z,
      rotationYDeg: res0.rotationYDeg,
      color: sofaTpl!.color,
      visual: sofaTpl!.visual,
      clearanceZoneCm: sofaTpl!.clearanceZoneCm,
    };

    const reports0 = evaluateFloorplanCollisions({
      ...std,
      furniture: [...std.furniture, sofa0],
    });
    const totalCollisions0 = Object.values(reports0).filter(
      (r) => r.hasCollision
    ).length;
    expect(totalCollisions0).toBe(0);

    // 2. Calling directly with rotationYDeg: 90 succeeds immediately on the first pass (90°).
    const res90 = findFreePlacement(
      {
        kind: 'furniture',
        widthCm: sofaTpl!.widthCm,
        depthCm: sofaTpl!.depthCm,
        heightCm: sofaTpl!.heightCm,
        elevationCm: sofaTpl!.elevationCm,
        rotationYDeg: 90,
        visual: sofaTpl!.visual,
        clearanceZoneCm: sofaTpl!.clearanceZoneCm,
      },
      {
        corners: std.corners,
        walls: std.walls,
        openings: std.openings,
        furniture: std.furniture,
      }
    );
    expect(res90.found).toBe(true);
    expect(res90.rotationYDeg).toBe(90);
    const sofa90: FurnitureItem = {
      ...sofa0,
      id: 'new-3-seater-sofa-90',
      x: res90.x,
      z: res90.z,
      rotationYDeg: res90.rotationYDeg,
    };
    const reports90 = evaluateFloorplanCollisions({
      ...std,
      furniture: [...std.furniture, sofa90],
    });
    const totalCollisions90 = Object.values(reports90).filter(
      (r) => r.hasCollision
    ).length;
    expect(totalCollisions90).toBe(0);
  });

  it('avoids existing furniture clearance zones and keeps the new item own clearance zone free of walls, furniture, and door swings', () => {
    const corners: Corner[] = [
      { id: 'c1', x: 0, z: 0 },
      { id: 'c2', x: 600, z: 0 },
      { id: 'c3', x: 600, z: 400 },
      { id: 'c4', x: 0, z: 400 },
    ];
    const walls: Wall[] = [
      { id: 'w1', startCornerId: 'c1', endCornerId: 'c2', thicknessCm: 15, heightCm: 250 },
      { id: 'w2', startCornerId: 'c2', endCornerId: 'c3', thicknessCm: 15, heightCm: 250 },
      { id: 'w3', startCornerId: 'c3', endCornerId: 'c4', thicknessCm: 15, heightCm: 250 },
      { id: 'w4', startCornerId: 'c4', endCornerId: 'c1', thicknessCm: 15, heightCm: 250 },
    ];
    // Existing wardrobe placed so its 80cm clearance zone covers the room centroid (300, 200)
    const existingWardrobe: FurnitureItem = {
      id: 'f-existing-wardrobe',
      name: 'Schrank',
      category: 'storage',
      widthCm: 200,
      heightCm: 220,
      depthCm: 60,
      elevationCm: 0,
      x: 300,
      z: 140,
      rotationYDeg: 0,
      color: '#f8fafc',
      visual: 'wardrobe',
      clearanceZoneCm: 80,
    };

    // 1) New chair must NOT land at centroid (300, 200) because that is inside existingWardrobe's clearance zone
    const chairRes = findFreePlacement(
      { kind: 'furniture', widthCm: 80, depthCm: 80, heightCm: 80 },
      { corners, walls, openings: [], furniture: [existingWardrobe] }
    );
    expect(chairRes.found).toBe(true);
    const chair: FurnitureItem = {
      id: 'f-new-chair',
      name: 'Sessel',
      category: 'living',
      widthCm: 80,
      heightCm: 80,
      depthCm: 80,
      elevationCm: 0,
      x: chairRes.x,
      z: chairRes.z,
      rotationYDeg: 0,
      color: '#64748b',
    };
    const reports1 = evaluateFloorplanCollisions({
      corners,
      walls,
      openings: [],
      furniture: [existingWardrobe, chair],
    });
    expect(reports1[existingWardrobe.id].hasCollision).toBe(false);
    expect(reports1[chair.id].hasCollision).toBe(false);

    // 2) New cabinet WITH its own clearanceZoneCm must avoid a spot whose clearance hits a door swing or wall
    const openings: WallOpening[] = [
      {
        id: 'door-south',
        wallId: 'w3',
        type: 'door',
        offsetFromStartCm: 255,
        widthCm: 90,
        heightCm: 210,
        sillHeightCm: 0,
        swingDirection: 'in-left',
      },
    ];
    const cabinetRes = findFreePlacement(
      {
        kind: 'furniture',
        widthCm: 100,
        depthCm: 60,
        heightCm: 200,
        rotationYDeg: 0,
        clearanceZoneCm: 90,
      },
      { corners, walls, openings, furniture: [existingWardrobe] }
    );
    expect(cabinetRes.found).toBe(true);
    const cabinet: FurnitureItem = {
      id: 'f-new-cabinet',
      name: 'Neuer Schrank',
      category: 'storage',
      widthCm: 100,
      heightCm: 200,
      depthCm: 60,
      elevationCm: 0,
      x: cabinetRes.x,
      z: cabinetRes.z,
      rotationYDeg: 0,
      color: '#94a3b8',
      clearanceZoneCm: 90,
    };
    const reports2 = evaluateFloorplanCollisions({
      corners,
      walls,
      openings,
      furniture: [existingWardrobe, cabinet],
    });
    expect(reports2[existingWardrobe.id].hasCollision).toBe(false);
    expect(reports2[cabinet.id].hasCollision).toBe(false);
  });

  it('falls back to a body-collision-free spot when every body-free spot violates clearance zones', () => {
    // Compact room 240x240: a 200x60 wardrobe at the top wall with a huge 150cm clearance zone
    // covers the entire remaining floor, so NO clearance-free spot exists for a 60x60 stool,
    // yet plenty of body-free floor exists in the lower half.
    const corners: Corner[] = [
      { id: 'c1', x: 0, z: 0 },
      { id: 'c2', x: 240, z: 0 },
      { id: 'c3', x: 240, z: 240 },
      { id: 'c4', x: 0, z: 240 },
    ];
    const walls: Wall[] = [
      { id: 'w1', startCornerId: 'c1', endCornerId: 'c2', thicknessCm: 15, heightCm: 250 },
      { id: 'w2', startCornerId: 'c2', endCornerId: 'c3', thicknessCm: 15, heightCm: 250 },
      { id: 'w3', startCornerId: 'c3', endCornerId: 'c4', thicknessCm: 15, heightCm: 250 },
      { id: 'w4', startCornerId: 'c4', endCornerId: 'c1', thicknessCm: 15, heightCm: 250 },
    ];
    const bigClearanceCabinet: FurnitureItem = {
      id: 'f-big-clearance',
      name: 'Schrank',
      category: 'storage',
      widthCm: 200,
      heightCm: 220,
      depthCm: 60,
      elevationCm: 0,
      x: 120,
      z: 45,
      rotationYDeg: 0,
      color: '#f8fafc',
      clearanceZoneCm: 150,
    };

    const res = findFreePlacement(
      { kind: 'furniture', widthCm: 60, depthCm: 60, heightCm: 50 },
      { corners, walls, openings: [], furniture: [bigClearanceCabinet] }
    );
    expect(res.found).toBe(true);
    const stool: FurnitureItem = {
      id: 'f-stool',
      name: 'Hocker',
      category: 'living',
      widthCm: 60,
      heightCm: 50,
      depthCm: 60,
      elevationCm: 0,
      x: res.x,
      z: res.z,
      rotationYDeg: 0,
      color: '#64748b',
    };
    const reports = evaluateFloorplanCollisions({
      corners,
      walls,
      openings: [],
      furniture: [bigClearanceCabinet, stool],
    });
    // Stool itself has zero body collisions (no wall or furniture intersection)
    expect(reports[stool.id].hasCollision).toBe(false);
    // Only clearance-blocked on the cabinet (confirming clearance-free spot truly did not exist)
    expect(
      reports[bigClearanceCabinet.id].issues.every(
        (i) => i.type === 'clearance-blocked'
      )
    ).toBe(true);
  });

  it('follows strict priority order: 0° free > 90° free > 0° body-only > 90° body-only > centroid', () => {
    const rectRoom = (w: number, d: number) => {
      const corners: Corner[] = [
        { id: 'c1', x: 0, z: 0 },
        { id: 'c2', x: w, z: 0 },
        { id: 'c3', x: w, z: d },
        { id: 'c4', x: 0, z: d },
      ];
      const walls: Wall[] = [
        { id: 'w1', startCornerId: 'c1', endCornerId: 'c2', thicknessCm: 15, heightCm: 250 },
        { id: 'w2', startCornerId: 'c2', endCornerId: 'c3', thicknessCm: 15, heightCm: 250 },
        { id: 'w3', startCornerId: 'c3', endCornerId: 'c4', thicknessCm: 15, heightCm: 250 },
        { id: 'w4', startCornerId: 'c4', endCornerId: 'c1', thicknessCm: 15, heightCm: 250 },
      ];
      return { corners, walls };
    };

    // Priority 1 vs 2: 0° free beats 90° free
    {
      const { corners, walls } = rectRoom(400, 400);
      const res = findFreePlacement(
        { kind: 'furniture', widthCm: 200, depthCm: 80, heightCm: 80 },
        { corners, walls, openings: [], furniture: [] }
      );
      expect(res.found).toBe(true);
      expect(res.rotationYDeg).toBe(0);
    }

    // Priority 2 vs 3: 90° completely free beats 0° body-only
    {
      // Room 260×360 (net 245×345). A wardrobe along top wall (z=40, depth 50) with 120 cm clearance
      // leaves a clear strip at z=185..345 (160 cm deep) and full width 245 cm, OR narrow strip on right.
      // Put a cabinet on the left wall facing right so only a narrow vertical strip (width 110, depth 260)
      // stays clearance-free, while a horizontal 200×80 item can only fit body-only (touching clearance).
      const { corners, walls } = rectRoom(260, 320);
      const sideCabinet: FurnitureItem = {
        id: 'cab-left',
        name: 'Schrank',
        category: 'storage',
        widthCm: 260,
        heightCm: 200,
        depthCm: 50,
        elevationCm: 0,
        x: 35,
        z: 160,
        rotationYDeg: 90, // front faces +X into the room
        color: '#94a3b8',
        clearanceZoneCm: 70, // clearance reaches x = 35 + 25 + 70 = 130
      };
      // Remaining clearance-free strip: x in [130, 252.5] (~122 cm wide), z in [7.5, 312.5] (305 cm deep).
      // A 180×80 item: at 0° (180 wide) cannot fit in 122 cm clearance-free strip (body-only fits in x in [60, 252.5] = 192.5 cm!),
      // at 90° (80 wide × 180 deep) fits completely clearance-free!
      const res = findFreePlacement(
        { kind: 'furniture', widthCm: 180, depthCm: 80, heightCm: 80 },
        { corners, walls, openings: [], furniture: [sideCabinet] }
      );
      expect(res.found).toBe(true);
      expect(res.rotationYDeg).toBe(90);
      const placed: FurnitureItem = {
        id: 'placed-90-free',
        name: 'Sofa',
        category: 'living',
        widthCm: 180,
        heightCm: 80,
        depthCm: 80,
        elevationCm: 0,
        x: res.x,
        z: res.z,
        rotationYDeg: res.rotationYDeg,
        color: '#64748b',
      };
      const reports = evaluateFloorplanCollisions({
        corners,
        walls,
        openings: [],
        furniture: [sideCabinet, placed],
      });
      expect(Object.values(reports).filter((r) => r.hasCollision)).toHaveLength(0);
    }

    // Priority 3 vs 4: 0° body-only beats 90° body-only when all floor is under a clearance zone
    {
      const { corners, walls } = rectRoom(300, 300);
      const hugeClearance: FurnitureItem = {
        id: 'cab-huge',
        name: 'Schrank',
        category: 'storage',
        widthCm: 260,
        heightCm: 200,
        depthCm: 50,
        elevationCm: 0,
        x: 150,
        z: 35,
        rotationYDeg: 0,
        color: '#94a3b8',
        clearanceZoneCm: 250,
      };
      const res = findFreePlacement(
        { kind: 'furniture', widthCm: 160, depthCm: 80, heightCm: 80 },
        { corners, walls, openings: [], furniture: [hugeClearance] }
      );
      expect(res.found).toBe(true);
      expect(res.rotationYDeg).toBe(0);
    }

    // Priority 4 vs 5: 90° body-only beats centroid when 0° cannot fit physically at all
    {
      // Narrow room 150×360 (net 135×345). A 200×80 item cannot fit at 0° (200 > 135),
      // while at 90° (80×200) it fits physically, even if a clearance zone covers the floor.
      const { corners, walls } = rectRoom(150, 360);
      const topClearance: FurnitureItem = {
        id: 'cab-top',
        name: 'Schrank',
        category: 'storage',
        widthCm: 120,
        heightCm: 200,
        depthCm: 50,
        elevationCm: 0,
        x: 75,
        z: 35,
        rotationYDeg: 0,
        color: '#94a3b8',
        clearanceZoneCm: 300,
      };
      const res = findFreePlacement(
        { kind: 'furniture', widthCm: 200, depthCm: 80, heightCm: 80 },
        { corners, walls, openings: [], furniture: [topClearance] }
      );
      expect(res.found).toBe(true);
      expect(res.rotationYDeg).toBe(90);
      const placed: FurnitureItem = {
        id: 'placed-90-body-only',
        name: 'Sofa',
        category: 'living',
        widthCm: 200,
        heightCm: 80,
        depthCm: 80,
        elevationCm: 0,
        x: res.x,
        z: res.z,
        rotationYDeg: res.rotationYDeg,
        color: '#64748b',
      };
      const reports = evaluateFloorplanCollisions({
        corners,
        walls,
        openings: [],
        furniture: [topClearance, placed],
      });
      expect(reports[placed.id].hasCollision).toBe(false);
    }
  });

  it('applies the 400-candidate budget per orientation so 90° still searches after 0° hits 400 candidates', () => {
    // Narrow tall room: 180 cm wide × 5000 cm deep (> 1000 grid points at 20 cm step).
    // A 220×80 item can NEVER fit at 0° (220 > 165 net width), so 0° exhausts all 400 candidates.
    // 90° (80×220) fits immediately at the centroid using its own 400-candidate budget!
    const corners: Corner[] = [
      { id: 'c1', x: 0, z: 0 },
      { id: 'c2', x: 180, z: 0 },
      { id: 'c3', x: 180, z: 5000 },
      { id: 'c4', x: 0, z: 5000 },
    ];
    const walls: Wall[] = [
      { id: 'w1', startCornerId: 'c1', endCornerId: 'c2', thicknessCm: 15, heightCm: 250 },
      { id: 'w2', startCornerId: 'c2', endCornerId: 'c3', thicknessCm: 15, heightCm: 250 },
      { id: 'w3', startCornerId: 'c3', endCornerId: 'c4', thicknessCm: 15, heightCm: 250 },
      { id: 'w4', startCornerId: 'c4', endCornerId: 'c1', thicknessCm: 15, heightCm: 250 },
    ];

    const res = findFreePlacement(
      { kind: 'furniture', widthCm: 220, depthCm: 80, heightCm: 80 },
      { corners, walls, openings: [], furniture: [] }
    );

    expect(res.found).toBe(true);
    expect(res.rotationYDeg).toBe(90);
    expect(res.candidatesTested).toBe(401);
  });

  it('avoids a staircase in the middle of a 5×4 m room and produces 0 collisions in evaluateFloorplanCollisions', () => {
    const levels: BuildingLevel[] = [
      { id: 'level-0', name: 'EG', index: 0, elevationCm: 0, ceilingHeightCm: 250, slabThicknessCm: 20 },
      { id: 'level-1', name: 'OG', index: 1, elevationCm: 270, ceilingHeightCm: 250, slabThicknessCm: 20 },
    ];
    const corners: Corner[] = [
      { id: 'c1', x: 0, z: 0, levelId: 'level-0' },
      { id: 'c2', x: 500, z: 0, levelId: 'level-0' },
      { id: 'c3', x: 500, z: 400, levelId: 'level-0' },
      { id: 'c4', x: 0, z: 400, levelId: 'level-0' },
    ];
    const walls: Wall[] = [
      { id: 'w1', startCornerId: 'c1', endCornerId: 'c2', thicknessCm: 15, heightCm: 250, levelId: 'level-0' },
      { id: 'w2', startCornerId: 'c2', endCornerId: 'c3', thicknessCm: 15, heightCm: 250, levelId: 'level-0' },
      { id: 'w3', startCornerId: 'c3', endCornerId: 'c4', thicknessCm: 15, heightCm: 250, levelId: 'level-0' },
      { id: 'w4', startCornerId: 'c4', endCornerId: 'c1', thicknessCm: 15, heightCm: 250, levelId: 'level-0' },
    ];
    const centerStair: Staircase = {
      id: 'st-center',
      fromLevelId: 'level-0',
      toLevelId: 'level-1',
      type: 'straight',
      x: 250,
      z: 200,
      rotationYDeg: 0,
      widthCm: 100,
      treadDepthCm: 27,
      riserCount: 10,
    };

    const res = findFreePlacement(
      { kind: 'furniture', widthCm: 80, depthCm: 60, heightCm: 80 },
      {
        corners,
        walls,
        openings: [],
        furniture: [],
        levels,
        activeLevelId: 'level-0',
        stairs: [centerStair],
      }
    );

    expect(res.found).toBe(true);
    expect(res.x === 250 && res.z === 200).toBe(false);

    const placed: FurnitureItem = {
      id: 'f-near-stair',
      name: 'Kommode',
      category: 'storage',
      widthCm: 80,
      depthCm: 60,
      heightCm: 80,
      elevationCm: 0,
      x: res.x,
      z: res.z,
      rotationYDeg: res.rotationYDeg,
      color: '#64748b',
      levelId: 'level-0',
    };
    const reports = evaluateFloorplanCollisions({
      levels,
      corners,
      walls,
      openings: [],
      furniture: [placed],
      stairs: [centerStair],
    });
    expect(reports[placed.id].hasCollision).toBe(false);
  });

  it('avoids MEP wall fixtures (radiator + clearance zone) and produces 0 collisions in evaluateFloorplanCollisions', () => {
    // Compact room 180×160 where the centroid (90, 80) sits directly in front of a radiator on the north wall
    const corners: Corner[] = [
      { id: 'c1', x: 0, z: 0 },
      { id: 'c2', x: 180, z: 0 },
      { id: 'c3', x: 180, z: 160 },
      { id: 'c4', x: 0, z: 160 },
    ];
    const walls: Wall[] = [
      { id: 'w1', startCornerId: 'c1', endCornerId: 'c2', thicknessCm: 15, heightCm: 250 },
      { id: 'w2', startCornerId: 'c2', endCornerId: 'c3', thicknessCm: 15, heightCm: 250 },
      { id: 'w3', startCornerId: 'c3', endCornerId: 'c4', thicknessCm: 15, heightCm: 250 },
      { id: 'w4', startCornerId: 'c4', endCornerId: 'c1', thicknessCm: 15, heightCm: 250 },
    ];
    const radiator: WallFixture = {
      id: 'fx-rad',
      wallId: 'w1',
      type: 'radiator',
      offsetFromStartCm: 90,
      widthCm: 140,
      heightCm: 60,
      depthCm: 15,
      elevationCm: 15,
    };

    // Furniture 80×80 at centroid (90, 80) spans z in [40..120]; radiator + 30cm clearance reaches z = 7.5 + 15 + 30 = 52.5 -> blocked!
    const res = findFreePlacement(
      { kind: 'furniture', widthCm: 80, depthCm: 80, heightCm: 80 },
      {
        corners,
        walls,
        openings: [],
        furniture: [],
        fixtures: [radiator],
      }
    );

    expect(res.found).toBe(true);
    expect(res.z).toBeGreaterThan(80);

    const placed: FurnitureItem = {
      id: 'f-avoid-rad',
      name: 'Sessel',
      category: 'living',
      widthCm: 80,
      depthCm: 80,
      heightCm: 80,
      elevationCm: 0,
      x: res.x,
      z: res.z,
      rotationYDeg: res.rotationYDeg,
      color: '#64748b',
    };
    const reports = evaluateFloorplanCollisions({
      corners,
      walls,
      openings: [],
      furniture: [placed],
      fixtures: [radiator],
    });
    expect(reports[placed.id].hasCollision).toBe(false);
  });

  it('avoids low ceiling zones under roof slopes for tall furniture and produces 0 collisions in evaluateFloorplanCollisions', () => {
    // Room 400×400 with a roof slope on north wall (z=0, kneeWallHeightCm=80, pitch=35°):
    // At centroid z=200 (dist ~192.5 cm from inner wall): ceiling = 80 + 192.5 * tan(35°) ≈ 214.8 cm.
    // A tall 220 cm wardrobe at centroid (200, 200) exceeds the roof slope, so placement must shift southward (+Z).
    const corners: Corner[] = [
      { id: 'c1', x: 0, z: 0 },
      { id: 'c2', x: 400, z: 0 },
      { id: 'c3', x: 400, z: 400 },
      { id: 'c4', x: 0, z: 400 },
    ];
    const walls: Wall[] = [
      { id: 'w1', startCornerId: 'c1', endCornerId: 'c2', thicknessCm: 15, heightCm: 250 },
      { id: 'w2', startCornerId: 'c2', endCornerId: 'c3', thicknessCm: 15, heightCm: 250 },
      { id: 'w3', startCornerId: 'c3', endCornerId: 'c4', thicknessCm: 15, heightCm: 250 },
      { id: 'w4', startCornerId: 'c4', endCornerId: 'c1', thicknessCm: 15, heightCm: 250 },
    ];
    const roofSlope: RoofSlope = {
      id: 'rs-north',
      wallId: 'w1',
      kneeWallHeightCm: 80,
      pitchDeg: 35,
    };

    const res = findFreePlacement(
      { kind: 'furniture', widthCm: 120, depthCm: 60, heightCm: 220, visual: 'wardrobe' },
      {
        corners,
        walls,
        openings: [],
        furniture: [],
        roofSlopes: [roofSlope],
      }
    );

    expect(res.found).toBe(true);
    expect(res.z).toBeGreaterThan(200);

    const placed: FurnitureItem = {
      id: 'f-tall-wardrobe',
      name: 'Kleiderschrank',
      category: 'storage',
      widthCm: 120,
      depthCm: 60,
      heightCm: 220,
      elevationCm: 0,
      x: res.x,
      z: res.z,
      rotationYDeg: res.rotationYDeg,
      color: '#64748b',
      visual: 'wardrobe',
    };
    const reports = evaluateFloorplanCollisions({
      corners,
      walls,
      openings: [],
      furniture: [placed],
      roofSlopes: [roofSlope],
    });
    expect(reports[placed.id].hasCollision).toBe(false);
  });
});
