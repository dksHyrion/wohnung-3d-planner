import { snapAngleToOrthogonal } from './wallMath';

export interface CanvasViewBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Zoom limits of the 2D view, as viewBox width in cm. */
export const MIN_VIEWBOX_WIDTH_CM = 250;
export const MAX_VIEWBOX_WIDTH_CM = 3000;

/** `preserveAspectRatio="xMidYMid meet"`: pixels per cm and screen position of the viewBox origin. */
function letterboxTransform(rect: RectLike, viewBox: { w: number; h: number }) {
  const scale = Math.min(rect.width / viewBox.w, rect.height / viewBox.h);
  return {
    scale,
    offsetX: rect.left + (rect.width - viewBox.w * scale) / 2,
    offsetY: rect.top + (rect.height - viewBox.h * scale) / 2,
  };
}

export interface Matrix2DLike {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

/**
 * Converts client pointer coordinates into SVG world coordinates (cm),
 * using an inverse screen CTM when available and falling back to
 * exact `preserveAspectRatio="xMidYMid meet"` mapping.
 */
export function clientPointToSvgWorldCm(
  clientX: number,
  clientY: number,
  rect: RectLike,
  viewBox: CanvasViewBox,
  screenCtmInverse?: Matrix2DLike | null
): { x: number; z: number } {
  if (screenCtmInverse) {
    const x = screenCtmInverse.a * clientX + screenCtmInverse.c * clientY + screenCtmInverse.e;
    const z = screenCtmInverse.b * clientX + screenCtmInverse.d * clientY + screenCtmInverse.f;
    if (Number.isFinite(x) && Number.isFinite(z)) {
      return {
        x: Number(x.toFixed(1)),
        z: Number(z.toFixed(1)),
      };
    }
  }

  if (rect.width <= 0 || rect.height <= 0 || viewBox.w <= 0 || viewBox.h <= 0) {
    return { x: 0, z: 0 };
  }

  const { scale, offsetX, offsetY } = letterboxTransform(rect, viewBox);

  return {
    x: Number((viewBox.x + (clientX - offsetX) / scale).toFixed(1)),
    z: Number((viewBox.y + (clientY - offsetY) / scale).toFixed(1)),
  };
}

/**
 * Converts a pointer drag delta in screen pixels into world cm delta
 * respecting `preserveAspectRatio="xMidYMid meet"`.
 */
export function clientDeltaToWorldDelta(
  dxPx: number,
  dyPx: number,
  rect: RectLike,
  viewBox: CanvasViewBox
): { dxCm: number; dzCm: number } {
  if (rect.width <= 0 || rect.height <= 0 || viewBox.w <= 0 || viewBox.h <= 0) {
    return { dxCm: 0, dzCm: 0 };
  }
  const { scale } = letterboxTransform(rect, viewBox);
  return {
    dxCm: dxPx / scale,
    dzCm: dyPx / scale,
  };
}

/** Moves the view so that the content follows a pointer drag of `dxPx`/`dyPx`. */
export function panViewBox(
  startVB: CanvasViewBox,
  dxPx: number,
  dyPx: number,
  rect: RectLike
): CanvasViewBox {
  const { dxCm, dzCm } = clientDeltaToWorldDelta(dxPx, dyPx, rect, startVB);
  return { ...startVB, x: startVB.x - dxCm, y: startVB.y - dzCm };
}

/**
 * Zooms a viewBox by `factor` while keeping `anchorWorldPt` stationary under the cursor.
 */
export function zoomViewBoxAtPoint(
  viewBox: CanvasViewBox,
  anchorWorldPt: { x: number; z: number },
  factor: number,
  minW = MIN_VIEWBOX_WIDTH_CM,
  maxW = MAX_VIEWBOX_WIDTH_CM
): CanvasViewBox {
  const nextW = Math.min(maxW, Math.max(minW, viewBox.w * factor));
  const actualFactor = nextW / viewBox.w;
  const nextH = viewBox.h * actualFactor;

  const relX = (anchorWorldPt.x - viewBox.x) / viewBox.w;
  const relZ = (anchorWorldPt.z - viewBox.y) / viewBox.h;

  return {
    x: anchorWorldPt.x - relX * nextW,
    y: anchorWorldPt.z - relZ * nextH,
    w: nextW,
    h: nextH,
  };
}

/**
 * Computes a wall endpoint at an exact `targetLengthCm` along the cursor's
 * (optionally ortho-snapped) direction from `start`.
 */
export function computeWallEndpointFromLength(
  start: { x: number; z: number },
  cursor: { x: number; z: number },
  targetLengthCm: number,
  orthoSnapEnabled: boolean,
  shiftKey = false
): { x: number; z: number } {
  const safeLen = Math.max(10, targetLengthCm);
  let targetX = cursor.x;
  let targetZ = cursor.z;

  if (orthoSnapEnabled || shiftKey) {
    const snapped = snapAngleToOrthogonal(
      start.x,
      start.z,
      cursor.x,
      cursor.z,
      shiftKey ? 45.0 : 7.0
    );
    if (snapped.isSnapped) {
      targetX = snapped.x;
      targetZ = snapped.z;
    }
  }

  const dx = targetX - start.x;
  const dz = targetZ - start.z;
  const dist = Math.hypot(dx, dz);
  const ux = dist >= 1 ? dx / dist : 1;
  const uz = dist >= 1 ? dz / dist : 0;

  return {
    x: Number((start.x + ux * safeLen).toFixed(2)),
    z: Number((start.z + uz * safeLen).toFixed(2)),
  };
}

export interface TouchPointLike {
  clientX: number;
  clientY: number;
}

/**
 * Computes the next SVG viewBox for a two-finger touch pinch-zoom and pan gesture.
 * Keeps the world point initially under the midpoint of the two fingers pinned under
 * the current midpoint while scaling the viewBox by startDist / curDist.
 */
export function computePinchPanViewBox(
  startVB: CanvasViewBox,
  startP1: TouchPointLike,
  startP2: TouchPointLike,
  curP1: TouchPointLike,
  curP2: TouchPointLike,
  rect: RectLike,
  minW = MIN_VIEWBOX_WIDTH_CM,
  maxW = MAX_VIEWBOX_WIDTH_CM
): CanvasViewBox {
  if (rect.width <= 0 || rect.height <= 0 || startVB.w <= 0 || startVB.h <= 0) {
    return { ...startVB };
  }

  const startMidX = (startP1.clientX + startP2.clientX) / 2;
  const startMidY = (startP1.clientY + startP2.clientY) / 2;
  const curMidX = (curP1.clientX + curP2.clientX) / 2;
  const curMidY = (curP1.clientY + curP2.clientY) / 2;

  const startDist = Math.hypot(
    startP2.clientX - startP1.clientX,
    startP2.clientY - startP1.clientY
  );
  const curDist = Math.hypot(
    curP2.clientX - curP1.clientX,
    curP2.clientY - curP1.clientY
  );

  const rawFactor =
    startDist >= 1 && curDist >= 1 ? startDist / curDist : 1;
  const nextW = Math.min(maxW, Math.max(minW, startVB.w * rawFactor));
  const actualFactor = nextW / startVB.w;
  const nextH = startVB.h * actualFactor;

  const start = letterboxTransform(rect, startVB);
  const anchorWorldX = startVB.x + (startMidX - start.offsetX) / start.scale;
  const anchorWorldZ = startVB.y + (startMidY - start.offsetY) / start.scale;
  const next = letterboxTransform(rect, { w: nextW, h: nextH });

  return {
    x: anchorWorldX - (curMidX - next.offsetX) / next.scale,
    y: anchorWorldZ - (curMidY - next.offsetY) / next.scale,
    w: nextW,
    h: nextH,
  };
}

export interface PointerGestureEventLike {
  pointerId: number;
  pointerType: string;
  button: number;
  buttons?: number;
  clientX: number;
  clientY: number;
}

export type ViewportGestureMode = 'middle-pan' | 'pinch';

/**
 * Stateful viewport gesture controller for 2D SVG middle-click panning (anywhere on the canvas
 * without affecting selection) and two-finger touch pinch-zoom + pan.
 */
export function createCanvas2DViewportGestureController() {
  const activeTouches = new Map<number, TouchPointLike>();
  let middlePan: {
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startVB: CanvasViewBox;
  } | null = null;
  let pinch: {
    ids: [number, number];
    startP1: TouchPointLike;
    startP2: TouchPointLike;
    startVB: CanvasViewBox;
  } | null = null;

  const onPointerDownCapture = (
    e: PointerGestureEventLike,
    getViewBox: () => CanvasViewBox
  ): {
    handled: boolean;
    mode: ViewportGestureMode | null;
    cancelActiveDrag: boolean;
  } => {
    if (e.button === 1) {
      middlePan = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startVB: { ...getViewBox() },
      };
      return { handled: true, mode: 'middle-pan', cancelActiveDrag: true };
    }

    if (e.pointerType === 'touch') {
      activeTouches.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      if (activeTouches.size >= 2) {
        const entries = Array.from(activeTouches.entries());
        const [id1, p1] = entries[0];
        const [id2, p2] = entries[1];
        pinch = {
          ids: [id1, id2],
          startP1: { ...p1 },
          startP2: { ...p2 },
          startVB: { ...getViewBox() },
        };
        return { handled: true, mode: 'pinch', cancelActiveDrag: true };
      }
    }

    return { handled: false, mode: null, cancelActiveDrag: false };
  };

  const onPointerMove = (
    e: PointerGestureEventLike,
    rect: RectLike
  ): {
    handled: boolean;
    nextViewBox: CanvasViewBox | null;
    endedMode?: ViewportGestureMode | null;
  } => {
    if (
      middlePan &&
      (middlePan.pointerId === e.pointerId || e.pointerType === 'mouse') &&
      e.buttons !== undefined &&
      (e.buttons & 4) === 0
    ) {
      middlePan = null;
      return { handled: false, nextViewBox: null, endedMode: 'middle-pan' };
    }

    if (middlePan && middlePan.pointerId === e.pointerId) {
      return {
        handled: true,
        nextViewBox: panViewBox(
          middlePan.startVB,
          e.clientX - middlePan.startClientX,
          e.clientY - middlePan.startClientY,
          rect
        ),
        endedMode: null,
      };
    }

    if (e.pointerType === 'touch' && activeTouches.has(e.pointerId)) {
      activeTouches.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      if (pinch) {
        const curP1 = activeTouches.get(pinch.ids[0]);
        const curP2 = activeTouches.get(pinch.ids[1]);
        if (curP1 && curP2) {
          return {
            handled: true,
            nextViewBox: computePinchPanViewBox(
              pinch.startVB,
              pinch.startP1,
              pinch.startP2,
              curP1,
              curP2,
              rect
            ),
            endedMode: null,
          };
        }
        return { handled: true, nextViewBox: null, endedMode: null };
      }
    }

    return { handled: false, nextViewBox: null, endedMode: null };
  };

  const onPointerEnd = (
    e: Pick<PointerGestureEventLike, 'pointerId' | 'pointerType'>
  ): { handled: boolean; endedMode: ViewportGestureMode | null } => {
    if (middlePan && middlePan.pointerId === e.pointerId) {
      middlePan = null;
      return { handled: true, endedMode: 'middle-pan' };
    }

    if (e.pointerType === 'touch' || activeTouches.has(e.pointerId)) {
      activeTouches.delete(e.pointerId);
      if (
        pinch &&
        (!activeTouches.has(pinch.ids[0]) || !activeTouches.has(pinch.ids[1]))
      ) {
        pinch = null;
        return { handled: true, endedMode: 'pinch' };
      }
    }

    return { handled: false, endedMode: null };
  };

  const onWindowBlur = (): {
    hadActiveGesture: boolean;
    hadTouches: boolean;
  } => {
    const hadActiveGesture = middlePan !== null || pinch !== null;
    const hadTouches = activeTouches.size > 0;
    middlePan = null;
    pinch = null;
    activeTouches.clear();
    return { hadActiveGesture, hadTouches };
  };

  return {
    onPointerDownCapture,
    onPointerMove,
    onPointerEnd,
    onWindowBlur,
    isActive: () => middlePan !== null || pinch !== null,
    getMode: (): ViewportGestureMode | null =>
      middlePan ? 'middle-pan' : pinch ? 'pinch' : null,
    reset: () => {
      middlePan = null;
      pinch = null;
      activeTouches.clear();
    },
  };
}
