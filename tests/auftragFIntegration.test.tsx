import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import Reconciler from 'react-reconciler';
import * as THREE from 'three';
import { useFloorplanStore } from '../src/store/useFloorplanStore';
import { setGlobalLanguage } from '../src/i18n/i18n';
import { TopBar } from '../src/components/layout/TopBar';
import {
  AUTOSAVE_BEFORE_SHARED_KEY,
  AUTOSAVE_STORAGE_KEY,
  createAppPersistenceController,
  rememberPristinePlan,
  resetAutosaveRestoreForTests,
  stripPlanHashFromUrl,
} from '../src/store/autosave';
import {
  decodeFloorplanFromUrlHash,
  encodeFloorplanToUrlHash,
} from '../src/core/export/urlSnapshot';
import { PRESET_FLOORPLANS } from '../src/core/presets';

// --- Controllable R3F mock for CameraController3D integration test ---
const r3fMockState: {
  camera: THREE.Camera;
  controls: {
    target: THREE.Vector3;
    update: ReturnType<typeof vi.fn>;
    addEventListener: (type: string, cb: () => void) => void;
    removeEventListener: (type: string, cb: () => void) => void;
  };
  invalidate: ReturnType<typeof vi.fn>;
  size: { width: number; height: number };
} = {
  camera: new THREE.OrthographicCamera(-300, 300, 350, -350, 10, 12000),
  controls: {
    target: new THREE.Vector3(),
    update: vi.fn(),
    addEventListener: () => {},
    removeEventListener: () => {},
  },
  invalidate: vi.fn(),
  size: { width: 600, height: 700 },
};

vi.mock('@react-three/fiber', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@react-three/fiber');
  return {
    ...actual,
    useThree: <T,>(selector?: (state: typeof r3fMockState) => T) =>
      selector ? selector(r3fMockState) : r3fMockState,
    useFrame: () => {},
  };
});

// --- Minimal synchronous React 18 test reconciler ---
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
  commitTextUpdate() {},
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

function fireEvent<T>(fn: ((arg: T) => void) | undefined, arg: T) {
  testReconciler.flushSync(() => {
    fn?.(arg);
  }, undefined);
  testReconciler.flushPassiveEffects();
}

describe('Auftrag F — Punkt 3: TopBar Augenhöhe nutzt NumberField', () => {
  beforeEach(() => {
    setGlobalLanguage('de');
    vi.stubGlobal('document', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    useFloorplanStore.getState().loadPreset('empty-room');
    useFloorplanStore.setState({
      cameraPreset: 'first-person',
      cameraEyeLevelCm: 170,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('allows clearing while typing, commits on Enter/Blur with clamping [50, 250], reverts on Escape, and steps by 5 cm', () => {
    const mounted = mountTree(React.createElement(TopBar));

    const findEyeInput = () =>
      findNodes(
        mounted.container,
        (n) => n.type === 'input' && n.props['aria-label'] === 'Augenhöhe in cm'
      )[0];

    const input = findEyeInput();
    expect(input).toBeDefined();
    expect(input.props.role).toBe('spinbutton');
    expect(input.props['aria-valuemin']).toBe(50);
    expect(input.props['aria-valuemax']).toBe(250);
    expect(input.props.value).toBe('170');

    // Clearing the field mid-typing must NOT immediately mutate store or snap back
    fireEvent(input.props.onFocus as () => void, undefined);
    fireEvent(
      input.props.onChange as (e: { target: { value: string } }) => void,
      { target: { value: '' } }
    );
    expect(findEyeInput().props.value).toBe('');
    expect(useFloorplanStore.getState().cameraEyeLevelCm).toBe(170);

    // Typing 145 and pressing Enter commits 145
    fireEvent(
      findEyeInput().props.onChange as (e: { target: { value: string } }) => void,
      { target: { value: '145' } }
    );
    expect(useFloorplanStore.getState().cameraEyeLevelCm).toBe(170);
    fireEvent(
      findEyeInput().props.onKeyDown as (e: {
        key: string;
        preventDefault: () => void;
      }) => void,
      { key: 'Enter', preventDefault: () => {} }
    );
    expect(useFloorplanStore.getState().cameraEyeLevelCm).toBe(145);

    // ArrowUp steps by 5 cm (145 -> 150)
    fireEvent(
      findEyeInput().props.onKeyDown as (e: {
        key: string;
        preventDefault: () => void;
      }) => void,
      { key: 'ArrowUp', preventDefault: () => {} }
    );
    expect(useFloorplanStore.getState().cameraEyeLevelCm).toBe(150);

    // Typing an out-of-range value and pressing Escape reverts without modifying store
    fireEvent(
      findEyeInput().props.onChange as (e: { target: { value: string } }) => void,
      { target: { value: '220' } }
    );
    fireEvent(
      findEyeInput().props.onKeyDown as (e: {
        key: string;
        preventDefault: () => void;
      }) => void,
      { key: 'Escape', preventDefault: () => {} }
    );
    expect(useFloorplanStore.getState().cameraEyeLevelCm).toBe(150);
    expect(findEyeInput().props.value).toBe('150');

    // Out-of-range values clamp to [50, 250] on blur
    fireEvent(findEyeInput().props.onFocus as () => void, undefined);
    fireEvent(
      findEyeInput().props.onChange as (e: { target: { value: string } }) => void,
      { target: { value: '320' } }
    );
    fireEvent(findEyeInput().props.onBlur as () => void, undefined);
    expect(useFloorplanStore.getState().cameraEyeLevelCm).toBe(250);

    fireEvent(findEyeInput().props.onFocus as () => void, undefined);
    fireEvent(
      findEyeInput().props.onChange as (e: { target: { value: string } }) => void,
      { target: { value: '20' } }
    );
    fireEvent(findEyeInput().props.onBlur as () => void, undefined);
    expect(useFloorplanStore.getState().cameraEyeLevelCm).toBe(50);

    mounted.unmount();
  });
});

describe('Auftrag F — Zusammenspiel C + E: CameraController3D passt Kamera bei Plan-Reloads aus Persistence/Shared-Link ein', () => {
  let genCounter = 5000;

  beforeEach(() => {
    resetAutosaveRestoreForTests();
    r3fMockState.size = { width: 600, height: 700 };
    r3fMockState.camera = new THREE.OrthographicCamera(-300, 300, 350, -350, 10, 12000);
    r3fMockState.controls = {
      target: new THREE.Vector3(),
      update: vi.fn(),
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    r3fMockState.invalidate = vi.fn();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetAutosaveRestoreForTests();
  });

  it('re-fits camera when persistence controller loads a shared plan and when returning to own plan', async () => {
    const { CameraController } = await import(
      '../src/components/viewer3d/CameraController3D'
    );

    const ReactiveCameraHarness: React.FC = () => {
      const corners = useFloorplanStore((s) => s.corners);
      const roomBounds = React.useMemo(() => {
        if (corners.length === 0) {
          return { minX: 0, maxX: 500, minZ: 0, maxZ: 400, cx: 250, cz: 200 };
        }
        let minX = Infinity,
          maxX = -Infinity,
          minZ = Infinity,
          maxZ = -Infinity;
        for (const c of corners) {
          if (c.x < minX) minX = c.x;
          if (c.x > maxX) maxX = c.x;
          if (c.z < minZ) minZ = c.z;
          if (c.z > maxZ) maxZ = c.z;
        }
        return { minX, maxX, minZ, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 };
      }, [corners]);
      return React.createElement(CameraController, { roomBounds });
    };

    // Prepare own saved plan (empty-room, small 400x320)
    useFloorplanStore.getState().loadPreset('empty-room');
    const ownPlanJson = useFloorplanStore.getState().exportJson();

    // Start on standard-55
    useFloorplanStore.getState().loadPreset('standard-55');
    useFloorplanStore.setState({
      viewMode: 'split',
      cameraPreset: 'axonometric',
      cameraPresetNonce: 0,
      undoStack: [],
      redoStack: [],
      canUndo: false,
      canRedo: false,
    });
    rememberPristinePlan(useFloorplanStore.getState().exportJson());

    const orthoCam = r3fMockState.camera as THREE.OrthographicCamera;
    const mounted = mountTree(React.createElement(ReactiveCameraHarness));
    const stdZoom = orthoCam.zoom;
    expect(stdZoom).toBeLessThan(0.7);

    // Simulate user zooming manually before async shared plan (luxury-villa) arrives
    orthoCam.zoom = 2.5;

    const sharedHash = await encodeFloorplanToUrlHash(
      PRESET_FLOORPLANS['luxury-villa'].data
    );
    let currentHref = `https://planner.local/${sharedHash}`;
    const map: Record<string, string> = { [AUTOSAVE_STORAGE_KEY]: ownPlanJson };
    const storage = {
      getItem: (k: string) => map[k] ?? null,
      setItem: (k: string, v: string) => {
        map[k] = v;
      },
      removeItem: (k: string) => {
        delete map[k];
      },
    };
    vi.stubGlobal('localStorage', storage);

    const controller = createAppPersistenceController({
      getState: () => useFloorplanStore.getState(),
      subscribe: (listener) => useFloorplanStore.subscribe(listener),
      generation: ++genCounter,
      getLocationHash: () => {
        const idx = currentHref.indexOf('#');
        return idx >= 0 ? currentHref.slice(idx) : '';
      },
      stripPlanHash: () => {
        currentHref = stripPlanHashFromUrl(currentHref);
      },
      decodeSharedHash: decodeFloorplanFromUrlHash,
      readLocalSavedPlan: () => storage.getItem(AUTOSAVE_STORAGE_KEY),
      writeLocalBackupBeforeShared: (json) =>
        storage.setItem(AUTOSAVE_BEFORE_SHARED_KEY, json),
      readPlanFile: async () => null,
    });

    await controller.start();
    expect(Math.max(...useFloorplanStore.getState().corners.map((c) => c.x))).toBe(1400);
    testReconciler.flushSync(() => {}, undefined);
    testReconciler.flushPassiveEffects();

    // Luxury villa (larger footprint than standard-55) must re-fit to a smaller zoom than stdZoom and not stay at 2.5
    const villaZoom = orthoCam.zoom;
    expect(villaZoom).not.toBe(2.5);
    expect(villaZoom).toBeLessThan(stdZoom);

    // Return to own plan (small empty-room) -> must re-fit to a higher zoom than stdZoom
    orthoCam.zoom = 0.15;
    controller.handleReturnToOwnPlan();
    testReconciler.flushSync(() => {}, undefined);
    testReconciler.flushPassiveEffects();

    const ownZoom = orthoCam.zoom;
    expect(ownZoom).not.toBe(0.15);
    expect(ownZoom).toBeGreaterThan(stdZoom);

    controller.dispose();
    mounted.unmount();
  });
});
