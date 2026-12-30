import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import Reconciler from 'react-reconciler';
import * as THREE from 'three';
import { useFloorplanStore } from '../src/store/useFloorplanStore';
import { setGlobalLanguage } from '../src/i18n/i18n';
import { computeEffectiveSunLight } from '../src/core/windowLight';
import { interpolateMood } from '../src/core/lighting/moodPresets';
import type {
  BuildingLevel,
  Corner,
  FurnitureCollisionReport,
  FurnitureItem,
  Wall,
  WallOpening,
} from '../src/core/types';

// --- Track lazy PostFX3D module evaluation (Point 7) ---
const postFxTracker = vi.hoisted(() => ({ loadCount: 0 }));

vi.mock('../src/components/viewer3d/PostFX3D', () => {
  postFxTracker.loadCount += 1;
  const MockPostFX3D: React.FC<{ onMounted?: () => void }> = ({ onMounted }) => {
    React.useEffect(() => {
      onMounted?.();
    }, [onMounted]);
    return React.createElement('mock-postfx-3d', null);
  };
  return {
    PostFX3D: MockPostFX3D,
    default: MockPostFX3D,
  };
});

// --- Controllable R3F mock ---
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

vi.mock('../src/components/viewer3d/BakedContactShadows', () => ({
  BakedContactShadows: (props: Record<string, unknown>) =>
    React.createElement('mock-contact-shadows', props),
}));

// --- Minimal synchronous React 18 test reconciler ---
interface HostNode {
  type: string;
  props: Record<string, unknown>;
  children: (HostNode | string)[];
  publicInstance: unknown;
}

function createPublicInstance(type: string, props: Record<string, unknown>): unknown {
  if (type === 'group') {
    const g = new THREE.Group();
    if (typeof props.name === 'string') g.name = props.name;
    return g;
  }
  if (type === 'object3D') return new THREE.Object3D();
  if (type === 'directionalLight') return new THREE.DirectionalLight();
  return { type, props };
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
    return {
      type,
      props,
      children: [],
      publicInstance: createPublicInstance(type, props),
    };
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
  const container: HostNode = {
    type: 'root',
    props: {},
    children: [],
    publicInstance: null,
  };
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

function setupTwoFloorPlan() {
  const levels: BuildingLevel[] = [
    {
      id: 'level-0',
      name: 'EG',
      index: 0,
      elevationCm: 0,
      ceilingHeightCm: 250,
      slabThicknessCm: 20,
    },
    {
      id: 'level-1',
      name: 'OG',
      index: 1,
      elevationCm: 270,
      ceilingHeightCm: 250,
      slabThicknessCm: 20,
    },
  ];
  const corners: Corner[] = [
    // Level 0 (0..500 x 0..400) + interior partition at x=250
    { id: 'l0-c1', x: 0, z: 0, levelId: 'level-0' },
    { id: 'l0-c2', x: 500, z: 0, levelId: 'level-0' },
    { id: 'l0-c3', x: 500, z: 400, levelId: 'level-0' },
    { id: 'l0-c4', x: 0, z: 400, levelId: 'level-0' },
    { id: 'l0-c5', x: 250, z: 0, levelId: 'level-0' },
    { id: 'l0-c6', x: 250, z: 400, levelId: 'level-0' },
    // Level 1 (0..500 x 0..400, open interior, no partition at x=250)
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
    // Blocking partition wall ONLY on level-0
    { id: 'l0-part', startCornerId: 'l0-c5', endCornerId: 'l0-c6', thicknessCm: 15, heightCm: 250, levelId: 'level-0' },
    { id: 'l1-w1', startCornerId: 'l1-c1', endCornerId: 'l1-c2', thicknessCm: 15, heightCm: 250, levelId: 'level-1' },
    { id: 'l1-w2', startCornerId: 'l1-c2', endCornerId: 'l1-c3', thicknessCm: 15, heightCm: 250, levelId: 'level-1' },
    { id: 'l1-w3', startCornerId: 'l1-c3', endCornerId: 'l1-c4', thicknessCm: 15, heightCm: 250, levelId: 'level-1' },
    { id: 'l1-w4', startCornerId: 'l1-c4', endCornerId: 'l1-c1', thicknessCm: 15, heightCm: 250, levelId: 'level-1' },
  ];
  const openings: WallOpening[] = [
    // Level 0 door on left wall (x=0, z=200) and south window (z=400)
    { id: 'l0-door', wallId: 'l0-w4', type: 'door', offsetFromStartCm: 150, widthCm: 90, heightCm: 200, sillHeightCm: 0, levelId: 'level-0' },
    { id: 'l0-win-south', wallId: 'l0-w3', type: 'window', offsetFromStartCm: 150, widthCm: 120, heightCm: 130, sillHeightCm: 90, levelId: 'level-0' },
    // Level 1 door on east wall (x=500, z=200) and huge north window (z=0, width 380)
    { id: 'l1-door', wallId: 'l1-w2', type: 'door', offsetFromStartCm: 150, widthCm: 90, heightCm: 200, sillHeightCm: 0, levelId: 'level-1' },
    { id: 'l1-win-north', wallId: 'l1-w1', type: 'window', offsetFromStartCm: 60, widthCm: 380, heightCm: 130, sillHeightCm: 90, levelId: 'level-1' },
  ];
  const furniture: FurnitureItem[] = [
    {
      id: 'f-l0',
      name: 'EG Tisch',
      category: 'living',
      widthCm: 100,
      heightCm: 75,
      depthCm: 80,
      x: 120,
      z: 200,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
      visual: 'box',
      levelId: 'level-0',
    },
    {
      id: 'f-l1',
      name: 'OG Kommode',
      category: 'storage',
      widthCm: 120,
      heightCm: 80,
      depthCm: 50,
      x: 320,
      z: 220,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#94a3b8',
      visual: 'box',
      levelId: 'level-1',
    },
  ];

  useFloorplanStore.setState({
    levels,
    activeLevelId: 'level-0',
    levelViewMode: 'all-stacked',
    corners,
    walls,
    openings,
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
    alignSunWithWindows: true,
    undoStack: [],
    redoStack: [],
    canUndo: false,
    canRedo: false,
  });
}

describe('Points 1, 2, 4, 6, 7: Scene3D drag cleanup, level elevation, unified sun, gizmo undo, lazy PostFX', () => {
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
    setupTwoFloorPlan();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    setGlobalLanguage('de');
  });

  it('Point 1: releases furniture drag, rotation gizmo, and elevation handle on window pointerup/pointercancel and flushes pending moves + cleans up on onPointerMissed', async () => {
    const { Scene3D } = await import('../src/components/viewer3d/Scene3D');
    const mounted = mountTree(React.createElement(Scene3D));

    // Find furniture hit mesh for f-l0
    const hitMeshes = findNodes(
      mounted.container,
      (n) =>
        n.type === 'mesh' &&
        typeof n.props.onPointerDown === 'function' &&
        (n.props.userData as { exportIgnore?: boolean } | undefined)?.exportIgnore === true
    );
    expect(hitMeshes.length).toBeGreaterThanOrEqual(2);

    // Start drag on f-l0
    const startDrag = hitMeshes[0].props.onPointerDown as (e: {
      stopPropagation: () => void;
      point: THREE.Vector3;
    }) => void;
    startDrag({ stopPropagation: vi.fn(), point: new THREE.Vector3(120, 0, 200) });
    flushAll();

    // OrbitControls must be disabled while dragging, drag plane mounted
    const getOrbitEnabled = () =>
      findNodes(mounted.container, (n) => n.type === 'drei-orbit-controls')[0]
        .props.enabled;
    expect(getOrbitEnabled()).toBe(false);

    const dragPlane = findNodes(
      mounted.container,
      (n) => n.type === 'mesh' && n.props.name === 'drag-plane-3d'
    )[0];
    expect(dragPlane).toBeDefined();

    // Schedule move (queued in rAF, NOT yet flushed!)
    (dragPlane.props.onPointerMove as (e: { stopPropagation: () => void; point: THREE.Vector3 }) => void)({
      stopPropagation: vi.fn(),
      point: new THREE.Vector3(180, 0, 240),
    });
    // Still at old position before flush
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === 'f-l0')!.x).toBe(120);

    // Release OUTSIDE 3D viewport -> window pointerup must flush last position and unlock camera
    mockWin.dispatchEvent(new Event('pointerup'));
    flushAll();

    expect(getOrbitEnabled()).toBe(true);
    expect(
      findNodes(mounted.container, (n) => n.type === 'mesh' && n.props.name === 'drag-plane-3d')
    ).toHaveLength(0);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === 'f-l0')!.x).toBe(180);

    // Now start dragging again, schedule move, and fire onPointerMissed on Canvas
    const hitMeshes2 = findNodes(
      mounted.container,
      (n) =>
        n.type === 'mesh' &&
        typeof n.props.onPointerDown === 'function' &&
        (n.props.userData as { exportIgnore?: boolean } | undefined)?.exportIgnore === true
    );
    (hitMeshes2[0].props.onPointerDown as (e: { stopPropagation: () => void; point: THREE.Vector3 }) => void)({
      stopPropagation: vi.fn(),
      point: new THREE.Vector3(180, 0, 240),
    });
    flushAll();
    const dragPlane2 = findNodes(
      mounted.container,
      (n) => n.type === 'mesh' && n.props.name === 'drag-plane-3d'
    )[0];
    (dragPlane2.props.onPointerMove as (e: { stopPropagation: () => void; point: THREE.Vector3 }) => void)({
      stopPropagation: vi.fn(),
      point: new THREE.Vector3(145, 0, 220),
    });
    const canvasNode = findNodes(mounted.container, (n) => n.type === 'r3f-canvas')[0];
    (canvasNode.props.onPointerMissed as () => void)();
    flushAll();

    expect(getOrbitEnabled()).toBe(true);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === 'f-l0')!.x).toBe(145);

    // Test window pointercancel on elevation gizmo
    useFloorplanStore.getState().selectEntity('f-l0', 'furniture');
    flushAll();
    const elevHandle = findNodes(
      mounted.container,
      (n) => n.type === 'group' && n.props.name === 'elevation-handle-gizmo-3d'
    )[0];
    (elevHandle.props.onPointerDown as (e: { stopPropagation: () => void; clientY: number }) => void)({
      stopPropagation: vi.fn(),
      clientY: 400,
    });
    flushAll();
    expect(getOrbitEnabled()).toBe(false);

    mockWin.dispatchEvent(new Event('pointercancel'));
    flushAll();
    expect(getOrbitEnabled()).toBe(true);

    mounted.unmount();
  });

  it('Point 2: places drag plane, rotation ring, and elevation handle at the dragged/selected item level elevation in stacked mode', async () => {
    const { Scene3D } = await import('../src/components/viewer3d/Scene3D');
    // Active level is level-0 (elevation 0), selected furniture f-l1 is on level-1 (elevation 270)!
    useFloorplanStore.getState().selectEntity('f-l1', 'furniture');
    const mounted = mountTree(React.createElement(Scene3D));

    const rotRing = findNodes(
      mounted.container,
      (n) => n.type === 'mesh' && n.props.name === 'rotation-ring-gizmo-3d'
    )[0];
    expect(rotRing).toBeDefined();
    expect((rotRing.props.position as number[])[1]).toBe(272.5); // 270 + 2.5

    const elevHandle = findNodes(
      mounted.container,
      (n) => n.type === 'group' && n.props.name === 'elevation-handle-gizmo-3d'
    )[0];
    expect(elevHandle).toBeDefined();
    // 270 (level) + 0 (item.elevationCm) + 80 (item.heightCm) + 18 = 368
    expect((elevHandle.props.position as number[])[1]).toBe(368);

    // Start dragging f-l1 (second furniture hit mesh)
    const hitMeshes = findNodes(
      mounted.container,
      (n) =>
        n.type === 'mesh' &&
        typeof n.props.onPointerDown === 'function' &&
        (n.props.userData as { exportIgnore?: boolean } | undefined)?.exportIgnore === true
    );
    (hitMeshes[1].props.onPointerDown as (e: { stopPropagation: () => void; point: THREE.Vector3 }) => void)({
      stopPropagation: vi.fn(),
      point: new THREE.Vector3(320, 270, 220),
    });
    flushAll();

    const dragPlane = findNodes(
      mounted.container,
      (n) => n.type === 'mesh' && n.props.name === 'drag-plane-3d'
    )[0];
    expect((dragPlane.props.position as number[])[1]).toBe(270.5); // 270 + 0.5

    mounted.unmount();
  });

  it('Point 4: computes sun direction once from active level and passes consistent sun position to StudioStage3D', async () => {
    const { Scene3D } = await import('../src/components/viewer3d/Scene3D');
    const mounted = mountTree(React.createElement(Scene3D));

    const state = useFloorplanStore.getState();
    const mood = interpolateMood(state.timeOfDay);
    const activeSun = computeEffectiveSunLight({
      corners: state.corners.filter((c) => c.levelId === 'level-0'),
      walls: state.walls.filter((w) => w.levelId === 'level-0'),
      openings: state.openings.filter((o) => o.levelId === 'level-0'),
      roomCenter: { cx: 250, cz: 200 },
      sunElevationDeg: mood.sunElevationDeg,
      sunAzimuthDeg: mood.sunAzimuthDeg,
      alignSunWithWindows: true,
      sunDistance: 1800,
    });

    // Level 0 has south window (z=400), so sun must come from south (+Z > 200),
    // NOT from north (z < 200) where Level 1's huge 380cm window sits!
    expect(activeSun.sunPosition[2]).toBeGreaterThan(200);

    const sunLight = findNodes(
      mounted.container,
      (n) => n.type === 'directionalLight' && n.props.castShadow === true
    )[0];
    expect(sunLight).toBeDefined();
    const lightPos = sunLight.props.position as [number, number, number];
    expect(lightPos[0]).toBeCloseTo(activeSun.sunPosition[0], 3);
    expect(lightPos[1]).toBeCloseTo(activeSun.sunPosition[1], 3);
    expect(lightPos[2]).toBeCloseTo(activeSun.sunPosition[2], 3);

    mounted.unmount();
  });

  it('Point 6: does not push empty undo snapshots on rotation ring or elevation handle click without actual change', async () => {
    const { Scene3D } = await import('../src/components/viewer3d/Scene3D');
    useFloorplanStore.getState().selectEntity('f-l0', 'furniture');
    const mounted = mountTree(React.createElement(Scene3D));

    expect(useFloorplanStore.getState().undoStack.length).toBe(0);

    // Click rotation ring and release without moving -> 0 undo entries
    const rotRing = findNodes(
      mounted.container,
      (n) => n.type === 'mesh' && n.props.name === 'rotation-ring-gizmo-3d'
    )[0];
    (rotRing.props.onPointerDown as (e: { stopPropagation: () => void; point: THREE.Vector3 }) => void)({
      stopPropagation: vi.fn(),
      point: new THREE.Vector3(120, 2.5, 250),
    });
    flushAll();
    mockWin.dispatchEvent(new Event('pointerup'));
    flushAll();
    expect(useFloorplanStore.getState().undoStack.length).toBe(0);

    // Click elevation handle and release without moving -> 0 undo entries
    const elevHandle = findNodes(
      mounted.container,
      (n) => n.type === 'group' && n.props.name === 'elevation-handle-gizmo-3d'
    )[0];
    (elevHandle.props.onPointerDown as (e: { stopPropagation: () => void; clientY: number }) => void)({
      stopPropagation: vi.fn(),
      clientY: 300,
    });
    flushAll();
    // Drag downward when already at 0 cm -> clamped to 0, still no real change
    const rootDiv = findNodes(
      mounted.container,
      (n) => n.type === 'div' && typeof n.props.onPointerMove === 'function'
    )[0];
    (rootDiv.props.onPointerMove as (e: { clientY: number }) => void)({ clientY: 350 });
    mockWin.dispatchEvent(new Event('pointerup'));
    flushAll();
    expect(useFloorplanStore.getState().undoStack.length).toBe(0);

    // Real rotation change -> pushes exactly 1 undo snapshot
    (rotRing.props.onPointerDown as (e: { stopPropagation: () => void; point: THREE.Vector3 }) => void)({
      stopPropagation: vi.fn(),
      point: new THREE.Vector3(120, 2.5, 250),
    });
    flushAll();
    const dragPlane = findNodes(
      mounted.container,
      (n) => n.type === 'mesh' && n.props.name === 'drag-plane-3d'
    )[0];
    (dragPlane.props.onPointerMove as (e: { stopPropagation: () => void; point: THREE.Vector3 }) => void)({
      stopPropagation: vi.fn(),
      point: new THREE.Vector3(170, 2.5, 200),
    });
    mockWin.dispatchEvent(new Event('pointerup'));
    flushAll();
    expect(useFloorplanStore.getState().undoStack.length).toBe(1);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === 'f-l0')!.rotationYDeg).not.toBe(0);

    // Real elevation change -> pushes 1 more undo snapshot (total 2)
    (elevHandle.props.onPointerDown as (e: { stopPropagation: () => void; clientY: number }) => void)({
      stopPropagation: vi.fn(),
      clientY: 300,
    });
    flushAll();
    (rootDiv.props.onPointerMove as (e: { clientY: number }) => void)({ clientY: 240 });
    mockWin.dispatchEvent(new Event('pointerup'));
    flushAll();
    expect(useFloorplanStore.getState().undoStack.length).toBe(2);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === 'f-l0')!.elevationCm).toBeGreaterThan(0);

    mounted.unmount();
  });

  it('leaves item and undo stack alone when a gizmo returns to its start before the next frame', async () => {
    const { Scene3D } = await import('../src/components/viewer3d/Scene3D');
    useFloorplanStore.getState().selectEntity('f-l0', 'furniture');
    const mounted = mountTree(React.createElement(Scene3D));
    const node = (name: string) =>
      findNodes(mounted.container, (n) => n.props.name === name)[0];
    const fire = (handler: unknown, event: Record<string, unknown>) =>
      (handler as (e: unknown) => void)({ stopPropagation: vi.fn(), ...event });
    const item = () =>
      useFloorplanStore.getState().furniture.find((f) => f.id === 'f-l0')!;
    const before = item();

    // Rotation ring: away and back between two frames
    const start = new THREE.Vector3(120, 2.5, 250);
    fire(node('rotation-ring-gizmo-3d').props.onPointerDown, { point: start });
    flushAll();
    const { onPointerMove } = node('drag-plane-3d').props;
    fire(onPointerMove, { point: new THREE.Vector3(170, 2.5, 200) });
    fire(onPointerMove, { point: start });
    mockWin.dispatchEvent(new Event('pointerup'));
    flushAll();
    expect(item().rotationYDeg).toBe(before.rotationYDeg);

    // Elevation handle: up and back between two frames
    fire(node('elevation-handle-gizmo-3d').props.onPointerDown, { clientY: 300 });
    flushAll();
    const root = findNodes(
      mounted.container,
      (n) => n.type === 'div' && typeof n.props.onPointerMove === 'function'
    )[0];
    fire(root.props.onPointerMove, { clientY: 240 });
    fire(root.props.onPointerMove, { clientY: 300 });
    mockWin.dispatchEvent(new Event('pointerup'));
    flushAll();
    expect(item().elevationCm).toBe(before.elevationCm);

    expect(useFloorplanStore.getState().undoStack).toHaveLength(0);
    mounted.unmount();
  });

  it('Point 7: does not mount/load PostFX3D in performance mode, lazy-loads on isBeauty and calls invalidate()', async () => {
    const { Scene3D } = await import('../src/components/viewer3d/Scene3D');
    const loadsBefore = postFxTracker.loadCount;

    // Default mode is performance -> PostFX3D must NOT be loaded or mounted
    const mounted = mountTree(React.createElement(Scene3D));
    expect(postFxTracker.loadCount).toBe(loadsBefore);
    expect(findNodes(mounted.container, (n) => n.type === 'mock-postfx-3d')).toHaveLength(0);

    r3fMockState.invalidate.mockClear();

    // Switch to beauty + studio -> triggers React.lazy import of PostFX3D
    useFloorplanStore.getState().setQualityMode('beauty');
    flushAll();

    // Wait for dynamic import promise to resolve and React.Suspense to commit
    await new Promise((resolve) => setTimeout(resolve, 20));
    flushAll();

    expect(postFxTracker.loadCount).toBeGreaterThan(0);
    expect(findNodes(mounted.container, (n) => n.type === 'mock-postfx-3d')).toHaveLength(1);
    expect(r3fMockState.invalidate).toHaveBeenCalled();

    mounted.unmount();
  });
});

describe('Point 5 (UI): Localized badges and clearance section in FurnitureMesh3D & FurnitureClearanceSection', () => {
  afterEach(() => {
    setGlobalLanguage('de');
  });

  it('renders localized collision messages without wall ID and localized labels in both DE and EN', async () => {
    const { FurnitureMesh3D } = await import('../src/components/viewer3d/FurnitureMesh3D');
    const { FurnitureClearanceSection } = await import(
      '../src/components/sidebar/FurnitureClearanceSection'
    );

    const item: FurnitureItem = {
      id: 'f-test',
      name: 'Sideboard',
      category: 'storage',
      widthCm: 160,
      heightCm: 80,
      depthCm: 45,
      x: 150,
      z: 30,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
      visual: 'box',
    };
    const report: FurnitureCollisionReport = {
      furnitureId: 'f-test',
      hasCollision: true,
      clearancesCm: { leftCm: 40, rightCm: 120 },
      issues: [
        {
          type: 'wall-intersection',
          targetId: 'w-internal-99',
          message: 'Schneidet Wand (w-internal-99).',
          messageKey: 'wallIntersection',
        },
      ],
    };

    setGlobalLanguage('de');
    const meshDe = ReactDOMServer.renderToStaticMarkup(
      React.createElement(FurnitureMesh3D, {
        item,
        report,
        isSelected: true,
        onStartDrag: vi.fn(),
      })
    );
    expect(meshDe).toContain('(B×H×T)');
    expect(meshDe).toContain('Wandabstand L: 40 cm | R: 120 cm');
    expect(meshDe).toContain('Schneidet Wand.');
    expect(meshDe).not.toContain('w-internal-99');

    const secDe = ReactDOMServer.renderToStaticMarkup(
      React.createElement(FurnitureClearanceSection, {
        selectedFurniture: item,
        report,
      })
    );
    expect(secDe).toContain('Schneidet Wand.');
    expect(secDe).not.toContain('w-internal-99');

    setGlobalLanguage('en');
    const meshEn = ReactDOMServer.renderToStaticMarkup(
      React.createElement(FurnitureMesh3D, {
        item,
        report,
        isSelected: true,
        onStartDrag: vi.fn(),
      })
    );
    expect(meshEn).toContain('(W×H×D)');
    expect(meshEn).toContain('Wall clearance L: 40 cm | R: 120 cm');
    expect(meshEn).toContain('Intersects wall.');
    expect(meshEn).not.toContain('w-internal-99');

    const secEn = ReactDOMServer.renderToStaticMarkup(
      React.createElement(FurnitureClearanceSection, {
        selectedFurniture: item,
        report,
      })
    );
    expect(secEn).toContain('Intersects wall.');
    expect(secEn).not.toContain('w-internal-99');
  });
});

describe('Points 3 & 9: CameraController multi-level first-person, presets, auto-fit & preserving user zoom', () => {
  let mockWin: ReturnType<typeof createWindowMock>;

  beforeEach(() => {
    resetR3fMock({ projection: 'orthographic', width: 600, height: 700 });
    mockWin = createWindowMock();
    vi.stubGlobal('window', mockWin);
    setupTwoFloorPlan();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('Point 3: scopes first-person viewpoint and WASD walking to active level and offsets eye level & presets by elevationCm', async () => {
    const { CameraController } = await import(
      '../src/components/viewer3d/CameraController3D'
    );
    resetR3fMock({ projection: 'perspective', width: 800, height: 600 });

    // Switch active level to level-1 (elevationCm = 270, door on east wall x=500, open interior at x=250)
    useFloorplanStore.setState({
      activeLevelId: 'level-1',
      viewMode: '3d-persp',
      cameraPreset: 'axonometric',
      cameraPresetNonce: 0,
      cameraEyeLevelCm: 170,
    });

    const roomBounds = { minX: 0, maxX: 500, minZ: 0, maxZ: 400, cx: 250, cz: 200 };
    const mounted = mountTree(
      React.createElement(CameraController, { roomBounds })
    );

    // Preset on level-1 must offset target.y by 270 (270 + 125 = 395)
    expect(r3fMockState.controls.target.y).toBeCloseTo(395, 1);

    // Switch to first-person preset -> uses level-1 door (x=500 -> standX = 420, NOT level-0 door at x=80)
    // and world eye Y = 270 + 170 = 440!
    useFloorplanStore.getState().setCameraPreset('first-person');
    flushAll();
    runFrames(40, 0.1);

    expect(r3fMockState.camera.position.x).toBeCloseTo(420, 1);
    expect(r3fMockState.camera.position.y).toBeCloseTo(440, 1);
    expect(r3fMockState.controls.target.y).toBeCloseTo(440, 1);

    // Walk forward (towards -X, straight across x=250 where level-0 has a solid partition wall!)
    // Place camera at x=275 looking towards x=150 at y=440
    r3fMockState.camera.position.set(275, 440, 200);
    r3fMockState.controls.target.set(150, 440, 200);

    const keyDownEvt = Object.assign(new Event('keydown'), {
      key: 'w',
      preventDefault: vi.fn(),
    });
    mockWin.dispatchEvent(keyDownEvt);
    // Walk 5 steps -> 5 * 16 cm = 80 cm -> crosses x=250 freely because level-0 partition is ignored!
    runFrames(5, 0.1);

    expect(r3fMockState.camera.position.x).toBeLessThan(210);
    expect(r3fMockState.camera.position.y).toBeCloseTo(440, 2);
    expect(r3fMockState.controls.target.y).toBeCloseTo(440, 2);

    mounted.unmount();
  });

  it('Point 9: fits on mount, viewMode change, presets, and plan load, while preserving user zoom on furniture drags and wall moves', async () => {
    const { CameraController } = await import(
      '../src/components/viewer3d/CameraController3D'
    );
    useFloorplanStore.getState().loadPreset('standard-55');
    useFloorplanStore.setState({
      viewMode: 'split',
      cameraPreset: 'axonometric',
      cameraPresetNonce: 0,
    });

    const getBounds = () => {
      const cs = useFloorplanStore.getState().corners;
      let minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity;
      for (const c of cs) {
        if (c.x < minX) minX = c.x;
        if (c.x > maxX) maxX = c.x;
        if (c.z < minZ) minZ = c.z;
        if (c.z > maxZ) maxZ = c.z;
      }
      return { minX, maxX, minZ, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 };
    };

    const orthoCam = r3fMockState.camera as THREE.OrthographicCamera;
    expect(orthoCam.zoom).toBe(1);

    // 1. Mount in split view (600x700) -> immediately fits standard 55m² apartment (< 0.7, not 1.0!)
    const mounted = mountTree(
      React.createElement(CameraController, { roomBounds: getBounds() })
    );
    const initialFitZoom = orthoCam.zoom;
    expect(initialFitZoom).toBeLessThan(0.7);
    expect(initialFitZoom).toBeGreaterThan(0.2);

    // 2. User manually zooms in -> dragging furniture & moving walls must NOT alter zoom!
    orthoCam.zoom = 1.85;
    const firstFurn = useFloorplanStore.getState().furniture[0];
    useFloorplanStore
      .getState()
      .moveFurniture(firstFurn.id, firstFurn.x + 25, firstFurn.z + 10, {
        recordHistory: false,
      });
    mounted.update(React.createElement(CameraController, { roomBounds: getBounds() }));
    expect(orthoCam.zoom).toBe(1.85);

    const firstCorner = useFloorplanStore.getState().corners[0];
    useFloorplanStore
      .getState()
      .moveCorner(firstCorner.id, firstCorner.x - 40, firstCorner.z, {
        recordHistory: false,
      });
    mounted.update(React.createElement(CameraController, { roomBounds: getBounds() }));
    expect(orthoCam.zoom).toBe(1.85);

    // 3. Switch viewMode from split -> 3d-iso with wider viewport -> re-fits!
    r3fMockState.size = { width: 1200, height: 700 };
    useFloorplanStore.getState().setViewMode('3d-iso');
    mounted.update(React.createElement(CameraController, { roomBounds: getBounds() }));
    const wideZoom = orthoCam.zoom;
    expect(wideZoom).not.toBe(1.85);
    expect(wideZoom).toBeGreaterThan(initialFitZoom);

    // 4. User manually zooms again, then loads another preset -> re-fits for new plan!
    orthoCam.zoom = 2.2;
    useFloorplanStore.getState().loadPreset('luxury-villa');
    mounted.update(React.createElement(CameraController, { roomBounds: getBounds() }));
    expect(orthoCam.zoom).not.toBe(2.2);
    expect(orthoCam.zoom).toBeLessThan(wideZoom); // 110 m² villa needs lower zoom than 55 m²

    // 5. Camera preset top-down -> smoothly transitions zoom to fitted top-down zoom
    const zoomBeforePreset = orthoCam.zoom;
    useFloorplanStore.getState().setCameraPreset('top-down');
    flushAll();
    runFrames(40, 0.1);
    expect(orthoCam.zoom).not.toBeCloseTo(zoomBeforePreset, 2);

    // 6. Switch to perspective mode -> fits via camera distance
    const perspCam = new THREE.PerspectiveCamera(42, 1200 / 700, 5, 12000);
    r3fMockState.camera = perspCam;
    useFloorplanStore.getState().setViewMode('3d-persp');
    mounted.update(React.createElement(CameraController, { roomBounds: getBounds() }));
    const dist = perspCam.position.distanceTo(r3fMockState.controls.target);
    expect(dist).toBeGreaterThan(1000);

    mounted.unmount();
  });
});
