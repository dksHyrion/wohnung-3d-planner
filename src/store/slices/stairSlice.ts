import { normalizeDeg360 } from '../../core/geometry2d';
import type { Staircase } from '../../core/types';
import type { StoreDeps } from '../deps';
import type { FloorplanState } from '../state';

export type StairActions = Pick<
  FloorplanState,
  'addStair' | 'updateStair' | 'moveStair' | 'removeStair'
>;

export function createStairSlice(deps: StoreDeps): StairActions {
  const { get, setWithCollisions, generateId } = deps;

  return {
    addStair: (stair) => {
      const state = get();
      let fromLevelId = stair?.fromLevelId ?? state.activeLevelId;
      let toLevelId = stair?.toLevelId;

      if (!toLevelId) {
        const baseLevel = state.levels.find((l) => l.id === fromLevelId);
        const nextAbove = baseLevel
          ? state.levels
              .filter((l) => l.index > baseLevel.index)
              .sort((a, b) => a.index - b.index)[0]
          : undefined;
        if (nextAbove) {
          toLevelId = nextAbove.id;
        } else {
          const nextBelow = baseLevel
            ? state.levels
                .filter((l) => l.index < baseLevel.index)
                .sort((a, b) => b.index - a.index)[0]
            : undefined;
          if (nextBelow && baseLevel) {
            fromLevelId = nextBelow.id;
            toLevelId = baseLevel.id;
          } else {
            toLevelId = fromLevelId;
          }
        }
      }

      const id = generateId('stair');
      const newStair: Staircase = {
        id,
        fromLevelId,
        toLevelId,
        type: stair?.type ?? 'straight',
        x: Number((Number.isFinite(stair?.x) ? stair!.x! : 200).toFixed(2)),
        z: Number((Number.isFinite(stair?.z) ? stair!.z! : 200).toFixed(2)),
        rotationYDeg: Number(
          ((((Number.isFinite(stair?.rotationYDeg) ? stair!.rotationYDeg! : 0) % 360) + 360) %
            360).toFixed(1)
        ),
        widthCm: Math.max(60, Number.isFinite(stair?.widthCm) ? stair!.widthCm! : 100),
        treadDepthCm: Math.max(
          18,
          Number.isFinite(stair?.treadDepthCm) ? stair!.treadDepthCm! : 27
        ),
        ...(stair?.riserCount !== undefined && Number.isFinite(stair.riserCount)
          ? { riserCount: Math.max(3, Math.round(stair.riserCount)) }
          : {}),
        ...(stair?.turnDirection ? { turnDirection: stair.turnDirection } : {}),
        ...(stair?.landingLengthCm !== undefined &&
        Number.isFinite(stair.landingLengthCm)
          ? { landingLengthCm: Math.max(60, stair.landingLengthCm) }
          : {}),
        hasRailing: stair?.hasRailing ?? true,
        ...(stair?.color ? { color: stair.color } : {}),
      };

      const stairs = [...state.stairs, newStair];
      setWithCollisions({
        stairs,
        selectedId: id,
        selectedType: 'stair',
      });
      return id;
    },

    updateStair: (stairId, patch) => {
      const state = get();
      if (!state.stairs.some((s) => s.id === stairId)) return;
      const stairs = state.stairs.map((s) => {
        if (s.id !== stairId) return s;
        const next: Staircase = {
          ...s,
          ...patch,
          widthCm:
            patch.widthCm !== undefined && Number.isFinite(patch.widthCm)
              ? Math.max(60, patch.widthCm)
              : s.widthCm,
          treadDepthCm:
            patch.treadDepthCm !== undefined && Number.isFinite(patch.treadDepthCm)
              ? Math.max(18, patch.treadDepthCm)
              : s.treadDepthCm,
          rotationYDeg:
            patch.rotationYDeg !== undefined && Number.isFinite(patch.rotationYDeg)
              ? Number(normalizeDeg360(patch.rotationYDeg).toFixed(1))
              : s.rotationYDeg,
        };

        if ('riserCount' in patch) {
          if (patch.riserCount === undefined) {
            delete next.riserCount;
          } else if (Number.isFinite(patch.riserCount)) {
            next.riserCount = Math.max(3, Math.round(patch.riserCount));
          } else if (s.riserCount !== undefined) {
            next.riserCount = s.riserCount;
          } else {
            delete next.riserCount;
          }
        }

        if ('landingLengthCm' in patch) {
          if (patch.landingLengthCm === undefined) {
            delete next.landingLengthCm;
          } else if (Number.isFinite(patch.landingLengthCm)) {
            next.landingLengthCm = Math.max(60, patch.landingLengthCm);
          } else if (s.landingLengthCm !== undefined) {
            next.landingLengthCm = s.landingLengthCm;
          } else {
            delete next.landingLengthCm;
          }
        }

        if ('turnDirection' in patch && patch.turnDirection === undefined) {
          delete next.turnDirection;
        }
        if ('hasRailing' in patch && patch.hasRailing === undefined) {
          delete next.hasRailing;
        }
        if ('color' in patch && patch.color === undefined) {
          delete next.color;
        }

        return next;
      });
      setWithCollisions({ stairs });
    },

    moveStair: (stairId, x, z, options) => {
      const recordHistory = options?.recordHistory ?? true;
      const state = get();
      const stairs = state.stairs.map((s) => {
        if (s.id !== stairId) return s;
        return {
          ...s,
          x: Number(x.toFixed(2)),
          z: Number(z.toFixed(2)),
        };
      });
      setWithCollisions({ stairs }, recordHistory);
    },

    removeStair: (stairId) => {
      const state = get();
      const stairs = state.stairs.filter((s) => s.id !== stairId);
      const isSelected = state.selectedType === 'stair' && state.selectedId === stairId;
      setWithCollisions({
        stairs,
        ...(isSelected ? { selectedId: null, selectedType: null } : {}),
      });
    },
  };
}
