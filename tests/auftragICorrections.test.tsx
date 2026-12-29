import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import Reconciler from 'react-reconciler';
import { parseSvgFloorplan } from '../src/core/import/svgImport';
import { exportScaledFloorplanSvg } from '../src/core/export/planSvgExport';
import { PlanImportDialog } from '../src/components/layout/PlanImportDialog';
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
import { useFloorplanStore } from '../src/store/useFloorplanStore';
import { App, SharedPlanBanner } from '../src/App';
import { TopBar } from '../src/components/layout/TopBar';
import { createKeyboardShortcutController, type KeyboardEventLike } from '../src/core/keyboardShortcuts';
import { KeyboardShortcutsDialog } from '../src/components/layout/KeyboardShortcutsDialog';
import { isPlanEmpty, shouldConfirmPresetSwitch } from '../src/core/presetMatch';
import { createCanvas2DViewportGestureController, type CanvasViewBox, type RectLike } from '../src/core/canvas2dMath';
import { FloorplanCanvas2D } from '../src/components/editor2d/FloorplanCanvas2D';
import { setGlobalLanguage } from '../src/i18n/i18n';
import { DEFAULT_LEVEL_ID } from '../src/core/levels';

// --- Minimal synchronous React 18 test reconciler (matches repo test pattern) ---
interface HostNode {
  type: string;
  props: Record<string, unknown>;
  children: (HostNode | string)[];
  contains: (target: unknown) => boolean;
  getBoundingClientRect: () => DOMRect;
  addEventListener: (type: string, cb: EventListenerOrEventListenerObject) => void;
  removeEventListener: (type: string, cb: EventListenerOrEventListenerObject) => void;
  querySelector: (selector: string) => HostNode | null;
  querySelectorAll: (selector: string) => HostNode[];
  focus: () => void;
}

class FakeHTMLElement {
  focus() {}
}

function createFakeDocument() {
  return {
    title: '',
    activeElement: null as unknown,
    documentElement: { lang: 'de' },
    visibilityState: 'visible',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    querySelector: () => null,
    querySelectorAll: () => [],
  };
}

function createHostNode(type: string, props: Record<string, unknown>): HostNode {
  const node: HostNode = {
    type,
    props,
    children: [],
    contains(target: unknown): boolean {
      if (target === node) return true;
      for (const child of node.children) {
        if (typeof child !== 'string' && child.contains(target)) return true;
      }
      return false;
    },
    getBoundingClientRect: () =>
      ({
        left: 0,
        top: 0,
        right: 1000,
        bottom: 800,
        width: 1000,
        height: 800,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect,
    addEventListener: () => {},
    removeEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
    focus: () => {},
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
  createInstance: (type, props) => createHostNode(type, props),
  createTextInstance: (text) => text,
  appendInitialChild: (parent, child) => {
    parent.children.push(child);
  },
  appendChild: (parent, child) => {
    parent.children.push(child);
  },
  appendChildToContainer: (container, child) => {
    container.children.push(child);
  },
  removeChild: (parent, child) => {
    const idx = parent.children.indexOf(child);
    if (idx >= 0) parent.children.splice(idx, 1);
  },
  removeChildFromContainer: (container, child) => {
    const idx = container.children.indexOf(child);
    if (idx >= 0) container.children.splice(idx, 1);
  },
  insertBefore: (parent, child, beforeChild) => {
    const idx = parent.children.indexOf(beforeChild);
    if (idx >= 0) parent.children.splice(idx, 0, child);
    else parent.children.push(child);
  },
  insertInContainerBefore: (container, child, beforeChild) => {
    const idx = container.children.indexOf(beforeChild);
    if (idx >= 0) container.children.splice(idx, 0, child);
    else container.children.push(child);
  },
  finalizeInitialChildren: () => false,
  prepareUpdate: (_instance, _type, _oldProps, newProps) => newProps,
  commitUpdate: (instance, payload) => {
    instance.props = payload;
  },
  commitTextUpdate: () => {},
  prepareForCommit: () => null,
  resetAfterCommit: () => {},
  clearContainer: (container) => {
    container.children = [];
  },
  getPublicInstance: (instance) => instance,
  preparePortalMount: () => {},
  scheduleTimeout: setTimeout,
  cancelTimeout: clearTimeout,
  noTimeout: -1,
  now: () => Date.now(),
  getCurrentEventPriority: () => 0b0000000000000000000000000010000,
  getInstanceFromNode: () => null,
  beforeActiveInstanceBlur: () => {},
  afterActiveInstanceBlur: () => {},
  prepareScopeUpdate: () => {},
  getInstanceFromScope: () => null,
  detachDeletedInstance: () => {},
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

function flushSyncAction(fn: () => void) {
  testReconciler.flushSync(() => {
    fn();
  }, undefined);
  testReconciler.flushPassiveEffects();
}

function createFakeWindow() {
  const listeners = new Map<string, Set<EventListener>>();
  const win = {
    location: {
      href: 'https://planner.local/',
      hash: '',
    },
    history: {
      state: null,
      replaceState: (_state: unknown, _unused: string, url?: string | URL | null) => {
        if (typeof url === 'string') {
          win.location.href = url;
          const idx = url.indexOf('#');
          win.location.hash = idx >= 0 ? url.slice(idx) : '';
        }
      },
    },
    addEventListener: (type: string, cb: EventListener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(cb);
    },
    removeEventListener: (type: string, cb: EventListener) => {
      listeners.get(type)?.delete(cb);
    },
    dispatchEvent: (event: Event) => {
      for (const cb of Array.from(listeners.get(event.type) ?? [])) {
        cb(event);
      }
      return !event.defaultPrevented;
    },
  };
  return win;
}

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map: Record<string, string> = { ...initial };
  return {
    map,
    storage: {
      getItem: vi.fn((key: string) => map[key] ?? null),
      setItem: vi.fn((key: string, value: string) => {
        map[key] = value;
      }),
      removeItem: vi.fn((key: string) => {
        delete map[key];
      }),
    },
  };
}

function makeKeyEvent(
  key: string,
  overrides: Partial<KeyboardEventLike> = {}
): KeyboardEventLike & { defaultPrevented: boolean } {
  const evt = {
    key,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    target: null,
    defaultPrevented: false,
    preventDefault() {
      evt.defaultPrevented = true;
    },
    ...overrides,
  };
  return evt;
}

describe('Auftrag I — Punkt 1: SVG-Import verliert keine Wände bei fremden Dateien und liest eigenen 1-Wand-Export', () => {
  it('imports all 4 lines from a foreign SVG when only 1 line is inside <g id="walls">', () => {
    const foreignSvg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 400">
        <g id="walls">
          <line x1="0" y1="0" x2="400" y2="0" />
        </g>
        <line x1="400" y1="0" x2="400" y2="300" />
        <line x1="400" y1="300" x2="0" y2="300" />
        <line x1="0" y1="300" x2="0" y2="0" />
      </svg>
    `;

    const res = parseSvgFloorplan(foreignSvg, { cmPerUnit: 1 });
    expect(res.data.walls).toHaveLength(4);
    expect(res.data.corners).toHaveLength(4);
  });

  it('imports our own 1-wall SVG export completely without picking up frame or title block', () => {
    const singleWallPlan = {
      corners: [
        { id: 'c1', x: 0, z: 0 },
        { id: 'c2', x: 350, z: 0 },
      ],
      walls: [
        { id: 'w1', startCornerId: 'c1', endCornerId: 'c2', thicknessCm: 20, heightCm: 250 },
      ],
      openings: [],
      furniture: [],
    };

    const exportedSvg = exportScaledFloorplanSvg(singleWallPlan, { scale: '1:50' });
    const parsed = parseSvgFloorplan(exportedSvg);

    expect(parsed.cmPerUnit).toBe(5);
    expect(parsed.data.walls).toHaveLength(1);
    const [cA, cB] = parsed.data.corners;
    expect(Math.hypot(cB.x - cA.x, cB.z - cA.z)).toBeCloseTo(350, 0);
    expect(parsed.data.walls[0].thicknessCm).toBeCloseTo(20, 0);
  });
});

describe('Auftrag I — Punkt 2: Dünne SVG-Rechtecke in fremden Dateien nutzen Mittellinie & Math.max(5, d)', () => {
  it('converts a thin foreign <rect width="300" height="3"> to a centerline wall with thickness 5 cm (not 15 cm on the edge)', () => {
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200">
        <line x1="0" y1="0" x2="300" y2="0" />
        <rect x="0" y="100" width="300" height="3" />
      </svg>
    `;

    const res = parseSvgFloorplan(svg, { cmPerUnit: 1 });
    expect(res.data.walls).toHaveLength(2);

    const cornerById = new Map(res.data.corners.map((c) => [c.id, c]));
    const wallsWithZ = res.data.walls.map((w) => {
      const a = cornerById.get(w.startCornerId)!;
      const b = cornerById.get(w.endCornerId)!;
      return { wall: w, z: (a.z + b.z) / 2, len: Math.hypot(b.x - a.x, b.z - a.z) };
    });
    wallsWithZ.sort((u, v) => u.z - v.z);

    const [topRef, rectWall] = wallsWithZ;
    expect(rectWall.wall.thicknessCm).toBe(5);
    expect(rectWall.len).toBeCloseTo(300, 1);
    // Centerline of y=100..103 is 101.5 relative to reference line at y=0 (not edge at 100)
    expect(rectWall.z - topRef.z).toBeCloseTo(101.5, 1);
  });

  it('converts a vertical thin foreign <rect width="3" height="250"> to a vertical centerline wall with thickness 5 cm', () => {
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">
        <line x1="0" y1="0" x2="0" y2="250" />
        <rect x="100" y="0" width="3" height="250" />
      </svg>
    `;

    const res = parseSvgFloorplan(svg, { cmPerUnit: 1 });
    expect(res.data.walls).toHaveLength(2);
    const cornerById = new Map(res.data.corners.map((c) => [c.id, c]));
    const wallsWithX = res.data.walls
      .map((w) => {
        const a = cornerById.get(w.startCornerId)!;
        const b = cornerById.get(w.endCornerId)!;
        return { wall: w, x: (a.x + b.x) / 2 };
      })
      .sort((u, v) => u.x - v.x);

    expect(wallsWithX[1].wall.thicknessCm).toBe(5);
    expect(wallsWithX[1].x - wallsWithX[0].x).toBeCloseTo(101.5, 1);
  });

  it('converts a foreign <rect width="100" height="30"> (aspect >= 3) to a single centerline wall with thickness 30 cm', () => {
    const standalone = parseSvgFloorplan(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
        <rect x="0" y="0" width="100" height="30" />
      </svg>`,
      { cmPerUnit: 1 }
    );
    expect(standalone.data.walls).toHaveLength(1);
    expect(standalone.data.walls[0].thicknessCm).toBe(30);
    const [sA, sB] = standalone.data.corners;
    expect(Math.hypot(sB.x - sA.x, sB.z - sA.z)).toBeCloseTo(100, 1);

    const withRef = parseSvgFloorplan(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
        <line x1="0" y1="0" x2="100" y2="0" />
        <rect x="0" y="100" width="100" height="30" />
      </svg>`,
      { cmPerUnit: 1 }
    );
    expect(withRef.data.walls).toHaveLength(2);
    const cornerById = new Map(withRef.data.corners.map((c) => [c.id, c]));
    const wallsWithZ = withRef.data.walls
      .map((w) => {
        const a = cornerById.get(w.startCornerId)!;
        const b = cornerById.get(w.endCornerId)!;
        return { wall: w, z: (a.z + b.z) / 2, len: Math.hypot(b.x - a.x, b.z - a.z) };
      })
      .sort((u, v) => u.z - v.z);

    const [topRef, rectWall] = wallsWithZ;
    expect(rectWall.wall.thicknessCm).toBe(30);
    expect(rectWall.len).toBeCloseTo(100, 1);
    // Centerline of y=100..130 is 115 relative to reference line at y=0
    expect(rectWall.z - topRef.z).toBeCloseTo(115, 1);
  });

  it('keeps non-slender foreign <rect width="100" height="40"> as 4 perimeter walls instead of collapsing via quad rule', () => {
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
        <rect x="0" y="0" width="100" height="40" />
      </svg>
    `;

    const res = parseSvgFloorplan(svg, { cmPerUnit: 1 });
    expect(res.data.walls).toHaveLength(4);
  });
});

describe('Auftrag I — Punkt 3: Erkannter Maßstab aus Datei A bleibt nicht für Datei B hängen', () => {
  beforeEach(() => {
    setGlobalLanguage('de');
    useFloorplanStore.getState().loadPreset('empty-room');
    const win = createFakeWindow();
    const doc = createFakeDocument();
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', doc);
    vi.stubGlobal('HTMLElement', FakeHTMLElement);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses detected data-cm-per-unit only for file A and restores the user scale for file B without data-cm-per-unit', async () => {
    const mounted = mountTree(
      React.createElement(PlanImportDialog, { isOpen: true, onClose: () => {} })
    );

    try {
      // Switch format to SVG and enter custom user scale 2.5
      const formatSelect = findNodes(mounted.container, (n) => n.type === 'select')[0];
      flushSyncAction(() => {
        (formatSelect.props.onChange as (e: { target: { value: string } }) => void)({
          target: { value: 'svg' },
        });
      });

      const getScaleInput = () =>
        findNodes(
          mounted.container,
          (n) => n.type === 'input' && n.props.type === 'number'
        )[0];

      flushSyncAction(() => {
        (getScaleInput().props.onChange as (e: { target: { value: string } }) => void)({
          target: { value: '2.5' },
        });
      });
      expect(getScaleInput().props.value).toBe(2.5);

      const fileInput = findNodes(
        mounted.container,
        (n) => n.type === 'input' && n.props.type === 'file'
      )[0];

      // Load File A WITH data-cm-per-unit="5" (100 units -> 500 cm)
      const svgFileA = `<svg xmlns="http://www.w3.org/2000/svg" data-cm-per-unit="5"><line x1="0" y1="0" x2="100" y2="0" /></svg>`;
      const fakeFileA = { name: 'file-a.svg', text: async () => svgFileA };
      await (
        fileInput.props.onChange as (e: {
          target: { files: unknown[]; value: string };
        }) => Promise<void>
      )({ target: { files: [fakeFileA], value: 'file-a.svg' } });
      testReconciler.flushPassiveEffects();

      expect(getScaleInput().props.value).toBe(5);

      // Load File B WITHOUT data-cm-per-unit (100 units -> must use user scale 2.5 = 250 cm, NOT 500 cm!)
      const svgFileB = `<svg xmlns="http://www.w3.org/2000/svg"><line x1="0" y1="0" x2="100" y2="0" /></svg>`;
      const fakeFileB = { name: 'file-b.svg', text: async () => svgFileB };
      await (
        fileInput.props.onChange as (e: {
          target: { files: unknown[]; value: string };
        }) => Promise<void>
      )({ target: { files: [fakeFileB], value: 'file-b.svg' } });
      testReconciler.flushPassiveEffects();

      expect(getScaleInput().props.value).toBe(2.5);

      // Apply import and verify actual imported wall length is 250 cm (100 * 2.5), not 500 cm
      const applyBtn = findNodes(
        mounted.container,
        (n) => n.type === 'button' && getTextContent(n).includes('Grundriss übernehmen')
      )[0];
      flushSyncAction(() => {
        (applyBtn.props.onClick as () => void)();
      });

      const state = useFloorplanStore.getState();
      expect(state.walls).toHaveLength(1);
      const [c1, c2] = state.corners;
      expect(Math.hypot(c2.x - c1.x, c2.z - c1.z)).toBeCloseTo(250, 1);
    } finally {
      mounted.unmount();
    }
  });
});

describe('Auftrag I — Punkt 4 & 5: Gesicherter eigener Plan, Übernahme-Schutz, Hinweistext & beforeunload', () => {
  let genCounter = 9000;

  beforeEach(() => {
    setGlobalLanguage('de');
    resetAutosaveRestoreForTests();
    useFloorplanStore.getState().loadPreset('standard-55');
    useFloorplanStore.setState({
      undoStack: [],
      redoStack: [],
      canUndo: false,
      canRedo: false,
    });
    rememberPristinePlan(useFloorplanStore.getState().exportJson());
    // These tests mount the whole app in a fake window. The lazy 3D view would render there as
    // soon as its chunk has loaded, which depends on timing.
    useFloorplanStore.setState({ viewMode: '2d' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetAutosaveRestoreForTests();
    useFloorplanStore.setState({ viewMode: 'split' });
  });

  function makePlanJson(markerFurnitureName: string): string {
    useFloorplanStore.getState().loadPreset('empty-room');
    useFloorplanStore.getState().addFurniture({
      name: markerFurnitureName,
      category: 'living',
      widthCm: 80,
      heightCm: 80,
      depthCm: 60,
      x: 200,
      z: 160,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
    });
    const json = useFloorplanStore.getState().exportJson();
    useFloorplanStore.getState().loadPreset('standard-55');
    useFloorplanStore.setState({
      undoStack: [],
      redoStack: [],
      canUndo: false,
      canRedo: false,
    });
    rememberPristinePlan(useFloorplanStore.getState().exportJson());
    return json;
  }

  it('4a: TopBar shows "Vorherigen eigenen Plan wiederherstellen" only when backup exists, and clicking swaps back and forth', async () => {
    const htmlWithout = ReactDOMServer.renderToStaticMarkup(
      React.createElement(TopBar, {
        hasBackupBeforeShared: false,
        onRestoreBackupBeforeShared: () => {},
      })
    );
    expect(htmlWithout).not.toContain('Vorherigen eigenen Plan wiederherstellen');

    const htmlWith = ReactDOMServer.renderToStaticMarkup(
      React.createElement(TopBar, {
        hasBackupBeforeShared: true,
        onRestoreBackupBeforeShared: () => {},
      })
    );
    expect(htmlWith).toContain('Vorherigen eigenen Plan wiederherstellen');

    const ownPlanJson = makePlanJson('Mein Alter Schrank');
    const sharedPlan = structuredClone(PRESET_FLOORPLANS['rectangular-room'].data);
    sharedPlan.furniture.push({
      id: 'shared-f-1',
      name: 'Geteilter Tisch',
      category: 'living',
      widthCm: 100,
      heightCm: 75,
      depthCm: 60,
      x: 220,
      z: 180,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#94a3b8',
    });

    const { map, storage } = createMemoryStorage({
      [AUTOSAVE_STORAGE_KEY]: ownPlanJson,
    });
    vi.stubGlobal('localStorage', storage);

    const sharedHash = await encodeFloorplanToUrlHash(sharedPlan);
    let currentHref = `https://planner.local/${sharedHash}`;
    const backupEvents: boolean[] = [];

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
      readLocalBackupBeforeShared: () => storage.getItem(AUTOSAVE_BEFORE_SHARED_KEY),
      writeLocalBackupBeforeShared: (json) => {
        storage.setItem(AUTOSAVE_BEFORE_SHARED_KEY, json);
        return true;
      },
      readPlanFile: async () => null,
      onBackupChange: (has) => backupEvents.push(has),
    });

    await controller.start();
    expect(controller.hasBackupBeforeShared()).toBe(false);

    // Adopt shared plan -> backup is created
    expect(controller.handleAdoptSharedPlan()).toEqual({ ok: true });
    expect(controller.hasBackupBeforeShared()).toBe(true);
    expect(backupEvents[backupEvents.length - 1]).toBe(true);
    expect(
      useFloorplanStore.getState().furniture.some((f) => f.name === 'Geteilter Tisch')
    ).toBe(true);

    // First restore click swaps: own plan loaded, adopted plan moves into backup
    expect(controller.handleSwapWithBackupPlan()).toEqual({ ok: true });
    expect(
      useFloorplanStore.getState().furniture.some((f) => f.name === 'Mein Alter Schrank')
    ).toBe(true);
    expect(map[AUTOSAVE_STORAGE_KEY]).toContain('Mein Alter Schrank');
    expect(map[AUTOSAVE_BEFORE_SHARED_KEY]).toContain('Geteilter Tisch');

    // Second restore click undoes the swap: adopted plan back, own plan back in backup
    expect(controller.handleSwapWithBackupPlan()).toEqual({ ok: true });
    expect(
      useFloorplanStore.getState().furniture.some((f) => f.name === 'Geteilter Tisch')
    ).toBe(true);
    expect(map[AUTOSAVE_STORAGE_KEY]).toContain('Geteilter Tisch');
    expect(map[AUTOSAVE_BEFORE_SHARED_KEY]).toContain('Mein Alter Schrank');

    controller.dispose();
  });

  it('4b: adopting another shared plan asks via ConfirmDialog before overwriting an existing backup', async () => {
    const olderBackupJson = makePlanJson('Ältere Sicherung Regal');
    const currentOwnJson = makePlanJson('Aktueller Eigener Stuhl');

    const { map, storage } = createMemoryStorage({
      [AUTOSAVE_STORAGE_KEY]: currentOwnJson,
      [AUTOSAVE_BEFORE_SHARED_KEY]: olderBackupJson,
    });

    const sharedHash = await encodeFloorplanToUrlHash(
      PRESET_FLOORPLANS['rectangular-room'].data
    );
    const win = createFakeWindow();
    win.location.hash = sharedHash;
    win.location.href = `https://planner.local/${sharedHash}`;
    const doc = createFakeDocument();
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', doc);
    vi.stubGlobal('HTMLElement', FakeHTMLElement);
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    const mounted = mountTree(React.createElement(App));
    try {
      // Wait for async decodeSharedHash microtasks
      await new Promise((r) => setTimeout(r, 20));
      testReconciler.flushSync(() => {}, undefined);
      testReconciler.flushPassiveEffects();

      const adoptBtn = findNodes(
        mounted.container,
        (n) => n.type === 'button' && n.props['data-testid'] === 'shared-plan-adopt'
      )[0];
      expect(adoptBtn).toBeDefined();

      // First click opens ConfirmDialog and does NOT overwrite backup yet
      flushSyncAction(() => {
        (adoptBtn.props.onClick as () => void)();
      });

      const alertDialog = findNodes(
        mounted.container,
        (n) => n.props.role === 'alertdialog'
      )[0];
      expect(alertDialog).toBeDefined();
      expect(getTextContent(alertDialog)).toContain('Ältere Sicherung ersetzen?');
      expect(map[AUTOSAVE_BEFORE_SHARED_KEY]).toBe(olderBackupJson);
      expect(map[AUTOSAVE_STORAGE_KEY]).toBe(currentOwnJson);

      // Cancel keeps older backup and current own plan intact
      const cancelBtn = findNodes(
        alertDialog,
        (n) => n.type === 'button' && getTextContent(n).includes('Abbrechen')
      )[0];
      flushSyncAction(() => {
        (cancelBtn.props.onClick as () => void)();
      });
      expect(
        findNodes(mounted.container, (n) => n.props.role === 'alertdialog')
      ).toHaveLength(0);
      expect(map[AUTOSAVE_BEFORE_SHARED_KEY]).toBe(olderBackupJson);
      expect(map[AUTOSAVE_STORAGE_KEY]).toBe(currentOwnJson);

      // Click adopt again and confirm -> replaces backup with current own plan and adopts shared plan
      const adoptBtnAgain = findNodes(
        mounted.container,
        (n) => n.type === 'button' && n.props['data-testid'] === 'shared-plan-adopt'
      )[0];
      flushSyncAction(() => {
        (adoptBtnAgain.props.onClick as () => void)();
      });
      const confirmDialog = findNodes(
        mounted.container,
        (n) => n.props.role === 'alertdialog'
      )[0];
      const confirmBtn = findNodes(
        confirmDialog,
        (n) =>
          n.type === 'button' &&
          getTextContent(n).includes('Sicherung ersetzen & übernehmen')
      )[0];
      flushSyncAction(() => {
        (confirmBtn.props.onClick as () => void)();
      });

      expect(map[AUTOSAVE_BEFORE_SHARED_KEY]).toBe(currentOwnJson);
      expect(map[AUTOSAVE_STORAGE_KEY]).not.toBe(currentOwnJson);
      expect(win.location.hash).toBe('');
    } finally {
      mounted.unmount();
    }
  });

  it('refuses to swap with an older backup while a shared plan is open, so the protected own plan survives', async () => {
    const olderBackupJson = makePlanJson('Ältere Sicherung Regal');
    const currentOwnJson = makePlanJson('Aktueller Eigener Stuhl');
    const { map, storage } = createMemoryStorage({
      [AUTOSAVE_STORAGE_KEY]: currentOwnJson,
      [AUTOSAVE_BEFORE_SHARED_KEY]: olderBackupJson,
    });
    vi.stubGlobal('localStorage', storage);
    const sharedHash = await encodeFloorplanToUrlHash(
      PRESET_FLOORPLANS['rectangular-room'].data
    );

    const controller = createAppPersistenceController({
      getState: () => useFloorplanStore.getState(),
      subscribe: (listener) => useFloorplanStore.subscribe(listener),
      generation: ++genCounter,
      getLocationHash: () => sharedHash,
      stripPlanHash: () => {},
      decodeSharedHash: decodeFloorplanFromUrlHash,
      readLocalSavedPlan: () => storage.getItem(AUTOSAVE_STORAGE_KEY),
      readLocalBackupBeforeShared: () => storage.getItem(AUTOSAVE_BEFORE_SHARED_KEY),
      writeLocalBackupBeforeShared: (json) => {
        storage.setItem(AUTOSAVE_BEFORE_SHARED_KEY, json);
        return true;
      },
      readPlanFile: async () => null,
    });

    const started = controller.start();
    const refused = { ok: false, reason: 'shared-plan-open' };
    // While the link is still decoding ...
    expect(controller.handleSwapWithBackupPlan()).toEqual(refused);
    await started;
    // ... and once the shared plan is on screen.
    expect(controller.handleSwapWithBackupPlan()).toEqual(refused);
    expect(map[AUTOSAVE_STORAGE_KEY]).toBe(currentOwnJson);
    expect(map[AUTOSAVE_BEFORE_SHARED_KEY]).toBe(olderBackupJson);

    // Back on the own plan the swap works again and loses nothing.
    controller.handleReturnToOwnPlan();
    expect(controller.handleSwapWithBackupPlan()).toEqual({ ok: true });
    expect(map[AUTOSAVE_STORAGE_KEY]).toContain('Ältere Sicherung Regal');
    expect(map[AUTOSAVE_BEFORE_SHARED_KEY]).toContain('Aktueller Eigener Stuhl');

    controller.dispose();
  });

  it('hides the restore button while a shared plan protects the own plan and shows it again afterwards', async () => {
    const olderBackupJson = makePlanJson('Ältere Sicherung Regal');
    const currentOwnJson = makePlanJson('Aktueller Eigener Stuhl');
    const { storage } = createMemoryStorage({
      [AUTOSAVE_STORAGE_KEY]: currentOwnJson,
      [AUTOSAVE_BEFORE_SHARED_KEY]: olderBackupJson,
    });
    const sharedHash = await encodeFloorplanToUrlHash(
      PRESET_FLOORPLANS['rectangular-room'].data
    );
    const win = createFakeWindow();
    win.location.hash = sharedHash;
    win.location.href = `https://planner.local/${sharedHash}`;
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', createFakeDocument());
    vi.stubGlobal('HTMLElement', FakeHTMLElement);
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    const mounted = mountTree(React.createElement(App));
    const byTestId = (testId: string) =>
      findNodes(
        mounted.container,
        (n) => n.type === 'button' && n.props['data-testid'] === testId
      );
    try {
      // Still decoding the link: neither banner nor restore button.
      expect(byTestId('shared-plan-return')).toHaveLength(0);
      expect(byTestId('restore-previous-own-plan')).toHaveLength(0);

      await vi.waitFor(() => {
        testReconciler.flushSync(() => {}, undefined);
        testReconciler.flushPassiveEffects();
        expect(byTestId('shared-plan-return')).toHaveLength(1);
      });
      expect(byTestId('restore-previous-own-plan')).toHaveLength(0);

      flushSyncAction(() => {
        (byTestId('shared-plan-return')[0].props.onClick as () => void)();
      });
      expect(byTestId('restore-previous-own-plan')).toHaveLength(1);
    } finally {
      mounted.unmount();
    }
  });

  it('4c: when writing backup fails (storage full), shared plan is NOT adopted, own plan stays intact, and an error is shown', async () => {
    const ownPlanJson = makePlanJson('Wertvoller Eigener Plan');
    const map: Record<string, string> = {
      [AUTOSAVE_STORAGE_KEY]: ownPlanJson,
    };
    const fullStorage = {
      getItem: vi.fn((key: string) => map[key] ?? null),
      setItem: vi.fn((key: string, value: string) => {
        if (key === AUTOSAVE_BEFORE_SHARED_KEY) {
          throw new Error('QuotaExceededError');
        }
        map[key] = value;
      }),
      removeItem: vi.fn((key: string) => {
        delete map[key];
      }),
    };

    const sharedHash = await encodeFloorplanToUrlHash(
      PRESET_FLOORPLANS['rectangular-room'].data
    );
    const win = createFakeWindow();
    win.location.hash = sharedHash;
    win.location.href = `https://planner.local/${sharedHash}`;
    const doc = createFakeDocument();
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', doc);
    vi.stubGlobal('HTMLElement', FakeHTMLElement);
    vi.stubGlobal('localStorage', fullStorage);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    const mounted = mountTree(React.createElement(App));
    try {
      await new Promise((r) => setTimeout(r, 20));
      testReconciler.flushSync(() => {}, undefined);
      testReconciler.flushPassiveEffects();

      const adoptBtn = findNodes(
        mounted.container,
        (n) => n.type === 'button' && n.props['data-testid'] === 'shared-plan-adopt'
      )[0];
      flushSyncAction(() => {
        (adoptBtn.props.onClick as () => void)();
      });

      // Own plan must remain untouched, banner stays visible, hash stays, error alert shown
      expect(map[AUTOSAVE_STORAGE_KEY]).toBe(ownPlanJson);
      expect(map[AUTOSAVE_BEFORE_SHARED_KEY]).toBeUndefined();
      expect(win.location.hash).toBe(sharedHash);
      const errNode = findNodes(
        mounted.container,
        (n) => n.props['data-testid'] === 'shared-plan-error'
      )[0];
      expect(errNode).toBeDefined();
      expect(errNode.props.role).toBe('alert');
      expect(getTextContent(errNode)).toContain('Speicher voll');
    } finally {
      mounted.unmount();
    }
  });

  it('5: banner text warns about unsaved changes and beforeunload prompts ONLY after editing in shared-protecting mode', async () => {
    setGlobalLanguage('de');
    const htmlDe = ReactDOMServer.renderToStaticMarkup(
      React.createElement(SharedPlanBanner, {
        visible: true,
        onAdopt: () => {},
        onReturn: () => {},
      })
    );
    expect(htmlDe).toContain(
      'Geteilter Plan geöffnet. Dein eigener Plan ist unverändert gespeichert. Änderungen hier werden erst gespeichert, wenn du den Plan übernimmst.'
    );

    const ownPlanJson = makePlanJson('Eigener Plan Geschützt');
    const { storage } = createMemoryStorage({
      [AUTOSAVE_STORAGE_KEY]: ownPlanJson,
    });
    vi.stubGlobal('localStorage', storage);

    const sharedHash = await encodeFloorplanToUrlHash(
      PRESET_FLOORPLANS['rectangular-room'].data
    );
    let currentHref = `https://planner.local/${sharedHash}`;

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
      writeLocalBackupBeforeShared: (json) => {
        storage.setItem(AUTOSAVE_BEFORE_SHARED_KEY, json);
        return true;
      },
      readPlanFile: async () => null,
    });

    await controller.start();

    // Before any edit: beforeunload must NOT warn
    const cleanEvt = { preventDefault: vi.fn(), returnValue: undefined as unknown };
    expect(controller.handleBeforeUnload(cleanEvt)).toBe(false);
    expect(cleanEvt.preventDefault).not.toHaveBeenCalled();

    // Edit the shared plan: beforeunload MUST warn
    useFloorplanStore.getState().addFurniture({
      name: 'Temporärer Hocker',
      category: 'living',
      widthCm: 40,
      heightCm: 45,
      depthCm: 40,
      x: 180,
      z: 180,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#cbd5e1',
    });
    expect(controller.getSession().hasUnsavedChanges).toBe(true);

    const dirtyEvt = { preventDefault: vi.fn(), returnValue: undefined as unknown };
    expect(controller.handleBeforeUnload(dirtyEvt)).toBe(true);
    expect(dirtyEvt.preventDefault).toHaveBeenCalledTimes(1);
    expect(dirtyEvt.returnValue).toBe('');

    // After adopting: beforeunload must NOT warn anymore
    expect(controller.handleAdoptSharedPlan()).toEqual({ ok: true });
    const afterAdoptEvt = { preventDefault: vi.fn(), returnValue: undefined as unknown };
    expect(controller.handleBeforeUnload(afterAdoptEvt)).toBe(false);
    expect(afterAdoptEvt.preventDefault).not.toHaveBeenCalled();

    controller.dispose();
  });
});

describe('Auftrag I — Punkt 6: ? schließt Kürzel-Hilfe wenn genau sie offen ist, sonst wirkungslos', () => {
  beforeEach(() => {
    setGlobalLanguage('de');
    useFloorplanStore.getState().loadPreset('empty-room');
    useFloorplanStore.setState({ showKeyboardShortcuts: false });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('closes KeyboardShortcutsDialog with ? when only it is open, blocks other shortcuts, and ignores ? when another dialog is open', () => {
    // Verify dialog renders its marker attribute
    useFloorplanStore.setState({ showKeyboardShortcuts: true });
    const html = ReactDOMServer.renderToStaticMarkup(
      React.createElement(KeyboardShortcutsDialog)
    );
    expect(html).toContain('data-dialog="keyboard-shortcuts"');
    useFloorplanStore.setState({ showKeyboardShortcuts: false });

    const openDialogs: Array<{ role: string; dataDialog: string | null }> = [];
    vi.stubGlobal('document', {
      querySelector: () => (openDialogs.length > 0 ? {} : null),
      querySelectorAll: () =>
        openDialogs.map((d) => ({
          getAttribute: (name: string) =>
            name === 'data-dialog' ? d.dataDialog : d.role,
        })),
    });

    const furnId = useFloorplanStore.getState().addFurniture({
      name: 'Sessel',
      category: 'living',
      widthCm: 80,
      heightCm: 80,
      depthCm: 80,
      x: 200,
      z: 160,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
    });

    const controller = createKeyboardShortcutController({
      getState: () => useFloorplanStore.getState(),
    });

    // 1. No dialog open -> ? opens shortcuts
    expect(controller.handleKeyDown(makeKeyEvent('?'))).toBe(true);
    expect(useFloorplanStore.getState().showKeyboardShortcuts).toBe(true);
    openDialogs.push({ role: 'dialog', dataDialog: 'keyboard-shortcuts' });

    // 2. While ONLY shortcuts dialog is open: ArrowRight stays blocked, ? closes it
    expect(controller.handleKeyDown(makeKeyEvent('ArrowRight'))).toBe(false);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === furnId)!.x).toBe(200);

    const closeEvt = makeKeyEvent('?');
    expect(controller.handleKeyDown(closeEvt)).toBe(true);
    expect(closeEvt.defaultPrevented).toBe(true);
    expect(useFloorplanStore.getState().showKeyboardShortcuts).toBe(false);
    openDialogs.length = 0;

    // 3. Another dialog (e.g. ConfirmDialog) is open -> ? is a no-op
    openDialogs.push({ role: 'alertdialog', dataDialog: null });
    const blockedEvt = makeKeyEvent('?');
    expect(controller.handleKeyDown(blockedEvt)).toBe(false);
    expect(blockedEvt.defaultPrevented).toBe(false);
    expect(useFloorplanStore.getState().showKeyboardShortcuts).toBe(false);

    // 4. Both shortcuts dialog AND another dialog are open -> ? remains a no-op
    useFloorplanStore.setState({ showKeyboardShortcuts: true });
    openDialogs.push({ role: 'dialog', dataDialog: 'keyboard-shortcuts' });
    expect(controller.handleKeyDown(makeKeyEvent('?'))).toBe(false);
    expect(useFloorplanStore.getState().showKeyboardShortcuts).toBe(true);
  });
});

describe('Auftrag I — Punkt 7: isPlanEmpty berücksichtigt Varianten, Raumnamen, Dachschrägen, Haustechnik, Öffnungen & Zusatzgeschosse', () => {
  const emptyBase = () => ({
    levels: [
      {
        id: DEFAULT_LEVEL_ID,
        name: 'EG',
        index: 0,
        elevationCm: 0,
        ceilingHeightCm: 250,
        slabThicknessCm: 22,
      },
    ],
    stairs: [],
    corners: [],
    walls: [],
    openings: [],
    furniture: [],
    rugs: [],
    roomLabels: [],
    roofSlopes: [],
    fixtures: [],
    layoutVariants: [],
    backgroundImage: null,
  });

  it('treats a plan as empty only when none of those artifacts exist, and requires confirmation when any is present', () => {
    expect(isPlanEmpty(emptyBase())).toBe(true);
    expect(shouldConfirmPresetSwitch(emptyBase())).toBe(false);

    const withVariant = {
      ...emptyBase(),
      layoutVariants: [
        {
          id: 'var-1',
          name: 'Variante A',
          createdAt: '2026-01-01T00:00:00Z',
          furniture: [],
          rugs: [],
        },
      ],
    };
    expect(isPlanEmpty(withVariant)).toBe(false);
    expect(shouldConfirmPresetSwitch(withVariant)).toBe(true);

    const withRoomLabel = {
      ...emptyBase(),
      roomLabels: [{ name: 'Wohnzimmer', x: 100, z: 100 }],
    };
    expect(isPlanEmpty(withRoomLabel)).toBe(false);
    expect(shouldConfirmPresetSwitch(withRoomLabel)).toBe(true);

    const withRoofSlope = {
      ...emptyBase(),
      roofSlopes: [
        {
          id: 'rs-1',
          wallId: 'w-1',
          kneeWallHeightCm: 100,
          pitchDeg: 35,
          side: 'pos' as const,
        },
      ],
    };
    expect(isPlanEmpty(withRoofSlope)).toBe(false);
    expect(shouldConfirmPresetSwitch(withRoofSlope)).toBe(true);

    const withFixture = {
      ...emptyBase(),
      fixtures: [
        {
          id: 'fx-1',
          wallId: 'w-1',
          type: 'radiator' as const,
          offsetFromStartCm: 50,
          widthCm: 100,
          heightCm: 60,
          depthCm: 12,
          elevationCm: 15,
          side: 'pos' as const,
        },
      ],
    };
    expect(isPlanEmpty(withFixture)).toBe(false);
    expect(shouldConfirmPresetSwitch(withFixture)).toBe(true);

    const withOpening = {
      ...emptyBase(),
      openings: [
        {
          id: 'op-1',
          wallId: 'w-1',
          type: 'door' as const,
          offsetFromStartCm: 50,
          widthCm: 86,
          heightCm: 200,
          sillHeightCm: 0,
        },
      ],
    };
    expect(isPlanEmpty(withOpening)).toBe(false);
    expect(shouldConfirmPresetSwitch(withOpening)).toBe(true);

    const withExtraLevel = {
      ...emptyBase(),
      levels: [
        ...emptyBase().levels,
        {
          id: 'level-1',
          name: '1. OG',
          index: 1,
          elevationCm: 272,
          ceilingHeightCm: 250,
          slabThicknessCm: 22,
        },
      ],
    };
    expect(isPlanEmpty(withExtraLevel)).toBe(false);
    expect(shouldConfirmPresetSwitch(withExtraLevel)).toBe(true);
  });
});

describe('Auftrag I — Punkt 8: Mittelklick-Verschieben & Berührungspunkte enden bei blur und fehlender mittlerer Taste', () => {
  const rect: RectLike = { left: 0, top: 0, width: 1000, height: 800 };
  const initialVB: CanvasViewBox = { x: 0, y: 0, w: 1000, h: 800 };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('ends middle-click pan when pointermove reports middle button not pressed (buttons & 4 === 0)', () => {
    const controller = createCanvas2DViewportGestureController();
    let vb = { ...initialVB };

    controller.onPointerDownCapture(
      { pointerId: 1, pointerType: 'mouse', button: 1, buttons: 4, clientX: 400, clientY: 300 },
      () => vb
    );
    expect(controller.isActive()).toBe(true);

    // Still pressed -> pans normally
    const moveHeld = controller.onPointerMove(
      { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 4, clientX: 450, clientY: 320 },
      rect
    );
    expect(moveHeld.handled).toBe(true);
    expect(moveHeld.nextViewBox).not.toBeNull();
    vb = moveHeld.nextViewBox!;

    // Released outside window -> next move arrives with buttons: 0 -> ends pan without moving viewBox
    const moveReleased = controller.onPointerMove(
      { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 0, clientX: 700, clientY: 500 },
      rect
    );
    expect(moveReleased.handled).toBe(false);
    expect(moveReleased.nextViewBox).toBeNull();
    expect(moveReleased.endedMode).toBe('middle-pan');
    expect(controller.isActive()).toBe(false);
    expect(controller.getMode()).toBeNull();
  });

  it('clears middle-click pan and stuck touch points on window blur', () => {
    const controller = createCanvas2DViewportGestureController();

    // Middle pan cleared on blur
    controller.onPointerDownCapture(
      { pointerId: 1, pointerType: 'mouse', button: 1, buttons: 4, clientX: 200, clientY: 200 },
      () => initialVB
    );
    expect(controller.isActive()).toBe(true);
    const blurMid = controller.onWindowBlur();
    expect(blurMid.hadActiveGesture).toBe(true);
    expect(controller.isActive()).toBe(false);

    // Stuck single touch point cleared on blur -> next single touch does NOT falsely start pinch
    const t1 = controller.onPointerDownCapture(
      { pointerId: 10, pointerType: 'touch', button: 0, clientX: 200, clientY: 200 },
      () => initialVB
    );
    expect(t1.handled).toBe(false);

    const blurTouch = controller.onWindowBlur();
    expect(blurTouch.hadTouches).toBe(true);

    const t2 = controller.onPointerDownCapture(
      { pointerId: 11, pointerType: 'touch', button: 0, clientX: 400, clientY: 200 },
      () => initialVB
    );
    expect(t2.handled).toBe(false);
    expect(t2.mode).toBeNull();
    expect(controller.isActive()).toBe(false);
  });

  it('FloorplanCanvas2D ends middle-click panning on window blur and on mouse move with buttons=0', () => {
    setGlobalLanguage('de');
    useFloorplanStore.getState().loadPreset('empty-room');
    const win = createFakeWindow();
    const doc = createFakeDocument();
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', doc);
    vi.stubGlobal('HTMLElement', FakeHTMLElement);

    const mounted = mountTree(React.createElement(FloorplanCanvas2D));
    try {
      const getSvg = () =>
        findNodes(mounted.container, (n) => n.type === 'svg' && n.props.role === 'img')[0];

      // Start middle-click pan
      flushSyncAction(() => {
        (
          getSvg().props.onPointerDownCapture as (e: {
            pointerId: number;
            pointerType: string;
            button: number;
            buttons: number;
            clientX: number;
            clientY: number;
            currentTarget: Record<string, unknown>;
            preventDefault: () => void;
            stopPropagation: () => void;
          }) => void
        )({
          pointerId: 1,
          pointerType: 'mouse',
          button: 1,
          buttons: 4,
          clientX: 300,
          clientY: 300,
          currentTarget: {},
          preventDefault: () => {},
          stopPropagation: () => {},
        });
      });
      expect((getSvg().props.style as { cursor: string }).cursor).toBe('grabbing');

      // Window blur ends middle-pan and resets cursor
      flushSyncAction(() => {
        win.dispatchEvent(new Event('blur'));
      });
      expect((getSvg().props.style as { cursor: string }).cursor).not.toBe('grabbing');

      // Start middle-click pan again, then move with buttons=0 -> ends middle-pan
      flushSyncAction(() => {
        (
          getSvg().props.onPointerDownCapture as (e: {
            pointerId: number;
            pointerType: string;
            button: number;
            buttons: number;
            clientX: number;
            clientY: number;
            currentTarget: Record<string, unknown>;
            preventDefault: () => void;
            stopPropagation: () => void;
          }) => void
        )({
          pointerId: 1,
          pointerType: 'mouse',
          button: 1,
          buttons: 4,
          clientX: 300,
          clientY: 300,
          currentTarget: {},
          preventDefault: () => {},
          stopPropagation: () => {},
        });
      });
      expect((getSvg().props.style as { cursor: string }).cursor).toBe('grabbing');

      flushSyncAction(() => {
        (
          getSvg().props.onPointerMove as (e: {
            pointerId: number;
            pointerType: string;
            button: number;
            buttons: number;
            clientX: number;
            clientY: number;
            stopPropagation: () => void;
          }) => void
        )({
          pointerId: 1,
          pointerType: 'mouse',
          button: 0,
          buttons: 0,
          clientX: 500,
          clientY: 400,
          stopPropagation: () => {},
        });
      });
      expect((getSvg().props.style as { cursor: string }).cursor).not.toBe('grabbing');
    } finally {
      mounted.unmount();
    }
  });
});
