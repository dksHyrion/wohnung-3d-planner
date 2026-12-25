import { PRESET_FLOORPLANS } from './presets';
import { normalizeLevels } from './levels';
import { backgroundImageForExport } from './overlayImageStore';
import type {
  AreaRug,
  BackgroundImageOverlay,
  BuildingLevel,
  Corner,
  FloorplanData,
  FurnitureItem,
  LayoutVariant,
  RoofSlope,
  RoomLabel,
  Staircase,
  Wall,
  WallFixture,
  WallOpening,
} from './types';

export const CUSTOM_PRESET_VALUE = '__custom__';

export interface PlanMatchableState {
  levels?: BuildingLevel[];
  stairs?: Staircase[];
  corners: Corner[];
  walls: Wall[];
  openings: WallOpening[];
  furniture: FurnitureItem[];
  rugs?: AreaRug[];
  roomLabels?: RoomLabel[];
  roofSlopes?: RoofSlope[];
  fixtures?: WallFixture[];
  layoutVariants?: LayoutVariant[];
  variants?: LayoutVariant[];
  activeVariantId?: string | null;
  backgroundImage?: BackgroundImageOverlay | null;
}

interface PresetSignature {
  key: string;
  wallCount: number;
  cornerCount: number;
  openingCount: number;
  furnitureCount: number;
  rugCount: number;
  stairCount: number;
  levelCount: number;
  fixtureCount: number;
  roofSlopeCount: number;
  roomLabelCount: number;
  variantCount: number;
  hasBackgroundImage: boolean;
  canonicalJson: string;
}

function serializeCanonicalPlan(state: PlanMatchableState): string {
  const normalizedLevels = normalizeLevels(state.levels);
  return JSON.stringify({
    levels: normalizedLevels,
    stairs: state.stairs ?? [],
    corners: state.corners,
    walls: state.walls,
    openings: state.openings,
    furniture: state.furniture,
    rugs: state.rugs ?? [],
    roomLabels: state.roomLabels ?? [],
    roofSlopes: state.roofSlopes ?? [],
    fixtures: state.fixtures ?? [],
    variants: state.layoutVariants ?? state.variants ?? [],
    activeVariantId: state.activeVariantId ?? null,
    backgroundImage: backgroundImageForExport(state.backgroundImage),
  });
}

let cachedPresetSignatures: PresetSignature[] | null = null;

function getPresetSignatures(): PresetSignature[] {
  if (cachedPresetSignatures) return cachedPresetSignatures;
  cachedPresetSignatures = Object.entries(PRESET_FLOORPLANS).map(([key, preset]) => {
    const data: FloorplanData = preset.data;
    const levels = normalizeLevels(data.levels);
    return {
      key,
      wallCount: data.walls.length,
      cornerCount: data.corners.length,
      openingCount: data.openings.length,
      furnitureCount: data.furniture.length,
      rugCount: (data.rugs ?? []).length,
      stairCount: (data.stairs ?? []).length,
      levelCount: levels.length,
      fixtureCount: (data.fixtures ?? []).length,
      roofSlopeCount: (data.roofSlopes ?? []).length,
      roomLabelCount: (data.roomLabels ?? []).length,
      variantCount: (data.variants ?? []).length,
      hasBackgroundImage: Boolean(backgroundImageForExport(data.backgroundImage)),
      canonicalJson: serializeCanonicalPlan(data),
    };
  });
  return cachedPresetSignatures;
}

/**
 * Returns the preset key if the given plan state exactly matches an unmodified preset,
 * or null if it has been edited or is a custom plan.
 * Uses fast count pre-filtering so drag updates on custom plans stay O(1) without serializing.
 */
export function detectMatchingPresetKey(state: PlanMatchableState): string | null {
  const wallCount = state.walls.length;
  const cornerCount = state.corners.length;
  const openingCount = state.openings.length;
  const furnitureCount = state.furniture.length;
  const rugCount = (state.rugs ?? []).length;
  const stairCount = (state.stairs ?? []).length;
  const levelCount = state.levels ? state.levels.length : 1;
  const fixtureCount = (state.fixtures ?? []).length;
  const roofSlopeCount = (state.roofSlopes ?? []).length;
  const roomLabelCount = (state.roomLabels ?? []).length;
  const variantCount = (state.layoutVariants ?? state.variants ?? []).length;
  const hasBackgroundImage = Boolean(backgroundImageForExport(state.backgroundImage));

  const candidates = getPresetSignatures().filter(
    (sig) =>
      sig.wallCount === wallCount &&
      sig.cornerCount === cornerCount &&
      sig.openingCount === openingCount &&
      sig.furnitureCount === furnitureCount &&
      sig.rugCount === rugCount &&
      sig.stairCount === stairCount &&
      sig.levelCount === levelCount &&
      sig.fixtureCount === fixtureCount &&
      sig.roofSlopeCount === roofSlopeCount &&
      sig.roomLabelCount === roomLabelCount &&
      sig.variantCount === variantCount &&
      sig.hasBackgroundImage === hasBackgroundImage
  );

  if (candidates.length === 0) return null;

  const currentJson = serializeCanonicalPlan(state);
  for (const candidate of candidates) {
    if (candidate.canonicalJson === currentJson) {
      return candidate.key;
    }
  }
  return null;
}

export function isPlanEmpty(state: PlanMatchableState): boolean {
  return (
    state.walls.length === 0 &&
    state.corners.length === 0 &&
    state.openings.length === 0 &&
    state.furniture.length === 0 &&
    (state.rugs ?? []).length === 0 &&
    (state.stairs ?? []).length === 0 &&
    (state.roomLabels ?? []).length === 0 &&
    (state.roofSlopes ?? []).length === 0 &&
    (state.fixtures ?? []).length === 0 &&
    (state.layoutVariants ?? state.variants ?? []).length === 0 &&
    normalizeLevels(state.levels).length <= 1 &&
    !state.backgroundImage
  );
}

/**
 * True when switching to a preset would replace user work (plan is neither empty
 * nor an unmodified preset).
 */
export function shouldConfirmPresetSwitch(state: PlanMatchableState): boolean {
  if (isPlanEmpty(state)) return false;
  return detectMatchingPresetKey(state) === null;
}
