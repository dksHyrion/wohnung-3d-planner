import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import Reconciler from 'react-reconciler';
import * as THREE from 'three';
import type {
  AreaRug,
  BuildingLevel,
  Corner,
  FurnitureCollisionReport,
  FurnitureItem,
  Wall,
} from '../src/core/types';
import { useFloorplanStore } from '../src/store/useFloorplanStore';

// --- Shared controllable R3F mock state for behavioral component tests ---
type FrameCallback = (state: {
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  invalidate: () => void;
}) => void;

const r3fMockState: {
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  controls: {
    target: THREE.Vector3;
    update: () => void;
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
  camera: new THREE.PerspectiveCamera(),
  controls: null as unknown as typeof r3fMockState.controls,
  invalidate: vi.fn(),
  size: { width: 800, height: 600 },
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
  let currentRenderTarget: THREE.WebGLRenderTarget | null = null;
  const mockCanvas = {
    toDataURL: vi.fn(() => 'data:image/png;base64,FAKE'),
  };
  const gl = {
    domElement: mockCanvas,
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 1,
    shadowMap: {
      enabled: true,
      autoUpdate: true,
      needsUpdate: false,
    },
    getRenderTarget: vi.fn(() => currentRenderTarget),
    setRenderTarget: vi.fn((rt: THREE.WebGLRenderTarget | null) => {
      currentRenderTarget = rt;
    }),
    render: vi.fn(),
  };
  return gl as unknown as THREE.WebGLRenderer & {
    getRenderTarget: ReturnType<typeof vi.fn>;
    setRenderTarget: ReturnType<typeof vi.fn>;
    render: ReturnType<typeof vi.fn>;
    domElement: { toDataURL: ReturnType<typeof vi.fn> };
  };
}

function resetR3fMockState() {
  r3fMockState.gl = createMockGl();
  r3fMockState.scene = new THREE.Scene();
  r3fMockState.camera = new THREE.PerspectiveCamera();
  r3fMockState.controls = createMockOrbitControls();
  r3fMockState.invalidate = vi.fn();
  r3fMockState.frameCallbacks.clear();
}

function runFrames(count = 1) {
  for (let i = 0; i < count; i++) {
    for (const cb of r3fMockState.frameCallbacks) {
      cb({
        gl: r3fMockState.gl,
        scene: r3fMockState.scene,
        camera: r3fMockState.camera,
        invalidate: r3fMockState.invalidate,
      });
    }
  }
}

vi.mock('@react-three/fiber', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@react-three/fiber');
  return {
    ...actual,
    Canvas: ({ children }: { children?: React.ReactNode }) =>
      React.createElement('r3f-canvas', null, children),
    useThree: <T,>(selector?: (state: typeof r3fMockState) => T) =>
      selector ? selector(r3fMockState) : r3fMockState,
    useFrame: (cb: FrameCallback) => {
      const cbRef = React.useRef(cb);
      cbRef.current = cb;
      React.useEffect(() => {
        const wrapper: FrameCallback = (state) => cbRef.current(state);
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

// --- Minimal synchronous React 18 test reconciler (attaches real THREE objects for refs) ---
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
  if (type === 'object3D') {
    return new THREE.Object3D();
  }
  if (type === 'directionalLight') {
    return new THREE.DirectionalLight();
  }
  if (type === 'orthographicCamera') {
    const args = Array.isArray(props.args) ? (props.args as number[]) : [-1, 1, 1, -1, 0, 10];
    return new THREE.OrthographicCamera(
      args[0],
      args[1],
      args[2],
      args[3],
      args[4],
      args[5]
    );
  }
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

function makeFurniture(overrides: Partial<FurnitureItem> = {}): FurnitureItem {
  return {
    id: 'f-1',
    name: 'Test Desk',
    category: 'office',
    widthCm: 140,
    heightCm: 74,
    depthCm: 70,
    x: 200,
    z: 200,
    elevationCm: 0,
    rotationYDeg: 0,
    color: '#d6c5b3',
    visual: 'desk',
    snappedWallId: null,
    levelId: 'level-0',
    ...overrides,
  };
}

describe('Point 1: BakedContactShadows lifecycle, disposal, throttling, and clean state restore', () => {
  beforeEach(() => {
    resetR3fMockState();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('bakes once on mount, skips re-renders and camera rotations, throttles signature changes, and disposes GPU resources on param change and unmount', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);

    const rtDispose = vi.spyOn(THREE.WebGLRenderTarget.prototype, 'dispose');
    const geoDispose = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const matDispose = vi.spyOn(THREE.Material.prototype, 'dispose');

    const { BakedContactShadows } = await import(
      '../src/components/viewer3d/BakedContactShadows'
    );

    const mounted = mountTree(
      React.createElement(BakedContactShadows, {
        name: 'floor-contact-shadows',
        position: [250, 0.05, 200],
        scale: [600, 500],
        resolution: 512,
        far: 80,
        blur: 3.2,
        opacity: 0.42,
        color: '#292019',
        signature: 'sig-1',
      })
    );

    const mockGl = r3fMockState.gl as unknown as ReturnType<typeof createMockGl>;

    // Initial bake runs on first frame (1 scene depth pass + 4 blur passes with smooth=true = 5 renders)
    runFrames(1);
    expect(mockGl.render).toHaveBeenCalledTimes(5);

    // Re-rendering with same signature and fresh scale/position array references must NOT dispose or re-bake
    mounted.update(
      React.createElement(BakedContactShadows, {
        name: 'floor-contact-shadows',
        position: [250, 0.05, 200],
        scale: [600, 500],
        resolution: 512,
        far: 80,
        blur: 3.2,
        opacity: 0.42,
        color: '#292019',
        signature: 'sig-1',
      })
    );
    runFrames(10); // simulate 10 frames of camera rotation
    expect(mockGl.render).toHaveBeenCalledTimes(5);
    expect(rtDispose).toHaveBeenCalledTimes(0);

    // Rapid signature changes within 200ms must NOT bake immediately
    vi.advanceTimersByTime(50);
    mounted.update(
      React.createElement(BakedContactShadows, {
        name: 'floor-contact-shadows',
        position: [250, 0.05, 200],
        scale: [600, 500],
        resolution: 512,
        far: 80,
        blur: 3.2,
        opacity: 0.42,
        color: '#292019',
        signature: 'sig-2',
      })
    );
    runFrames(2);
    expect(mockGl.render).toHaveBeenCalledTimes(5);

    // Advance remaining 150ms -> trailing timer wakes demand loop via invalidate(), next frame bakes
    const invalidateBeforeTimer = r3fMockState.invalidate.mock.calls.length;
    vi.advanceTimersByTime(150);
    expect(r3fMockState.invalidate.mock.calls.length).toBeGreaterThan(
      invalidateBeforeTimer
    );
    runFrames(1);
    expect(mockGl.render).toHaveBeenCalledTimes(10);

    // Parameter change (resolution 512 -> 1024) must dispose all old GPU resources (2 RTs, 1 geo, 3 materials)
    mounted.update(
      React.createElement(BakedContactShadows, {
        name: 'floor-contact-shadows',
        position: [250, 0.05, 200],
        scale: [600, 500],
        resolution: 1024,
        far: 80,
        blur: 3.2,
        opacity: 0.42,
        color: '#292019',
        signature: 'sig-2',
      })
    );
    expect(rtDispose).toHaveBeenCalledTimes(2);
    expect(geoDispose).toHaveBeenCalledTimes(1);
    expect(matDispose).toHaveBeenCalledTimes(3);

    // Parameter change forces immediate bake on next frame even within 200ms
    runFrames(1);
    expect(mockGl.render).toHaveBeenCalledTimes(15);

    // Trigger a pending timer, then unmount -> timer must be cleared and remaining resources disposed
    vi.advanceTimersByTime(40);
    mounted.update(
      React.createElement(BakedContactShadows, {
        name: 'floor-contact-shadows',
        position: [250, 0.05, 200],
        scale: [600, 500],
        resolution: 1024,
        far: 80,
        blur: 3.2,
        opacity: 0.42,
        color: '#292019',
        signature: 'sig-3',
      })
    );
    const invalidateAtUnmount = r3fMockState.invalidate.mock.calls.length;
    mounted.unmount();
    expect(rtDispose).toHaveBeenCalledTimes(4);
    expect(geoDispose).toHaveBeenCalledTimes(2);
    expect(matDispose).toHaveBeenCalledTimes(6);

    vi.advanceTimersByTime(500);
    expect(r3fMockState.invalidate.mock.calls.length).toBe(invalidateAtUnmount);
  });

  it('restores scene.background, scene.overrideMaterial, previous renderTarget, and group.visible even if gl.render throws', async () => {
    const {
      createBakedContactShadowResources,
      disposeBakedContactShadowResources,
      renderBakedContactShadowPass,
    } = await import('../src/components/viewer3d/BakedContactShadows');

    const gl = createMockGl();
    const prevRT = new THREE.WebGLRenderTarget(64, 64);
    gl.setRenderTarget(prevRT);

    const scene = new THREE.Scene();
    const prevBg = new THREE.Color('#f1f5f9');
    const prevOverride = new THREE.MeshBasicMaterial();
    scene.background = prevBg;
    scene.overrideMaterial = prevOverride;

    const group = new THREE.Group();
    group.visible = false; // explicitly false to ensure it restores prevVisible, not blindly true
    const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 0, 100);
    const resources = createBakedContactShadowResources(128, 200, 200, '#292019');

    gl.render.mockImplementationOnce(() => {
      expect(scene.background).toBeNull();
      expect(scene.overrideMaterial).toBe(resources.depthMaterial);
      expect(group.visible).toBe(false);
      throw new Error('WebGL context lost');
    });

    expect(() =>
      renderBakedContactShadowPass({
        gl,
        scene,
        group,
        camera,
        resources,
        blur: 2,
        smooth: true,
      })
    ).toThrow('WebGL context lost');

    expect(scene.background).toBe(prevBg);
    expect(scene.overrideMaterial).toBe(prevOverride);
    expect(gl.getRenderTarget()).toBe(prevRT);
    expect(group.visible).toBe(false);

    disposeBakedContactShadowResources(resources);
    prevRT.dispose();
    prevOverride.dispose();
  });

  it('does not re-render the sun shadow map while baking and leaves a pending update to the main pass', async () => {
    const { createBakedContactShadowResources, disposeBakedContactShadowResources, renderBakedContactShadowPass } =
      await import('../src/components/viewer3d/BakedContactShadows');
    const mockGl = createMockGl();
    mockGl.shadowMap.needsUpdate = true;
    const duringBake: boolean[] = [];
    mockGl.render.mockImplementation(() => {
      duringBake.push(mockGl.shadowMap.autoUpdate || mockGl.shadowMap.needsUpdate);
    });
    const resources = createBakedContactShadowResources(64, 100, 100, '#000000');

    renderBakedContactShadowPass({
      gl: mockGl,
      scene: new THREE.Scene(),
      group: new THREE.Group(),
      camera: new THREE.OrthographicCamera(),
      resources,
      blur: 1,
      smooth: true,
    });

    expect(duringBake.length).toBeGreaterThan(0);
    expect(duringBake).not.toContain(true);
    expect(mockGl.shadowMap.autoUpdate).toBe(true);
    expect(mockGl.shadowMap.needsUpdate).toBe(true);
    disposeBakedContactShadowResources(resources);
  });

  it('StudioStage3D does not subscribe to furniture moves while floor shadow updates and plinth shadow stays untouched', async () => {
    useFloorplanStore.getState().loadPreset('rectangular-room');
    const itemId = useFloorplanStore.getState().addFurniture({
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
      snappedWallId: null,
    });

    const { StudioStage3D } = await import(
      '../src/components/viewer3d/StudioStage3D'
    );

    const stageRenders = vi.fn();
    const StageProbe: React.FC = () => {
      stageRenders();
      return React.createElement(StudioStage3D, {
        roomBounds: { minX: 0, maxX: 500, minZ: 0, maxZ: 400, cx: 250, cz: 200 },
        theme: 'studio',
      });
    };

    const mounted = mountTree(React.createElement(StageProbe));
    expect(stageRenders).toHaveBeenCalledTimes(1);

    // Move furniture in store -> StudioStage3D itself must NOT re-render
    const mockGl = r3fMockState.gl as unknown as ReturnType<typeof createMockGl>;
    runFrames(1); // initial bake of floor + plinth shadows (5 + 5 = 10 renders)
    expect(mockGl.render).toHaveBeenCalledTimes(10);

    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 500);

    useFloorplanStore
      .getState()
      .moveFurniture(itemId, 260, 210, { recordHistory: false });
    flushAll();

    expect(stageRenders).toHaveBeenCalledTimes(1);

    // Only the floor contact shadow (5 renders) re-bakes, NOT the plinth shadow (+5, not +10)
    runFrames(1);
    expect(mockGl.render).toHaveBeenCalledTimes(15);

    mounted.unmount();
  });
});

describe('Point 3: Memoized FurnitureMesh3D, RugMesh3D and stable Scene3D drag handlers', () => {
  beforeEach(() => {
    resetR3fMockState();
  });

  it('FurnitureMesh3D skips re-render when props are unchanged, and LevelGroup3D passes stable onStartDrag to RugMesh3D', async () => {
    const { FurnitureMesh3D } = await import(
      '../src/components/viewer3d/FurnitureMesh3D'
    );
    const { RugMesh3D } = await import('../src/components/viewer3d/RugMesh3D');
    const { LevelGroup3D } = await import(
      '../src/components/viewer3d/LevelGroup3D'
    );

    expect((FurnitureMesh3D as unknown as { $$typeof?: symbol }).$$typeof).toBe(
      Symbol.for('react.memo')
    );
    expect((RugMesh3D as unknown as { $$typeof?: symbol }).$$typeof).toBe(
      Symbol.for('react.memo')
    );

    const rug: AreaRug = {
      id: 'rug-1',
      widthCm: 240,
      depthCm: 170,
      x: 250,
      z: 200,
      rotationYDeg: 0,
      color: '#edece8',
    };
    const f1 = makeFurniture({ id: 'f1', x: 120, z: 120 });
    const f2 = makeFurniture({ id: 'f2', x: 350, z: 250 });
    const level: BuildingLevel = {
      id: 'level-0',
      name: 'EG',
      index: 0,
      elevationCm: 0,
      ceilingHeightCm: 250,
      slabThicknessCm: 20,
    };
    const dummyTex = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const floorTextures = {
      microcement: dummyTex,
      parquet: dummyTex,
      tile: dummyTex,
      bump: { microcement: dummyTex, parquet: dummyTex, tile: dummyTex },
    };

    const onSelectWall = vi.fn();
    const onSelectOpening = vi.fn();
    const onSelectFixture = vi.fn();
    const onStartFurnitureDrag = vi.fn();
    const onStartRugDrag = vi.fn();
    const onStartStairDrag = vi.fn();

    const reports: Record<string, FurnitureCollisionReport> = {
      f1: {
        furnitureId: 'f1',
        hasCollision: false,
        issues: [],
        clearancesCm: { leftCm: null, rightCm: null },
      },
      f2: {
        furnitureId: 'f2',
        hasCollision: false,
        issues: [],
        clearancesCm: { leftCm: null, rightCm: null },
      },
    };

    const rugTextureCloneSpy = vi.spyOn(THREE.Texture.prototype, 'clone');
    const mounted = mountTree(
      React.createElement(LevelGroup3D, {
        level,
        allLevels: [level],
        corners: [],
        walls: [],
        roomLabels: [],
        openings: [],
        roofSlopes: [],
        fixtures: [],
        furniture: [f1, f2],
        rugs: [rug],
        levelStairs: [],
        arrivingStairs: [],
        collisionReports: reports,
        floorTextures,
        renderTheme: 'studio',
        isBeauty: false,
        cutawayEnabled: false,
        showDecor: false,
        selectedId: null,
        selectedIds: [],
        selectedType: null,
        onSelectWall,
        onSelectOpening,
        onSelectFixture,
        onStartFurnitureDrag,
        onStartRugDrag,
        onStartStairDrag,
      })
    );

    // Find the rug group node and verify its onPointerDown invokes onStartRugDrag(rug, point)
    const rugGroupsBefore = findNodes(
      mounted.container,
      (n) => n.type === 'group' && typeof n.props.onPointerDown === 'function'
    );
    expect(rugGroupsBefore).toHaveLength(1);
    const initialRugPointerDown = rugGroupsBefore[0].props.onPointerDown as (e: {
      stopPropagation: () => void;
      point: THREE.Vector3;
    }) => void;
    const hitPoint = new THREE.Vector3(260, 0, 210);
    initialRugPointerDown({ stopPropagation: vi.fn(), point: hitPoint });
    expect(onStartRugDrag).toHaveBeenCalledWith(rug, hitPoint);

    // Now move ONLY f1 (f2, rug, reports, handlers stay referentially stable)
    rugTextureCloneSpy.mockClear();
    mounted.update(
      React.createElement(LevelGroup3D, {
        level,
        allLevels: [level],
        corners: [],
        walls: [],
        roomLabels: [],
        openings: [],
        roofSlopes: [],
        fixtures: [],
        furniture: [{ ...f1, x: 180 }, f2],
        rugs: [rug],
        levelStairs: [],
        arrivingStairs: [],
        collisionReports: reports,
        floorTextures,
        renderTheme: 'studio',
        isBeauty: false,
        cutawayEnabled: false,
        showDecor: false,
        selectedId: null,
        selectedIds: [],
        selectedType: null,
        onSelectWall,
        onSelectOpening,
        onSelectFixture,
        onStartFurnitureDrag,
        onStartRugDrag,
        onStartStairDrag,
      })
    );

    // Because RugMesh3D is memoized and receives stable onStartRugDrag (not an inline arrow),
    // its onPointerDown handler reference on the host node did NOT change (RugMesh3D did NOT re-render!)
    const rugGroupsAfter = findNodes(
      mounted.container,
      (n) => n.type === 'group' && typeof n.props.onPointerDown === 'function'
    );
    expect(rugGroupsAfter[0].props.onPointerDown).toBe(initialRugPointerDown);

    mounted.unmount();
    dummyTex.dispose();
  });

  it('moving furniture re-renders neither walls, room floors nor the studio stage of Scene3D', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('window', {
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    try {
      useFloorplanStore.getState().loadPreset('rectangular-room');
      const itemId = useFloorplanStore.getState().addFurniture(
        makeFurniture({ x: 150, z: 150 })
      );
      const { Scene3D } = await import('../src/components/viewer3d/Scene3D');
      const mounted = mountTree(React.createElement(Scene3D));

      // The test reconciler assigns a new props object whenever the owning component re-renders.
      const snapshot = () => ({
        walls: findNodes(mounted.container, (n) => n.props.name === 'wall-body').map(
          (n) => n.props
        ),
        floorShapes: findNodes(mounted.container, (n) => n.type === 'shapeGeometry').map(
          (n) => (n.props.args as unknown[])[0]
        ),
        stage: findNodes(mounted.container, (n) => n.props.name === 'studio-stage').map(
          (n) => n.props
        ),
      });
      const before = snapshot();
      expect(before.walls.length).toBeGreaterThan(0);
      expect(before.floorShapes.length).toBeGreaterThan(0);
      expect(before.stage).toHaveLength(1);

      useFloorplanStore
        .getState()
        .moveFurniture(itemId, 190, 170, { recordHistory: false });
      flushAll();

      const after = snapshot();
      expect(after.walls.every((props, i) => props === before.walls[i])).toBe(true);
      expect(after.floorShapes.every((shape, i) => shape === before.floorShapes[i])).toBe(true);
      expect(after.stage[0]).toBe(before.stage[0]);

      mounted.unmount();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('Scene3D cuts the stairwell into the floor of the upper level only', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('window', {
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    try {
      const store = useFloorplanStore;
      store.getState().loadPreset('rectangular-room');
      const groundId = store.getState().activeLevelId;
      const upperId = store.getState().addLevel({ copyFromLevelId: groundId });
      store.getState().setActiveLevel(groundId);
      const room = store.getState().corners.filter((c) => (c.levelId ?? groundId) === groundId);
      store.getState().addStair({
        x: (Math.min(...room.map((c) => c.x)) + Math.max(...room.map((c) => c.x))) / 2,
        z: (Math.min(...room.map((c) => c.z)) + Math.max(...room.map((c) => c.z))) / 2,
        fromLevelId: groundId,
        toLevelId: upperId,
      });
      store.getState().setLevelViewMode('all-stacked');

      const { Scene3D } = await import('../src/components/viewer3d/Scene3D');
      const mounted = mountTree(React.createElement(Scene3D));
      const holesOnLevel = (levelId: string) =>
        findNodes(mounted.container, (n) => n.props.name === `building-level-${levelId}`)
          .flatMap((level) => findNodes(level, (n) => n.type === 'shapeGeometry'))
          .map((n) => (n.props.args as THREE.Shape[])[0].holes.length);

      expect(holesOnLevel(groundId)).toEqual([0]);
      expect(holesOnLevel(upperId)).toEqual([1]);
      mounted.unmount();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('Scene3D keeps drag handler references stable across selection/furniture updates and reads latest store state', async () => {
    const windowListeners = new Map<string, Set<EventListener>>();
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('window', {
      addEventListener: (type: string, cb: EventListener) => {
        let set = windowListeners.get(type);
        if (!set) {
          set = new Set();
          windowListeners.set(type, set);
        }
        set.add(cb);
      },
      removeEventListener: (type: string, cb: EventListener) => {
        windowListeners.get(type)?.delete(cb);
      },
    });
    try {
      const store = useFloorplanStore.getState();
      store.loadPreset('rectangular-room');
      const idA = useFloorplanStore.getState().addFurniture({
        name: 'Item A',
        category: 'living',
        widthCm: 80,
        heightCm: 80,
        depthCm: 80,
        x: 150,
        z: 150,
        elevationCm: 0,
        rotationYDeg: 0,
        color: '#64748b',
        visual: 'box',
        snappedWallId: null,
      });
      const idB = useFloorplanStore.getState().addFurniture({
        name: 'Item B',
        category: 'living',
        widthCm: 80,
        heightCm: 80,
        depthCm: 80,
        x: 300,
        z: 200,
        elevationCm: 0,
        rotationYDeg: 0,
        color: '#64748b',
        visual: 'box',
        snappedWallId: null,
      });

      const { Scene3D } = await import('../src/components/viewer3d/Scene3D');
      const mounted = mountTree(React.createElement(Scene3D));

      // Find furniture hit-mesh pointer handlers rendered by LevelGroup3D -> FurnitureMesh3D
      const getHitHandlers = () =>
        findNodes(
          mounted.container,
          (n) =>
            n.type === 'mesh' &&
            typeof n.props.onPointerDown === 'function' &&
            (n.props.userData as { exportIgnore?: boolean } | undefined)
              ?.exportIgnore === true
        );

      const beforeHandlers = getHitHandlers();
      expect(beforeHandlers.length).toBeGreaterThanOrEqual(2);
      // Item B is the last furniture item added
      const idxB = beforeHandlers.length - 1;
      const itemBHandlerBefore = beforeHandlers[idxB].props.onPointerDown;

      // Move Item A -> Scene3D re-renders, but Item B's FurnitureMesh3D MUST NOT re-render
      // (which only holds if handleStartFurnitureDrag is referentially stable!)
      useFloorplanStore
        .getState()
        .moveFurniture(idA, 175, 165, { recordHistory: false });
      flushAll();

      const afterMoveHandlers = getHitHandlers();
      expect(afterMoveHandlers[idxB].props.onPointerDown).toBe(itemBHandlerBefore);

      // Multi-select A and B, then invoke Item B's original stable handler -> must preserve group selection via getState()
      useFloorplanStore.getState().selectEntity(idA, 'furniture');
      useFloorplanStore.getState().toggleSelectFurniture(idB);
      flushAll();
      expect(useFloorplanStore.getState().selectedIds).toEqual([idA, idB]);

      const invokeB = afterMoveHandlers[idxB].props.onPointerDown as (e: {
        stopPropagation: () => void;
        point: THREE.Vector3;
        shiftKey?: boolean;
      }) => void;
      invokeB({
        stopPropagation: vi.fn(),
        point: new THREE.Vector3(300, 0, 200),
        shiftKey: false,
      });
      flushAll();

      // Because the stable handler read fresh selectedIds from getState(), group selection stays intact
      expect(useFloorplanStore.getState().selectedIds).toEqual([idA, idB]);

      mounted.unmount();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('Point 4: ArchitecturalFurniture3D ignores x, z, rotationYDeg, snappedWallId', () => {
  it('skips re-rendering the inner 3D model on translation/rotation/snap changes and re-renders on geometry/visual/state changes', async () => {
    const {
      ArchitecturalFurniture3D,
      areArchitecturalFurniturePropsEqual,
    } = await import(
      '../src/components/viewer3d/furniture/ArchitecturalFurniture3D'
    );
    const { FURNITURE_MODELS } = await import(
      '../src/components/viewer3d/furniture/furnitureRegistry'
    );

    const baseItem = makeFurniture({ visual: 'desk' });

    // Comparator unit checks
    expect(
      areArchitecturalFurniturePropsEqual(
        { item: baseItem, hasCollision: false, isSelected: false },
        {
          item: {
            ...baseItem,
            x: 345,
            z: 280,
            rotationYDeg: 90,
            snappedWallId: 'wall-1',
          },
          hasCollision: false,
          isSelected: false,
        }
      )
    ).toBe(true);

    expect(
      areArchitecturalFurniturePropsEqual(
        { item: baseItem, hasCollision: false, isSelected: false },
        { item: { ...baseItem, widthCm: 160 }, hasCollision: false, isSelected: false }
      )
    ).toBe(false);

    expect(
      areArchitecturalFurniturePropsEqual(
        { item: baseItem, hasCollision: false, isSelected: false },
        { item: { ...baseItem, elevationCm: 15 }, hasCollision: false, isSelected: false }
      )
    ).toBe(false);

    expect(
      areArchitecturalFurniturePropsEqual(
        { item: baseItem, hasCollision: false, isSelected: false },
        { item: baseItem, hasCollision: true, isSelected: false }
      )
    ).toBe(false);

    // Real React memo behavior check with a spy model inside FURNITURE_MODELS
    const originalDeskModel = FURNITURE_MODELS.desk;
    const renderSpy = vi.fn(() => React.createElement('group', { name: 'spy-desk' }));
    FURNITURE_MODELS.desk = renderSpy;

    try {
      const mounted = mountTree(
        React.createElement(ArchitecturalFurniture3D, {
          item: baseItem,
          hasCollision: false,
          isSelected: false,
        })
      );
      expect(renderSpy).toHaveBeenCalledTimes(1);

      // Update x, z, rotationYDeg, snappedWallId -> inner model MUST NOT re-render
      mounted.update(
        React.createElement(ArchitecturalFurniture3D, {
          item: {
            ...baseItem,
            x: 260,
            z: 310,
            rotationYDeg: 135,
            snappedWallId: 'wall-42',
          },
          hasCollision: false,
          isSelected: false,
        })
      );
      expect(renderSpy).toHaveBeenCalledTimes(1);

      // Update widthCm -> inner model MUST re-render
      mounted.update(
        React.createElement(ArchitecturalFurniture3D, {
          item: { ...baseItem, widthCm: 180 },
          hasCollision: false,
          isSelected: false,
        })
      );
      expect(renderSpy).toHaveBeenCalledTimes(2);

      // Update color -> inner model MUST re-render
      mounted.update(
        React.createElement(ArchitecturalFurniture3D, {
          item: { ...baseItem, widthCm: 180, color: '#1e293b' },
          hasCollision: false,
          isSelected: false,
        })
      );
      expect(renderSpy).toHaveBeenCalledTimes(3);

      // Update hasCollision -> inner model MUST re-render
      mounted.update(
        React.createElement(ArchitecturalFurniture3D, {
          item: { ...baseItem, widthCm: 180, color: '#1e293b' },
          hasCollision: true,
          isSelected: false,
        })
      );
      expect(renderSpy).toHaveBeenCalledTimes(4);

      mounted.unmount();
    } finally {
      FURNITURE_MODELS.desk = originalDeskModel;
    }
  });
});

describe('Point 5: Shadow map pause during OrbitControls drag and refresh on wall cutaway toggle', () => {
  beforeEach(() => {
    resetR3fMockState();
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('pauses gl.shadowMap.autoUpdate between OrbitControls start and end, and restores true on unmount', async () => {
    const { DemandRenderController } = await import(
      '../src/components/viewer3d/SceneControllers3D'
    );

    const mounted = mountTree(React.createElement(DemandRenderController));
    expect(r3fMockState.gl.shadowMap.autoUpdate).toBe(true);

    r3fMockState.controls.emit('start');
    expect(r3fMockState.gl.shadowMap.autoUpdate).toBe(false);

    r3fMockState.controls.emit('end');
    expect(r3fMockState.gl.shadowMap.autoUpdate).toBe(true);

    // Unmount mid-orbit must restore autoUpdate = true
    r3fMockState.controls.emit('start');
    expect(r3fMockState.gl.shadowMap.autoUpdate).toBe(false);
    mounted.unmount();
    expect(r3fMockState.gl.shadowMap.autoUpdate).toBe(true);
  });

  it('sets gl.shadowMap.needsUpdate = true when WallGroup3D toggles cutaway state', async () => {
    const { WallGroup3D } = await import(
      '../src/components/viewer3d/LevelGroup3D'
    );

    const start: Corner = { id: 'c1', x: 0, z: 0 };
    const end: Corner = { id: 'c2', x: 400, z: 0 };
    const wall: Wall = {
      id: 'w1',
      startCornerId: 'c1',
      endCornerId: 'c2',
      thicknessCm: 15,
      heightCm: 250,
    };

    // Camera on the inside of the room (roomCenter at z=200) -> wall is NOT cutaway initially
    r3fMockState.camera.position.set(200, 300, 400);
    r3fMockState.gl.shadowMap.autoUpdate = false;
    r3fMockState.gl.shadowMap.needsUpdate = false;

    const mounted = mountTree(
      React.createElement(WallGroup3D, {
        wall,
        start,
        end,
        openings: [],
        roomCenter: { x: 200, z: 200 },
        cutawayEnabled: true,
        isSelected: false,
        showDecor: false,
        onSelectWall: vi.fn(),
        onSelectOpening: vi.fn(),
      })
    );

    runFrames(1);
    expect(r3fMockState.gl.shadowMap.needsUpdate).toBe(false);

    // Orbit camera to the outside of the wall (z = -300) so wall switches to cutaway
    r3fMockState.camera.position.set(200, 300, -300);
    runFrames(1);
    flushAll();
    expect(r3fMockState.gl.shadowMap.needsUpdate).toBe(true);

    // Reset flag and orbit slightly on the same side (no cutaway state change) -> stays false
    r3fMockState.gl.shadowMap.needsUpdate = false;
    r3fMockState.camera.position.set(220, 300, -320);
    runFrames(1);
    expect(r3fMockState.gl.shadowMap.needsUpdate).toBe(false);

    mounted.unmount();
  });

  it('cuts the wall away again after switching cutaway off and on without moving the camera', async () => {
    const { WallGroup3D } = await import(
      '../src/components/viewer3d/LevelGroup3D'
    );
    const wallGroup = (cutawayEnabled: boolean) =>
      React.createElement(WallGroup3D, {
        wall: {
          id: 'w1',
          startCornerId: 'c1',
          endCornerId: 'c2',
          thicknessCm: 15,
          heightCm: 250,
        },
        start: { id: 'c1', x: 0, z: 0 },
        end: { id: 'c2', x: 400, z: 0 },
        openings: [],
        roomCenter: { x: 200, z: 200 },
        cutawayEnabled,
        isSelected: false,
        showDecor: false,
        onSelectWall,
        onSelectOpening,
      });
    const onSelectWall = vi.fn();
    const onSelectOpening = vi.fn();
    // Outside the room, so the wall between camera and room is cut away.
    r3fMockState.camera.position.set(200, 300, -300);
    const mounted = mountTree(wallGroup(true));
    // A cut wall keeps a low base, so its centre sits below half the wall height.
    const isCut = () =>
      findNodes(mounted.container, (n) => n.props.name === 'wall-body').every(
        (n) => (n.props.position as number[])[1] < 125
      );
    const frame = () => {
      runFrames(1);
      flushAll();
    };

    frame();
    expect(isCut()).toBe(true);
    mounted.update(wallGroup(false));
    frame();
    expect(isCut()).toBe(false);
    mounted.update(wallGroup(true));
    frame();
    expect(isCut()).toBe(true);

    mounted.unmount();
  });
});

describe('Point 6: Snapshot capture calls invalidate() after restoring toneMapping', () => {
  beforeEach(() => {
    resetR3fMockState();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('calls invalidate() after wohnung-capture-snapshot in beauty mode and even when toDataURL throws', async () => {
    const windowListeners = new Map<string, Set<EventListener>>();
    const mockWindow = {
      addEventListener: vi.fn((type: string, cb: EventListener) => {
        let set = windowListeners.get(type);
        if (!set) {
          set = new Set();
          windowListeners.set(type, set);
        }
        set.add(cb);
      }),
      removeEventListener: vi.fn((type: string, cb: EventListener) => {
        windowListeners.get(type)?.delete(cb);
      }),
      dispatchEvent: (event: Event) => {
        windowListeners.get(event.type)?.forEach((cb) => cb(event));
        return true;
      },
    };
    const mockLink = { href: '', download: '', click: vi.fn() };
    const mockDocument = {
      createElement: vi.fn(() => mockLink),
      body: {
        appendChild: vi.fn(),
        removeChild: vi.fn(),
      },
    };

    vi.stubGlobal('window', mockWindow);
    vi.stubGlobal('document', mockDocument);

    const { RendererConfigController } = await import(
      '../src/components/viewer3d/SceneControllers3D'
    );

    const mounted = mountTree(
      React.createElement(RendererConfigController, {
        isBeauty: true,
        exposure: 1.0,
      })
    );

    expect(r3fMockState.gl.toneMapping).toBe(THREE.NoToneMapping);
    r3fMockState.invalidate.mockClear();

    const snapEvent = Object.assign(new Event('wohnung-capture-snapshot'), {
      detail: { prefix: 'test-snap' },
    });
    mockWindow.dispatchEvent(snapEvent);

    expect(r3fMockState.gl.toneMapping).toBe(THREE.NoToneMapping);
    expect(mockLink.click).toHaveBeenCalledTimes(1);
    expect(r3fMockState.invalidate).toHaveBeenCalledTimes(1);

    // Even if toDataURL throws, finally restores toneMapping and calls invalidate()
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mockGl = r3fMockState.gl as unknown as ReturnType<typeof createMockGl>;
    mockGl.domElement.toDataURL.mockImplementationOnce(() => {
      throw new Error('canvas tainted');
    });

    mockWindow.dispatchEvent(new Event('wohnung-capture-snapshot'));
    expect(r3fMockState.gl.toneMapping).toBe(THREE.NoToneMapping);
    expect(r3fMockState.invalidate).toHaveBeenCalledTimes(2);
    errorSpy.mockRestore();

    mounted.unmount();
  });
});
