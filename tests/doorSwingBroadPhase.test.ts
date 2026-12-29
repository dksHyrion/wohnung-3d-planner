import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { OBB } from 'three/addons/math/OBB.js';
import {
  doorSwingBox,
  enclosingBox,
  obbIntersectsDoorSector,
  type DoorSwingSector,
} from '../src/core/collisionEngine';

const sector: DoorSwingSector = {
  hinge: { x: 40, z: -25 },
  radiusCm: 90,
  uClosed: { x: 1, z: 0 },
  uOpen: { x: 0, z: 1 },
  minY: 0,
  maxY: 201,
  openingId: 'door',
  widthCm: 90,
};

function furnitureOBB(x: number, z: number, width: number, depth: number, rotation: number): OBB {
  return new OBB(
    new THREE.Vector3(x, 40, z),
    new THREE.Vector3(width / 2, 40, depth / 2),
    new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationY(rotation))
  );
}

describe('door swing broad phase', () => {
  it('never skips a piece the exact sector test reports, even at the tolerance limit of very long pieces', () => {
    const box = doorSwingBox(sector);
    let hits = 0;
    let missed = 0;
    // The exact test accepts edge parameters up to 1e-4 outside the edge, so its slack grows with
    // the edge length. 50 000 cm is the largest size the plan import lets through.
    for (const width of [60, 200, 400, 5_000, 50_000]) {
      for (const rotation of [0, 0.1, -0.1, Math.PI / 4]) {
        const axis = { x: Math.cos(rotation), z: -Math.sin(rotation) };
        for (let step = -20; step <= 120; step++) {
          const gap = (step / 100) * width * 1e-4;
          const reach = sector.radiusCm + gap + width / 2;
          const obb = furnitureOBB(
            sector.hinge.x + axis.x * reach,
            sector.hinge.z + axis.z * reach,
            width,
            60,
            rotation
          );
          if (!obbIntersectsDoorSector(obb, sector)) continue;
          hits++;
          if (!enclosingBox([obb]).intersectsBox(box)) missed++;
        }
      }
    }
    expect(hits).toBeGreaterThan(100);
    expect(missed).toBe(0);
  });

  it('rules out pieces that stand clear of the swing', () => {
    const far = furnitureOBB(sector.hinge.x + 400, sector.hinge.z, 60, 60, 0);
    expect(enclosingBox([far]).intersectsBox(doorSwingBox(sector))).toBe(false);
  });
});
