import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import {
  createKeyboardShortcutController,
  type KeyboardEventLike,
} from '../src/core/keyboardShortcuts';
import { useFloorplanStore } from '../src/store/useFloorplanStore';
import { KeyboardShortcutsDialog } from '../src/components/layout/KeyboardShortcutsDialog';
import { setGlobalLanguage } from '../src/i18n/i18n';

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

describe('Point 2: Keyboard Shortcuts (Arrows, R, Ctrl/Cmd+D, Coalesced Undo, Guards)', () => {
  beforeEach(() => {
    setGlobalLanguage('de');
    useFloorplanStore.getState().loadPreset('empty-room');
    useFloorplanStore.getState().setSnapToWallEnabled(true);
    useFloorplanStore.getState().setCameraPreset('axonometric');
  });

  it('nudges selected furniture by 1 cm and 10 cm with Shift without wall snapping', () => {
    const store = useFloorplanStore.getState();
    // Place close to north wall (z=0, thickness 15 -> inner edge 7.5); snap would otherwise pull it
    const id = store.addFurniture({
      name: 'Kommode',
      category: 'storage',
      widthCm: 100,
      heightCm: 80,
      depthCm: 40,
      x: 200,
      z: 30,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#475569',
    });

    const controller = createKeyboardShortcutController({
      getState: () => useFloorplanStore.getState(),
      hasOpenDialog: () => false,
    });

    const evRight = makeKeyEvent('ArrowRight');
    expect(controller.handleKeyDown(evRight)).toBe(true);
    expect(evRight.defaultPrevented).toBe(true);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.x).toBe(201);

    const evShiftDown = makeKeyEvent('ArrowDown', { shiftKey: true });
    expect(controller.handleKeyDown(evShiftDown)).toBe(true);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.z).toBe(40);

    const evLeft = makeKeyEvent('ArrowLeft');
    controller.handleKeyDown(evLeft);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.x).toBe(200);

    const evUp = makeKeyEvent('ArrowUp');
    controller.handleKeyDown(evUp);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.z).toBe(39);
    // Snapping must not have snapped it to any wall
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.snappedWallId).toBeNull();
  });

  it('nudges furniture group, rug, and staircase with arrow keys', () => {
    const store = useFloorplanStore.getState();
    const id1 = store.addFurniture({
      name: 'Stuhl 1',
      category: 'living',
      widthCm: 50,
      heightCm: 80,
      depthCm: 50,
      x: 150,
      z: 150,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#475569',
    });
    const id2 = store.addFurniture({
      name: 'Stuhl 2',
      category: 'living',
      widthCm: 50,
      heightCm: 80,
      depthCm: 50,
      x: 230,
      z: 150,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#475569',
    });
    const rugId = store.addRug({
      name: 'Teppich',
      widthCm: 200,
      depthCm: 150,
      x: 200,
      z: 160,
      rotationYDeg: 0,
      color: '#edece8',
    });
    const stairId = store.addStair({ x: 120, z: 200 });

    const controller = createKeyboardShortcutController({
      getState: () => useFloorplanStore.getState(),
      hasOpenDialog: () => false,
    });

    // Multi-selected furniture group
    useFloorplanStore.getState().selectMultipleFurniture([id1, id2]);
    controller.handleKeyDown(makeKeyEvent('ArrowRight', { shiftKey: true }));
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id1)!.x).toBe(160);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id2)!.x).toBe(240);

    // Rug
    useFloorplanStore.getState().selectEntity(rugId, 'rug');
    controller.handleKeyDown(makeKeyEvent('ArrowUp'));
    expect(useFloorplanStore.getState().rugs.find((r) => r.id === rugId)!.z).toBe(159);

    // Stair
    useFloorplanStore.getState().selectEntity(stairId, 'stair');
    controller.handleKeyDown(makeKeyEvent('ArrowDown', { shiftKey: true }));
    expect(useFloorplanStore.getState().stairs.find((s) => s.id === stairId)!.z).toBe(210);
  });

  it('rotates single furniture, group around centroid, rug, and stair by 90° (R) and 15° (Shift+R)', () => {
    const store = useFloorplanStore.getState();
    const id1 = store.addFurniture({
      name: 'Links',
      category: 'living',
      widthCm: 50,
      heightCm: 50,
      depthCm: 50,
      x: 100,
      z: 160,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#475569',
    });
    const id2 = store.addFurniture({
      name: 'Rechts',
      category: 'living',
      widthCm: 50,
      heightCm: 50,
      depthCm: 50,
      x: 200,
      z: 160,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#475569',
    });

    const controller = createKeyboardShortcutController({
      getState: () => useFloorplanStore.getState(),
      hasOpenDialog: () => false,
    });

    // Single furniture: R -> +90°, Shift+R -> +15°
    useFloorplanStore.getState().selectEntity(id1, 'furniture');
    controller.handleKeyDown(makeKeyEvent('r'));
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id1)!.rotationYDeg).toBe(90);
    controller.handleKeyDown(makeKeyEvent('R', { shiftKey: true }));
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id1)!.rotationYDeg).toBe(105);

    // Ctrl+R must NOT be intercepted (browser reload)
    const ctrlR = makeKeyEvent('r', { ctrlKey: true });
    expect(controller.handleKeyDown(ctrlR)).toBe(false);
    expect(ctrlR.defaultPrevented).toBe(false);

    // Group rotation around centroid (150, 160) by 90°
    useFloorplanStore.getState().selectMultipleFurniture([id1, id2]);
    controller.handleKeyDown(makeKeyEvent('r'));
    const f1After = useFloorplanStore.getState().furniture.find((f) => f.id === id1)!;
    const f2After = useFloorplanStore.getState().furniture.find((f) => f.id === id2)!;
    expect(f1After.x).toBe(150);
    expect(f2After.x).toBe(150);
    expect(Math.abs(f1After.z - f2After.z)).toBe(100);
    expect((f1After.z + f2After.z) / 2).toBe(160);

    // Rug & Stair rotation
    const rugId = useFloorplanStore.getState().addRug({
      name: 'Teppich',
      widthCm: 200,
      depthCm: 150,
      x: 200,
      z: 160,
      rotationYDeg: 0,
      color: '#edece8',
    });
    controller.handleKeyDown(makeKeyEvent('r'));
    expect(useFloorplanStore.getState().rugs.find((r) => r.id === rugId)!.rotationYDeg).toBe(90);

    const stairId = useFloorplanStore.getState().addStair({ x: 120, z: 200, rotationYDeg: 0 });
    controller.handleKeyDown(makeKeyEvent('R', { shiftKey: true }));
    expect(useFloorplanStore.getState().stairs.find((s) => s.id === stairId)!.rotationYDeg).toBe(15);
  });

  it('duplicates selected furniture with Ctrl/Cmd+D offset by 20 cm, selects copies, and suppresses browser default', () => {
    const store = useFloorplanStore.getState();
    const id = store.addFurniture({
      name: 'Sessel',
      category: 'living',
      widthCm: 80,
      heightCm: 80,
      depthCm: 80,
      x: 150,
      z: 150,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
    });

    const controller = createKeyboardShortcutController({
      getState: () => useFloorplanStore.getState(),
      hasOpenDialog: () => false,
    });

    const ev = makeKeyEvent('d', { ctrlKey: true });
    expect(controller.handleKeyDown(ev)).toBe(true);
    expect(ev.defaultPrevented).toBe(true);

    const after = useFloorplanStore.getState();
    expect(after.furniture).toHaveLength(2);
    expect(after.selectedIds).toHaveLength(1);
    expect(after.selectedIds[0]).not.toBe(id);
    const copy = after.furniture.find((f) => f.id === after.selectedIds[0])!;
    expect(copy.x).toBe(170);
    expect(copy.z).toBe(170);
  });

  it('coalesces consecutive arrow nudges within 600 ms on the same selection into one undo step', () => {
    const store = useFloorplanStore.getState();
    const id = store.addFurniture({
      name: 'Tisch',
      category: 'living',
      widthCm: 100,
      heightCm: 75,
      depthCm: 60,
      x: 200,
      z: 160,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
    });

    let clock = 1000;
    const controller = createKeyboardShortcutController({
      getState: () => useFloorplanStore.getState(),
      now: () => clock,
      hasOpenDialog: () => false,
    });

    const initialUndoDepth = useFloorplanStore.getState().undoStack.length;

    // 4 rapid key presses (100 ms apart -> < 600 ms)
    controller.handleKeyDown(makeKeyEvent('ArrowRight'));
    clock += 100;
    controller.handleKeyDown(makeKeyEvent('ArrowRight'));
    clock += 150;
    controller.handleKeyDown(makeKeyEvent('ArrowRight'));
    clock += 200;
    controller.handleKeyDown(makeKeyEvent('ArrowDown'));

    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.x).toBe(203);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.z).toBe(161);
    expect(useFloorplanStore.getState().undoStack.length).toBe(initialUndoDepth + 1);

    // Pause >= 600 ms starts a new undo step
    clock += 650;
    controller.handleKeyDown(makeKeyEvent('ArrowRight'));
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.x).toBe(204);
    expect(useFloorplanStore.getState().undoStack.length).toBe(initialUndoDepth + 2);

    // First undo reverts the post-pause step -> back to (203, 161)
    useFloorplanStore.getState().undo();
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.x).toBe(203);

    // Second undo reverts all 4 rapid steps at once -> back to (200, 160)
    useFloorplanStore.getState().undo();
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.x).toBe(200);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.z).toBe(160);
  });

  it('ignores shortcuts inside input fields, when a dialog is open, or in first-person camera mode', () => {
    const store = useFloorplanStore.getState();
    const id = store.addFurniture({
      name: 'Sofa',
      category: 'living',
      widthCm: 180,
      heightCm: 80,
      depthCm: 90,
      x: 200,
      z: 160,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#475569',
    });

    let dialogOpen = false;
    const controller = createKeyboardShortcutController({
      getState: () => useFloorplanStore.getState(),
      hasOpenDialog: () => dialogOpen,
    });

    // 1. Inside input / textarea / select / contentEditable
    for (const target of [
      { tagName: 'INPUT' },
      { tagName: 'TEXTAREA' },
      { tagName: 'SELECT' },
      { tagName: 'DIV', isContentEditable: true },
    ]) {
      const ev = makeKeyEvent('ArrowRight', { target: target as unknown as EventTarget });
      expect(controller.handleKeyDown(ev)).toBe(false);
      expect(ev.defaultPrevented).toBe(false);
    }
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.x).toBe(200);

    // 2. When a [role="dialog"] is open
    dialogOpen = true;
    expect(controller.handleKeyDown(makeKeyEvent('ArrowRight'))).toBe(false);
    expect(controller.handleKeyDown(makeKeyEvent('r'))).toBe(false);
    expect(controller.handleKeyDown(makeKeyEvent('d', { ctrlKey: true }))).toBe(false);
    expect(useFloorplanStore.getState().furniture).toHaveLength(1);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.x).toBe(200);
    dialogOpen = false;

    // 3. In first-person camera mode
    useFloorplanStore.getState().setCameraPreset('first-person');
    const fpArrow = makeKeyEvent('ArrowRight');
    expect(controller.handleKeyDown(fpArrow)).toBe(false);
    expect(fpArrow.defaultPrevented).toBe(false);
    expect(controller.handleKeyDown(makeKeyEvent('r'))).toBe(false);
    expect(controller.handleKeyDown(makeKeyEvent('d', { ctrlKey: true }))).toBe(false);
    expect(useFloorplanStore.getState().furniture.find((f) => f.id === id)!.x).toBe(200);
    expect(useFloorplanStore.getState().furniture).toHaveLength(1);
  });

  it('lists all new shortcuts in KeyboardShortcutsDialog in both German and English', () => {
    useFloorplanStore.setState({ showKeyboardShortcuts: true });

    setGlobalLanguage('de');
    const htmlDe = ReactDOMServer.renderToStaticMarkup(
      React.createElement(KeyboardShortcutsDialog)
    );
    expect(htmlDe).toContain('← ↑ ↓ →');
    expect(htmlDe).toContain('Auswahl um 1 cm verschieben');
    expect(htmlDe).toContain('Auswahl um 10 cm verschieben');
    expect(htmlDe).toContain('Auswahl um 90° drehen');
    expect(htmlDe).toContain('Auswahl um 15° drehen');
    expect(htmlDe).toContain('Ausgewählte Möbel duplizieren');

    setGlobalLanguage('en');
    const htmlEn = ReactDOMServer.renderToStaticMarkup(
      React.createElement(KeyboardShortcutsDialog)
    );
    expect(htmlEn).toContain('Move selection by 1 cm');
    expect(htmlEn).toContain('Move selection by 10 cm');
    expect(htmlEn).toContain('Rotate selection by 90°');
    expect(htmlEn).toContain('Rotate selection by 15°');
    expect(htmlEn).toContain('Duplicate selected furniture');
  });
});
