import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import Reconciler from 'react-reconciler';

import { InspectorSidebar } from '../src/components/sidebar/InspectorSidebar';
import { LevelManagerSection } from '../src/components/sidebar/LevelManagerSection';
import { useFloorplanStore } from '../src/store/useFloorplanStore';
import { setGlobalLanguage } from '../src/i18n/i18n';
import { createDefaultFixture } from '../src/core/mepFixtures';

interface HostNode {
  type: string;
  props: Record<string, unknown>;
  children: (HostNode | string)[];
  contains: (target: unknown) => boolean;
}

function createHostNode(
  type: string,
  props: Record<string, unknown>
): HostNode {
  const node: HostNode = {
    type,
    props,
    children: [],
    contains(target: unknown): boolean {
      if (target === node) return true;
      for (const child of node.children) {
        if (typeof child !== 'string' && child.contains(target)) {
          return true;
        }
      }
      return false;
    },
  };
  return node;
}

const testHostConfig: Reconciler.HostConfig<
  string,
  Record<string, unknown>,
  HostNode,
  HostNode,
  string,
  never,
  never,
  unknown,
  Record<string, never>,
  Record<string, unknown>,
  never,
  ReturnType<typeof setTimeout>,
  number
> & {
  getCurrentEventPriority: () => number;
  getInstanceFromNode: () => null;
  beforeActiveInstanceBlur: () => void;
  afterActiveInstanceBlur: () => void;
  prepareScopeUpdate: () => void;
  getInstanceFromScope: () => null;
  detachDeletedInstance: () => void;
} = {
  supportsMutation: true,
  supportsPersistence: false,
  supportsHydration: false,
  isPrimaryRenderer: false,
  getRootHostContext: () => ({}),
  getChildHostContext: (parent) => parent,
  shouldSetTextContent: () => false,
  createInstance(type, props) {
    return createHostNode(type, props);
  },
  createTextInstance: (text) => text,
  appendInitialChild(parent, child) {
    parent.children.push(child);
  },
  appendChild(parent, child) {
    parent.children.push(child);
  },
  appendChildToContainer(container, child) {
    container.children.push(child);
  },
  removeChild(parent, child) {
    const idx = parent.children.indexOf(child);
    if (idx >= 0) parent.children.splice(idx, 1);
  },
  removeChildFromContainer(container, child) {
    const idx = container.children.indexOf(child);
    if (idx >= 0) container.children.splice(idx, 1);
  },
  insertBefore(parent, child, beforeChild) {
    const idx = parent.children.indexOf(beforeChild);
    if (idx >= 0) parent.children.splice(idx, 0, child);
    else parent.children.push(child);
  },
  insertInContainerBefore(container, child, beforeChild) {
    const idx = container.children.indexOf(beforeChild);
    if (idx >= 0) container.children.splice(idx, 0, child);
    else container.children.push(child);
  },
  finalizeInitialChildren: () => false,
  prepareUpdate: (_instance, _type, _oldProps, newProps) => newProps,
  commitUpdate(instance, payload) {
    instance.props = payload;
  },
  commitTextUpdate(textInstance, _oldText, _newText) {
    void textInstance;
  },
  prepareForCommit: () => null,
  resetAfterCommit() {},
  clearContainer(container) {
    container.children = [];
  },
  getPublicInstance: (instance) => instance,
  preparePortalMount() {},
  scheduleTimeout: setTimeout,
  cancelTimeout: clearTimeout,
  noTimeout: -1,
  now: () => Date.now(),
  getCurrentEventPriority: () => 0b0000000000000000000000000010000,
  getInstanceFromNode: () => null,
  beforeActiveInstanceBlur() {},
  afterActiveInstanceBlur() {},
  prepareScopeUpdate() {},
  getInstanceFromScope: () => null,
  detachDeletedInstance() {},
};

const testReconciler = Reconciler(testHostConfig);

function mountTree(element: React.ReactElement) {
  const container = createHostNode('root', {});
  const root = testReconciler.createContainer(
    container,
    0,
    null,
    false,
    null,
    '',
    () => {},
    null
  );
  const update = (nextEl: React.ReactElement | null) => {
    testReconciler.flushSync(() => {
      testReconciler.updateContainer(nextEl, root, null, () => {});
    }, undefined);
    testReconciler.flushPassiveEffects();
  };
  update(element);
  return {
    container,
    update,
    unmount: () => update(null),
  };
}

function findNodes(
  node: HostNode,
  predicate: (n: HostNode) => boolean,
  acc: HostNode[] = []
): HostNode[] {
  if (predicate(node)) acc.push(node);
  for (const child of node.children) {
    if (typeof child !== 'string') findNodes(child, predicate, acc);
  }
  return acc;
}

function getTextContent(node: HostNode | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(getTextContent).join('');
}

function findInputByLabelText(container: HostNode, labelText: string): HostNode {
  const label = findNodes(
    container,
    (n) => n.type === 'label' && getTextContent(n).includes(labelText)
  )[0];
  if (!label || typeof label.props.htmlFor !== 'string') {
    throw new Error(`Label "${labelText}" not found`);
  }
  const input = findNodes(
    container,
    (n) => n.type === 'input' && n.props.id === label.props.htmlFor
  )[0];
  if (!input) {
    throw new Error(`Input for label "${labelText}" not found`);
  }
  return input;
}

function flushStoreAction(fn: () => void) {
  testReconciler.flushSync(() => {
    fn();
  }, undefined);
  testReconciler.flushPassiveEffects();
}

function fireFocus(input: HostNode) {
  const fn = input.props.onFocus as (() => void) | undefined;
  flushStoreAction(() => {
    fn?.();
  });
}

function fireChange(input: HostNode, value: string) {
  const fn = input.props.onChange as
    | ((e: { target: { value: string } }) => void)
    | undefined;
  flushStoreAction(() => {
    fn?.({ target: { value } });
  });
}

function fireKeyDown(input: HostNode, key: string) {
  const fn = input.props.onKeyDown as
    | ((e: { key: string; preventDefault: () => void }) => void)
    | undefined;
  flushStoreAction(() => {
    fn?.({ key, preventDefault: () => {} });
  });
}

function fireBlur(input: HostNode) {
  const fn = input.props.onBlur as (() => void) | undefined;
  flushStoreAction(() => {
    fn?.();
  });
}

function fireClick(button: HostNode) {
  const fn = button.props.onClick as (() => void) | undefined;
  flushStoreAction(() => {
    fn?.();
  });
}

describe('Auftrag H — Punkt 1: Eckpunkt X/Z liest den jeweils anderen Wert frisch aus dem Store', () => {
  beforeEach(() => {
    setGlobalLanguage('de');
    useFloorplanStore.getState().loadPreset('empty-room');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('preserves newer Z when committing X and preserves newer X when committing Z', () => {
    const cornerId = useFloorplanStore.getState().corners[0].id;
    useFloorplanStore.getState().moveCorner(cornerId, 100, 200);
    useFloorplanStore.getState().selectEntity(cornerId, 'corner');

    const mounted = mountTree(React.createElement(InspectorSidebar));

    // Edit X while Z changes in the store before X commits
    const inputX = findInputByLabelText(mounted.container, 'Position X');
    fireFocus(inputX);
    fireChange(inputX, '165');

    // Newer Z arrives in the store before X commits
    flushStoreAction(() => {
      useFloorplanStore
        .getState()
        .moveCorner(cornerId, 100, 345, { recordHistory: false });
    });

    fireKeyDown(inputX, 'Enter');

    let corner = useFloorplanStore
      .getState()
      .corners.find((c) => c.id === cornerId)!;
    expect(corner.x).toBe(165);
    expect(corner.z).toBe(345);

    // Edit Z while X changes in the store before Z commits
    const inputZ = findInputByLabelText(mounted.container, 'Position Z');
    fireFocus(inputZ);
    fireChange(inputZ, '280');

    flushStoreAction(() => {
      useFloorplanStore
        .getState()
        .moveCorner(cornerId, 225, 345, { recordHistory: false });
    });

    fireKeyDown(inputZ, 'Enter');

    corner = useFloorplanStore
      .getState()
      .corners.find((c) => c.id === cornerId)!;
    expect(corner.x).toBe(225);
    expect(corner.z).toBe(280);

    mounted.unmount();
  });

  it('does nothing on commit if the corner no longer exists in the store', () => {
    const cornerId = useFloorplanStore.getState().corners[0].id;
    useFloorplanStore.getState().selectEntity(cornerId, 'corner');

    const mounted = mountTree(React.createElement(InspectorSidebar));

    const inputX = findInputByLabelText(mounted.container, 'Position X');
    fireFocus(inputX);
    fireChange(inputX, '420');

    const beforeRemaining = useFloorplanStore
      .getState()
      .corners.filter((c) => c.id !== cornerId)
      .map((c) => ({ id: c.id, x: c.x, z: c.z }));

    // Delete the corner while the draft is still open -> unmounts corner section and triggers commit
    flushStoreAction(() => {
      useFloorplanStore.getState().removeCorner(cornerId);
    });

    const afterCorners = useFloorplanStore.getState().corners;
    expect(afterCorners.find((c) => c.id === cornerId)).toBeUndefined();
    for (const prev of beforeRemaining) {
      const current = afterCorners.find((c) => c.id === prev.id);
      if (current) {
        expect(current.x).toBe(prev.x);
        expect(current.z).toBe(prev.z);
      }
    }

    // Calling blur on the stale node also stays a safe no-op
    fireBlur(inputX);
    expect(
      useFloorplanStore.getState().corners.find((c) => c.id === cornerId)
    ).toBeUndefined();

    mounted.unmount();
  });
});

describe('Auftrag H — Punkt 2: Feste key-Zuordnung (Unmount übernimmt, Ziehen baut nicht neu auf)', () => {
  beforeEach(() => {
    setGlobalLanguage('de');
    useFloorplanStore.getState().loadPreset('empty-room');
  });

  it('remounts inspector sections cleanly with unmount commit when switching objects programmatically across all 7 inspector types and LevelManagerSection', () => {
    const store = useFloorplanStore.getState();

    // Prepare pairs of every entity type
    const wallA = store.addWallWithCorners({ x: 0, z: 0 }, { x: 300, z: 0 });
    const wallB = store.addWallWithCorners({ x: 0, z: 200 }, { x: 300, z: 200 });
    const cornerA = useFloorplanStore.getState().corners[0].id;
    const cornerB = useFloorplanStore.getState().corners[1].id;
    const openingA = store.addOpening({
      wallId: wallA,
      type: 'door',
      offsetFromStartCm: 50,
      widthCm: 86,
      heightCm: 200,
      sillHeightCm: 0,
      swingDirection: 'in-left',
    });
    const openingB = store.addOpening({
      wallId: wallB,
      type: 'door',
      offsetFromStartCm: 60,
      widthCm: 86,
      heightCm: 200,
      sillHeightCm: 0,
      swingDirection: 'in-left',
    });
    const rugA = store.addRug({
      name: 'Teppich A',
      widthCm: 200,
      depthCm: 150,
      x: 150,
      z: 150,
      rotationYDeg: 0,
    });
    const rugB = store.addRug({
      name: 'Teppich B',
      widthCm: 200,
      depthCm: 150,
      x: 250,
      z: 150,
      rotationYDeg: 0,
    });
    const stairA = store.addStair({ x: 100, z: 100, widthCm: 100 });
    const stairB = store.addStair({ x: 250, z: 100, widthCm: 100 });
    const fixtureA = store.addFixture(
      createDefaultFixture('radiator', wallA, 300)
    );
    const fixtureB = store.addFixture(
      createDefaultFixture('radiator', wallB, 300)
    );
    const furnA = store.addFurniture({
      name: 'Möbel A',
      category: 'living',
      widthCm: 100,
      heightCm: 80,
      depthCm: 60,
      elevationCm: 0,
      x: 120,
      z: 120,
      rotationYDeg: 0,
      color: '#64748b',
    });
    const furnB = store.addFurniture({
      name: 'Möbel B',
      category: 'living',
      widthCm: 100,
      heightCm: 80,
      depthCm: 60,
      elevationCm: 0,
      x: 260,
      z: 120,
      rotationYDeg: 0,
      color: '#64748b',
    });

    const mounted = mountTree(React.createElement(InspectorSidebar));

    // 1. WallInspector
    flushStoreAction(() => useFloorplanStore.getState().selectEntity(wallA, 'wall'));
    const wallInputA = findInputByLabelText(mounted.container, 'Wandstärke');
    fireFocus(wallInputA);
    fireChange(wallInputA, '22');
    flushStoreAction(() => useFloorplanStore.getState().selectEntity(wallB, 'wall'));
    const wallInputB = findInputByLabelText(mounted.container, 'Wandstärke');
    expect(wallInputB).not.toBe(wallInputA);
    expect(useFloorplanStore.getState().walls.find((w) => w.id === wallA)!.thicknessCm).toBe(22);
    expect(useFloorplanStore.getState().walls.find((w) => w.id === wallB)!.thicknessCm).toBe(15);

    // 2. Corner section
    flushStoreAction(() => useFloorplanStore.getState().selectEntity(cornerA, 'corner'));
    const cornerOrigA = useFloorplanStore.getState().corners.find((c) => c.id === cornerA)!;
    const cornerOrigB = useFloorplanStore.getState().corners.find((c) => c.id === cornerB)!;
    const cornerInputA = findInputByLabelText(mounted.container, 'Position X');
    fireFocus(cornerInputA);
    fireChange(cornerInputA, String(cornerOrigA.x + 25));
    flushStoreAction(() => useFloorplanStore.getState().selectEntity(cornerB, 'corner'));
    const cornerInputB = findInputByLabelText(mounted.container, 'Position X');
    expect(cornerInputB).not.toBe(cornerInputA);
    expect(useFloorplanStore.getState().corners.find((c) => c.id === cornerA)!.x).toBe(cornerOrigA.x + 25);
    expect(useFloorplanStore.getState().corners.find((c) => c.id === cornerB)!.x).toBe(cornerOrigB.x);

    // 3. OpeningInspector
    flushStoreAction(() => useFloorplanStore.getState().selectEntity(openingA, 'opening'));
    const openingInputA = findInputByLabelText(mounted.container, 'Breite (cm)');
    fireFocus(openingInputA);
    fireChange(openingInputA, '95');
    flushStoreAction(() => useFloorplanStore.getState().selectEntity(openingB, 'opening'));
    const openingInputB = findInputByLabelText(mounted.container, 'Breite (cm)');
    expect(openingInputB).not.toBe(openingInputA);
    expect(useFloorplanStore.getState().openings.find((o) => o.id === openingA)!.widthCm).toBe(95);
    expect(useFloorplanStore.getState().openings.find((o) => o.id === openingB)!.widthCm).toBe(86);

    // 4. RugInspector
    flushStoreAction(() => useFloorplanStore.getState().selectEntity(rugA, 'rug'));
    const rugInputA = findInputByLabelText(mounted.container, 'Breite (cm)');
    fireFocus(rugInputA);
    fireChange(rugInputA, '240');
    flushStoreAction(() => useFloorplanStore.getState().selectEntity(rugB, 'rug'));
    const rugInputB = findInputByLabelText(mounted.container, 'Breite (cm)');
    expect(rugInputB).not.toBe(rugInputA);
    expect(useFloorplanStore.getState().rugs.find((r) => r.id === rugA)!.widthCm).toBe(240);
    expect(useFloorplanStore.getState().rugs.find((r) => r.id === rugB)!.widthCm).toBe(200);

    // 5. StairInspector
    flushStoreAction(() => useFloorplanStore.getState().selectEntity(stairA, 'stair'));
    const stairInputA = findInputByLabelText(mounted.container, 'Laufbreite');
    fireFocus(stairInputA);
    fireChange(stairInputA, '125');
    flushStoreAction(() => useFloorplanStore.getState().selectEntity(stairB, 'stair'));
    const stairInputB = findInputByLabelText(mounted.container, 'Laufbreite');
    expect(stairInputB).not.toBe(stairInputA);
    expect(useFloorplanStore.getState().stairs.find((s) => s.id === stairA)!.widthCm).toBe(125);
    expect(useFloorplanStore.getState().stairs.find((s) => s.id === stairB)!.widthCm).toBe(100);

    // 6. FixtureInspector
    flushStoreAction(() => useFloorplanStore.getState().selectEntity(fixtureA, 'fixture'));
    const fixtureInputA = findInputByLabelText(mounted.container, 'Breite (cm)');
    fireFocus(fixtureInputA);
    fireChange(fixtureInputA, '140');
    flushStoreAction(() => useFloorplanStore.getState().selectEntity(fixtureB, 'fixture'));
    const fixtureInputB = findInputByLabelText(mounted.container, 'Breite (cm)');
    expect(fixtureInputB).not.toBe(fixtureInputA);
    expect(useFloorplanStore.getState().fixtures.find((f) => f.id === fixtureA)!.widthCm).toBe(140);
    expect(useFloorplanStore.getState().fixtures.find((f) => f.id === fixtureB)!.widthCm).not.toBe(140);

    // 7. FurnitureInspector
    flushStoreAction(() => useFloorplanStore.getState().selectEntity(furnA, 'furniture'));
    const furnInputA = findInputByLabelText(mounted.container, 'Breite');
    fireFocus(furnInputA);
    fireChange(furnInputA, '135');
    flushStoreAction(() => useFloorplanStore.getState().selectEntity(furnB, 'furniture'));
    const furnInputB = findInputByLabelText(mounted.container, 'Breite');
    expect(furnInputB).not.toBe(furnInputA);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === furnA)!.widthCm).toBe(135);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === furnB)!.widthCm).toBe(100);

    mounted.unmount();

    // 8. LevelManagerSection properties block
    const level0Id = useFloorplanStore.getState().activeLevelId;
    const level1Id = useFloorplanStore.getState().addLevel({
      name: '1. OG',
      direction: 'above',
    });
    useFloorplanStore.getState().setActiveLevel(level0Id);

    const mountedLevels = mountTree(React.createElement(LevelManagerSection));
    const ceilInput0 = findInputByLabelText(mountedLevels.container, 'Lichte Höhe');
    fireFocus(ceilInput0);
    fireChange(ceilInput0, '275');

    flushStoreAction(() => useFloorplanStore.getState().setActiveLevel(level1Id));
    const ceilInput1 = findInputByLabelText(mountedLevels.container, 'Lichte Höhe');
    expect(ceilInput1).not.toBe(ceilInput0);
    expect(useFloorplanStore.getState().levels.find((l) => l.id === level0Id)!.ceilingHeightCm).toBe(275);
    expect(useFloorplanStore.getState().levels.find((l) => l.id === level1Id)!.ceilingHeightCm).toBe(250);

    mountedLevels.unmount();
  });

  it('does NOT remount inspector inputs when dragging or updating the same object', () => {
    const store = useFloorplanStore.getState();
    const furnId = store.addFurniture({
      name: 'Drag-Möbel',
      category: 'living',
      widthCm: 100,
      heightCm: 80,
      depthCm: 60,
      elevationCm: 0,
      x: 150,
      z: 150,
      rotationYDeg: 0,
      color: '#64748b',
    });
    useFloorplanStore.getState().selectEntity(furnId, 'furniture');

    const mounted = mountTree(React.createElement(InspectorSidebar));
    const furnPosXBefore = findInputByLabelText(mounted.container, 'Pos X');

    // Simulate continuous drag updates of the same furniture item
    for (let step = 1; step <= 5; step++) {
      flushStoreAction(() => {
        useFloorplanStore
          .getState()
          .moveFurniture(furnId, 150 + step * 10, 150 + step * 5, {
            recordHistory: false,
          });
      });
    }

    const furnPosXAfter = findInputByLabelText(mounted.container, 'Pos X');
    expect(furnPosXAfter).toBe(furnPosXBefore);
    expect(furnPosXAfter.props.value).toBe('200');

    // Same check for dragging a corner
    const cornerId = useFloorplanStore.getState().corners[0].id;
    flushStoreAction(() =>
      useFloorplanStore.getState().selectEntity(cornerId, 'corner')
    );
    const cornerPosXBefore = findInputByLabelText(mounted.container, 'Position X');
    flushStoreAction(() => {
      useFloorplanStore
        .getState()
        .moveCorner(cornerId, 45, 55, { recordHistory: false });
    });
    const cornerPosXAfter = findInputByLabelText(mounted.container, 'Position X');
    expect(cornerPosXAfter).toBe(cornerPosXBefore);
    expect(cornerPosXAfter.props.value).toBe('45');

    mounted.unmount();
  });
});

describe('Auftrag H — Punkt 3: InspectorSidebar übernimmt Drehung aus findFreePlacement beim Hinzufügen', () => {
  beforeEach(() => {
    setGlobalLanguage('de');
    useFloorplanStore.getState().loadPreset('standard-55');
  });

  it('adds the 3-Sitzer Sofa from the catalog into standard-55 with rotationYDeg=90 and 0 collisions across the entire plan', () => {
    const beforeIds = new Set(
      useFloorplanStore.getState().furniture.map((f) => f.id)
    );
    const mounted = mountTree(React.createElement(InspectorSidebar));

    const sofaBtn = findNodes(
      mounted.container,
      (n) =>
        n.type === 'button' && getTextContent(n).includes('3-Sitzer Sofa')
    )[0];
    expect(sofaBtn).toBeDefined();

    fireClick(sofaBtn);

    const state = useFloorplanStore.getState();
    const added = state.furniture.find((f) => !beforeIds.has(f.id));
    expect(added).toBeDefined();
    expect(added!.rotationYDeg).toBe(90);

    const collidingItems = Object.values(state.collisionReports).filter(
      (r) => r.hasCollision
    );
    expect(collidingItems).toHaveLength(0);

    mounted.unmount();
  });
});
