import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import Reconciler from 'react-reconciler';
import * as THREE from 'three';

import { useFloorplanStore } from '../src/store/useFloorplanStore';
import { setGlobalLanguage } from '../src/i18n/i18n';
import { WallInspector } from '../src/components/sidebar/WallInspector';
import { FixtureInspector } from '../src/components/sidebar/FixtureInspector';
import { StairInspector } from '../src/components/sidebar/StairInspector';
import { InspectorSidebar } from '../src/components/sidebar/InspectorSidebar';
import { getWallGeometry } from '../src/core/wallMath';
import type { BuildingLevel, Corner, FurnitureItem, Wall } from '../src/core/types';

vi.mock('../src/components/viewer3d/PostFX3D', () => {
  const MockPostFX3D: React.FC = () => React.createElement('mock-postfx-3d', null);
  return { PostFX3D: MockPostFX3D, default: MockPostFX3D };
});

type FrameCallback = (
  state: {
    gl: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.Camera;
    invalidate: () => void;
    controls: typeof r3fMockState.controls;
    size: { width: number; height: number };
  },
  delta: number
) => void;

const r3fMockState: {
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  controls: {
    target: THREE.Vector3;
    update: ReturnType<typeof vi.fn>;
    addEventListener: (type: string, cb: () => void) => void;
    removeEventListener: (type: string, cb: () => void) => void;
    emit: (type: string) => void;
  };
  invalidate: ReturnType<typeof vi.fn>;
  size: { width: number; height: number };
  frameCallbacks: Set<FrameCallback>;
} = {
  gl: null as unknown as THREE.WebGLRenderer,
  scene: new THREE.Scene(),
  camera: new THREE.OrthographicCamera(-300, 300, 350, -350, 10, 12000),
  controls: null as unknown as typeof r3fMockState.controls,
  invalidate: vi.fn(),
  size: { width: 600, height: 700 },
  frameCallbacks: new Set(),
};

function createMockOrbitControls() {
  const listeners = new Map<string, Set<() => void>>();
  return {
    target: new THREE.Vector3(),
    update: vi.fn(),
    addEventListener(type: string, cb: () => void) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(cb);
    },
    removeEventListener(type: string, cb: () => void) {
      listeners.get(type)?.delete(cb);
    },
    emit(type: string) {
      listeners.get(type)?.forEach((cb) => cb());
    },
  };
}

function createMockGl() {
  return {
    domElement: { toDataURL: vi.fn(() => 'data:image/png;base64,FAKE') },
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 1,
    shadowMap: { enabled: true, autoUpdate: true, needsUpdate: false },
    getRenderTarget: vi.fn(() => null),
    setRenderTarget: vi.fn(),
    render: vi.fn(),
  } as unknown as THREE.WebGLRenderer;
}

function resetR3fMock(options?: {
  projection?: 'orthographic' | 'perspective';
  width?: number;
  height?: number;
}) {
  const w = options?.width ?? 600;
  const h = options?.height ?? 700;
  r3fMockState.gl = createMockGl();
  r3fMockState.scene = new THREE.Scene();
  r3fMockState.size = { width: w, height: h };
  r3fMockState.camera =
    options?.projection === 'perspective'
      ? new THREE.PerspectiveCamera(42, w / h, 5, 12000)
      : new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 10, 12000);
  r3fMockState.controls = createMockOrbitControls();
  r3fMockState.invalidate = vi.fn();
  r3fMockState.frameCallbacks.clear();
}

function runFrames(count = 1, delta = 0.05) {
  for (let i = 0; i < count; i++) {
    for (const cb of r3fMockState.frameCallbacks) {
      cb(
        {
          gl: r3fMockState.gl,
          scene: r3fMockState.scene,
          camera: r3fMockState.camera,
          invalidate: r3fMockState.invalidate,
          controls: r3fMockState.controls,
          size: r3fMockState.size,
        },
        delta
      );
    }
  }
}

vi.mock('@react-three/fiber', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@react-three/fiber');
  return {
    ...actual,
    Canvas: ({
      children,
      ...props
    }: {
      children?: React.ReactNode;
      [key: string]: unknown;
    }) => React.createElement('r3f-canvas', props, children),
    useThree: <T,>(selector?: (state: typeof r3fMockState) => T) =>
      selector ? selector(r3fMockState) : r3fMockState,
    useFrame: (cb: FrameCallback) => {
      const cbRef = React.useRef(cb);
      cbRef.current = cb;
      React.useEffect(() => {
        const wrapper: FrameCallback = (state, delta) => cbRef.current(state, delta);
        r3fMockState.frameCallbacks.add(wrapper);
        return () => {
          r3fMockState.frameCallbacks.delete(wrapper);
        };
      }, []);
    },
  };
});

vi.mock('@react-three/drei', () => ({
  Environment: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('drei-environment', props, children as React.ReactNode),
  Lightformer: (props: Record<string, unknown>) =>
    React.createElement('drei-lightformer', props),
  RoundedBox: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('drei-rounded-box', props, children as React.ReactNode),
  Edges: (props: Record<string, unknown>) => React.createElement('drei-edges', props),
  Html: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('drei-html', props, children as React.ReactNode),
  OrbitControls: (props: Record<string, unknown>) =>
    React.createElement('drei-orbit-controls', props),
  OrthographicCamera: (props: Record<string, unknown>) =>
    React.createElement('drei-ortho-cam', props),
  PerspectiveCamera: (props: Record<string, unknown>) =>
    React.createElement('drei-persp-cam', props),
  Grid: (props: Record<string, unknown>) => React.createElement('drei-grid', props),
  Text: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('drei-text', props, children as React.ReactNode),
  Line: (props: Record<string, unknown>) => React.createElement('drei-line', props),
}));

interface HostNode {
  type: string;
  props: Record<string, unknown>;
  children: (HostNode | string)[];
  publicInstance: unknown;
  contains: (target: unknown) => boolean;
}

function createPublicInstance(type: string, props: Record<string, unknown>, node: HostNode): unknown {
  if (type === 'group') {
    const g = new THREE.Group();
    if (typeof props.name === 'string') g.name = props.name;
    return g;
  }
  if (type === 'object3D') return new THREE.Object3D();
  if (type === 'directionalLight') return new THREE.DirectionalLight();
  if (type === 'orthographicCamera') {
    const args = Array.isArray(props.args) ? (props.args as number[]) : [-1, 1, 1, -1, 0, 10];
    return new THREE.OrthographicCamera(args[0], args[1], args[2], args[3], args[4], args[5]);
  }
  return node;
}

function createHostNode(type: string, props: Record<string, unknown>): HostNode {
  const node: HostNode = {
    type,
    props,
    children: [],
    publicInstance: null,
    contains(target: unknown): boolean {
      if (target === node) return true;
      for (const child of node.children) {
        if (typeof child !== 'string' && child.contains(target)) return true;
      }
      return false;
    },
  };
  node.publicInstance = createPublicInstance(type, props, node);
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
  createInstance: (type, props) => createHostNode(type, props),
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
  commitTextUpdate() {},
  prepareForCommit: () => null,
  resetAfterCommit() {},
  clearContainer(container) {
    container.children = [];
  },
  getPublicInstance: (instance) =>
    typeof instance === 'string' ? instance : instance.publicInstance,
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
  hideInstance() {},
  hideTextInstance() {},
  unhideInstance() {},
  unhideTextInstance() {},
};

const testReconciler = Reconciler(testHostConfig);

function flushAll() {
  testReconciler.flushSync(() => {}, undefined);
  testReconciler.flushPassiveEffects();
}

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

function fireFocus(input: HostNode) {
  testReconciler.flushSync(() => {
    (input.props.onFocus as (() => void) | undefined)?.();
  }, undefined);
  testReconciler.flushPassiveEffects();
}

function fireChange(input: HostNode, value: string) {
  testReconciler.flushSync(() => {
    (input.props.onChange as ((e: { target: { value: string } }) => void) | undefined)?.({
      target: { value },
    });
  }, undefined);
  testReconciler.flushPassiveEffects();
}

function fireBlur(input: HostNode) {
  testReconciler.flushSync(() => {
    (input.props.onBlur as (() => void) | undefined)?.();
  }, undefined);
  testReconciler.flushPassiveEffects();
}

function fireKeyDown(input: HostNode, key: string) {
  testReconciler.flushSync(() => {
    (
      input.props.onKeyDown as
        | ((e: { key: string; preventDefault: () => void }) => void)
        | undefined
    )?.({ key, preventDefault: () => {} });
  }, undefined);
  testReconciler.flushPassiveEffects();
}

function createWindowMock() {
  const listeners = new Map<string, Set<EventListener>>();
  return {
    listeners,
    addEventListener: vi.fn((type: string, cb: EventListener) => {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(cb);
    }),
    removeEventListener: vi.fn((type: string, cb: EventListener) => {
      listeners.get(type)?.delete(cb);
    }),
    dispatchEvent: (event: Event) => {
      const cbs = Array.from(listeners.get(event.type) ?? []);
      for (const cb of cbs) cb(event);
      return true;
    },
  };
}

function setupTwoFloorStore() {
  const levels: BuildingLevel[] = [
    { id: 'level-0', name: 'EG', index: 0, elevationCm: 0, ceilingHeightCm: 250, slabThicknessCm: 20 },
    { id: 'level-1', name: 'OG', index: 1, elevationCm: 270, ceilingHeightCm: 250, slabThicknessCm: 20 },
  ];
  const corners: Corner[] = [
    { id: 'l0-c1', x: 0, z: 0, levelId: 'level-0' },
    { id: 'l0-c2', x: 500, z: 0, levelId: 'level-0' },
    { id: 'l0-c3', x: 500, z: 400, levelId: 'level-0' },
    { id: 'l0-c4', x: 0, z: 400, levelId: 'level-0' },
    { id: 'l1-c1', x: 0, z: 0, levelId: 'level-1' },
    { id: 'l1-c2', x: 500, z: 0, levelId: 'level-1' },
    { id: 'l1-c3', x: 500, z: 400, levelId: 'level-1' },
    { id: 'l1-c4', x: 0, z: 400, levelId: 'level-1' },
  ];
  const walls: Wall[] = [
    { id: 'l0-w1', startCornerId: 'l0-c1', endCornerId: 'l0-c2', thicknessCm: 15, heightCm: 250, levelId: 'level-0' },
    { id: 'l0-w2', startCornerId: 'l0-c2', endCornerId: 'l0-c3', thicknessCm: 15, heightCm: 250, levelId: 'level-0' },
    { id: 'l0-w3', startCornerId: 'l0-c3', endCornerId: 'l0-c4', thicknessCm: 15, heightCm: 250, levelId: 'level-0' },
    { id: 'l0-w4', startCornerId: 'l0-c4', endCornerId: 'l0-c1', thicknessCm: 15, heightCm: 250, levelId: 'level-0' },
    { id: 'l1-w1', startCornerId: 'l1-c1', endCornerId: 'l1-c2', thicknessCm: 15, heightCm: 250, levelId: 'level-1' },
    { id: 'l1-w2', startCornerId: 'l1-c2', endCornerId: 'l1-c3', thicknessCm: 15, heightCm: 250, levelId: 'level-1' },
    { id: 'l1-w3', startCornerId: 'l1-c3', endCornerId: 'l1-c4', thicknessCm: 15, heightCm: 250, levelId: 'level-1' },
    { id: 'l1-w4', startCornerId: 'l1-c4', endCornerId: 'l1-c1', thicknessCm: 15, heightCm: 250, levelId: 'level-1' },
  ];
  const furniture: FurnitureItem[] = [
    {
      id: 'f-l0',
      name: 'Sofa',
      category: 'living',
      widthCm: 160,
      heightCm: 80,
      depthCm: 80,
      x: 200,
      z: 200,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
      visual: 'box',
      levelId: 'level-0',
    },
  ];
  useFloorplanStore.setState({
    levels,
    activeLevelId: 'level-0',
    levelViewMode: 'active-only',
    corners,
    walls,
    openings: [],
    furniture,
    rugs: [],
    stairs: [],
    roomLabels: [],
    roofSlopes: [],
    fixtures: [],
    selectedId: null,
    selectedIds: [],
    selectedType: null,
    viewMode: 'split',
    cameraPreset: 'axonometric',
    cameraPresetNonce: 0,
    cameraEyeLevelCm: 170,
    qualityMode: 'performance',
    renderTheme: 'studio',
    showDecor: true,
    cutawayEnabled: false,
    undoStack: [],
    redoStack: [],
    canUndo: false,
    canRedo: false,
  });
}

describe('Auftrag J — Punkt 1: Bodenschatten bäckt neu bei Teppich, Treppe, Haustechnik, Dachschräge und Ansichtsstatus', () => {
  beforeEach(() => {
    resetR3fMock();
    setupTwoFloorStore();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('re-bakes floor contact shadows in StudioStage3D when moving a rug, toggling showDecor, or changing levelViewMode', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);

    const rugId = useFloorplanStore.getState().addRug({
      name: 'Teppich',
      widthCm: 200,
      depthCm: 150,
      x: 200,
      z: 200,
      rotationYDeg: 0,
    });

    const { StudioStage3D } = await import('../src/components/viewer3d/StudioStage3D');
    const mounted = mountTree(
      React.createElement(StudioStage3D, {
        roomBounds: { minX: 0, maxX: 500, minZ: 0, maxZ: 400, cx: 250, cz: 200 },
        theme: 'studio',
      })
    );

    const mockGl = r3fMockState.gl as unknown as { render: ReturnType<typeof vi.fn> };
    runFrames(1); // initial bake: floor (5) + plinth (5) = 10
    expect(mockGl.render).toHaveBeenCalledTimes(10);

    // Move rug -> floor shadow must re-bake (+5 renders), plinth stays untouched
    vi.advanceTimersByTime(300);
    useFloorplanStore.getState().moveRug(rugId, 300, 220, { recordHistory: false });
    flushAll();
    runFrames(1);
    expect(mockGl.render).toHaveBeenCalledTimes(15);

    // Toggle showDecor -> floor shadow must re-bake (+5 renders)
    vi.advanceTimersByTime(300);
    useFloorplanStore.getState().setShowDecor(false);
    flushAll();
    runFrames(1);
    expect(mockGl.render).toHaveBeenCalledTimes(20);

    // Toggle levelViewMode -> floor shadow must re-bake (+5 renders)
    vi.advanceTimersByTime(300);
    useFloorplanStore.getState().setLevelViewMode('all-stacked');
    flushAll();
    runFrames(1);
    expect(mockGl.render).toHaveBeenCalledTimes(25);

    mounted.unmount();
  });
});

describe('Auftrag J — Punkt 2: Kamera folgt der Geschosshöhe auch ohne Geschosswechsel', () => {
  let mockWin: ReturnType<typeof createWindowMock>;

  beforeEach(() => {
    resetR3fMock({ projection: 'orthographic', width: 600, height: 700 });
    mockWin = createWindowMock();
    vi.stubGlobal('window', mockWin);
    setupTwoFloorStore();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shifts camera and orbit target by +30 cm when EG ceiling height increases from 250 to 280 while OG is active', async () => {
    const { CameraController } = await import(
      '../src/components/viewer3d/CameraController3D'
    );
    useFloorplanStore.setState({ activeLevelId: 'level-1' });
    const roomBounds = { minX: 0, maxX: 500, minZ: 0, maxZ: 400, cx: 250, cz: 200 };

    const mounted = mountTree(React.createElement(CameraController, { roomBounds }));
    const camYBefore = r3fMockState.camera.position.y;
    const targetYBefore = r3fMockState.controls.target.y;

    // Increase EG ceiling height from 250 to 280 -> OG elevation rises from 270 to 300 (+30 cm)
    useFloorplanStore.getState().updateLevel('level-0', { ceilingHeightCm: 280 });
    flushAll();

    expect(r3fMockState.camera.position.y).toBeCloseTo(camYBefore + 30, 3);
    expect(r3fMockState.controls.target.y).toBeCloseTo(targetYBefore + 30, 3);

    mounted.unmount();
  });

  it('shifts first-person camera vertically when active level elevation changes without resetting walk position', async () => {
    const { CameraController } = await import(
      '../src/components/viewer3d/CameraController3D'
    );
    resetR3fMock({ projection: 'perspective', width: 800, height: 600 });
    useFloorplanStore.setState({
      activeLevelId: 'level-1',
      viewMode: '3d-persp',
      cameraPreset: 'first-person',
      cameraPresetNonce: 1,
      cameraEyeLevelCm: 170,
    });
    const roomBounds = { minX: 0, maxX: 500, minZ: 0, maxZ: 400, cx: 250, cz: 200 };

    const mounted = mountTree(React.createElement(CameraController, { roomBounds }));
    runFrames(40, 0.1);

    // Walk to a custom position inside OG
    r3fMockState.camera.position.set(310, 440, 220);
    r3fMockState.controls.target.set(200, 440, 220);

    // Raise EG ceiling by +30 cm -> OG floor rises +30 cm
    useFloorplanStore.getState().updateLevel('level-0', { ceilingHeightCm: 280 });
    flushAll();

    expect(r3fMockState.camera.position.x).toBeCloseTo(310, 3);
    expect(r3fMockState.camera.position.y).toBeCloseTo(470, 3);
    expect(r3fMockState.controls.target.y).toBeCloseTo(470, 3);

    mounted.unmount();
  });

  it('does not double-shift camera when elevation changes in the same step as a camera re-fit', async () => {
    const { CameraController } = await import(
      '../src/components/viewer3d/CameraController3D'
    );
    useFloorplanStore.setState({ activeLevelId: 'level-1', viewMode: 'split' });
    const roomBounds = { minX: 0, maxX: 500, minZ: 0, maxZ: 400, cx: 250, cz: 200 };

    const mounted = mountTree(React.createElement(CameraController, { roomBounds }));

    // Simultaneously raise EG ceiling (+30 cm -> OG elevation 300) AND switch viewMode (triggers immediate fit)
    useFloorplanStore.getState().updateLevel('level-0', { ceilingHeightCm: 280 });
    useFloorplanStore.getState().setViewMode('3d-iso');
    flushAll();

    // Target Y should be centered on OG walls [300..550] -> 425, NOT 425 + 30 = 455!
    expect(r3fMockState.controls.target.y).toBeCloseTo(425, 1);

    mounted.unmount();
  });
});

describe('Auftrag J — Punkt 3: Zug in 3D endet sauber bei window blur und Mausbewegung mit buttons === 0', () => {
  let mockWin: ReturnType<typeof createWindowMock>;
  let rafQueue: Array<() => void>;

  beforeEach(() => {
    resetR3fMock();
    mockWin = createWindowMock();
    rafQueue = [];
    vi.stubGlobal('window', mockWin);
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    setupTwoFloorStore();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('ends furniture drag on window blur and on mouse pointermove with buttons === 0, while keeping touch drags alive', async () => {
    const { Scene3D } = await import('../src/components/viewer3d/Scene3D');
    const mounted = mountTree(React.createElement(Scene3D));

    const getOrbitEnabled = () =>
      findNodes(mounted.container, (n) => n.type === 'drei-orbit-controls')[0].props.enabled;
    const getHitMesh = () =>
      findNodes(
        mounted.container,
        (n) =>
          n.type === 'mesh' &&
          typeof n.props.onPointerDown === 'function' &&
          (n.props.userData as { exportIgnore?: boolean } | undefined)?.exportIgnore === true
      )[0];
    const getDragPlane = () =>
      findNodes(mounted.container, (n) => n.type === 'mesh' && n.props.name === 'drag-plane-3d')[0];

    // 1. Start drag, queue a move, then fire window blur -> drag ends and pending move flushes
    (getHitMesh().props.onPointerDown as (e: { stopPropagation: () => void; point: THREE.Vector3 }) => void)({
      stopPropagation: vi.fn(),
      point: new THREE.Vector3(200, 0, 200),
    });
    flushAll();
    expect(getOrbitEnabled()).toBe(false);

    (getDragPlane().props.onPointerMove as (e: {
      stopPropagation: () => void;
      point: THREE.Vector3;
      pointerType: string;
      buttons: number;
    }) => void)({
      stopPropagation: vi.fn(),
      point: new THREE.Vector3(240, 0, 210),
      pointerType: 'mouse',
      buttons: 1,
    });

    mockWin.dispatchEvent(new Event('blur'));
    flushAll();

    expect(getOrbitEnabled()).toBe(true);
    expect(getDragPlane()).toBeUndefined();
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === 'f-l0')!.x).toBe(240);

    // 2. Start drag again: touch move with buttons === 0 MUST NOT end drag
    (getHitMesh().props.onPointerDown as (e: { stopPropagation: () => void; point: THREE.Vector3 }) => void)({
      stopPropagation: vi.fn(),
      point: new THREE.Vector3(240, 0, 210),
    });
    flushAll();
    expect(getOrbitEnabled()).toBe(false);

    (getDragPlane().props.onPointerMove as (e: {
      stopPropagation: () => void;
      point: THREE.Vector3;
      pointerType: string;
      buttons: number;
    }) => void)({
      stopPropagation: vi.fn(),
      point: new THREE.Vector3(260, 0, 220),
      pointerType: 'touch',
      buttons: 0,
    });
    flushAll();
    expect(getOrbitEnabled()).toBe(false);
    expect(getDragPlane()).toBeDefined();

    // 3. Mouse move with buttons === 0 MUST end drag cleanly without jumping to stray position (400, 350)
    (getDragPlane().props.onPointerMove as (e: {
      stopPropagation: () => void;
      point: THREE.Vector3;
      pointerType: string;
      buttons: number;
    }) => void)({
      stopPropagation: vi.fn(),
      point: new THREE.Vector3(400, 0, 350),
      pointerType: 'mouse',
      buttons: 0,
    });
    flushAll();

    expect(getOrbitEnabled()).toBe(true);
    expect(getDragPlane()).toBeUndefined();
    // Flushed the last valid drag position (260), did NOT apply the buttons===0 hover position (400)
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === 'f-l0')!.x).toBe(260);

    // 4. Elevation gizmo drag also ends on container mouse pointermove with buttons === 0
    useFloorplanStore.getState().selectEntity('f-l0', 'furniture');
    flushAll();
    const elevHandle = findNodes(
      mounted.container,
      (n) => n.type === 'group' && n.props.name === 'elevation-handle-gizmo-3d'
    )[0];
    (elevHandle.props.onPointerDown as (e: { stopPropagation: () => void; clientY: number }) => void)({
      stopPropagation: vi.fn(),
      clientY: 300,
    });
    flushAll();
    expect(getOrbitEnabled()).toBe(false);

    const rootDiv = findNodes(
      mounted.container,
      (n) => n.type === 'div' && typeof n.props.onPointerMove === 'function'
    )[0];
    (rootDiv.props.onPointerMove as (e: { clientY: number; pointerType: string; buttons: number }) => void)({
      clientY: 100,
      pointerType: 'mouse',
      buttons: 0,
    });
    flushAll();
    expect(getOrbitEnabled()).toBe(true);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === 'f-l0')!.elevationCm).toBe(0);

    mounted.unmount();
  });
});

describe('Auftrag J — Punkt 4 & 6: Gerundete Anzeige, abgeleitete Werte & Stufenanzahl-Reset in Inspektoren', () => {
  beforeEach(() => {
    setGlobalLanguage('de');
    useFloorplanStore.getState().loadPreset('empty-room');
  });

  it('WallInspector shows true length with max 1 decimal, commits consciously typed rounded value, and does nothing on focus+blur without typing', () => {
    // 1) Wall of 380.4 cm: displays "380.4"; typing "380" + Enter changes wall length to 380
    const wallId = useFloorplanStore
      .getState()
      .addWallWithCorners({ x: 0, z: 0 }, { x: 380.4, z: 0 });

    const Host: React.FC = () => {
      const wall = useFloorplanStore((s) => s.walls.find((w) => w.id === wallId)!);
      return React.createElement(WallInspector, { selectedWall: wall });
    };

    const mounted = mountTree(React.createElement(Host));
    const getLengthInput = () => findInputByLabelText(mounted.container, 'Wandlänge');

    expect(getLengthInput().props.value).toBe('380.4');

    // Focus + blur without typing changes nothing
    const undoBefore = useFloorplanStore.getState().undoStack.length;
    fireFocus(getLengthInput());
    fireBlur(getLengthInput());
    expect(useFloorplanStore.getState().undoStack.length).toBe(undoBefore);

    // Consciously typing "380" + Enter commits 380
    fireFocus(getLengthInput());
    fireChange(getLengthInput(), '380');
    fireKeyDown(getLengthInput(), 'Enter');

    const getCurrentWallLength = () => {
      const s = useFloorplanStore.getState();
      const w = s.walls.find((item) => item.id === wallId)!;
      const start = s.corners.find((c) => c.id === w.startCornerId)!;
      const end = s.corners.find((c) => c.id === w.endCornerId)!;
      return getWallGeometry(start, end).lengthCm;
    };
    expect(getCurrentWallLength()).toBeCloseTo(380, 4);

    mounted.unmount();

    // 2) Wall of 380.04 cm: rounded display is "380"; focus+blur does nothing, consciously typing "380" commits exact 380!
    const wallId2 = useFloorplanStore
      .getState()
      .addWallWithCorners({ x: 0, z: 100 }, { x: 380.04, z: 100 });

    const Host2: React.FC = () => {
      const wall = useFloorplanStore((s) => s.walls.find((w) => w.id === wallId2)!);
      return React.createElement(WallInspector, { selectedWall: wall });
    };
    const mounted2 = mountTree(React.createElement(Host2));
    const getLengthInput2 = () => findInputByLabelText(mounted2.container, 'Wandlänge');

    expect(getLengthInput2().props.value).toBe('380');

    const getWall2Length = () => {
      const s = useFloorplanStore.getState();
      const w = s.walls.find((item) => item.id === wallId2)!;
      const start = s.corners.find((c) => c.id === w.startCornerId)!;
      const end = s.corners.find((c) => c.id === w.endCornerId)!;
      return getWallGeometry(start, end).lengthCm;
    };

    // Focus + blur without typing leaves 380.04 untouched
    fireFocus(getLengthInput2());
    fireBlur(getLengthInput2());
    expect(getWall2Length()).toBeCloseTo(380.04, 4);

    // Consciously typing "380" + Enter changes 380.04 -> exact 380
    fireFocus(getLengthInput2());
    fireChange(getLengthInput2(), '380');
    fireKeyDown(getLengthInput2(), 'Enter');
    expect(getWall2Length()).toBeCloseTo(380, 4);

    mounted2.unmount();
  });

  it('FixtureInspector shows true offset with max 1 decimal and commits consciously typed rounded value', () => {
    const wallId = useFloorplanStore
      .getState()
      .addWallWithCorners({ x: 0, z: 0 }, { x: 400, z: 0 });
    const fixtureId = useFloorplanStore.getState().addFixture({
      wallId,
      type: 'radiator',
      offsetFromStartCm: 120.04,
      widthCm: 100,
      heightCm: 60,
      depthCm: 12,
      elevationCm: 15,
    });

    const Host: React.FC = () => {
      const fx = useFloorplanStore((s) => s.fixtures.find((f) => f.id === fixtureId)!);
      return React.createElement(FixtureInspector, { selectedFixture: fx });
    };
    const mounted = mountTree(React.createElement(Host));
    const getOffsetInput = () => findInputByLabelText(mounted.container, 'Abstand');

    // Displayed rounded to 1 decimal ("120"), true stored value is 120.04
    expect(getOffsetInput().props.value).toBe('120');

    // Focus + blur without typing keeps 120.04
    fireFocus(getOffsetInput());
    fireBlur(getOffsetInput());
    expect(
      useFloorplanStore.getState().fixtures.find((f) => f.id === fixtureId)!.offsetFromStartCm
    ).toBeCloseTo(120.04, 4);

    // Consciously typing "120" + Enter commits exact 120
    fireFocus(getOffsetInput());
    fireChange(getOffsetInput(), '120');
    fireKeyDown(getOffsetInput(), 'Enter');
    expect(
      useFloorplanStore.getState().fixtures.find((f) => f.id === fixtureId)!.offsetFromStartCm
    ).toBeCloseTo(120, 4);

    mounted.unmount();
  });

  it('StairInspector saves derived landingLengthCm when consciously typed, ignores focus+blur without typing, and resets riserCount to auto when cleared', () => {
    const ogId = useFloorplanStore.getState().addLevel({
      name: '1. OG',
      direction: 'above',
    });
    const stairId = useFloorplanStore.getState().addStair({
      fromLevelId: 'level-0',
      toLevelId: ogId,
      type: 'l-shaped',
      x: 200,
      z: 200,
      widthCm: 100,
      riserCount: 12,
    });

    const Host: React.FC = () => {
      const st = useFloorplanStore((s) => s.stairs.find((item) => item.id === stairId)!);
      return React.createElement(StairInspector, { selectedStair: st });
    };
    const mounted = mountTree(React.createElement(Host));
    const getLandingInput = () => findInputByLabelText(mounted.container, 'Podestlänge');
    const getRiserInput = () => findInputByLabelText(mounted.container, 'Stufenanzahl');

    // Derived landingLengthCm is undefined in store, displayed as widthCm ("100")
    expect(
      useFloorplanStore.getState().stairs.find((s) => s.id === stairId)!.landingLengthCm
    ).toBeUndefined();
    expect(getLandingInput().props.value).toBe('100');

    // Focus + blur without typing MUST NOT pin landingLengthCm
    fireFocus(getLandingInput());
    fireBlur(getLandingInput());
    expect(
      useFloorplanStore.getState().stairs.find((s) => s.id === stairId)!.landingLengthCm
    ).toBeUndefined();

    // Consciously typing "100" + Enter MUST pin landingLengthCm = 100
    fireFocus(getLandingInput());
    fireChange(getLandingInput(), '100');
    fireKeyDown(getLandingInput(), 'Enter');
    expect(
      useFloorplanStore.getState().stairs.find((s) => s.id === stairId)!.landingLengthCm
    ).toBe(100);

    // Clearing riserCount ("12" -> "") resets it back to undefined (Auto)
    expect(getRiserInput().props.value).toBe('12');
    fireFocus(getRiserInput());
    fireChange(getRiserInput(), '');
    fireKeyDown(getRiserInput(), 'Enter');
    expect(
      useFloorplanStore.getState().stairs.find((s) => s.id === stairId)!.riserCount
    ).toBeUndefined();
    expect(getRiserInput().props.value).toBe('');

    mounted.unmount();
  });
});

describe('Auftrag J — Punkt 5: InspectorSidebar berücksichtigt Treppen bei der freien Platzierung', () => {
  beforeEach(() => {
    setGlobalLanguage('de');
    useFloorplanStore.getState().loadPreset('rectangular-room');
  });

  it('places newly added catalog furniture in a 5×4 m room with a center staircase without opening-blocked collision', () => {
    const ogId = useFloorplanStore.getState().addLevel({
      name: '1. OG',
      direction: 'above',
      copyFromLevelId: 'level-0',
    });
    useFloorplanStore.getState().setActiveLevel('level-0');
    useFloorplanStore.getState().addStair({
      fromLevelId: 'level-0',
      toLevelId: ogId,
      type: 'straight',
      x: 250,
      z: 200,
      widthCm: 100,
      treadDepthCm: 27,
      riserCount: 10,
    });

    const beforeIds = new Set(useFloorplanStore.getState().furniture.map((f) => f.id));
    const mounted = mountTree(React.createElement(InspectorSidebar));

    // Click "Couchtisch" (or any compact catalog item) in InspectorSidebar
    const catalogBtn = findNodes(
      mounted.container,
      (n) =>
        n.type === 'button' &&
        typeof n.props.onClick === 'function' &&
        getTextContent(n).includes('Couchtisch')
    )[0];
    expect(catalogBtn).toBeDefined();

    testReconciler.flushSync(() => {
      (catalogBtn.props.onClick as () => void)();
    }, undefined);
    testReconciler.flushPassiveEffects();

    const state = useFloorplanStore.getState();
    const added = state.furniture.find((f) => !beforeIds.has(f.id));
    expect(added).toBeDefined();
    expect(state.collisionReports[added!.id].hasCollision).toBe(false);

    mounted.unmount();
  });
});
