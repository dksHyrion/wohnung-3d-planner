import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import {
  useFloorplanStore,
  type CameraPreset,
} from '../../store/useFloorplanStore';
import { openingIsWalkthrough } from '../../core/doorLeaf';
import { scopeFloorplanToLevel } from '../../core/levels';
import {
  applyRoomLabels,
  computeFloorPolygons,
  getWallGeometry,
} from '../../core/wallMath';
import {
  DEFAULT_WALK_SPEED_CM_PER_SEC,
  stepFirstPersonWalk,
} from '../../core/walkAndSightlines';
import type { Corner, Wall, WallOpening } from '../../core/types';
import type { OrbitControlsLike } from './SceneControllers3D';

export interface FirstPersonViewpoint {
  cameraPosition: [number, number, number];
  targetPosition: [number, number, number];
}

export interface FitCameraBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
}

export interface FitCameraInput {
  bounds: FitCameraBounds;
  viewportWidth: number;
  viewportHeight: number;
  preset: Exclude<CameraPreset, 'first-person'>;
  projection: 'orthographic' | 'perspective';
  fovDeg?: number;
  marginRatio?: number;
}

export interface FitCameraResult {
  position: [number, number, number];
  target: [number, number, number];
  zoom: number;
  distance: number;
}

function getPresetDirection(
  preset: Exclude<CameraPreset, 'first-person'>
): { x: number; y: number; z: number } {
  if (preset === 'top-down') {
    const len = Math.hypot(0, 1, 0.0001);
    return { x: 0, y: 1 / len, z: 0.0001 / len };
  }
  const elevDeg = preset === 'axonometric' ? 65 : 45;
  const elevRad = (elevDeg * Math.PI) / 180;
  const cosE = Math.cos(elevRad);
  const sinE = Math.sin(elevRad);
  const horiz = cosE * Math.SQRT1_2;
  return { x: horiz, y: sinE, z: horiz };
}

/**
 * Pure camera framing calculation that fits a 3D axis-aligned bounding box
 * (active floor footprint + wall height) inside the viewport with ~marginRatio
 * border on each side. Uses `zoom` for orthographic cameras and `distance`
 * for perspective cameras (exact 8-corner frustum fit).
 */
export function computeFitCameraView(input: FitCameraInput): FitCameraResult {
  const margin = Math.max(0, Math.min(0.45, input.marginRatio ?? 0.08));
  const usable = 1 - 2 * margin;
  const safeW = Math.max(1, input.viewportWidth);
  const safeH = Math.max(1, input.viewportHeight);

  const { minX, maxX, minZ, maxZ, minY, maxY } = input.bounds;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const cz = (minZ + maxZ) / 2;
  const hx = Math.max(1, (maxX - minX) / 2);
  const hy = Math.max(1, (maxY - minY) / 2);
  const hz = Math.max(1, (maxZ - minZ) / 2);

  const dir = getPresetDirection(input.preset);
  // Camera forward points from camera toward target (-dir)
  const fx = -dir.x;
  const fy = -dir.y;
  const fz = -dir.z;

  // Orthonormal camera basis matching THREE.Matrix4.lookAt(eye, target, up)
  const useNorthUp = Math.abs(fy) > 0.999;
  const upX = 0;
  const upY = useNorthUp ? 0 : 1;
  const upZ = useNorthUp ? -1 : 0;

  // right = normalize(cross(forward, worldUp))
  const rRawX = fy * upZ - fz * upY;
  const rRawY = fz * upX - fx * upZ;
  const rRawZ = fx * upY - fy * upX;
  const rLen = Math.hypot(rRawX, rRawY, rRawZ) || 1;
  const rightX = rRawX / rLen;
  const rightY = rRawY / rLen;
  const rightZ = rRawZ / rLen;

  // camUp = cross(right, forward)
  const uRawX = rightY * fz - rightZ * fy;
  const uRawY = rightZ * fx - rightX * fz;
  const uRawZ = rightX * fy - rightY * fx;
  const uLen = Math.hypot(uRawX, uRawY, uRawZ) || 1;
  const camUpX = uRawX / uLen;
  const camUpY = uRawY / uLen;
  const camUpZ = uRawZ / uLen;

  let zoom = 1;
  let distance = 1200;

  if (input.projection === 'orthographic') {
    const projHalfW =
      Math.abs(rightX) * hx + Math.abs(rightY) * hy + Math.abs(rightZ) * hz;
    const projHalfH =
      Math.abs(camUpX) * hx + Math.abs(camUpY) * hy + Math.abs(camUpZ) * hz;
    const projHalfD =
      Math.abs(dir.x) * hx + Math.abs(dir.y) * hy + Math.abs(dir.z) * hz;

    const zoomX = (safeW * usable) / (2 * Math.max(1, projHalfW));
    const zoomY = (safeH * usable) / (2 * Math.max(1, projHalfH));
    zoom = Math.max(0.02, Math.min(10, Math.min(zoomX, zoomY)));
    distance = Math.max(800, projHalfD + 800);
  } else {
    const fovDeg = input.fovDeg ?? 42;
    const halfFovYRad = ((fovDeg * Math.PI) / 180) / 2;
    const tanHalfFovY = Math.max(1e-4, Math.tan(halfFovYRad));
    const aspect = safeW / safeH;
    const tanHalfFovX = Math.max(1e-4, tanHalfFovY * aspect);

    let requiredDistance = 120;
    for (const sx of [-1, 1] as const) {
      for (const sy of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          const rx = sx * hx;
          const ry = sy * hy;
          const rz = sz * hz;
          const u = rx * rightX + ry * rightY + rz * rightZ;
          const v = rx * camUpX + ry * camUpY + rz * camUpZ;
          const w = rx * dir.x + ry * dir.y + rz * dir.z;
          const reqX = w + Math.abs(u) / (tanHalfFovX * usable);
          const reqY = w + Math.abs(v) / (tanHalfFovY * usable);
          if (reqX > requiredDistance) requiredDistance = reqX;
          if (reqY > requiredDistance) requiredDistance = reqY;
        }
      }
    }
    distance = requiredDistance;
    zoom = 1;
  }

  return {
    position: [
      cx + dir.x * distance,
      cy + dir.y * distance,
      cz + dir.z * distance,
    ],
    target: [cx, cy, cz],
    zoom,
    distance,
  };
}

export function computeFirstPersonViewpoint(
  corners: Corner[],
  walls: Wall[],
  openings: WallOpening[],
  roomBounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    cx: number;
    cz: number;
  },
  eyeLevelCm: number = 170,
  focusPoint?: { x: number; z: number } | null,
  elevationCm: number = 0
): FirstPersonViewpoint {
  const worldEyeY = elevationCm + eyeLevelCm;
  const targetCenter = focusPoint ?? { x: roomBounds.cx, z: roomBounds.cz };
  const doors = openings.filter((o) => openingIsWalkthrough(o.type));
  const cornerMap = new Map<string, Corner>(corners.map((c) => [c.id, c]));
  const wallMap = new Map<string, Wall>(walls.map((w) => [w.id, w]));

  const doorCandidates: {
    standX: number;
    standZ: number;
    distToTarget: number;
  }[] = [];

  for (const door of doors) {
    const wall = wallMap.get(door.wallId);
    if (!wall) continue;
    const start = cornerMap.get(wall.startCornerId);
    const end = cornerMap.get(wall.endCornerId);
    if (!start || !end) continue;
    const geom = getWallGeometry(start, end);
    if (geom.lengthCm < 1) continue;

    const doorCenterAlongWall = door.offsetFromStartCm + door.widthCm / 2;
    const ratio = Math.max(0, Math.min(1, doorCenterAlongWall / geom.lengthCm));
    const doorX = start.x + (end.x - start.x) * ratio;
    const doorZ = start.z + (end.z - start.z) * ratio;

    const toCenterX = targetCenter.x - doorX;
    const toCenterZ = targetCenter.z - doorZ;
    const inwardSign =
      toCenterX * geom.normal.x + toCenterZ * geom.normal.z >= 0 ? 1 : -1;
    const inwardNx = geom.normal.x * inwardSign;
    const inwardNz = geom.normal.z * inwardSign;

    const standX = doorX + inwardNx * 80;
    const standZ = doorZ + inwardNz * 80;

    if (!focusPoint) {
      return {
        cameraPosition: [standX, worldEyeY, standZ],
        targetPosition: [roomBounds.cx, worldEyeY, roomBounds.cz],
      };
    }

    doorCandidates.push({
      standX,
      standZ,
      distToTarget: Math.hypot(standX - targetCenter.x, standZ - targetCenter.z),
    });
  }

  if (focusPoint && doorCandidates.length > 0) {
    doorCandidates.sort((a, b) => a.distToTarget - b.distToTarget);
    const best = doorCandidates[0];
    return {
      cameraPosition: [best.standX, worldEyeY, best.standZ],
      targetPosition: [targetCenter.x, worldEyeY, targetCenter.z],
    };
  }

  const standX = focusPoint ? targetCenter.x - 140 : roomBounds.minX + 80;
  const standZ = targetCenter.z;
  return {
    cameraPosition: [standX, worldEyeY, standZ],
    targetPosition: [targetCenter.x, worldEyeY, targetCenter.z],
  };
}

export const CameraController: React.FC<{
  roomBounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    cx: number;
    cz: number;
  };
}> = ({ roomBounds }) => {
  const { camera, controls, invalidate, size } = useThree();
  const levels = useFloorplanStore((s) => s.levels);
  const activeLevelId = useFloorplanStore((s) => s.activeLevelId);
  const cameraPreset = useFloorplanStore((s) => s.cameraPreset);
  const cameraPresetNonce = useFloorplanStore((s) => s.cameraPresetNonce);
  const cameraEyeLevelCm = useFloorplanStore((s) => s.cameraEyeLevelCm);
  const corners = useFloorplanStore((s) => s.corners);
  const walls = useFloorplanStore((s) => s.walls);
  const roomLabels = useFloorplanStore((s) => s.roomLabels);
  const openings = useFloorplanStore((s) => s.openings);
  const furniture = useFloorplanStore((s) => s.furniture);
  const selectedId = useFloorplanStore((s) => s.selectedId);
  const selectedType = useFloorplanStore((s) => s.selectedType);
  const viewMode = useFloorplanStore((s) => s.viewMode);
  const setViewMode = useFloorplanStore((s) => s.setViewMode);
  const undoStack = useFloorplanStore((s) => s.undoStack);
  const redoStack = useFloorplanStore((s) => s.redoStack);

  const activeLevel = useMemo(
    () =>
      levels.find((l) => l.id === activeLevelId) ??
      levels[0] ?? {
        id: 'level-0',
        name: 'EG',
        index: 0,
        elevationCm: 0,
        ceilingHeightCm: 250,
        slabThicknessCm: 20,
      },
    [levels, activeLevelId]
  );
  const levelElevationCm = activeLevel.elevationCm;

  const scoped = useMemo(
    () =>
      scopeFloorplanToLevel(
        { corners, walls, openings, furniture, roomLabels },
        activeLevel.id
      ),
    [corners, walls, openings, furniture, roomLabels, activeLevel.id]
  );

  const maxWallHeightCm = useMemo(
    () =>
      scoped.walls.length > 0
        ? Math.max(...scoped.walls.map((w) => w.heightCm))
        : activeLevel.ceilingHeightCm,
    [scoped.walls, activeLevel.ceilingHeightCm]
  );

  // Derive bounds directly from the current store snapshot so async plan loads
  // (e.g. shared URL / plan file / return to own plan) never frame stale parent props.
  const effectiveRoomBounds = useMemo(() => {
    const boundCorners = scoped.corners.length > 0 ? scoped.corners : corners;
    if (boundCorners.length === 0) return roomBounds;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const c of boundCorners) {
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.z < minZ) minZ = c.z;
      if (c.z > maxZ) maxZ = c.z;
    }
    return {
      minX,
      maxX,
      minZ,
      maxZ,
      cx: (minX + maxX) / 2,
      cz: (minZ + maxZ) / 2,
    };
  }, [scoped.corners, corners, roomBounds]);

  const hasInitialFitRef = useRef(false);
  const lastNonceRef = useRef(0);
  const lastEyeLevelRef = useRef(cameraEyeLevelCm);
  const lastViewModeRef = useRef(viewMode);
  const lastCameraRef = useRef(camera);
  const lastActiveLevelIdRef = useRef(activeLevel.id);
  const lastElevationRef = useRef(levelElevationCm);
  const pendingResizeFitRef = useRef(false);
  const pendingResizeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSizeRef = useRef<{ width: number; height: number }>({
    width: size?.width ?? 0,
    height: size?.height ?? 0,
  });
  const prevPlanRef = useRef({
    levels,
    corners,
    walls,
    openings,
    furniture,
    undoStack,
    redoStack,
  });

  const pressedKeysRef = useRef<Set<string>>(new Set());
  const transitionRef = useRef<{
    active: boolean;
    goalPos: THREE.Vector3;
    goalTarget: THREE.Vector3;
    goalZoom: number | null;
  }>({
    active: false,
    goalPos: new THREE.Vector3(),
    goalTarget: new THREE.Vector3(),
    goalZoom: null,
  });

  useEffect(() => {
    return () => {
      if (pendingResizeTimerRef.current !== null) {
        clearTimeout(pendingResizeTimerRef.current);
        pendingResizeTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (cameraPreset !== 'first-person') {
      pressedKeysRef.current.clear();
      return;
    }

    const WALK_KEYS = new Set([
      'w',
      'a',
      's',
      'd',
      'arrowup',
      'arrowdown',
      'arrowleft',
      'arrowright',
    ]);

    const handleKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl &&
        (targetEl.tagName === 'INPUT' ||
          targetEl.tagName === 'TEXTAREA' ||
          targetEl.tagName === 'SELECT')
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      if (!WALK_KEYS.has(k)) return;
      if (k.startsWith('arrow')) e.preventDefault();
      pressedKeysRef.current.add(k);
      transitionRef.current.active = false;
      invalidate();
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      pressedKeysRef.current.delete(e.key.toLowerCase());
    };

    const handleBlur = () => {
      pressedKeysRef.current.clear();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [cameraPreset, invalidate]);

  useEffect(() => {
    if (!controls || !('addEventListener' in controls)) return;
    const orbit = controls as unknown as OrbitControlsLike;
    const cancelTransition = () => {
      transitionRef.current.active = false;
      pendingResizeFitRef.current = false;
    };
    orbit.addEventListener('start', cancelTransition);
    return () => {
      orbit.removeEventListener('start', cancelTransition);
    };
  }, [controls]);

  useFrame((_, delta) => {
    if (cameraPreset === 'first-person' && pressedKeysRef.current.size > 0) {
      const keys = pressedKeysRef.current;
      const forwardInput =
        (keys.has('w') || keys.has('arrowup') ? 1 : 0) -
        (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
      const strafeInput =
        (keys.has('d') || keys.has('arrowright') ? 1 : 0) -
        (keys.has('a') || keys.has('arrowleft') ? 1 : 0);

      if (forwardInput !== 0 || strafeInput !== 0) {
        const worldEyeY = levelElevationCm + cameraEyeLevelCm;
        const orbit =
          controls && 'target' in controls
            ? (controls as unknown as OrbitControlsLike)
            : null;
        const currentTarget = orbit
          ? { x: orbit.target.x, y: orbit.target.y, z: orbit.target.z }
          : { x: effectiveRoomBounds.cx, y: worldEyeY, z: effectiveRoomBounds.cz };
        const stepCm = DEFAULT_WALK_SPEED_CM_PER_SEC * Math.min(delta, 0.1);
        const res = stepFirstPersonWalk({
          pos: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
          target: currentTarget,
          forwardInput,
          strafeInput,
          stepCm,
          eyeLevelCm: worldEyeY,
          corners: scoped.corners,
          walls: scoped.walls,
          openings: scoped.openings,
        });
        camera.position.set(res.pos.x, res.pos.y, res.pos.z);
        if (orbit) {
          orbit.target.set(res.target.x, res.target.y, res.target.z);
          orbit.update();
        } else {
          camera.lookAt(res.target.x, res.target.y, res.target.z);
        }
        camera.updateProjectionMatrix();
        invalidate();
      }
    }

    if (!transitionRef.current.active) return;
    const alpha = 1 - Math.exp(-9 * Math.min(delta, 0.1));
    camera.position.lerp(transitionRef.current.goalPos, alpha);
    if (controls && 'target' in controls) {
      const orbit = controls as unknown as OrbitControlsLike;
      orbit.target.lerp(transitionRef.current.goalTarget, alpha);
      orbit.update();
    } else {
      camera.lookAt(transitionRef.current.goalTarget);
    }
    const isOrtho =
      'isOrthographicCamera' in camera &&
      Boolean((camera as THREE.OrthographicCamera).isOrthographicCamera);
    if (isOrtho && transitionRef.current.goalZoom !== null) {
      const ortho = camera as THREE.OrthographicCamera;
      ortho.zoom = THREE.MathUtils.lerp(
        ortho.zoom,
        transitionRef.current.goalZoom,
        alpha
      );
    }
    camera.updateProjectionMatrix();

    const distPos = camera.position.distanceTo(transitionRef.current.goalPos);
    const zoomDiff =
      isOrtho && transitionRef.current.goalZoom !== null
        ? Math.abs(
            (camera as THREE.OrthographicCamera).zoom -
              transitionRef.current.goalZoom
          )
        : 0;
    if (distPos < 0.8 && zoomDiff < 0.002) {
      camera.position.copy(transitionRef.current.goalPos);
      if (isOrtho && transitionRef.current.goalZoom !== null) {
        (camera as THREE.OrthographicCamera).zoom =
          transitionRef.current.goalZoom;
      }
      if (controls && 'target' in controls) {
        const orbit = controls as unknown as OrbitControlsLike;
        orbit.target.copy(transitionRef.current.goalTarget);
        orbit.update();
      } else {
        camera.lookAt(transitionRef.current.goalTarget);
      }
      camera.updateProjectionMatrix();
      transitionRef.current.active = false;
    }
    invalidate();
  });

  useEffect(() => {
    const viewportWidth = size?.width ?? 0;
    const viewportHeight = size?.height ?? 0;
    const hasViewport = viewportWidth > 0 && viewportHeight > 0;
    const isOrtho =
      'isOrthographicCamera' in camera &&
      Boolean((camera as THREE.OrthographicCamera).isOrthographicCamera);
    const projection: 'orthographic' | 'perspective' = isOrtho
      ? 'orthographic'
      : 'perspective';
    const fovDeg =
      !isOrtho &&
      'fov' in camera &&
      typeof (camera as THREE.PerspectiveCamera).fov === 'number'
        ? (camera as THREE.PerspectiveCamera).fov
        : 42;

    const isFirstPerson = cameraPreset === 'first-person';
    const nonceChanged =
      cameraPresetNonce !== 0 && cameraPresetNonce !== lastNonceRef.current;
    const eyeLevelChanged =
      isFirstPerson && cameraEyeLevelCm !== lastEyeLevelRef.current;
    const viewModeChanged = viewMode !== lastViewModeRef.current;
    const cameraInstanceChanged = camera !== lastCameraRef.current;
    const levelChanged = activeLevel.id !== lastActiveLevelIdRef.current;
    const sizeChanged =
      viewportWidth !== lastSizeRef.current.width ||
      viewportHeight !== lastSizeRef.current.height;

    const prevPlan = prevPlanRef.current;
    const isUndoOrRedo =
      corners === prevPlan.undoStack[prevPlan.undoStack.length - 1]?.corners ||
      corners === prevPlan.redoStack[prevPlan.redoStack.length - 1]?.corners;
    const planReplaced =
      !isUndoOrRedo &&
      levels !== prevPlan.levels &&
      corners !== prevPlan.corners &&
      walls !== prevPlan.walls &&
      openings !== prevPlan.openings &&
      furniture !== prevPlan.furniture;

    const prevElevation = lastElevationRef.current;

    lastNonceRef.current = cameraPresetNonce;
    lastEyeLevelRef.current = cameraEyeLevelCm;
    lastViewModeRef.current = viewMode;
    lastCameraRef.current = camera;
    lastActiveLevelIdRef.current = activeLevel.id;
    lastElevationRef.current = levelElevationCm;
    lastSizeRef.current = { width: viewportWidth, height: viewportHeight };
    prevPlanRef.current = {
      levels,
      corners,
      walls,
      openings,
      furniture,
      undoStack,
      redoStack,
    };

    if (viewModeChanged) {
      pendingResizeFitRef.current = true;
      if (pendingResizeTimerRef.current !== null) {
        clearTimeout(pendingResizeTimerRef.current);
      }
      pendingResizeTimerRef.current = setTimeout(() => {
        pendingResizeFitRef.current = false;
        pendingResizeTimerRef.current = null;
      }, 300);
    }

    const needsInitialFit =
      !hasInitialFitRef.current && hasViewport && !isFirstPerson;
    const needsPostViewModeResizeFit =
      pendingResizeFitRef.current && sizeChanged && hasViewport && !isFirstPerson;
    if (needsPostViewModeResizeFit) {
      pendingResizeFitRef.current = false;
    }

    if (isFirstPerson) {
      if (!nonceChanged && !eyeLevelChanged && !levelChanged && !planReplaced) {
        if (levelElevationCm !== prevElevation) {
          const deltaY = levelElevationCm - prevElevation;
          camera.position.y += deltaY;
          if (controls && 'target' in controls) {
            const orbit = controls as unknown as OrbitControlsLike;
            orbit.target.y += deltaY;
            orbit.update();
          }
          if (transitionRef.current.active) {
            transitionRef.current.goalPos.y += deltaY;
            transitionRef.current.goalTarget.y += deltaY;
          }
          camera.updateProjectionMatrix();
          invalidate();
        }
        return;
      }
      if (viewMode !== '3d-persp') {
        setViewMode('3d-persp');
      }

      let focusPoint: { x: number; z: number } | null = null;
      if (selectedType === 'room' && selectedId) {
        const rooms = applyRoomLabels(
          computeFloorPolygons(scoped.corners, scoped.walls),
          scoped.roomLabels ?? []
        );
        const selRoom = rooms.find((r) => r.id === selectedId);
        if (selRoom) {
          focusPoint = { x: selRoom.centroid.x, z: selRoom.centroid.z };
        }
      } else if (selectedType === 'furniture' && selectedId) {
        const selFurn = scoped.furniture.find((f) => f.id === selectedId);
        if (selFurn) {
          focusPoint = { x: selFurn.x, z: selFurn.z };
        }
      }

      const vp = computeFirstPersonViewpoint(
        scoped.corners,
        scoped.walls,
        scoped.openings,
        effectiveRoomBounds,
        cameraEyeLevelCm,
        focusPoint,
        levelElevationCm
      );
      transitionRef.current.goalPos.set(
        vp.cameraPosition[0],
        vp.cameraPosition[1],
        vp.cameraPosition[2]
      );
      transitionRef.current.goalTarget.set(
        vp.targetPosition[0],
        vp.targetPosition[1],
        vp.targetPosition[2]
      );
      transitionRef.current.goalZoom = null;
      transitionRef.current.active = true;
      invalidate();
      return;
    }

    const activeBounds3D: FitCameraBounds = {
      minX: effectiveRoomBounds.minX,
      maxX: effectiveRoomBounds.maxX,
      minZ: effectiveRoomBounds.minZ,
      maxZ: effectiveRoomBounds.maxZ,
      minY: levelElevationCm,
      maxY: levelElevationCm + maxWallHeightCm,
    };

    const shouldImmediateFit =
      needsInitialFit ||
      planReplaced ||
      viewModeChanged ||
      cameraInstanceChanged ||
      needsPostViewModeResizeFit;

    if (shouldImmediateFit && hasViewport) {
      const pose = computeFitCameraView({
        bounds: activeBounds3D,
        viewportWidth,
        viewportHeight,
        preset: cameraPreset,
        projection,
        fovDeg,
      });
      camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
      if (isOrtho) {
        (camera as THREE.OrthographicCamera).zoom = pose.zoom;
      }
      if (controls && 'target' in controls) {
        const orbit = controls as unknown as OrbitControlsLike;
        orbit.target.set(pose.target[0], pose.target[1], pose.target[2]);
        orbit.update();
      } else {
        camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
      }
      camera.updateProjectionMatrix();
      transitionRef.current.active = false;
      hasInitialFitRef.current = true;
      invalidate();
      return;
    }

    if (nonceChanged) {
      if (hasViewport) {
        const pose = computeFitCameraView({
          bounds: activeBounds3D,
          viewportWidth,
          viewportHeight,
          preset: cameraPreset,
          projection,
          fovDeg,
        });
        transitionRef.current.goalPos.set(
          pose.position[0],
          pose.position[1],
          pose.position[2]
        );
        transitionRef.current.goalTarget.set(
          pose.target[0],
          pose.target[1],
          pose.target[2]
        );
        transitionRef.current.goalZoom = isOrtho ? pose.zoom : null;
        transitionRef.current.active = true;
        hasInitialFitRef.current = true;
        invalidate();
        return;
      }

      const span = Math.max(
        effectiveRoomBounds.maxX - effectiveRoomBounds.minX,
        effectiveRoomBounds.maxZ - effectiveRoomBounds.minZ,
        400
      );
      const targetX = effectiveRoomBounds.cx;
      const targetY = levelElevationCm + 35;
      const targetZ = effectiveRoomBounds.cz;
      let goalX = camera.position.x;
      let goalY = camera.position.y;
      let goalZ = camera.position.z;

      if (cameraPreset === 'axonometric') {
        const dHoriz = span * 0.95;
        const angleRad = (65 * Math.PI) / 180;
        const dy = dHoriz * Math.tan(angleRad);
        const dx = dHoriz * 0.7071;
        const dz = dHoriz * 0.7071;
        goalX = targetX + dx;
        goalY = levelElevationCm + dy;
        goalZ = targetZ + dz;
      } else if (cameraPreset === 'isometric') {
        const dHoriz = span * 1.1;
        const angleRad = (45 * Math.PI) / 180;
        const dy = dHoriz * Math.tan(angleRad);
        const dx = dHoriz * 0.7071;
        const dz = dHoriz * 0.7071;
        goalX = targetX + dx;
        goalY = levelElevationCm + dy;
        goalZ = targetZ + dz;
      } else if (cameraPreset === 'top-down') {
        const dy = span * 1.6;
        goalX = targetX;
        goalY = levelElevationCm + dy;
        goalZ = targetZ + 0.1;
      }

      transitionRef.current.goalPos.set(goalX, goalY, goalZ);
      transitionRef.current.goalTarget.set(targetX, targetY, targetZ);
      transitionRef.current.goalZoom = null;
      transitionRef.current.active = true;
      invalidate();
      return;
    }

    if (levelElevationCm !== prevElevation) {
      const deltaY = levelElevationCm - prevElevation;
      camera.position.y += deltaY;
      if (controls && 'target' in controls) {
        const orbit = controls as unknown as OrbitControlsLike;
        orbit.target.y += deltaY;
        orbit.update();
      }
      if (transitionRef.current.active) {
        transitionRef.current.goalPos.y += deltaY;
        transitionRef.current.goalTarget.y += deltaY;
      }
      camera.updateProjectionMatrix();
      invalidate();
    }
  }, [
    activeLevel.id,
    levelElevationCm,
    maxWallHeightCm,
    cameraPreset,
    cameraPresetNonce,
    cameraEyeLevelCm,
    levels,
    corners,
    walls,
    roomLabels,
    openings,
    furniture,
    scoped,
    selectedId,
    selectedType,
    viewMode,
    setViewMode,
    undoStack,
    redoStack,
    camera,
    controls,
    invalidate,
    effectiveRoomBounds,
    size?.width,
    size?.height,
  ]);

  return null;
};
