import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import {
  layoutFurnitureLabel,
  normalizeLabelAngleDeg,
  getReadableTextColors,
  formatFurnitureTooltip,
} from '../src/core/furnitureLabelLayout';
import { FloorplanSvg2D } from '../src/components/editor2d/FloorplanSvg2D';
import {
  FurnitureLayer,
  FurnitureLabelsLayer,
} from '../src/components/editor2d/layers/FurnitureAndOverlaysLayers';
import { useFloorplanStore } from '../src/store/useFloorplanStore';

describe('Point 1: Readable 2D Furniture Labels (layoutFurnitureLabel & FurnitureLabelsLayer)', () => {
  beforeEach(() => {
    useFloorplanStore.getState().loadPreset('empty-room');
  });

  it('normalizes screen angles into (-90, 90] and never renders upside down at 180°', () => {
    for (const rot of [0, 30, 45, 90, 120, 135, 180, 210, 270, 315, 360, -90, -180]) {
      const wide = layoutFurnitureLabel({
        name: 'Sofa',
        widthCm: 200,
        depthCm: 90,
        heightCm: 80,
        rotationYDeg: rot,
        color: '#334155',
      });
      expect(wide.rotationDeg).toBeGreaterThan(-90);
      expect(wide.rotationDeg).toBeLessThanOrEqual(90);

      const tall = layoutFurnitureLabel({
        name: 'Regal',
        widthCm: 40,
        depthCm: 180,
        heightCm: 200,
        rotationYDeg: rot,
        color: '#334155',
      });
      expect(tall.rotationDeg).toBeGreaterThan(-90);
      expect(tall.rotationDeg).toBeLessThanOrEqual(90);
    }

    // Specifically: 180° wide furniture must have 0° screen rotation, not -180°
    const rotated180 = layoutFurnitureLabel({
      name: 'Sofa',
      widthCm: 200,
      depthCm: 90,
      heightCm: 80,
      rotationYDeg: 180,
      color: '#334155',
    });
    expect(rotated180.rotationDeg).toBe(0);

    // Tall furniture (depth > width) runs along depth axis (+90° at rot=0, 0° at rot=90)
    expect(
      layoutFurnitureLabel({
        name: 'Schrank',
        widthCm: 60,
        depthCm: 200,
        heightCm: 220,
        rotationYDeg: 0,
        color: '#334155',
      }).rotationDeg
    ).toBe(90);
    expect(
      layoutFurnitureLabel({
        name: 'Schrank',
        widthCm: 60,
        depthCm: 200,
        heightCm: 220,
        rotationYDeg: 90,
        color: '#334155',
      }).rotationDeg
    ).toBe(0);

    // Boundary: -90 maps to +90, strictly in (-90, 90]
    expect(normalizeLabelAngleDeg(-90)).toBe(90);
    expect(normalizeLabelAngleDeg(90)).toBe(90);
  });

  it('scales font size between 7 and 11, truncates long names with ellipsis, and hides text when < 3 chars fit', () => {
    const tiny = layoutFurnitureLabel({
      name: 'Stehlampe',
      widthCm: 10,
      depthCm: 10,
      heightCm: 150,
      rotationYDeg: 0,
      color: '#1e293b',
    });
    expect(tiny.visible).toBe(false);
    expect(tiny.nameText).toBeNull();
    expect(tiny.dimensionText).toBeNull();
    expect(tiny.fontSize).toBe(7);

    const medium = layoutFurnitureLabel({
      name: 'Sehr langer Designer-Beistelltisch',
      widthCm: 60,
      depthCm: 45,
      heightCm: 50,
      rotationYDeg: 0,
      color: '#1e293b',
    });
    expect(medium.visible).toBe(true);
    expect(medium.fontSize).toBeGreaterThanOrEqual(7);
    expect(medium.fontSize).toBeLessThanOrEqual(11);
    expect(medium.nameText).not.toBeNull();
    expect(medium.nameText!.endsWith('…')).toBe(true);
    expect(medium.nameText!.length).toBeLessThan('Sehr langer Designer-Beistelltisch'.length);
    // Dimension string "60 × 45 cm (H 50)" does not fit in 60 cm long side
    expect(medium.dimensionText).toBeNull();

    const narrow = layoutFurnitureLabel({
      name: 'Wandboard',
      widthCm: 180,
      depthCm: 18,
      heightCm: 4,
      rotationYDeg: 0,
      color: '#1e293b',
    });
    expect(narrow.visible).toBe(true);
    expect(narrow.nameText).toBe('Wandboard');
    // Short side 18 cm cannot fit two lines
    expect(narrow.dimensionText).toBeNull();

    const large = layoutFurnitureLabel({
      name: 'Esstisch',
      widthCm: 200,
      depthCm: 100,
      heightCm: 75,
      rotationYDeg: 0,
      color: '#1e293b',
    });
    expect(large.visible).toBe(true);
    expect(large.fontSize).toBe(11);
    expect(large.nameText).toBe('Esstisch');
    expect(large.dimensionText).toBe('200 × 100 cm (H 75)');
  });

  it('shows full name, dimensions, and dark stroke outline when selected even on tiny items', () => {
    const selectedTiny = layoutFurnitureLabel({
      name: 'Artemide Tolomeo Micro',
      widthCm: 12,
      depthCm: 12,
      heightCm: 45,
      rotationYDeg: 180,
      color: '#f8fafc',
      isSelected: true,
    });
    expect(selectedTiny.visible).toBe(true);
    expect(selectedTiny.nameText).toBe('Artemide Tolomeo Micro');
    expect(selectedTiny.dimensionText).toBe('12 × 12 cm (H 45)');
    expect(selectedTiny.useStrokeOutline).toBe(true);
    expect(selectedTiny.rotationDeg).toBe(0);
  });

  it('picks dark text on light furniture colors and light text on dark furniture colors', () => {
    const onWhite = getReadableTextColors('#f8fafc');
    const onBeige = getReadableTextColors('#e2ded5');
    const onDarkSlate = getReadableTextColors('#1e293b');
    const onBlack = getReadableTextColors('#000000');

    expect(onWhite.isLightBackground).toBe(true);
    expect(onWhite.primary).toBe('#0f172a');
    expect(onBeige.isLightBackground).toBe(true);
    expect(onBeige.primary).toBe('#0f172a');

    expect(onDarkSlate.isLightBackground).toBe(false);
    expect(onDarkSlate.primary).toBe('#ffffff');
    expect(onBlack.isLightBackground).toBe(false);
    expect(onBlack.primary).toBe('#ffffff');
  });

  it('renders FurnitureLabelsLayer after all furniture, includes <title> tooltips, and applies paintOrder="stroke" on selection', () => {
    const store = useFloorplanStore.getState();
    const id1 = store.addFurniture({
      name: 'Helles Sideboard',
      category: 'storage',
      widthCm: 160,
      heightCm: 80,
      depthCm: 45,
      x: 150,
      z: 150,
      elevationCm: 0,
      rotationYDeg: 180,
      color: '#f1f5f9',
    });
    const id2 = store.addFurniture({
      name: 'Kleiner Hocker Mit Sehr Langem Namen',
      category: 'living',
      widthCm: 35,
      heightCm: 45,
      depthCm: 35,
      x: 260,
      z: 150,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#1e293b',
    });

    // Select id2
    useFloorplanStore.getState().selectEntity(id2, 'furniture');
    const state = useFloorplanStore.getState();
    const cornerMap = new Map(state.corners.map((c) => [c.id, c]));

    const svgHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(
        'svg',
        null,
        React.createElement(FloorplanSvg2D, {
          viewBox: { x: 0, y: 0, w: 400, h: 320 },
          dragState: null,
          setDragState: () => {},
          calibrationHoverPt: null,
          cornerMap,
          roomPolygons: [],
          clientToWorldCm: () => ({ x: 0, z: 0 }),
          handleWallClick: () => {},
        })
      )
    );

    // Every furniture group has a <title> tooltip with full name & W × D × H
    expect(svgHtml).toContain(
      `<title>${formatFurnitureTooltip({
        name: 'Helles Sideboard',
        widthCm: 160,
        depthCm: 45,
        heightCm: 80,
      })}</title>`
    );
    expect(svgHtml).toContain(
      `<title>${formatFurnitureTooltip({
        name: 'Kleiner Hocker Mit Sehr Langem Namen',
        widthCm: 35,
        depthCm: 35,
        heightCm: 45,
      })}</title>`
    );

    // Labels layer appears AFTER the last furniture group in SVG DOM order
    const lastFurnitureIdx = svgHtml.lastIndexOf(`data-furniture-id="${id2}"`);
    const labelsLayerIdx = svgHtml.indexOf('data-testid="furniture-labels-layer"');
    expect(lastFurnitureIdx).toBeGreaterThan(-1);
    expect(labelsLayerIdx).toBeGreaterThan(lastFurnitureIdx);

    // FurnitureLayer itself does not render <text> elements anymore
    const furnitureOnlyHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(
        'svg',
        null,
        React.createElement(FurnitureLayer, {
          setDragState: () => {},
          clientToWorldCm: () => ({ x: 0, z: 0 }),
        })
      )
    );
    expect(furnitureOnlyHtml).not.toContain('<text');

    // FurnitureLabelsLayer renders dark text for light furniture (id1) and paint-order stroke for selected (id2)
    const labelsHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement('svg', null, React.createElement(FurnitureLabelsLayer))
    );
    expect(labelsHtml).toContain(`data-furniture-label-id="${id1}"`);
    expect(labelsHtml).toContain('fill="#0f172a"');
    expect(labelsHtml).toContain('Kleiner Hocker Mit Sehr Langem Namen');
    expect(labelsHtml).toContain('35 × 35 cm (H 45)');
    expect(labelsHtml).toContain('paint-order="stroke"');
  });

  it('keeps labels horizontal on near-square furniture (long side <= 15% longer than short side) at 90° multiples', () => {
    // 1. Exact square rotated 90° and 270° -> horizontal (0°), not vertical (90°)
    for (const rot of [0, 90, 180, 270, -90, 360]) {
      const square = layoutFurnitureLabel({
        name: 'Steelcase Gesture',
        widthCm: 66,
        depthCm: 66,
        heightCm: 107,
        rotationYDeg: rot,
        color: '#8a8680',
      });
      expect(square.rotationDeg).toBe(0);
    }

    // 2. Near-square with depth > width (15% boundary: 100 x 115) -> horizontal at all 90° multiples
    for (const rot of [0, 90, 180, 270]) {
      const boundary = layoutFurnitureLabel({
        name: 'Beistelltisch',
        widthCm: 100,
        depthCm: 115,
        heightCm: 50,
        rotationYDeg: rot,
        color: '#334155',
      });
      expect(boundary.rotationDeg).toBe(0);
    }

    // 3. Strictly beyond 15% (100 x 116) -> aligns along the long side (90° at rot=0, 0° at rot=90)
    expect(
      layoutFurnitureLabel({
        name: 'Beistelltisch',
        widthCm: 100,
        depthCm: 116,
        heightCm: 50,
        rotationYDeg: 0,
        color: '#334155',
      }).rotationDeg
    ).toBe(90);
    expect(
      layoutFurnitureLabel({
        name: 'Beistelltisch',
        widthCm: 100,
        depthCm: 116,
        heightCm: 50,
        rotationYDeg: 90,
        color: '#334155',
      }).rotationDeg
    ).toBe(0);

    // 4. Near-square at a non-90° angle (e.g. 45°) follows the piece's rotation instead of forcing 0°
    const angled = layoutFurnitureLabel({
      name: 'Sessel',
      widthCm: 80,
      depthCm: 85,
      heightCm: 80,
      rotationYDeg: 45,
      color: '#334155',
    });
    expect(angled.rotationDeg).toBe(45);
  });
});
