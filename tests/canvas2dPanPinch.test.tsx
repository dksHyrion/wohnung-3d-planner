import { beforeEach, describe, expect, it } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import {
  clientPointToSvgWorldCm,
  computePinchPanViewBox,
  createCanvas2DViewportGestureController,
  type CanvasViewBox,
  type RectLike,
} from '../src/core/canvas2dMath';
import { FloorplanCanvas2D } from '../src/components/editor2d/FloorplanCanvas2D';
import { useFloorplanStore } from '../src/store/useFloorplanStore';

describe('Point 7: 2D Middle-Click Pan & Two-Finger Touch Pinch/Pan', () => {
  const rect: RectLike = { left: 0, top: 0, width: 1000, height: 800 };
  const initialVB: CanvasViewBox = { x: 0, y: 0, w: 1000, h: 800 };

  beforeEach(() => {
    useFloorplanStore.getState().loadPreset('standard-55');
  });

  it('sets touch-action: none on the 2D floorplan SVG', () => {
    const html = ReactDOMServer.renderToStaticMarkup(
      React.createElement(FloorplanCanvas2D)
    );
    expect(html).toMatch(/<svg[^>]*style="[^"]*touch-action:none/);
  });

  it('middle-click capture pans the viewBox cleanly and leaves selection intact', () => {
    const firstFurnId = useFloorplanStore.getState().furniture[0].id;
    useFloorplanStore.getState().selectEntity(firstFurnId, 'furniture');

    const controller = createCanvas2DViewportGestureController();
    let currentVB = { ...initialVB };

    // Left click is not captured by viewport gesture controller
    const leftDown = controller.onPointerDownCapture(
      { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 400, clientY: 300 },
      () => currentVB
    );
    expect(leftDown.handled).toBe(false);

    // Middle click (button === 1) over any element (furniture/wall) IS captured
    const midDown = controller.onPointerDownCapture(
      { pointerId: 2, pointerType: 'mouse', button: 1, clientX: 400, clientY: 300 },
      () => currentVB
    );
    expect(midDown.handled).toBe(true);
    expect(midDown.mode).toBe('middle-pan');
    expect(controller.isActive()).toBe(true);

    const moved = controller.onPointerMove(
      { pointerId: 2, pointerType: 'mouse', button: 1, clientX: 520, clientY: 250 },
      rect
    );
    expect(moved.handled).toBe(true);
    expect(moved.nextViewBox).not.toBeNull();
    currentVB = moved.nextViewBox!;
    // Dragging pointer right (+120px) & up (-50px) shifts viewBox left (-120cm) & down (+50cm)
    expect(currentVB.x).toBeCloseTo(-120, 2);
    expect(currentVB.y).toBeCloseTo(50, 2);
    expect(currentVB.w).toBe(1000);

    const ended = controller.onPointerEnd({ pointerId: 2, pointerType: 'mouse' });
    expect(ended.handled).toBe(true);
    expect(ended.endedMode).toBe('middle-pan');
    expect(controller.isActive()).toBe(false);

    // Selection must remain unchanged
    expect(useFloorplanStore.getState().selectedId).toBe(firstFurnId);
    expect(useFloorplanStore.getState().selectedType).toBe('furniture');
  });

  it('two-finger touch supports pinch zoom, two-finger pan, and combined pinch+pan keeping midpoint anchored', () => {
    // 1. Pure pinch-out (fingers move from 200px apart to 400px apart around (500, 400)) -> 2x zoom in
    const zoomedIn = computePinchPanViewBox(
      initialVB,
      { clientX: 400, clientY: 400 },
      { clientX: 600, clientY: 400 },
      { clientX: 300, clientY: 400 },
      { clientX: 700, clientY: 400 },
      rect
    );
    expect(zoomedIn.w).toBeCloseTo(500, 2);
    expect(zoomedIn.h).toBeCloseTo(400, 2);
    // Anchor world point at (500, 400) remains right under screen (500, 400)
    const anchorAfterZoom = clientPointToSvgWorldCm(500, 400, rect, zoomedIn);
    expect(anchorAfterZoom.x).toBeCloseTo(500, 1);
    expect(anchorAfterZoom.z).toBeCloseTo(400, 1);

    // 2. Pure two-finger pan (same 200px distance, shifted +100px right, +60px down)
    const panned = computePinchPanViewBox(
      initialVB,
      { clientX: 400, clientY: 400 },
      { clientX: 600, clientY: 400 },
      { clientX: 500, clientY: 460 },
      { clientX: 700, clientY: 460 },
      rect
    );
    expect(panned.w).toBeCloseTo(1000, 2);
    expect(panned.x).toBeCloseTo(-100, 2);
    expect(panned.y).toBeCloseTo(-60, 2);

    // 3. Full touch pointer lifecycle via gesture controller (1st finger -> 2nd finger -> move -> lift)
    const controller = createCanvas2DViewportGestureController();
    let vb = { ...initialVB };

    const t1Down = controller.onPointerDownCapture(
      { pointerId: 10, pointerType: 'touch', button: 0, clientX: 300, clientY: 400 },
      () => vb
    );
    expect(t1Down.handled).toBe(false);

    const t2Down = controller.onPointerDownCapture(
      { pointerId: 11, pointerType: 'touch', button: 0, clientX: 500, clientY: 400 },
      () => vb
    );
    expect(t2Down.handled).toBe(true);
    expect(t2Down.mode).toBe('pinch');
    expect(t2Down.cancelActiveDrag).toBe(true);

    // Initial midpoint is (400, 400) -> world (400, 400).
    // Move finger 2 to (700, 400) -> new midpoint (500, 400), distance 200 -> 400 (2x zoom in + pan)
    const t2Move = controller.onPointerMove(
      { pointerId: 11, pointerType: 'touch', button: 0, clientX: 700, clientY: 400 },
      rect
    );
    expect(t2Move.handled).toBe(true);
    expect(t2Move.nextViewBox).not.toBeNull();
    vb = t2Move.nextViewBox!;
    expect(vb.w).toBeCloseTo(500, 2);
    const anchored = clientPointToSvgWorldCm(500, 400, rect, vb);
    expect(anchored.x).toBeCloseTo(400, 1);
    expect(anchored.z).toBeCloseTo(400, 1);

    const t2Up = controller.onPointerEnd({ pointerId: 11, pointerType: 'touch' });
    expect(t2Up.handled).toBe(true);
    expect(t2Up.endedMode).toBe('pinch');
    expect(controller.isActive()).toBe(false);
  });
});
