import { describe, expect, it } from 'vitest';
import { PRESET_FLOORPLANS } from '../src/core/presets';
import { exportFloorplanDxf } from '../src/core/export/dxfExport';
import { exportScaledFloorplanSvg } from '../src/core/export/planSvgExport';
import { parseDxfFloorplan } from '../src/core/import/dxfImport';
import {
  extractSvgCmPerUnit,
  parseSvgFloorplan,
} from '../src/core/import/svgImport';
import { tryCollapseWallQuad } from '../src/core/import/importTopology';
import { computeWallPlanPolygons } from '../src/core/export/wallExportPolygons';
import type { Corner } from '../src/core/types';

function boundingSpan(corners: Corner[]): { widthCm: number; depthCm: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const c of corners) {
    if (c.x < minX) minX = c.x;
    if (c.x > maxX) maxX = c.x;
    if (c.z < minZ) minZ = c.z;
    if (c.z > maxZ) maxZ = c.z;
  }
  return { widthCm: maxX - minX, depthCm: maxZ - minZ };
}

describe('Point 8: Wall-Quad Collapse, SVG Scale & Transforms, and Export->Import Roundtrip', () => {
  it('collapses straight and mitered wall quads (5..45 cm thick, length >= 2x thickness) to a single centerline wall', () => {
    // 1. Straight horizontal wall: 300 cm long, 20 cm thick -> centerline y=100
    const straight = tryCollapseWallQuad([
      { x: 0, z: 90 },
      { x: 300, z: 90 },
      { x: 300, z: 110 },
      { x: 0, z: 110 },
    ]);
    expect(straight).not.toBeNull();
    expect(straight!.x1).toBeCloseTo(0, 1);
    expect(straight!.z1).toBeCloseTo(100, 1);
    expect(straight!.x2).toBeCloseTo(300, 1);
    expect(straight!.z2).toBeCloseTo(100, 1);
    expect(straight!.thicknessCm).toBeCloseTo(20, 1);

    // 2. 45°-mitered wall on both ends: 20 cm thick, original centerline (0,0) -> (400,0)
    const mitered = tryCollapseWallQuad([
      { x: -10, z: -10 },
      { x: 410, z: -10 },
      { x: 390, z: 10 },
      { x: 10, z: 10 },
    ]);
    expect(mitered).not.toBeNull();
    expect(mitered!.x1).toBeCloseTo(0, 1);
    expect(mitered!.z1).toBeCloseTo(0, 1);
    expect(mitered!.x2).toBeCloseTo(400, 1);
    expect(mitered!.z2).toBeCloseTo(0, 1);
    expect(mitered!.thicknessCm).toBeCloseTo(20, 1);

    // 3. Rejects too-thick room box (400 x 300 cm), too-thin sliver (3 cm), and aspect < 2 (30 x 20 cm)
    expect(
      tryCollapseWallQuad([
        { x: 0, z: 0 },
        { x: 400, z: 0 },
        { x: 400, z: 300 },
        { x: 0, z: 300 },
      ])
    ).toBeNull();
    expect(
      tryCollapseWallQuad([
        { x: 0, z: 0 },
        { x: 200, z: 0 },
        { x: 200, z: 3 },
        { x: 0, z: 3 },
      ])
    ).toBeNull();
    expect(
      tryCollapseWallQuad([
        { x: 0, z: 0 },
        { x: 30, z: 0 },
        { x: 30, z: 20 },
        { x: 0, z: 20 },
      ])
    ).toBeNull();
  });

  it('writes data-cm-per-unit in exported SVG and reads it automatically on import', () => {
    const sample = PRESET_FLOORPLANS['rectangular-room'].data;
    const svg50 = exportScaledFloorplanSvg(sample, { scale: '1:50' });
    const svg100 = exportScaledFloorplanSvg(sample, { scale: '1:100' });

    expect(svg50).toContain('data-cm-per-unit="5"');
    expect(svg100).toContain('data-cm-per-unit="10"');
    expect(extractSvgCmPerUnit(svg50)).toBe(5);
    expect(extractSvgCmPerUnit(svg100)).toBe(10);

    // Import without manually passing cmPerUnit recovers exact dimensions
    const parsed50 = parseSvgFloorplan(svg50);
    const parsed100 = parseSvgFloorplan(svg100);
    const expectedSpan = boundingSpan(sample.corners);
    const span50 = boundingSpan(parsed50.data.corners);
    const span100 = boundingSpan(parsed100.data.corners);

    expect(parsed50.cmPerUnit).toBe(5);
    expect(parsed100.cmPerUnit).toBe(10);
    expect(Math.abs(span50.widthCm - expectedSpan.widthCm)).toBeLessThanOrEqual(2);
    expect(Math.abs(span50.depthCm - expectedSpan.depthCm)).toBeLessThanOrEqual(2);
    expect(Math.abs(span100.widthCm - expectedSpan.widthCm)).toBeLessThanOrEqual(2);
    expect(Math.abs(span100.depthCm - expectedSpan.depthCm)).toBeLessThanOrEqual(2);
  });

  it('evaluates SVG transform attributes (translate, scale, rotate, matrix, nested)', () => {
    // Build a 400 x 300 cm room using nested transforms (scale 2, translate, rotate 90, matrix)
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000">
        <g class="arch-wall" transform="translate(50, 50)">
          <g transform="scale(2)">
            <!-- Horizontal wall: local (0,0)-(200,0) -> scaled (0,0)-(400,0) -> translated (50,50)-(450,50) -->
            <line x1="0" y1="0" x2="200" y2="0" />
            <!-- Rotated 90° around (200,0): local (200,0)-(350,0) -> vertical (200,0)-(200,150) -> scaled (400,0)-(400,300) -->
            <line x1="200" y1="0" x2="350" y2="0" transform="rotate(90 200 0)" />
            <!-- Matrix scaling x2 and translating: local (0,0)-(100,0) -> (0,150)-(200,150) -> outer scale -> (0,300)-(400,300) -->
            <line x1="0" y1="0" x2="100" y2="0" transform="matrix(2 0 0 1 0 150)" />
            <!-- Vertical closing wall as a thin wall rect rotated 90° -->
            <rect x="0" y="-5" width="150" height="10" transform="translate(0, 0) rotate(90)" />
          </g>
        </g>
      </svg>
    `;

    const parsed = parseSvgFloorplan(svg, { cmPerUnit: 1 });
    expect(parsed.data.walls).toHaveLength(4);
    const span = boundingSpan(parsed.data.corners);
    expect(span.widthCm).toBeCloseTo(400, 0);
    expect(span.depthCm).toBeCloseTo(300, 0);
  });

  it('roundtrips standard-55 via DXF and SVG (1:50 & 1:100) with matching wall count and outer dimensions within 2 cm', () => {
    const sample = PRESET_FLOORPLANS['standard-55'].data;
    const expectedSpan = boundingSpan(sample.corners);
    const expectedPolygons = computeWallPlanPolygons(
      sample.corners,
      sample.walls,
      sample.openings
    );

    // DXF roundtrip
    const dxf = exportFloorplanDxf(sample);
    const parsedDxf = parseDxfFloorplan(dxf);
    const dxfSpan = boundingSpan(parsedDxf.data.corners);

    expect(Math.abs(dxfSpan.widthCm - expectedSpan.widthCm)).toBeLessThanOrEqual(2);
    expect(Math.abs(dxfSpan.depthCm - expectedSpan.depthCm)).toBeLessThanOrEqual(2);
    expect(parsedDxf.data.walls.length).toBeGreaterThanOrEqual(sample.walls.length);
    expect(parsedDxf.data.walls.length).toBeLessThanOrEqual(expectedPolygons.length);

    // SVG 1:50 roundtrip (auto-reads data-cm-per-unit="5")
    const svg50 = exportScaledFloorplanSvg(sample, { scale: '1:50' });
    const parsedSvg50 = parseSvgFloorplan(svg50);
    const svg50Span = boundingSpan(parsedSvg50.data.corners);

    expect(Math.abs(svg50Span.widthCm - expectedSpan.widthCm)).toBeLessThanOrEqual(2);
    expect(Math.abs(svg50Span.depthCm - expectedSpan.depthCm)).toBeLessThanOrEqual(2);
    expect(parsedSvg50.data.walls.length).toBeGreaterThanOrEqual(sample.walls.length);
    expect(parsedSvg50.data.walls.length).toBeLessThanOrEqual(expectedPolygons.length);

    // SVG 1:100 roundtrip (auto-reads data-cm-per-unit="10")
    const svg100 = exportScaledFloorplanSvg(sample, { scale: '1:100' });
    const parsedSvg100 = parseSvgFloorplan(svg100);
    const svg100Span = boundingSpan(parsedSvg100.data.corners);

    expect(Math.abs(svg100Span.widthCm - expectedSpan.widthCm)).toBeLessThanOrEqual(2);
    expect(Math.abs(svg100Span.depthCm - expectedSpan.depthCm)).toBeLessThanOrEqual(2);
    expect(parsedSvg100.data.walls.length).toBeGreaterThanOrEqual(sample.walls.length);
    expect(parsedSvg100.data.walls.length).toBeLessThanOrEqual(expectedPolygons.length);
  });
});
