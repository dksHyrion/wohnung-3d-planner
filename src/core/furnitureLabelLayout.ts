import { normalizeDeg360 } from './geometry2d';
import type { FurnitureItem } from './types';

export const CHAR_WIDTH_FACTOR = 0.58;
export const MIN_LABEL_FONT_SIZE = 7;
export const MAX_LABEL_FONT_SIZE = 11;
export const MIN_VISIBLE_CHARS = 3;
export const NEAR_SQUARE_RATIO_LIMIT = 1.15;

export interface FurnitureLabelInput {
  name: string;
  widthCm: number;
  depthCm: number;
  heightCm: number;
  rotationYDeg: number;
  color: string;
  isSelected?: boolean;
  hasCollision?: boolean;
}

export interface FurnitureLabelLayout {
  visible: boolean;
  nameText: string | null;
  dimensionText: string | null;
  /** Screen-space SVG rotation angle in degrees, strictly in (-90, 90]. */
  rotationDeg: number;
  fontSize: number;
  dimensionFontSize: number;
  textColor: string;
  subTextColor: string;
  useStrokeOutline: boolean;
  strokeColor: string;
}

/**
 * Normalizes an SVG rotation angle (degrees) into (-90, 90] so labels are never upside down.
 */
export function normalizeLabelAngleDeg(angleDeg: number): number {
  let a = normalizeDeg360(angleDeg);
  if (a > 180) a -= 360;
  if (a > 90) a -= 180;
  else if (a <= -90) a += 180;
  if (Math.abs(a) < 1e-9) return 0;
  return Number(a.toFixed(2));
}

export function parseColorRgb(
  color: string
): { r: number; g: number; b: number } | null {
  const trimmed = color.trim();
  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(
    trimmed
  );
  if (hexMatch) {
    const hex = hexMatch[1];
    if (hex.length === 3 || hex.length === 4) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
      };
    }
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
    };
  }

  const rgbMatch =
    /^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)/i.exec(
      trimmed
    );
  if (rgbMatch) {
    return {
      r: Math.max(0, Math.min(255, Number(rgbMatch[1]))),
      g: Math.max(0, Math.min(255, Number(rgbMatch[2]))),
      b: Math.max(0, Math.min(255, Number(rgbMatch[3]))),
    };
  }

  return null;
}

/**
 * Relative sRGB luminance in [0, 1] per WCAG 2.1.
 */
export function computeRelativeLuminance(color: string): number {
  const rgb = parseColorRgb(color);
  if (!rgb) return 0;
  const toLinear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return (
    0.2126 * toLinear(rgb.r) +
    0.7152 * toLinear(rgb.g) +
    0.0722 * toLinear(rgb.b)
  );
}

export function getReadableTextColors(
  backgroundColor: string,
  hasCollision = false
): { primary: string; secondary: string; isLightBackground: boolean } {
  if (hasCollision) {
    return {
      primary: '#ffffff',
      secondary: '#fee2e2',
      isLightBackground: false,
    };
  }
  const luminance = computeRelativeLuminance(backgroundColor);
  if (luminance >= 0.35) {
    return {
      primary: '#0f172a',
      secondary: '#334155',
      isLightBackground: true,
    };
  }
  return {
    primary: '#ffffff',
    secondary: '#e2e8f0',
    isLightBackground: false,
  };
}

export function formatFurnitureTooltip(
  item: Pick<FurnitureItem, 'name' | 'widthCm' | 'depthCm' | 'heightCm'>
): string {
  return `${item.name} (${item.widthCm} × ${item.depthCm} × ${item.heightCm} cm)`;
}

/**
 * Pure label layout calculator for 2D floorplan furniture items.
 * - Aligns text along the longer side of the piece
 * - Keeps screen rotation angle in (-90, 90] (never upside down)
 * - Scales font size to [7, 11] cm units based on the short side
 * - Truncates name with "…" using 0.58 * fontSize per char; omits text if < 3 chars fit
 * - Shows dimension line only when both lines fit the short side and it fits untruncated along the long side
 * - Selected items always show full name & dimensions with a dark stroke outline
 */
export function layoutFurnitureLabel(
  input: FurnitureLabelInput
): FurnitureLabelLayout {
  const widthCm = Math.max(0, input.widthCm);
  const depthCm = Math.max(0, input.depthCm);
  const longSide = Math.max(widthCm, depthCm);
  const shortSide = Math.min(widthCm, depthCm);

  const isNearSquare =
    shortSide > 0 && longSide <= shortSide * NEAR_SQUARE_RATIO_LIMIT + 1e-9;
  const mod90 = ((input.rotationYDeg % 90) + 90) % 90;
  const isMultipleOf90 = mod90 < 1e-6 || Math.abs(mod90 - 90) < 1e-6;
  const forceHorizontal = isNearSquare && isMultipleOf90;

  // Furniture <g> uses rotate(-rotationYDeg); if depth > width, the long axis is rotated 90° from local X.
  const axisOffsetDeg = depthCm > widthCm ? 90 : 0;
  const rotationDeg = forceHorizontal
    ? 0
    : normalizeLabelAngleDeg(-input.rotationYDeg + axisOffsetDeg);

  let textSpan = longSide;
  let crossSpan = shortSide;
  if (forceHorizontal) {
    const quarterTurns = Math.round(input.rotationYDeg / 90);
    const isOddQuarterTurn = Math.abs(quarterTurns) % 2 === 1;
    textSpan = isOddQuarterTurn ? depthCm : widthCm;
    crossSpan = isOddQuarterTurn ? widthCm : depthCm;
  }

  const fontSize = Math.max(
    MIN_LABEL_FONT_SIZE,
    Math.min(MAX_LABEL_FONT_SIZE, Number((shortSide * 0.18).toFixed(1)))
  );
  const dimensionFontSize = Math.max(
    MIN_LABEL_FONT_SIZE,
    Number((fontSize * 0.85).toFixed(1))
  );

  const fullName = input.name.trim();
  const fullDimensions = `${input.widthCm} × ${input.depthCm} cm (H ${input.heightCm})`;

  if (input.isSelected) {
    return {
      visible: true,
      nameText: fullName,
      dimensionText: fullDimensions,
      rotationDeg,
      fontSize,
      dimensionFontSize,
      textColor: '#ffffff',
      subTextColor: '#e2e8f0',
      useStrokeOutline: true,
      strokeColor: '#0f172a',
    };
  }

  const colors = getReadableTextColors(input.color, input.hasCollision);
  const horizontalPad = Math.min(8, textSpan * 0.1);
  const availLong = Math.max(0, textSpan - horizontalPad);
  const charWidth = CHAR_WIDTH_FACTOR * fontSize;
  const maxChars = Math.floor(availLong / charWidth);

  if (maxChars < MIN_VISIBLE_CHARS || fullName.length === 0) {
    return {
      visible: false,
      nameText: null,
      dimensionText: null,
      rotationDeg,
      fontSize,
      dimensionFontSize,
      textColor: colors.primary,
      subTextColor: colors.secondary,
      useStrokeOutline: false,
      strokeColor: 'none',
    };
  }

  let nameText: string;
  if (fullName.length <= maxChars) {
    nameText = fullName;
  } else {
    const truncated = fullName.slice(0, maxChars - 1).trimEnd();
    nameText = `${truncated}…`;
  }

  const twoLinesHeight = fontSize * 1.2 + dimensionFontSize * 1.2 + 8;
  const dimWidth = fullDimensions.length * (CHAR_WIDTH_FACTOR * dimensionFontSize);
  const showDimensions =
    twoLinesHeight <= crossSpan && dimWidth <= availLong;

  return {
    visible: true,
    nameText,
    dimensionText: showDimensions ? fullDimensions : null,
    rotationDeg,
    fontSize,
    dimensionFontSize,
    textColor: colors.primary,
    subTextColor: colors.secondary,
    useStrokeOutline: false,
    strokeColor: 'none',
  };
}
