import type { ViewMode } from './types';

export const SCENE3D_READY_TIMEOUT_MS = 20_000;

let scene3dReady = false;
const readyWaiters = new Set<() => void>();

export function isScene3DReady(): boolean {
  return scene3dReady;
}

export function markScene3DReady(ready: boolean): void {
  scene3dReady = ready;
  if (!ready || readyWaiters.size === 0) return;
  const pending = Array.from(readyWaiters);
  readyWaiters.clear();
  for (const resolve of pending) {
    resolve();
  }
}

export function whenScene3DReady(
  timeoutMs: number = SCENE3D_READY_TIMEOUT_MS
): Promise<boolean> {
  if (scene3dReady) return Promise.resolve(true);
  if (timeoutMs <= 0) return Promise.resolve(false);

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const onReady = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      readyWaiters.delete(onReady);
      resolve(false);
    }, timeoutMs);
    readyWaiters.add(onReady);
  });
}

export async function runWhen3DSceneReady(options: {
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  onReady: () => void;
  waitForReady?: (timeoutMs: number) => Promise<boolean>;
  timeoutMs?: number;
}): Promise<boolean> {
  const wait = options.waitForReady ?? whenScene3DReady;
  const timeoutMs = options.timeoutMs ?? SCENE3D_READY_TIMEOUT_MS;
  if (options.viewMode === '2d') {
    options.setViewMode('3d-persp');
  }
  const ready = await wait(timeoutMs);
  if (!ready) return false;
  options.onReady();
  return true;
}
