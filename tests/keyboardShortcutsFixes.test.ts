import { beforeEach, describe, expect, it } from 'vitest';
import {
  createKeyboardShortcutController,
  type KeyboardEventLike,
} from '../src/core/keyboardShortcuts';
import { useFloorplanStore } from '../src/store/useFloorplanStore';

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

describe('Point 5 & Point 6: Keyboard Shortcuts Tool & First-Person 2D Guards', () => {
  beforeEach(() => {
    useFloorplanStore.getState().loadPreset('empty-room');
    useFloorplanStore.getState().setActiveTool('select');
    useFloorplanStore.getState().setViewMode('split');
    useFloorplanStore.getState().setCameraPreset('axonometric');
    useFloorplanStore.getState().setSnapToWallEnabled(false);
  });

  it('Point 5: Delete and Backspace do NOT delete a selected wall while activeTool is draw-wall (or another non-select tool)', () => {
    const store = useFloorplanStore.getState();
    const initialWallCount = store.walls.length;
    const wallId = store.walls[0].id;
    store.selectEntity(wallId, 'wall');

    const controller = createKeyboardShortcutController({
      getState: () => useFloorplanStore.getState(),
      hasOpenDialog: () => false,
    });

    // Switch to draw-wall (e.g. user is typing length "30" and presses Backspace)
    useFloorplanStore.getState().setActiveTool('draw-wall');
    const bsEvt = makeKeyEvent('Backspace');
    expect(controller.handleKeyDown(bsEvt)).toBe(false);
    expect(bsEvt.defaultPrevented).toBe(false);
    expect(useFloorplanStore.getState().walls).toHaveLength(initialWallCount);

    const delEvt = makeKeyEvent('Delete');
    expect(controller.handleKeyDown(delEvt)).toBe(false);
    expect(delEvt.defaultPrevented).toBe(false);
    expect(useFloorplanStore.getState().walls).toHaveLength(initialWallCount);

    // Also guarded in measure / add-door tools
    useFloorplanStore.getState().setActiveTool('measure');
    expect(controller.handleKeyDown(makeKeyEvent('Backspace'))).toBe(false);
    expect(useFloorplanStore.getState().walls).toHaveLength(initialWallCount);

    // Back in select tool: Backspace deletes the selected wall as expected
    useFloorplanStore.getState().setActiveTool('select');
    const selectBs = makeKeyEvent('Backspace');
    expect(controller.handleKeyDown(selectBs)).toBe(true);
    expect(selectBs.defaultPrevented).toBe(true);
    expect(useFloorplanStore.getState().walls).toHaveLength(initialWallCount - 1);
  });

  it('Point 6: Arrows, R, and Ctrl+D work in 2D view even when cameraPreset is still first-person, and stay blocked when 3D is visible', () => {
    const id = useFloorplanStore.getState().addFurniture({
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
      hasOpenDialog: () => false,
    });

    // Switch to first-person in split view (3D visible) -> blocked
    useFloorplanStore.getState().setCameraPreset('first-person');
    useFloorplanStore.getState().setViewMode('split');
    expect(controller.handleKeyDown(makeKeyEvent('ArrowRight'))).toBe(false);
    expect(controller.handleKeyDown(makeKeyEvent('r'))).toBe(false);
    expect(controller.handleKeyDown(makeKeyEvent('d', { ctrlKey: true }))).toBe(false);
    expect(useFloorplanStore.getState().furniture).toHaveLength(1);
    expect(useFloorplanStore.getState().furniture[0].x).toBe(200);

    // Switch to pure 2D view while cameraPreset remains first-person -> shortcuts work!
    useFloorplanStore.getState().setViewMode('2d');
    expect(useFloorplanStore.getState().cameraPreset).toBe('first-person');

    expect(controller.handleKeyDown(makeKeyEvent('ArrowRight', { shiftKey: true }))).toBe(true);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.x).toBe(210);

    expect(controller.handleKeyDown(makeKeyEvent('r'))).toBe(true);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.rotationYDeg).toBe(90);

    expect(controller.handleKeyDown(makeKeyEvent('d', { ctrlKey: true }))).toBe(true);
    expect(useFloorplanStore.getState().furniture).toHaveLength(2);
  });
});
