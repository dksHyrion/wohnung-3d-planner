import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import Reconciler from 'react-reconciler';

import { NumberField } from '../src/components/common/NumberField';
import { WallInspector } from '../src/components/sidebar/WallInspector';
import { useFloorplanStore } from '../src/store/useFloorplanStore';
import { setGlobalLanguage } from '../src/i18n/i18n';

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

function fireFocus(input: HostNode) {
  const fn = input.props.onFocus as (() => void) | undefined;
  testReconciler.flushSync(() => {
    fn?.();
  }, undefined);
  testReconciler.flushPassiveEffects();
}

function fireChange(input: HostNode, value: string) {
  const fn = input.props.onChange as
    | ((e: { target: { value: string } }) => void)
    | undefined;
  testReconciler.flushSync(() => {
    fn?.({ target: { value } });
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
  testReconciler.flushSync(() => {
    fn?.({ key, preventDefault: () => {} });
  }, undefined);
  testReconciler.flushPassiveEffects();
}

function fireClick(button: HostNode) {
  const fn = button.props.onClick as (() => void) | undefined;
  testReconciler.flushSync(() => {
    fn?.();
  }, undefined);
  testReconciler.flushPassiveEffects();
}

interface ListenerEntry {
  type: string;
  listener: EventListener;
  capture: boolean;
}

function toCaptureFlag(
  options?: boolean | AddEventListenerOptions
): boolean {
  return typeof options === 'boolean' ? options : Boolean(options?.capture);
}

function installMockWindow() {
  const listeners: ListenerEntry[] = [];
  const mockWindow = {
    addEventListener(
      type: string,
      listener: EventListener,
      options?: boolean | AddEventListenerOptions
    ) {
      const capture = toCaptureFlag(options);
      const exists = listeners.some(
        (entry) =>
          entry.type === type &&
          entry.listener === listener &&
          entry.capture === capture
      );
      if (!exists) {
        listeners.push({ type, listener, capture });
      }
    },
    removeEventListener(
      type: string,
      listener: EventListener,
      options?: boolean | EventListenerOptions
    ) {
      const capture = toCaptureFlag(options);
      const idx = listeners.findIndex(
        (entry) =>
          entry.type === type &&
          entry.listener === listener &&
          entry.capture === capture
      );
      if (idx >= 0) {
        listeners.splice(idx, 1);
      }
    },
  };

  const hadOwnWindow = Object.prototype.hasOwnProperty.call(
    globalThis,
    'window'
  );
  const previousWindow = (globalThis as { window?: unknown }).window;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: mockWindow,
  });

  const dispatchCapturePointerDown = (target: unknown) => {
    const captureListeners = listeners.filter(
      (entry) => entry.type === 'pointerdown' && entry.capture
    );
    const event = {
      type: 'pointerdown',
      target,
      composedPath: () => [],
    } as unknown as PointerEvent;

    testReconciler.flushSync(() => {
      for (const entry of captureListeners) {
        entry.listener(event);
      }
    }, undefined);
    testReconciler.flushPassiveEffects();
  };

  const restore = () => {
    if (hadOwnWindow) {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: previousWindow,
      });
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
  };

  return {
    dispatchCapturePointerDown,
    getCapturePointerDownCount: () =>
      listeners.filter((e) => e.type === 'pointerdown' && e.capture).length,
    restore,
  };
}

describe('Auftrag G: NumberField commits strictly to the original target', () => {
  let mockWin: ReturnType<typeof installMockWindow>;

  beforeEach(() => {
    setGlobalLanguage('de');
    mockWin = installMockWindow();
    useFloorplanStore.getState().loadPreset('empty-room');
  });

  afterEach(() => {
    mockWin.restore();
    vi.restoreAllMocks();
  });

  it('commits to object A (not B) when clicking object B during open draft, then displays B value', () => {
    const commitA = vi.fn();
    const commitB = vi.fn();
    const outsideWallB = createHostNode('line', { id: 'wall-b' });

    const mounted = mountTree(
      React.createElement(NumberField, {
        id: 'shared-wall-length',
        value: 300,
        min: 10,
        onCommit: (val) => commitA(val),
      })
    );
    const getInput = () =>
      findNodes(mounted.container, (n) => n.type === 'input')[0];

    fireFocus(getInput());
    fireChange(getInput(), '333');
    expect(commitA).not.toHaveBeenCalled();
    expect(commitB).not.toHaveBeenCalled();

    // Pointerdown hits Wall B outside the NumberField -> commits A before B is selected
    mockWin.dispatchCapturePointerDown(outsideWallB);

    // Wall B becomes selected immediately on pointerdown, re-rendering the same NumberField
    mounted.update(
      React.createElement(NumberField, {
        id: 'shared-wall-length',
        value: 450,
        min: 10,
        onCommit: (val) => commitB(val),
      })
    );

    // Subsequent blur arrives after re-render
    fireBlur(getInput());

    expect(commitA).toHaveBeenCalledTimes(1);
    expect(commitA).toHaveBeenCalledWith(333);
    expect(commitB).toHaveBeenCalledTimes(0);
    expect(getInput().props.value).toBe('450');

    mounted.unmount();
  });

  it('commits to object A (not B) even when A and B have the exact same initial value', () => {
    const commitA = vi.fn();
    const commitB = vi.fn();
    const outsideWallB = createHostNode('line', { id: 'wall-b-same-len' });

    const mounted = mountTree(
      React.createElement(NumberField, {
        id: 'shared-wall-length',
        value: 300,
        min: 10,
        onCommit: (val) => commitA(val),
      })
    );
    const getInput = () =>
      findNodes(mounted.container, (n) => n.type === 'input')[0];

    fireFocus(getInput());
    fireChange(getInput(), '333');

    mockWin.dispatchCapturePointerDown(outsideWallB);

    mounted.update(
      React.createElement(NumberField, {
        id: 'shared-wall-length',
        value: 300,
        min: 10,
        onCommit: (val) => commitB(val),
      })
    );

    fireBlur(getInput());

    expect(commitA).toHaveBeenCalledTimes(1);
    expect(commitA).toHaveBeenCalledWith(333);
    expect(commitB).toHaveBeenCalledTimes(0);
    expect(getInput().props.value).toBe('300');

    mounted.unmount();
  });

  it('writes 333 to Wall A (not Wall B) in WallInspector when switching walls on pointerdown', () => {
    const store = useFloorplanStore.getState();
    const wallAId = store.addWallWithCorners({ x: 0, z: 0 }, { x: 300, z: 0 });
    const wallBId = store.addWallWithCorners(
      { x: 0, z: 200 },
      { x: 300, z: 200 }
    );
    useFloorplanStore.getState().selectEntity(wallAId, 'wall');

    const Host: React.FC = () => {
      const selectedId = useFloorplanStore((s) => s.selectedId);
      const wall = useFloorplanStore((s) =>
        s.walls.find((w) => w.id === selectedId)
      );
      return wall
        ? React.createElement(WallInspector, { selectedWall: wall })
        : null;
    };

    const mounted = mountTree(React.createElement(Host));
    const getLengthInput = () =>
      findNodes(
        mounted.container,
        (n) => n.type === 'input' && n.props.role === 'spinbutton'
      )[0];

    expect(getLengthInput().props.value).toBe('300');

    fireFocus(getLengthInput());
    fireChange(getLengthInput(), '333');

    // Simulate clicking Wall B on the canvas: capture pointerdown -> selectEntity(wallBId) -> blur
    const outsideCanvasWallB = createHostNode('line', { id: wallBId });
    mockWin.dispatchCapturePointerDown(outsideCanvasWallB);
    testReconciler.flushSync(() => {
      useFloorplanStore.getState().selectEntity(wallBId, 'wall');
    }, undefined);
    testReconciler.flushPassiveEffects();
    fireBlur(getLengthInput());

    const state = useFloorplanStore.getState();
    const wallLength = (id: string) => {
      const w = state.walls.find((item) => item.id === id)!;
      const start = state.corners.find((c) => c.id === w.startCornerId)!;
      const end = state.corners.find((c) => c.id === w.endCornerId)!;
      return Math.round(Math.hypot(end.x - start.x, end.z - start.z));
    };

    expect(wallLength(wallAId)).toBe(333);
    expect(wallLength(wallBId)).toBe(300);
    expect(getLengthInput().props.value).toBe('300');

    mounted.unmount();
  });

  it('uses captured onCommit, min, max, and initialValue even if props switch programmatically before blur', () => {
    const commitA = vi.fn();
    const commitB = vi.fn();

    const mounted = mountTree(
      React.createElement(NumberField, {
        id: 'shared-field',
        value: 100,
        min: 50,
        max: 200,
        onCommit: (val) => commitA(val),
      })
    );
    const getInput = () =>
      findNodes(mounted.container, (n) => n.type === 'input')[0];

    fireFocus(getInput());
    fireChange(getInput(), '250');

    // Programmatic switch (no pointerdown): B has different min/max and its value equals the typed 250
    mounted.update(
      React.createElement(NumberField, {
        id: 'shared-field',
        value: 250,
        min: 10,
        max: 500,
        onCommit: (val) => commitB(val),
      })
    );

    fireBlur(getInput());

    // Must commit to A clamped by A's max (200), never to B
    expect(commitA).toHaveBeenCalledTimes(1);
    expect(commitA).toHaveBeenCalledWith(200);
    expect(commitB).toHaveBeenCalledTimes(0);
    expect(getInput().props.value).toBe('250');

    mounted.unmount();
  });

  it('uses captured onClear and initialValue when clearing draft before switching to another object', () => {
    const commitA = vi.fn();
    const clearA = vi.fn();
    const commitB = vi.fn();
    const clearB = vi.fn();

    const mounted = mountTree(
      React.createElement(NumberField, {
        id: 'shared-clearable',
        value: 15,
        min: 3,
        max: 40,
        onCommit: (val) => commitA(val),
        onClear: () => clearA(),
      })
    );
    const getInput = () =>
      findNodes(mounted.container, (n) => n.type === 'input')[0];

    fireFocus(getInput());
    fireChange(getInput(), '');

    mounted.update(
      React.createElement(NumberField, {
        id: 'shared-clearable',
        value: undefined,
        min: 3,
        max: 40,
        onCommit: (val) => commitB(val),
        onClear: () => clearB(),
      })
    );

    fireBlur(getInput());

    expect(clearA).toHaveBeenCalledTimes(1);
    expect(commitA).toHaveBeenCalledTimes(0);
    expect(clearB).toHaveBeenCalledTimes(0);
    expect(commitB).toHaveBeenCalledTimes(0);
    expect(getInput().props.value).toBe('');

    mounted.unmount();
  });

  it('commits open draft to original target on programmatic id change without pointerdown or blur', () => {
    const commitA = vi.fn();
    const commitB = vi.fn();

    const mounted = mountTree(
      React.createElement(NumberField, {
        id: 'stair-width-A',
        value: 100,
        min: 60,
        max: 250,
        onCommit: (val) => commitA(val),
      })
    );
    const getInput = () =>
      findNodes(mounted.container, (n) => n.type === 'input')[0];

    fireFocus(getInput());
    fireChange(getInput(), '120');

    mounted.update(
      React.createElement(NumberField, {
        id: 'stair-width-B',
        value: 100,
        min: 60,
        max: 250,
        onCommit: (val) => commitB(val),
      })
    );

    expect(commitA).toHaveBeenCalledTimes(1);
    expect(commitA).toHaveBeenCalledWith(120);
    expect(commitB).toHaveBeenCalledTimes(0);
    expect(getInput().props.value).toBe('100');

    fireBlur(getInput());
    expect(commitA).toHaveBeenCalledTimes(1);
    expect(commitB).toHaveBeenCalledTimes(0);

    mounted.unmount();
  });

  it('ignores pointerdown inside the input and stepper buttons, letting steppers step from open draft', () => {
    const commitA = vi.fn();

    const mounted = mountTree(
      React.createElement(NumberField, {
        id: 'stepper-field',
        value: 300,
        min: 10,
        step: 5,
        onCommit: (val) => commitA(val),
      })
    );
    const getInput = () =>
      findNodes(mounted.container, (n) => n.type === 'input')[0];
    const getButtons = () =>
      findNodes(mounted.container, (n) => n.type === 'button');

    fireFocus(getInput());
    fireChange(getInput(), '310');

    // Pointerdown inside input must keep draft open
    mockWin.dispatchCapturePointerDown(getInput());
    expect(commitA).toHaveBeenCalledTimes(0);
    expect(getInput().props.value).toBe('310');

    // Pointerdown on increment button must NOT prematurely commit 310
    const [incBtn] = getButtons();
    mockWin.dispatchCapturePointerDown(incBtn);
    expect(commitA).toHaveBeenCalledTimes(0);
    expect(getInput().props.value).toBe('310');

    // Clicking increment steps 310 -> 315 and commits once
    fireClick(incBtn);
    expect(commitA).toHaveBeenCalledTimes(1);
    expect(commitA).toHaveBeenCalledWith(315);

    fireBlur(getInput());
    expect(commitA).toHaveBeenCalledTimes(1);

    mounted.unmount();
  });

  it('does not treat a fresh inline onCommit closure on re-render of the same object as a target switch', () => {
    const commitA = vi.fn();

    const mounted = mountTree(
      React.createElement(NumberField, {
        id: 'same-obj-field',
        value: 300,
        min: 10,
        onCommit: (val) => commitA(val),
      })
    );
    const getInput = () =>
      findNodes(mounted.container, (n) => n.type === 'input')[0];

    fireFocus(getInput());
    fireChange(getInput(), '33');

    // Parent re-renders the same entity with a brand-new inline arrow function
    mounted.update(
      React.createElement(NumberField, {
        id: 'same-obj-field',
        value: 300,
        min: 10,
        onCommit: (val) => commitA(val),
      })
    );

    expect(commitA).toHaveBeenCalledTimes(0);
    expect(getInput().props.value).toBe('33');

    fireChange(getInput(), '333');
    fireKeyDown(getInput(), 'Enter');

    expect(commitA).toHaveBeenCalledTimes(1);
    expect(commitA).toHaveBeenCalledWith(333);

    mounted.unmount();
  });

  it('commits open draft once on unmount (e.g. switching from wall to furniture)', () => {
    const commitA = vi.fn();

    const mounted = mountTree(
      React.createElement(NumberField, {
        id: 'unmount-field',
        value: 300,
        min: 10,
        onCommit: (val) => commitA(val),
      })
    );
    const getInput = () =>
      findNodes(mounted.container, (n) => n.type === 'input')[0];

    fireFocus(getInput());
    fireChange(getInput(), '333');
    expect(commitA).toHaveBeenCalledTimes(0);

    mounted.unmount();

    expect(commitA).toHaveBeenCalledTimes(1);
    expect(commitA).toHaveBeenCalledWith(333);
    expect(mockWin.getCapturePointerDownCount()).toBe(0);
  });

  it('does not commit twice when outside pointerdown triggers an immediate unmount', () => {
    const commitA = vi.fn();
    const outsideFurniture = createHostNode('rect', { id: 'furn-1' });

    const mounted = mountTree(
      React.createElement(NumberField, {
        id: 'pointerdown-unmount-field',
        value: 300,
        min: 10,
        onCommit: (val) => commitA(val),
      })
    );
    const getInput = () =>
      findNodes(mounted.container, (n) => n.type === 'input')[0];

    fireFocus(getInput());
    fireChange(getInput(), '333');

    mockWin.dispatchCapturePointerDown(outsideFurniture);
    mounted.unmount();

    expect(commitA).toHaveBeenCalledTimes(1);
    expect(commitA).toHaveBeenCalledWith(333);
  });

  it('discards draft on Escape with zero commits across blur, pointerdown, switch, and unmount', () => {
    const commitA = vi.fn();
    const commitB = vi.fn();
    const outsideNode = createHostNode('div', {});

    const mounted = mountTree(
      React.createElement(NumberField, {
        id: 'escape-field',
        value: 300,
        min: 10,
        onCommit: (val) => commitA(val),
      })
    );
    const getInput = () =>
      findNodes(mounted.container, (n) => n.type === 'input')[0];

    fireFocus(getInput());
    fireChange(getInput(), '333');
    fireKeyDown(getInput(), 'Escape');

    expect(getInput().props.value).toBe('300');
    expect(commitA).toHaveBeenCalledTimes(0);

    mockWin.dispatchCapturePointerDown(outsideNode);
    mounted.update(
      React.createElement(NumberField, {
        id: 'escape-field',
        value: 450,
        min: 10,
        onCommit: (val) => commitB(val),
      })
    );
    fireBlur(getInput());
    mounted.unmount();

    expect(commitA).toHaveBeenCalledTimes(0);
    expect(commitB).toHaveBeenCalledTimes(0);
  });

  it('commits exactly once on Enter followed by blur and unmount', () => {
    const commitA = vi.fn();
    const outsideNode = createHostNode('div', {});

    const mounted = mountTree(
      React.createElement(NumberField, {
        id: 'enter-blur-field',
        value: 300,
        min: 10,
        onCommit: (val) => commitA(val),
      })
    );
    const getInput = () =>
      findNodes(mounted.container, (n) => n.type === 'input')[0];

    fireFocus(getInput());
    fireChange(getInput(), '333');
    fireKeyDown(getInput(), 'Enter');

    expect(commitA).toHaveBeenCalledTimes(1);
    expect(commitA).toHaveBeenCalledWith(333);

    mockWin.dispatchCapturePointerDown(outsideNode);
    fireBlur(getInput());
    mounted.unmount();

    expect(commitA).toHaveBeenCalledTimes(1);
  });

  it('does not call onCommit or onClear when the edited value equals the initial value', () => {
    const commitA = vi.fn();
    const commitB = vi.fn();
    const clearA = vi.fn();
    const outsideNode = createHostNode('div', {});

    const mounted = mountTree(
      React.createElement(NumberField, {
        id: 'unchanged-field',
        value: 300,
        min: 10,
        onCommit: (val) => commitA(val),
      })
    );
    const getInput = () =>
      findNodes(mounted.container, (n) => n.type === 'input')[0];

    // Type a different value, then restore the original value 300
    fireFocus(getInput());
    fireChange(getInput(), '333');
    fireChange(getInput(), '300');

    mockWin.dispatchCapturePointerDown(outsideNode);
    mounted.update(
      React.createElement(NumberField, {
        id: 'unchanged-field',
        value: 450,
        min: 10,
        onCommit: (val) => commitB(val),
      })
    );
    fireBlur(getInput());

    expect(commitA).toHaveBeenCalledTimes(0);
    expect(commitB).toHaveBeenCalledTimes(0);
    expect(getInput().props.value).toBe('450');

    // Clearable field starting undefined: typing and clearing back to empty must not call onClear
    mounted.update(
      React.createElement(NumberField, {
        id: 'unchanged-clearable',
        value: undefined,
        min: 3,
        max: 40,
        onCommit: (val) => commitA(val),
        onClear: () => clearA(),
      })
    );
    fireFocus(getInput());
    fireChange(getInput(), '12');
    fireChange(getInput(), '');
    fireBlur(getInput());

    expect(commitA).toHaveBeenCalledTimes(0);
    expect(clearA).toHaveBeenCalledTimes(0);

    mounted.unmount();
  });
});
