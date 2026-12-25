import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { useFloorplanStore } from '../src/store/useFloorplanStore';
import { FurnitureInspector } from '../src/components/sidebar/FurnitureInspector';
import { InspectorSidebar } from '../src/components/sidebar/InspectorSidebar';
import { setGlobalLanguage } from '../src/i18n/i18n';

describe('Point 3: duplicateFurniture store action and UI buttons', () => {
  beforeEach(() => {
    setGlobalLanguage('de');
    useFloorplanStore.getState().loadPreset('empty-room');
  });

  it('duplicates furniture with new IDs, clears snappedWallId, remaps copied attachedToId, preserves external attachedToId, and uses one undo step', () => {
    const store = useFloorplanStore.getState();
    const deskId = store.addFurniture({
      name: 'Schreibtisch',
      category: 'office',
      widthCm: 160,
      heightCm: 75,
      depthCm: 80,
      x: 150,
      z: 100,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#475569',
      snappedWallId: 'w1',
    });
    const monitorId = store.addFurniture({
      name: 'Monitor',
      category: 'office',
      widthCm: 60,
      heightCm: 40,
      depthCm: 20,
      x: 150,
      z: 90,
      elevationCm: 75,
      rotationYDeg: 0,
      color: '#0f172a',
      attachedToId: deskId,
    });
    const lampId = store.addFurniture({
      name: 'Schreibtischlampe',
      category: 'decor',
      widthCm: 20,
      heightCm: 45,
      depthCm: 20,
      x: 190,
      z: 90,
      elevationCm: 75,
      rotationYDeg: 0,
      color: '#e2e8f0',
      attachedToId: deskId,
    });

    // Case A: Copy desk + monitor together -> monitor copy points to desk copy
    const undoBeforeGroup = useFloorplanStore.getState().undoStack.length;
    const groupNewIds = useFloorplanStore
      .getState()
      .duplicateFurniture([deskId, monitorId]);

    expect(groupNewIds).toHaveLength(2);
    expect(groupNewIds).not.toContain(deskId);
    expect(groupNewIds).not.toContain(monitorId);

    const stateAfterGroup = useFloorplanStore.getState();
    expect(stateAfterGroup.undoStack.length).toBe(undoBeforeGroup + 1);
    expect(stateAfterGroup.selectedIds).toEqual(groupNewIds);
    expect(stateAfterGroup.selectedType).toBe('furniture');

    const deskCopy = stateAfterGroup.furniture.find((f) => f.id === groupNewIds[0])!;
    const monitorCopy = stateAfterGroup.furniture.find((f) => f.id === groupNewIds[1])!;
    expect(deskCopy.snappedWallId).toBeNull();
    expect(deskCopy.x).toBe(170);
    expect(deskCopy.z).toBe(120);
    expect(monitorCopy.attachedToId).toBe(deskCopy.id);
    expect(monitorCopy.snappedWallId).toBeNull();

    // Case B: Copy ONLY lamp (parent desk is NOT copied) -> lamp copy keeps attachedToId === deskId
    const lampNewIds = useFloorplanStore.getState().duplicateFurniture([lampId]);
    expect(lampNewIds).toHaveLength(1);
    const lampCopy = useFloorplanStore
      .getState()
      .furniture.find((f) => f.id === lampNewIds[0])!;
    expect(lampCopy.attachedToId).toBe(deskId);

    // Single undo removes lampCopy; next single undo removes BOTH deskCopy and monitorCopy
    useFloorplanStore.getState().undo();
    expect(useFloorplanStore.getState().furniture.some((f) => f.id === lampCopy.id)).toBe(false);
    useFloorplanStore.getState().undo();
    expect(useFloorplanStore.getState().furniture).toHaveLength(3);
  });

  it('renders Duplicate button in FurnitureInspector and in multi-select group inspector', () => {
    const store = useFloorplanStore.getState();
    const id1 = store.addFurniture({
      name: 'Stuhl A',
      category: 'living',
      widthCm: 50,
      heightCm: 80,
      depthCm: 50,
      x: 120,
      z: 120,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#475569',
    });
    const id2 = store.addFurniture({
      name: 'Stuhl B',
      category: 'living',
      widthCm: 50,
      heightCm: 80,
      depthCm: 50,
      x: 200,
      z: 120,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#475569',
    });

    const item1 = useFloorplanStore.getState().furniture.find((f) => f.id === id1)!;
    const singleHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(FurnitureInspector, { selectedFurniture: item1 })
    );
    expect(singleHtml).toContain('data-testid="duplicate-furniture-btn"');
    expect(singleHtml).toContain('Duplizieren');

    useFloorplanStore.getState().selectMultipleFurniture([id1, id2]);
    const groupHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(InspectorSidebar)
    );
    expect(groupHtml).toContain('data-testid="duplicate-group-btn"');
    expect(groupHtml).toContain('Duplizieren');
  });
});
