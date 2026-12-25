import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { useFloorplanStore } from '../src/store/useFloorplanStore';
import { FurnitureItem2D } from '../src/components/editor2d/layers/FurnitureAndOverlaysLayers';

describe('Point 5: Memoized 2D Furniture Items & Stable Collision Reports during Drag', () => {
  beforeEach(() => {
    useFloorplanStore.getState().loadPreset('empty-room');
    useFloorplanStore.getState().setSnapToWallEnabled(false);
  });

  it('wraps FurnitureItem2D in React.memo', () => {
    const memoSymbol = Symbol.for('react.memo');
    expect((FurnitureItem2D as { $$typeof?: symbol }).$$typeof).toBe(memoSymbol);

    const id = useFloorplanStore.getState().addFurniture({
      name: 'Regal',
      category: 'storage',
      widthCm: 100,
      heightCm: 180,
      depthCm: 40,
      x: 150,
      z: 150,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#475569',
    });
    const state = useFloorplanStore.getState();
    const item = state.furniture.find((f) => f.id === id)!;
    const html = ReactDOMServer.renderToStaticMarkup(
      React.createElement(
        'svg',
        null,
        React.createElement(FurnitureItem2D, {
          item,
          report: state.collisionReports[id],
          isSelected: false,
          onPointerDown: () => {},
        })
      )
    );
    expect(html).toContain(`data-furniture-id="${id}"`);
    expect(html).toContain('<title>Regal (100 × 40 × 180 cm)</title>');
  });

  it('preserves object references for unmoved furniture and unchanged collision reports while dragging', () => {
    const store = useFloorplanStore.getState();
    const idA = store.addFurniture({
      name: 'Bewegt',
      category: 'living',
      widthCm: 60,
      heightCm: 60,
      depthCm: 60,
      x: 100,
      z: 100,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#475569',
    });
    const idB = store.addFurniture({
      name: 'Unbeteiligt',
      category: 'living',
      widthCm: 60,
      heightCm: 60,
      depthCm: 60,
      x: 300,
      z: 240,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#475569',
    });
    const idC = store.addFurniture({
      name: 'Kollisionsziel',
      category: 'living',
      widthCm: 60,
      heightCm: 60,
      depthCm: 60,
      x: 200,
      z: 100,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#475569',
    });

    const before = useFloorplanStore.getState();
    const itemBBefore = before.furniture.find((f) => f.id === idB)!;
    const itemCBefore = before.furniture.find((f) => f.id === idC)!;
    const reportBBefore = before.collisionReports[idB];
    const reportCBefore = before.collisionReports[idC];

    // Drag A slightly without touching B or C
    useFloorplanStore.getState().moveFurniture(idA, 110, 100, { recordHistory: false });
    const afterSafeDrag = useFloorplanStore.getState();

    // Unmoved items keep identical item & collisionReport references -> React.memo skips re-render
    expect(afterSafeDrag.furniture.find((f) => f.id === idB)).toBe(itemBBefore);
    expect(afterSafeDrag.furniture.find((f) => f.id === idC)).toBe(itemCBefore);
    expect(afterSafeDrag.collisionReports[idB]).toBe(reportBBefore);
    expect(afterSafeDrag.collisionReports[idC]).toBe(reportCBefore);

    // Now drag A into collision with C (B still unaffected)
    useFloorplanStore.getState().moveFurniture(idA, 190, 100, { recordHistory: false });
    const afterCollisionDrag = useFloorplanStore.getState();

    // B STILL keeps its exact original item and collisionReport reference
    expect(afterCollisionDrag.furniture.find((f) => f.id === idB)).toBe(itemBBefore);
    expect(afterCollisionDrag.collisionReports[idB]).toBe(reportBBefore);

    // C's collisionReport reference MUST update because it now collides with A
    expect(afterCollisionDrag.collisionReports[idC]).not.toBe(reportCBefore);
    expect(afterCollisionDrag.collisionReports[idC].hasCollision).toBe(true);
  });
});
