import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import Reconciler from 'react-reconciler';
import ReactDOMServer from 'react-dom/server';
import * as THREE from 'three';

import { useFloorplanStore } from '../src/store/useFloorplanStore';
import { setGlobalLanguage } from '../src/i18n/i18n';
import { NumberField } from '../src/components/common/NumberField';
import { WallInspector } from '../src/components/sidebar/WallInspector';
import { FurnitureInspector } from '../src/components/sidebar/FurnitureInspector';
import { CustomFurnitureFormSection } from '../src/components/sidebar/CustomFurnitureFormSection';
import { LevelManagerSection } from '../src/components/sidebar/LevelManagerSection';
import { LayoutVariantsSection } from '../src/components/sidebar/LayoutVariantsSection';
import { FurnitureCatalogSection } from '../src/components/sidebar/FurnitureCatalogSection';
import { InspectorSidebar } from '../src/components/sidebar/InspectorSidebar';
import { StairsLayer } from '../src/components/editor2d/layers/FurnitureAndOverlaysLayers';
import { useActiveLevelEntities } from '../src/hooks/useActiveLevelEntities';
import { computeFurnitureAlignment } from '../src/core/alignmentMath';
import { splitWallsAtCorner, splitCrossingWalls } from '../src/core/wallTopology';
import { computeStairGeometry } from '../src/core/stairsMath';
import { computeLevelSlabs } from '../src/core/slabMath';
import { evaluateFloorplanCollisions } from '../src/core/collisionEngine';
import { sharedErgonomicsWorkerClient } from '../src/core/workers/ergonomicsWorkerClient';
import * as layoutVariantsMod from '../src/core/layoutVariants';
import * as customModelStoreMod from '../src/core/customModelStore';
import { DEFAULT_LEVEL_ID } from '../src/core/levels';
import type {
  Corner,
  FurnitureItem,
  RoofSlope,
  Wall,
  WallFixture,
  WallOpening,
} from '../src/core/types';

// --- Minimal synchronous React 18 test reconciler (matches viewer3dDragPerformance.test.tsx) ---
interface HostNode {
  type: string;
  props: Record<string, unknown>;
  children: (HostNode | string)[];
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
    return { type, props, children: [] };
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

function flushAll() {
  testReconciler.flushSync(() => {}, undefined);
  testReconciler.flushPassiveEffects();
}

function mountTree(element: React.ReactElement) {
  const container: HostNode = { type: 'root', props: {}, children: [] };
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

function getText(node: HostNode | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(getText).join('');
}

function fireChange(input: HostNode, value: string) {
  const fn = input.props.onChange as ((e: { target: { value: string } }) => void) | undefined;
  testReconciler.flushSync(() => {
    fn?.({ target: { value } });
  }, undefined);
  testReconciler.flushPassiveEffects();
}

function fireFocus(input: HostNode) {
  const fn = input.props.onFocus as (() => void) | undefined;
  testReconciler.flushSync(() => {
    fn?.();
  }, undefined);
  testReconciler.flushPassiveEffects();
}

function fireBlur(input: HostNode) {
  const fn = input.props.onBlur as (() => void) | undefined;
  testReconciler.flushSync(() => {
    fn?.();
  }, undefined);
  testReconciler.flushPassiveEffects();
}

function fireKeyDown(input: HostNode, key: string) {
  const fn = input.props.onKeyDown as
    | ((e: { key: string; preventDefault: () => void }) => void)
    | undefined;
  let prevented = false;
  testReconciler.flushSync(() => {
    fn?.({
      key,
      preventDefault: () => {
        prevented = true;
      },
    });
  }, undefined);
  testReconciler.flushPassiveEffects();
  return prevented;
}

function fireClick(button: HostNode) {
  const fn = button.props.onClick as (() => void) | undefined;
  testReconciler.flushSync(() => {
    fn?.();
  }, undefined);
  testReconciler.flushPassiveEffects();
}

describe('Auftrag D — Punkt 1: NumberField & sichere Zahleneingabe', () => {
  beforeEach(() => {
    setGlobalLanguage('de');
    useFloorplanStore.getState().loadPreset('empty-room');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('commits on Enter/Blur/steppers, parses comma decimals, reverts on Escape/empty/invalid, syncs external changes only when not editing, and preserves id & aria-label', () => {
    const onCommit = vi.fn();
    const mounted = mountTree(
      React.createElement(NumberField, {
        id: 'custom-num-id',
        'aria-label': 'Wandlänge testen',
        value: 380,
        min: 10,
        max: 500,
        step: 5,
        onCommit,
      })
    );

    const getInput = () =>
      findNodes(mounted.container, (n) => n.type === 'input')[0];
    const getButtons = () =>
      findNodes(mounted.container, (n) => n.type === 'button');

    expect(getInput().props.id).toBe('custom-num-id');
    expect(getInput().props['aria-label']).toBe('Wandlänge testen');
    expect(getInput().props.value).toBe('380');

    // Typing intermediate values holds text without calling onCommit
    fireFocus(getInput());
    fireChange(getInput(), '');
    fireChange(getInput(), '3');
    fireChange(getInput(), '35');
    fireChange(getInput(), '350');
    expect(getInput().props.value).toBe('350');
    expect(onCommit).not.toHaveBeenCalled();

    // External update while editing must NOT clobber draft
    mounted.update(
      React.createElement(NumberField, {
        id: 'custom-num-id',
        'aria-label': 'Wandlänge testen',
        value: 410,
        min: 10,
        max: 500,
        step: 5,
        onCommit,
      })
    );
    expect(getInput().props.value).toBe('350');

    // Enter commits once
    fireKeyDown(getInput(), 'Enter');
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(350);

    // Blur right after Enter without changes does NOT commit a second time
    fireBlur(getInput());
    expect(onCommit).toHaveBeenCalledTimes(1);

    // Sync external value when NOT editing (e.g. drag or undo)
    mounted.update(
      React.createElement(NumberField, {
        id: 'custom-num-id',
        'aria-label': 'Wandlänge testen',
        value: 225,
        min: 10,
        max: 500,
        step: 5,
        onCommit,
      })
    );
    expect(getInput().props.value).toBe('225');

    // Comma decimal separator
    fireFocus(getInput());
    fireChange(getInput(), '74,5');
    fireBlur(getInput());
    expect(onCommit).toHaveBeenCalledTimes(2);
    expect(onCommit).toHaveBeenLastCalledWith(74.5);

    // Escape restores old value without committing
    mounted.update(
      React.createElement(NumberField, {
        id: 'custom-num-id',
        'aria-label': 'Wandlänge testen',
        value: 200,
        min: 10,
        max: 500,
        step: 5,
        onCommit,
      })
    );
    fireFocus(getInput());
    fireChange(getInput(), '999');
    fireKeyDown(getInput(), 'Escape');
    expect(getInput().props.value).toBe('200');
    expect(onCommit).toHaveBeenCalledTimes(2);

    // Empty and invalid input restore old value without committing
    fireFocus(getInput());
    fireChange(getInput(), '');
    fireBlur(getInput());
    expect(getInput().props.value).toBe('200');
    expect(onCommit).toHaveBeenCalledTimes(2);

    fireFocus(getInput());
    fireChange(getInput(), 'abc');
    fireKeyDown(getInput(), 'Enter');
    expect(getInput().props.value).toBe('200');
    expect(onCommit).toHaveBeenCalledTimes(2);

    // Unchanged value commits 0 times
    fireFocus(getInput());
    fireChange(getInput(), '200');
    fireBlur(getInput());
    expect(onCommit).toHaveBeenCalledTimes(2);

    // Arrow stepper buttons (DE aria-labels)
    const [incBtn, decBtn] = getButtons();
    expect(incBtn.props['aria-label']).toBe('Wert erhöhen');
    expect(decBtn.props['aria-label']).toBe('Wert verringern');
    fireClick(incBtn);
    expect(onCommit).toHaveBeenCalledTimes(3);
    expect(onCommit).toHaveBeenLastCalledWith(205);

    // ArrowDown key steps down
    mounted.update(
      React.createElement(NumberField, {
        id: 'custom-num-id',
        'aria-label': 'Wandlänge testen',
        value: 10,
        min: 10,
        max: 500,
        step: 5,
        onCommit,
      })
    );
    // Already at min -> ArrowDown must NOT commit
    fireKeyDown(getInput(), 'ArrowDown');
    expect(onCommit).toHaveBeenCalledTimes(3);

    mounted.unmount();
  });

  it('typing 350 into WallInspector wall length (380 cm) preserves openings and creates exactly 1 undo step', () => {
    const store = useFloorplanStore.getState();
    // Create a clean 380 cm wall with an opening at 150..236 cm
    const wallId = store.addWallWithCorners({ x: 0, z: 0 }, { x: 380, z: 0 });
    const openingId = useFloorplanStore.getState().addOpening({
      wallId,
      type: 'door',
      offsetFromStartCm: 150,
      widthCm: 86,
      heightCm: 200,
      sillHeightCm: 0,
      swingDirection: 'in-left',
    });
    const undoBefore = useFloorplanStore.getState().undoStack.length;

    const Host: React.FC = () => {
      const wall = useFloorplanStore((s) => s.walls.find((w) => w.id === wallId)!);
      return React.createElement(WallInspector, { selectedWall: wall });
    };
    const mounted = mountTree(React.createElement(Host));
    const getLengthInput = () =>
      findNodes(mounted.container, (n) => n.type === 'input' && n.props.role === 'spinbutton')[0];

    expect(getLengthInput().props.value).toBe('380');

    // Simulate selecting all and typing "3", "35", "350"
    fireFocus(getLengthInput());
    fireChange(getLengthInput(), '');
    fireChange(getLengthInput(), '3');
    fireChange(getLengthInput(), '35');
    fireChange(getLengthInput(), '350');

    // During typing: opening still exists, undo stack unchanged
    expect(useFloorplanStore.getState().openings.some((o) => o.id === openingId)).toBe(true);
    expect(useFloorplanStore.getState().undoStack.length).toBe(undoBefore);

    // Commit via Enter
    fireKeyDown(getLengthInput(), 'Enter');
    const stateAfter = useFloorplanStore.getState();
    const wallAfter = stateAfter.walls.find((w) => w.id === wallId)!;
    const startAfter = stateAfter.corners.find((c) => c.id === wallAfter.startCornerId)!;
    const endAfter = stateAfter.corners.find((c) => c.id === wallAfter.endCornerId)!;
    expect(Math.round(Math.hypot(endAfter.x - startAfter.x, endAfter.z - startAfter.z))).toBe(350);
    expect(stateAfter.openings.some((o) => o.id === openingId)).toBe(true);
    expect(stateAfter.undoStack.length).toBe(undoBefore + 1);

    // Blurring afterwards must NOT push another undo step
    fireBlur(getLengthInput());
    expect(useFloorplanStore.getState().undoStack.length).toBe(undoBefore + 1);

    mounted.unmount();
  });

  it('deleting 200 and typing 140 into FurnitureInspector width yields 140 cm (not 1140) with 1 undo step', () => {
    const id = useFloorplanStore.getState().addFurniture({
      name: 'Sofa',
      category: 'living',
      visual: 'sofa',
      widthCm: 200,
      heightCm: 80,
      depthCm: 90,
      x: 200,
      z: 200,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
    });
    const undoBefore = useFloorplanStore.getState().undoStack.length;

    const Host: React.FC = () => {
      const item = useFloorplanStore((s) => s.furniture.find((f) => f.id === id)!);
      return React.createElement(FurnitureInspector, { selectedFurniture: item });
    };
    const mounted = mountTree(React.createElement(Host));
    const getWidthInput = () =>
      findNodes(mounted.container, (n) => n.type === 'input' && n.props.role === 'spinbutton')[0];

    expect(getWidthInput().props.value).toBe('200');
    fireFocus(getWidthInput());
    fireChange(getWidthInput(), '');
    fireChange(getWidthInput(), '1');
    fireChange(getWidthInput(), '14');
    fireChange(getWidthInput(), '140');
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.widthCm).toBe(200);

    fireBlur(getWidthInput());
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.widthCm).toBe(140);
    expect(useFloorplanStore.getState().undoStack.length).toBe(undoBefore + 1);

    mounted.unmount();
  });

  it('uses NumberField in CustomFurnitureFormSection and LevelManagerSection', () => {
    const onAddCustom = vi.fn();
    const formMounted = mountTree(
      React.createElement(CustomFurnitureFormSection, { onAddCustom })
    );
    const widthInput = findNodes(
      formMounted.container,
      (n) => n.type === 'input' && n.props.role === 'spinbutton'
    )[0];
    fireFocus(widthInput);
    fireChange(widthInput, '');
    fireChange(widthInput, '145,5');
    fireBlur(widthInput);
    expect(
      findNodes(
        formMounted.container,
        (n) => n.type === 'input' && n.props.role === 'spinbutton'
      )[0].props.value
    ).toBe('145.5');
    formMounted.unmount();

    // LevelManagerSection ceiling height
    useFloorplanStore.getState().addLevel({ name: 'OG 1', direction: 'above' });
    const lvlId = useFloorplanStore.getState().activeLevelId;
    const undoBefore = useFloorplanStore.getState().undoStack.length;
    const lvlMounted = mountTree(React.createElement(LevelManagerSection));
    const getCeilingInput = () =>
      findNodes(lvlMounted.container, (n) => n.type === 'input' && n.props.role === 'spinbutton')[0];
    fireFocus(getCeilingInput());
    fireChange(getCeilingInput(), '');
    fireChange(getCeilingInput(), '280');
    expect(useFloorplanStore.getState().undoStack.length).toBe(undoBefore);
    fireKeyDown(getCeilingInput(), 'Enter');
    expect(
      useFloorplanStore.getState().levels.find((l) => l.id === lvlId)!.ceilingHeightCm
    ).toBe(280);
    expect(useFloorplanStore.getState().undoStack.length).toBe(undoBefore + 1);
    lvlMounted.unmount();
  });
});

describe('Auftrag D — Punkt 2: Eingerastetes Möbel bleibt an der Wand (alignmentMath)', () => {
  const corners: Corner[] = [
    { id: 'c1', x: 0, z: 0 },
    { id: 'c2', x: 500, z: 0 },
  ];
  const walls: Wall[] = [
    { id: 'w1', startCornerId: 'c1', endCornerId: 'c2', thicknessCm: 15, heightCm: 250 },
  ];

  it('does not pull a wall-snapped item off its wall toward free-standing furniture when no wall partner matches', () => {
    const snappedCandidate: FurnitureItem = {
      id: 'f-snapped',
      name: 'Sideboard',
      category: 'storage',
      widthCm: 120,
      heightCm: 80,
      depthCm: 40,
      x: 200,
      z: 27.5, // flush against w1 (z = 7.5 + 20)
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
      snappedWallId: 'w1',
    };

    // Free-standing table within 4 cm in X and Z (would pull snappedCandidate off the wall in Case 2!)
    const freeStanding: FurnitureItem = {
      id: 'f-free',
      name: 'Tisch',
      category: 'living',
      widthCm: 120,
      heightCm: 75,
      depthCm: 80,
      x: 204,
      z: 31.5, // centerZ within 4 cm of 27.5
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#94a3b8',
      snappedWallId: null,
    };

    const res = computeFurnitureAlignment(
      snappedCandidate,
      [snappedCandidate, freeStanding],
      corners,
      walls,
      8
    );

    expect(res.x).toBe(200);
    expect(res.z).toBe(27.5);
    expect(res.guides).toHaveLength(0);
  });

  it('still aligns along the wall tangent when a partner is snapped to the same wall', () => {
    const wallPartner: FurnitureItem = {
      id: 'f-partner',
      name: 'Regal 1',
      category: 'storage',
      widthCm: 100,
      heightCm: 180,
      depthCm: 40,
      x: 100,
      z: 27.5,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
      snappedWallId: 'w1',
    };
    const snappedCandidate: FurnitureItem = {
      id: 'f-snapped',
      name: 'Regal 2',
      category: 'storage',
      widthCm: 100,
      heightCm: 180,
      depthCm: 40,
      x: 204, // 4 cm away from flush (100 + 50 + 50 = 200)
      z: 27.5,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
      snappedWallId: 'w1',
    };

    const res = computeFurnitureAlignment(
      snappedCandidate,
      [wallPartner, snappedCandidate],
      corners,
      walls,
      8
    );

    expect(res.x).toBe(200);
    expect(res.z).toBe(27.5);
    expect(res.guides).toHaveLength(1);
    expect(res.guides[0].axis).toBe('wall');
  });
});

describe('Auftrag D — Punkt 3: Schwebende Möbel sinken ab (furnitureSlice)', () => {
  beforeEach(() => {
    useFloorplanStore.getState().loadPreset('empty-room');
  });

  function setupStack(baseElevation = 0) {
    const store = useFloorplanStore.getState();
    const idA = store.addFurniture({
      name: 'Schrank',
      category: 'storage',
      widthCm: 120,
      heightCm: 100,
      depthCm: 50,
      x: 200,
      z: 200,
      elevationCm: baseElevation,
      rotationYDeg: 0,
      color: '#475569',
    });
    const idB = useFloorplanStore.getState().addFurniture({
      name: 'Box',
      category: 'decor',
      widthCm: 50,
      heightCm: 50,
      depthCm: 40,
      x: 200,
      z: 200,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
    });
    const idC = useFloorplanStore.getState().addFurniture({
      name: 'Lampe',
      category: 'decor',
      widthCm: 20,
      heightCm: 30,
      depthCm: 20,
      x: 200,
      z: 200,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#94a3b8',
    });
    useFloorplanStore.getState().updateFurniture(idB, { attachedToId: idA });
    useFloorplanStore.getState().updateFurniture(idC, { attachedToId: idB });
    return { idA, idB, idC };
  }

  it('drops detached furniture and its children to carrier bottom when attachedToId is set to null', () => {
    const { idB, idC } = setupStack(25);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === idB)!.elevationCm).toBe(125);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === idC)!.elevationCm).toBe(175);

    useFloorplanStore.getState().updateFurniture(idB, { attachedToId: null });

    const bAfter = useFloorplanStore.getState().furniture.find((f) => f.id === idB)!;
    const cAfter = useFloorplanStore.getState().furniture.find((f) => f.id === idC)!;
    expect(bAfter.attachedToId).toBeNull();
    expect(bAfter.elevationCm).toBe(25);
    expect(cAfter.elevationCm).toBe(75);
  });

  it('drops stacked furniture and children on removeFurniture and removeSelectedFurniture', () => {
    const { idA, idB, idC } = setupStack(0);
    useFloorplanStore.getState().removeFurniture(idA);

    expect(useFloorplanStore.getState().furniture.find((f) => f.id === idB)!.elevationCm).toBe(0);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === idC)!.elevationCm).toBe(50);

    // Now test multi-delete removing both A and B at once -> C lands at A's bottom (0)
    useFloorplanStore.getState().loadPreset('empty-room');
    const stack2 = setupStack(10);
    useFloorplanStore.getState().removeSelectedFurniture([stack2.idA, stack2.idB]);
    const cFinal = useFloorplanStore.getState().furniture.find((f) => f.id === stack2.idC)!;
    expect(cFinal.attachedToId).toBeNull();
    expect(cFinal.elevationCm).toBe(10);
  });

  it('preserves elevation when item is more than 1 cm off carrier top, and respects explicit elevationCm on detach', () => {
    const { idA, idB, idC } = setupStack(0);
    // Manually raise B 5 cm above A's top (100 -> 105; C moves to 155)
    useFloorplanStore.getState().updateFurniture(idB, { elevationCm: 105 });
    useFloorplanStore.getState().removeFurniture(idA);

    expect(useFloorplanStore.getState().furniture.find((f) => f.id === idB)!.elevationCm).toBe(105);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === idC)!.elevationCm).toBe(155);

    // Explicit elevationCm on detach wins
    useFloorplanStore.getState().loadPreset('empty-room');
    const stack2 = setupStack(0);
    useFloorplanStore.getState().updateFurniture(stack2.idB, {
      attachedToId: null,
      elevationCm: 60,
    });
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === stack2.idB)!.elevationCm).toBe(60);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === stack2.idC)!.elevationCm).toBe(110);
  });
});

describe('Auftrag D — Punkt 4: Laufwege-Analyse im aktiven Geschoss mit Worker', () => {
  beforeEach(() => {
    useFloorplanStore.getState().loadPreset('rectangular-room');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('passes levelId: activeLevelId to sharedErgonomicsWorkerClient.evaluateErgonomicsAsync', async () => {
    const ogId = useFloorplanStore.getState().addLevel({
      name: '1. Obergeschoss',
      direction: 'above',
      copyFromLevelId: DEFAULT_LEVEL_ID,
    });
    expect(useFloorplanStore.getState().activeLevelId).toBe(ogId);

    vi.spyOn(sharedErgonomicsWorkerClient, 'isWorkerSupported').mockReturnValue(true);
    const evalSpy = vi
      .spyOn(sharedErgonomicsWorkerClient, 'evaluateErgonomicsAsync')
      .mockResolvedValue({
        passageReport: {
          passages: [],
          criticalCount: 0,
          warningCount: 0,
          optimalCount: 0,
          minClearanceCm: null,
        },
        ergonomicsScorecard: {
          overallScore: 95,
          overallGrade: 'A',
          hasEntranceSeed: true,
          rooms: [],
          unreachableFurnitureIds: [],
          deliveryChecks: [],
          chairPullbackIssues: [],
          foldOpenDiffs: [],
        },
      });

    useFloorplanStore.getState().setShowPassageHeatmap(true);

    expect(evalSpy).toHaveBeenCalledTimes(1);
    expect(evalSpy.mock.calls[0][1]).toEqual({
      immediate: true,
      levelId: ogId,
    });

    await Promise.resolve();
    expect(useFloorplanStore.getState().isComputingErgonomics).toBe(false);
    expect(useFloorplanStore.getState().ergonomicsScorecard?.overallScore).toBe(95);
  });
});

describe('Auftrag D — Punkt 5: Treppen auf oberstem Geschoss & Einzelgeschoss', () => {
  beforeEach(() => {
    useFloorplanStore.getState().loadPreset('rectangular-room');
  });

  it('connects lower level to active top level when adding a stair on the top floor and survives JSON reload', () => {
    const ogId = useFloorplanStore.getState().addLevel({
      name: '1. OG',
      direction: 'above',
      copyFromLevelId: DEFAULT_LEVEL_ID,
    });
    expect(useFloorplanStore.getState().activeLevelId).toBe(ogId);

    const stairId = useFloorplanStore.getState().addStair({ x: 200, z: 200 });
    const created = useFloorplanStore.getState().stairs.find((s) => s.id === stairId)!;
    expect(created.fromLevelId).toBe(DEFAULT_LEVEL_ID);
    expect(created.toLevelId).toBe(ogId);

    const json = useFloorplanStore.getState().exportJson();
    useFloorplanStore.getState().loadPreset('empty-room');
    expect(useFloorplanStore.getState().importJson(json)).toBe(true);
    expect(useFloorplanStore.getState().stairs).toHaveLength(1);
    expect(useFloorplanStore.getState().stairs[0].fromLevelId).toBe(DEFAULT_LEVEL_ID);
    expect(useFloorplanStore.getState().stairs[0].toLevelId).toBe(ogId);
  });

  it('allows single-floor stair, preserves it on JSON import, and handles geometry, collision, slabs, and 2D rendering', () => {
    expect(useFloorplanStore.getState().levels).toHaveLength(1);
    const stairId = useFloorplanStore.getState().addStair({ x: 200, z: 200 });
    const stair = useFloorplanStore.getState().stairs.find((s) => s.id === stairId)!;
    expect(stair.fromLevelId).toBe(DEFAULT_LEVEL_ID);
    expect(stair.toLevelId).toBe(DEFAULT_LEVEL_ID);

    // JSON round-trip keeps the single-floor stair
    const json = useFloorplanStore.getState().exportJson();
    useFloorplanStore.getState().loadPreset('empty-room');
    expect(useFloorplanStore.getState().importJson(json)).toBe(true);
    expect(useFloorplanStore.getState().stairs).toHaveLength(1);

    const state = useFloorplanStore.getState();
    const eg = state.levels[0];
    const geom = computeStairGeometry(state.stairs[0], eg, eg);
    expect(geom.totalRiseCm).toBe(eg.ceilingHeightCm + eg.slabThicknessCm);
    expect(geom.steps.length).toBeGreaterThanOrEqual(10);

    // Slabs: single floor produces no inter-floor slabs; multi-floor ignores any self-loop stair
    expect(
      computeLevelSlabs({
        levels: state.levels,
        corners: state.corners,
        walls: state.walls,
        stairs: state.stairs,
      })
    ).toEqual([]);

    // Collision: furniture placed right on top of the single-floor stair collides
    const furnId = useFloorplanStore.getState().addFurniture({
      name: 'Hocker',
      category: 'living',
      widthCm: 60,
      heightCm: 50,
      depthCm: 60,
      x: 200,
      z: 200,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
    });
    const afterFurn = useFloorplanStore.getState();
    const reports = evaluateFloorplanCollisions({
      levels: afterFurn.levels,
      stairs: afterFurn.stairs,
      corners: afterFurn.corners,
      walls: afterFurn.walls,
      openings: afterFurn.openings,
      furniture: afterFurn.furniture,
    });
    expect(reports[furnId].hasCollision).toBe(true);

    // 2D drawing renders the single-floor stair with treads
    const svg = ReactDOMServer.renderToStaticMarkup(
      React.createElement(
        'svg',
        null,
        React.createElement(StairsLayer, {
          setDragState: () => {},
          clientToWorldCm: () => ({ x: 0, z: 0 }),
        })
      )
    );
    expect(svg).toContain(`data-stair-id="${stairId}"`);
    expect(svg).toContain('<line');
  });
});

describe('Auftrag D — Punkt 6: Wand teilen behält Haustechnik, Dachschrägen, eingerastete Möbel und begrenzt Öffnungen', () => {
  beforeEach(() => {
    useFloorplanStore.getState().loadPreset('empty-room');
  });

  it('reassigns fixtures, duplicates roof slopes, updates snappedWallId, and bounds straddling openings on splitWallsAtCorner & splitWallAt', () => {
    let seq = 1;
    const gen = (p: string) => `${p}-gen-${seq++}`;
    const corners: Corner[] = [
      { id: 'c1', x: 0, z: 0 },
      { id: 'c2', x: 400, z: 0 },
      { id: 'cMid', x: 200, z: 0 },
    ];
    const walls: Wall[] = [
      { id: 'w1', startCornerId: 'c1', endCornerId: 'c2', thicknessCm: 15, heightCm: 250 },
    ];
    const openings: WallOpening[] = [
      // Straddles 200: 130..230 (share1=70 > share2=30) -> wall1, bounded within 200
      {
        id: 'op-left',
        wallId: 'w1',
        type: 'door',
        offsetFromStartCm: 130,
        widthCm: 100,
        heightCm: 200,
        sillHeightCm: 0,
      },
      // Straddles 200: 180..280 (share1=20 < share2=80) -> wall2, bounded within 200
      {
        id: 'op-right',
        wallId: 'w1',
        type: 'window',
        offsetFromStartCm: 180,
        widthCm: 100,
        heightCm: 120,
        sillHeightCm: 90,
      },
    ];
    const fixtures: WallFixture[] = [
      {
        id: 'fx-1',
        wallId: 'w1',
        type: 'socket',
        offsetFromStartCm: 80,
        widthCm: 14,
        heightCm: 8,
        depthCm: 3,
        elevationCm: 30,
      },
      {
        id: 'fx-2',
        wallId: 'w1',
        type: 'radiator',
        offsetFromStartCm: 300,
        widthCm: 80,
        heightCm: 60,
        depthCm: 12,
        elevationCm: 15,
      },
    ];
    const roofSlopes: RoofSlope[] = [
      { id: 'rs-1', wallId: 'w1', kneeWallHeightCm: 100, pitchDeg: 40, side: 'pos' },
    ];
    const furniture: FurnitureItem[] = [
      {
        id: 'f-left',
        name: 'Links',
        category: 'storage',
        widthCm: 60,
        heightCm: 80,
        depthCm: 40,
        x: 90,
        z: 27.5,
        elevationCm: 0,
        rotationYDeg: 0,
        color: '#64748b',
        snappedWallId: 'w1',
      },
      {
        id: 'f-right',
        name: 'Rechts',
        category: 'storage',
        widthCm: 60,
        heightCm: 80,
        depthCm: 40,
        x: 310,
        z: 27.5,
        elevationCm: 0,
        rotationYDeg: 0,
        color: '#64748b',
        snappedWallId: 'w1',
      },
    ];

    const res = splitWallsAtCorner(corners, walls, openings, corners[2], gen, {
      fixtures,
      roofSlopes,
      furniture,
    });

    expect(res.didSplit).toBe(true);
    expect(res.walls).toHaveLength(2);
    const [w1, w2] = res.walls;

    const opLeft = res.openings.find((o) => o.id === 'op-left')!;
    const opRight = res.openings.find((o) => o.id === 'op-right')!;
    expect(opLeft.wallId).toBe(w1.id);
    expect(opLeft.offsetFromStartCm + opLeft.widthCm).toBeLessThanOrEqual(200);
    expect(opRight.wallId).toBe(w2.id);
    expect(opRight.offsetFromStartCm).toBe(0);
    expect(opRight.offsetFromStartCm + opRight.widthCm).toBeLessThanOrEqual(200);

    const fx1 = res.fixtures.find((f) => f.id === 'fx-1')!;
    const fx2 = res.fixtures.find((f) => f.id === 'fx-2')!;
    expect(fx1.wallId).toBe(w1.id);
    expect(fx1.offsetFromStartCm).toBe(80);
    expect(fx2.wallId).toBe(w2.id);
    expect(fx2.offsetFromStartCm).toBe(100);

    expect(res.roofSlopes).toHaveLength(2);
    expect(res.roofSlopes.map((r) => r.wallId).sort()).toEqual([w1.id, w2.id].sort());

    expect(res.furniture.find((f) => f.id === 'f-left')!.snappedWallId).toBe(w1.id);
    expect(res.furniture.find((f) => f.id === 'f-right')!.snappedWallId).toBe(w2.id);

    // Also verify straddling opening wider than the winning half gets clamped to half length
    const shortRes = splitWallsAtCorner(
      [
        { id: 'c1', x: 0, z: 0 },
        { id: 'c2', x: 200, z: 0 },
        { id: 'cSplit', x: 140, z: 0 },
      ],
      [{ id: 'w1', startCornerId: 'c1', endCornerId: 'c2', thicknessCm: 15, heightCm: 250 }],
      [
        {
          id: 'op-wide',
          wallId: 'w1',
          type: 'window',
          offsetFromStartCm: 120, // 120..200: share1=20, share2=60 -> wall2 (len 60), width 80 clamped to 60!
          widthCm: 80,
          heightCm: 120,
          sillHeightCm: 90,
        },
      ],
      { id: 'cSplit', x: 140, z: 0 },
      gen
    );
    const opWide = shortRes.openings[0];
    expect(opWide.wallId).toBe(shortRes.walls[1].id);
    expect(opWide.offsetFromStartCm).toBe(0);
    expect(opWide.widthCm).toBe(60);
  });

  it('propagates accessories through splitCrossingWalls and store actions splitWallAt & addWallWithCorners', () => {
    const store = useFloorplanStore.getState();
    const wallId = store.addWallWithCorners({ x: 0, z: 100 }, { x: 400, z: 100 });
    const fxRightId = useFloorplanStore.getState().addFixture({
      wallId,
      type: 'socket',
      offsetFromStartCm: 320,
      widthCm: 14,
      heightCm: 8,
      depthCm: 3,
      elevationCm: 30,
    });
    useFloorplanStore.getState().addRoofSlope({
      wallId,
      kneeWallHeightCm: 95,
      pitchDeg: 42,
    });
    const furnId = useFloorplanStore.getState().addFurniture({
      name: 'Kommode',
      category: 'storage',
      widthCm: 80,
      heightCm: 80,
      depthCm: 40,
      x: 330,
      z: 127.5,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
      snappedWallId: wallId,
    });

    // Draw a crossing wall from (200, 0) to (200, 200) -> X-junction splits wallId at x=200
    useFloorplanStore.getState().addWallWithCorners({ x: 200, z: 0 }, { x: 200, z: 200 });

    const afterCross = useFloorplanStore.getState();
    const fxAfter = afterCross.fixtures.find((f) => f.id === fxRightId)!;
    expect(fxAfter.wallId).not.toBe(wallId);
    expect(fxAfter.offsetFromStartCm).toBeCloseTo(120, 1);
    expect(afterCross.roofSlopes).toHaveLength(2);
    expect(afterCross.furniture.find((f) => f.id === furnId)!.snappedWallId).toBe(fxAfter.wallId);

    // Direct splitCrossingWalls unit check as well
    let seq = 1;
    const crossRes = splitCrossingWalls(
      [
        { id: 'c1', x: 0, z: 100 },
        { id: 'c2', x: 400, z: 100 },
        { id: 'c3', x: 200, z: 0 },
        { id: 'c4', x: 200, z: 200 },
      ],
      [{ id: 'w-horiz', startCornerId: 'c1', endCornerId: 'c2', thicknessCm: 15, heightCm: 250 }],
      [],
      { id: 'w-vert', startCornerId: 'c3', endCornerId: 'c4', thicknessCm: 15, heightCm: 250 },
      (p) => `${p}-${seq++}`,
      {
        fixtures: [
          {
            id: 'fx-a',
            wallId: 'w-horiz',
            type: 'switch',
            offsetFromStartCm: 260,
            widthCm: 8,
            heightCm: 8,
            depthCm: 3,
            elevationCm: 105,
          },
        ],
        roofSlopes: [{ id: 'rs-a', wallId: 'w-horiz', kneeWallHeightCm: 100, pitchDeg: 40 }],
        furniture: [
          {
            id: 'f-a',
            name: 'Schrank',
            category: 'storage',
            widthCm: 60,
            heightCm: 180,
            depthCm: 40,
            x: 280,
            z: 127.5,
            elevationCm: 0,
            rotationYDeg: 0,
            color: '#64748b',
            snappedWallId: 'w-horiz',
          },
        ],
      }
    );
    expect(crossRes.fixtures[0].wallId).not.toBe('w-horiz');
    expect(crossRes.fixtures[0].offsetFromStartCm).toBeCloseTo(60, 1);
    expect(crossRes.roofSlopes).toHaveLength(2);
    expect(crossRes.furniture[0].snappedWallId).toBe(crossRes.fixtures[0].wallId);
  });
});

describe('Auftrag D — Punkt 7: Geschosshöhe bei neuer Wand & Haustechnik bei updateWallLengthCm', () => {
  beforeEach(() => {
    useFloorplanStore.getState().loadPreset('empty-room');
  });

  it('uses active level ceilingHeightCm for addWallWithCorners and clamps fixtures on updateWallLengthCm', () => {
    useFloorplanStore.getState().updateLevel(DEFAULT_LEVEL_ID, { ceilingHeightCm: 320 });
    const wallId = useFloorplanStore
      .getState()
      .addWallWithCorners({ x: 50, z: 50 }, { x: 450, z: 50 });

    const wall = useFloorplanStore.getState().walls.find((w) => w.id === wallId)!;
    expect(wall.heightCm).toBe(320);

    const fxId = useFloorplanStore.getState().addFixture({
      wallId,
      type: 'radiator',
      offsetFromStartCm: 340,
      widthCm: 80,
      heightCm: 60,
      depthCm: 12,
      elevationCm: 15,
    });

    // Shorten wall from 400 cm to 200 cm -> fixture (width 80, halfW 40) must clamp to <= 160
    useFloorplanStore.getState().updateWallLengthCm(wallId, 200);
    const fxAfter = useFloorplanStore.getState().fixtures.find((f) => f.id === fxId)!;
    expect(fxAfter.offsetFromStartCm).toBe(160);
  });
});

describe('Auftrag D — Punkt 8: Varianten-Vergleich Debounce 300ms, 0-Varianten-Skip und levels/stairs', () => {
  beforeEach(() => {
    useFloorplanStore.getState().loadPreset('rectangular-room');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does not compute when 0 variants exist and debounces 300 ms during furniture drag', () => {
    vi.useFakeTimers();
    const compareSpy = vi.spyOn(layoutVariantsMod, 'compareLayoutVariants');
    const itemId = useFloorplanStore.getState().addFurniture({
      name: 'Tisch',
      category: 'living',
      widthCm: 100,
      heightCm: 75,
      depthCm: 80,
      x: 200,
      z: 200,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
    });

    // 0 variants: mounting and dragging must never trigger compareLayoutVariants
    const mounted = mountTree(React.createElement(LayoutVariantsSection));
    useFloorplanStore.getState().moveFurniture(itemId, 210, 200, { recordHistory: false });
    flushAll();
    vi.advanceTimersByTime(1000);
    expect(compareSpy).toHaveBeenCalledTimes(0);

    // Save 1 variant -> initial render computes once, subsequent rapid drags debounce 300ms
    useFloorplanStore.getState().saveLayoutVariant('Variante A');
    flushAll();
    const callsAfterSave = compareSpy.mock.calls.length;
    expect(callsAfterSave).toBe(1);

    for (let step = 1; step <= 5; step++) {
      vi.advanceTimersByTime(50);
      useFloorplanStore
        .getState()
        .moveFurniture(itemId, 210 + step * 5, 200, { recordHistory: false });
      flushAll();
    }
    // Still no recompute during rapid drag or 299 ms after last drag
    vi.advanceTimersByTime(299);
    expect(compareSpy).toHaveBeenCalledTimes(callsAfterSave);

    // At 300 ms after last drag: computes exactly once!
    vi.advanceTimersByTime(1);
    flushAll();
    expect(compareSpy).toHaveBeenCalledTimes(callsAfterSave + 1);

    mounted.unmount();
  });

  it('passes levels and stairs to variant comparison so multi-floor furniture does not falsely collide', () => {
    useFloorplanStore.getState().loadPreset('empty-room');
    const ogId = useFloorplanStore.getState().addLevel({
      name: '1. OG',
      direction: 'above',
      copyFromLevelId: DEFAULT_LEVEL_ID,
    });
    useFloorplanStore.getState().addStair({ x: 80, z: 200, widthCm: 80, riserCount: 8, treadDepthCm: 24 });
    // Place furniture at identical (x, z) on EG and OG (away from the stair)
    useFloorplanStore.getState().addFurniture({
      name: 'Sofa EG',
      category: 'living',
      widthCm: 140,
      heightCm: 80,
      depthCm: 80,
      x: 320,
      z: 220,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
      levelId: DEFAULT_LEVEL_ID,
    });
    useFloorplanStore.getState().addFurniture({
      name: 'Sofa OG',
      category: 'living',
      widthCm: 140,
      heightCm: 80,
      depthCm: 80,
      x: 320,
      z: 220,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
      levelId: ogId,
    });
    const varId = useFloorplanStore.getState().saveLayoutVariant('Multi-Floor');

    const compareSpy = vi.spyOn(layoutVariantsMod, 'compareLayoutVariants');
    const mounted = mountTree(React.createElement(LayoutVariantsSection));

    expect(compareSpy).toHaveBeenCalledTimes(1);
    const passedArch = compareSpy.mock.calls[0][0];
    expect(passedArch.levels).toHaveLength(2);
    expect(passedArch.stairs).toHaveLength(1);

    const card = findNodes(
      mounted.container,
      (n) => n.props['data-testid'] === `variant-card-${varId}`
    )[0];
    expect(getText(card)).toContain('0 Koll.');

    mounted.unmount();
  });
});

describe('Auftrag D — Punkt 9: useActiveLevelEntities Memoisierung & FurnitureCatalogSection React.memo', () => {
  beforeEach(() => {
    useFloorplanStore.getState().loadPreset('rectangular-room');
  });

  it('returns a referentially stable object from useActiveLevelEntities across unrelated store updates', () => {
    const snapshots: ReturnType<typeof useActiveLevelEntities>[] = [];
    const Probe: React.FC = () => {
      const entities = useActiveLevelEntities();
      const timeOfDay = useFloorplanStore((s) => s.timeOfDay);
      snapshots.push(entities);
      return React.createElement('div', null, String(timeOfDay));
    };

    const mounted = mountTree(React.createElement(Probe));
    expect(snapshots).toHaveLength(1);

    useFloorplanStore.getState().setTimeOfDay(15.5);
    flushAll();
    expect(snapshots).toHaveLength(2);
    expect(snapshots[1]).toBe(snapshots[0]);

    mounted.unmount();
  });

  it('memoizes FurnitureCatalogSection and passes a stable onAddTemplate handler from InspectorSidebar during drag', () => {
    expect((FurnitureCatalogSection as unknown as { $$typeof?: symbol }).$$typeof).toBe(
      Symbol.for('react.memo')
    );

    const furnId = useFloorplanStore.getState().addFurniture({
      name: 'Sessel',
      category: 'living',
      widthCm: 80,
      heightCm: 80,
      depthCm: 80,
      x: 200,
      z: 200,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
    });

    const mounted = mountTree(React.createElement(InspectorSidebar));
    const findFirstCatalogBtn = () =>
      findNodes(
        mounted.container,
        (n) => n.type === 'button' && n.props.className === 'catalog-item-btn'
      )[0];

    const initialClickHandler = findFirstCatalogBtn().props.onClick;

    // Drag furniture repeatedly -> FurnitureCatalogSection must NOT re-render (button onClick identity unchanged)
    for (let i = 1; i <= 5; i++) {
      useFloorplanStore
        .getState()
        .moveFurniture(furnId, 200 + i * 10, 200, { recordHistory: false });
      flushAll();
    }

    expect(findFirstCatalogBtn().props.onClick).toBe(initialClickHandler);

    mounted.unmount();
  });
});

describe('Auftrag D — Punkt 10: GLB-Szene nach Maß-Auslesen freigeben (FurnitureInspector)', () => {
  beforeEach(() => {
    useFloorplanStore.getState().loadPreset('empty-room');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('disposes parsed.scene geometry, material, and textures after reading GLB dimensions', async () => {
    const furnId = useFloorplanStore.getState().addFurniture({
      name: 'Custom',
      category: 'custom',
      widthCm: 100,
      heightCm: 100,
      depthCm: 60,
      x: 200,
      z: 200,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
    });

    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const material = new THREE.MeshStandardMaterial({ map: texture });
    const mesh = new THREE.Mesh(geometry, material);
    const scene = new THREE.Group();
    scene.add(mesh);

    const geoDispose = vi.spyOn(geometry, 'dispose');
    const matDispose = vi.spyOn(material, 'dispose');
    const texDispose = vi.spyOn(texture, 'dispose');

    vi.spyOn(customModelStoreMod, 'parseGlbSceneAndDimensionsCm').mockResolvedValue({
      scene,
      widthCm: 120.4,
      heightCm: 85.2,
      depthCm: 60.1,
      boundsMin: new THREE.Vector3(-0.6, 0, -0.3),
      boundsMax: new THREE.Vector3(0.6, 0.85, 0.3),
    });
    vi.spyOn(customModelStoreMod, 'putCustomModelBlob').mockResolvedValue(true);

    const item = useFloorplanStore.getState().furniture.find((f) => f.id === furnId)!;
    const mounted = mountTree(
      React.createElement(FurnitureInspector, { selectedFurniture: item })
    );

    const fileInput = findNodes(
      mounted.container,
      (n) => n.type === 'input' && n.props.type === 'file'
    )[0];
    const onChange = fileInput.props.onChange as (e: {
      target: { files: Array<{ name: string; arrayBuffer: () => Promise<ArrayBuffer> }>; value: string };
    }) => Promise<void>;

    const fakeFile = {
      name: 'chair.glb',
      arrayBuffer: async () => new ArrayBuffer(8),
    };
    onChange({ target: { files: [fakeFile], value: 'chair.glb' } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    flushAll();

    expect(geoDispose).toHaveBeenCalledTimes(1);
    expect(matDispose).toHaveBeenCalledTimes(1);
    expect(texDispose).toHaveBeenCalledTimes(1);

    const updated = useFloorplanStore.getState().furniture.find((f) => f.id === furnId)!;
    expect(updated.widthCm).toBe(120);
    expect(updated.heightCm).toBe(85);
    expect(updated.depthCm).toBe(60);
    expect(updated.customModelFilename).toBe('chair.glb');

    mounted.unmount();
  });
});
