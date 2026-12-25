import type { FloorplanState } from '../store/state';
import type { FloorplanData } from './types';

export const NUDGE_UNDO_COALESCE_MS = 600;
export const NUDGE_STEP_CM = 1;
export const NUDGE_SHIFT_STEP_CM = 10;
export const ROTATE_STEP_DEG = 90;
export const ROTATE_SHIFT_STEP_DEG = 15;

export interface KeyboardEventLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
  preventDefault: () => void;
}

export interface KeyboardShortcutControllerOptions {
  getState: () => FloorplanState;
  now?: () => number;
  hasOpenDialog?: () => boolean;
  hasOtherOpenDialog?: () => boolean;
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: unknown;
    isContentEditable?: unknown;
    closest?: (selector: string) => unknown;
  };
  if (typeof el.tagName === 'string') {
    const tag = el.tagName.toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      return true;
    }
  }
  if (el.isContentEditable === true) {
    return true;
  }
  if (typeof el.closest === 'function') {
    if (el.closest('[contenteditable="true"]')) return true;
  }
  return false;
}

export function defaultHasOpenDialog(): boolean {
  if (typeof document === 'undefined') return false;
  return document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;
}

export function defaultHasOtherOpenDialog(): boolean {
  if (typeof document === 'undefined') return false;
  const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
  for (const el of Array.from(dialogs)) {
    if (el.getAttribute('data-dialog') !== 'keyboard-shortcuts') {
      return true;
    }
  }
  return false;
}

function getSelectedFurnitureIds(state: FloorplanState): string[] {
  if (state.selectedType !== 'furniture') return [];
  if (state.selectedIds.length > 0) return state.selectedIds;
  return state.selectedId ? [state.selectedId] : [];
}

function getSelectionNudgeKey(state: FloorplanState): string | null {
  if (state.selectedType === 'furniture') {
    const ids = getSelectedFurnitureIds(state);
    return ids.length > 0 ? `furniture:${ids.join(',')}` : null;
  }
  if (state.selectedType === 'rug' && state.selectedId) {
    return `rug:${state.selectedId}`;
  }
  if (state.selectedType === 'stair' && state.selectedId) {
    return `stair:${state.selectedId}`;
  }
  return null;
}

export function createKeyboardShortcutController(
  options: KeyboardShortcutControllerOptions
) {
  const {
    getState,
    now = () => Date.now(),
    hasOpenDialog = defaultHasOpenDialog,
  } = options;

  let lastNudgeTimeMs: number | null = null;
  let lastNudgeKey: string | null = null;
  let lastUndoHead: FloorplanData | undefined = undefined;

  const resetNudgeSession = () => {
    lastNudgeTimeMs = null;
    lastNudgeKey = null;
    lastUndoHead = undefined;
  };

  const handleKeyDown = (e: KeyboardEventLike): boolean => {
    if (isEditableElement(e.target)) {
      return false;
    }

    const state = getState();

    // Help / Shortcuts dialog toggle: `?` closes the help dialog when specifically it is open,
    // and remains a no-op when any other dialog is open.
    if (e.key === '?' || (e.shiftKey && e.key === '/')) {
      if (state.showKeyboardShortcuts) {
        const otherDialogOpen = options.hasOtherOpenDialog
          ? options.hasOtherOpenDialog()
          : options.hasOpenDialog
          ? false
          : defaultHasOtherOpenDialog();
        if (otherDialogOpen) {
          return false;
        }
        e.preventDefault();
        resetNudgeSession();
        state.setShowKeyboardShortcuts(false);
        return true;
      }
      if (hasOpenDialog()) {
        return false;
      }
      e.preventDefault();
      resetNudgeSession();
      state.toggleKeyboardShortcuts();
      return true;
    }

    if (hasOpenDialog()) {
      return false;
    }

    // Undo / Redo
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      resetNudgeSession();
      if (e.shiftKey) {
        state.redo();
      } else {
        state.undo();
      }
      return true;
    }

    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'y' || e.key === 'Y')) {
      e.preventDefault();
      resetNudgeSession();
      state.redo();
      return true;
    }

    // Delete / Backspace
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (state.activeTool !== 'select') return false;
      if (!state.selectedId || !state.selectedType) return false;
      e.preventDefault();
      resetNudgeSession();
      if (state.selectedType === 'furniture') {
        if (state.selectedIds.length > 1) {
          state.removeSelectedFurniture(state.selectedIds);
        } else {
          state.removeFurniture(state.selectedId);
        }
      } else if (state.selectedType === 'opening') {
        state.removeOpening(state.selectedId);
      } else if (state.selectedType === 'wall') {
        state.removeWall(state.selectedId);
      } else if (state.selectedType === 'corner') {
        state.removeCorner(state.selectedId);
      } else if (state.selectedType === 'rug') {
        state.removeRug(state.selectedId);
      } else if (state.selectedType === 'stair') {
        state.removeStair(state.selectedId);
      } else if (state.selectedType === 'fixture') {
        state.removeFixture(state.selectedId);
      }
      return true;
    }

    // Escape
    if (e.key === 'Escape') {
      if (state.activeTool !== 'calibrate-scale') {
        resetNudgeSession();
        if (state.activeTool !== 'select') {
          state.setActiveTool('select');
          return true;
        } else if (state.selectedId) {
          state.selectEntity(null, null);
          return true;
        }
      }
      return false;
    }

    // Object manipulation shortcuts are disabled in first-person camera mode while 3D is visible (arrows walk there)
    if (state.cameraPreset === 'first-person' && state.viewMode !== '2d') {
      return false;
    }

    // Ctrl/Cmd + D: Duplicate selected furniture (single or group)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'd' || e.key === 'D')) {
      const ids = getSelectedFurnitureIds(state);
      if (ids.length === 0) return false;
      e.preventDefault();
      resetNudgeSession();
      state.duplicateFurniture(ids);
      return true;
    }

    // R / Shift+R: Rotate selection (90° / 15°); ignore with Ctrl/Cmd/Alt (e.g., Ctrl+R browser reload)
    if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'r' || e.key === 'R')) {
      const deltaDeg = e.shiftKey ? ROTATE_SHIFT_STEP_DEG : ROTATE_STEP_DEG;
      if (state.selectedType === 'furniture') {
        const ids = getSelectedFurnitureIds(state);
        if (ids.length === 0) return false;
        e.preventDefault();
        resetNudgeSession();
        state.rotateSelectedFurniture(ids, deltaDeg);
        return true;
      }
      if (state.selectedType === 'rug' && state.selectedId) {
        const rug = state.rugs.find((r) => r.id === state.selectedId);
        if (!rug) return false;
        e.preventDefault();
        resetNudgeSession();
        state.updateRug(rug.id, {
          rotationYDeg: (rug.rotationYDeg ?? 0) + deltaDeg,
        });
        return true;
      }
      if (state.selectedType === 'stair' && state.selectedId) {
        const stair = state.stairs.find((s) => s.id === state.selectedId);
        if (!stair) return false;
        e.preventDefault();
        resetNudgeSession();
        state.updateStair(stair.id, {
          rotationYDeg: stair.rotationYDeg + deltaDeg,
        });
        return true;
      }
      return false;
    }

    // Arrow keys: Move selected furniture (single or group), rug, or stair by 1 cm (10 cm with Shift), no snapping
    if (
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      (e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown')
    ) {
      const selectionKey = getSelectionNudgeKey(state);
      if (!selectionKey) return false;

      const step = e.shiftKey ? NUDGE_SHIFT_STEP_CM : NUDGE_STEP_CM;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dz = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;

      const nowMs = now();
      const currentUndoHead = state.undoStack[state.undoStack.length - 1];
      const isContinuation =
        lastNudgeTimeMs !== null &&
        lastNudgeKey === selectionKey &&
        lastUndoHead === currentUndoHead &&
        nowMs - lastNudgeTimeMs < NUDGE_UNDO_COALESCE_MS;

      if (state.selectedType === 'furniture') {
        const ids = getSelectedFurnitureIds(state);
        if (ids.length === 0) return false;
        e.preventDefault();
        if (!isContinuation) {
          state.pushUndoSnapshot();
        }
        state.moveSelectedFurniture(ids, dx, dz, { recordHistory: false });
      } else if (state.selectedType === 'rug' && state.selectedId) {
        const rug = state.rugs.find((r) => r.id === state.selectedId);
        if (!rug) return false;
        e.preventDefault();
        if (!isContinuation) {
          state.pushUndoSnapshot();
        }
        state.moveRug(rug.id, rug.x + dx, rug.z + dz, { recordHistory: false });
      } else if (state.selectedType === 'stair' && state.selectedId) {
        const stair = state.stairs.find((s) => s.id === state.selectedId);
        if (!stair) return false;
        e.preventDefault();
        if (!isContinuation) {
          state.pushUndoSnapshot();
        }
        state.moveStair(stair.id, stair.x + dx, stair.z + dz, {
          recordHistory: false,
        });
      } else {
        return false;
      }

      const afterState = getState();
      lastNudgeTimeMs = nowMs;
      lastNudgeKey = selectionKey;
      lastUndoHead = afterState.undoStack[afterState.undoStack.length - 1];
      return true;
    }

    return false;
  };

  return {
    handleKeyDown,
    resetNudgeSession,
  };
}
