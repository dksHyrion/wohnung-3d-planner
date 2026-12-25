import { beforeEach, describe, expect, it } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import {
  CUSTOM_PRESET_VALUE,
  detectMatchingPresetKey,
  isPlanEmpty,
  shouldConfirmPresetSwitch,
} from '../src/core/presetMatch';
import { useFloorplanStore } from '../src/store/useFloorplanStore';
import { TopBar } from '../src/components/layout/TopBar';
import { setGlobalLanguage } from '../src/i18n/i18n';

describe('Point 2: Preset Switch Confirmation & Custom Plan Selector State', () => {
  beforeEach(() => {
    setGlobalLanguage('de');
    useFloorplanStore.getState().loadPreset('standard-55');
  });

  it('does not require confirmation for unmodified presets or completely empty plans', () => {
    expect(detectMatchingPresetKey(useFloorplanStore.getState())).toBe('standard-55');
    expect(shouldConfirmPresetSwitch(useFloorplanStore.getState())).toBe(false);

    useFloorplanStore.getState().loadPreset('empty-room');
    expect(detectMatchingPresetKey(useFloorplanStore.getState())).toBe('empty-room');
    expect(shouldConfirmPresetSwitch(useFloorplanStore.getState())).toBe(false);

    // Completely empty plan (no walls, corners, furniture, rugs, stairs, or background)
    useFloorplanStore.setState({
      corners: [],
      walls: [],
      openings: [],
      furniture: [],
      rugs: [],
      stairs: [],
      roomLabels: [],
      roofSlopes: [],
      fixtures: [],
      backgroundImage: null,
    });
    expect(isPlanEmpty(useFloorplanStore.getState())).toBe(true);
    expect(detectMatchingPresetKey(useFloorplanStore.getState())).toBeNull();
    expect(shouldConfirmPresetSwitch(useFloorplanStore.getState())).toBe(false);
  });

  it('requires confirmation as soon as the plan is edited or custom', () => {
    const firstItem = useFloorplanStore.getState().furniture[0];
    useFloorplanStore.getState().setSnapToWallEnabled(false);
    useFloorplanStore
      .getState()
      .moveFurniture(firstItem.id, firstItem.x + 25, firstItem.z + 10);

    expect(isPlanEmpty(useFloorplanStore.getState())).toBe(false);
    expect(detectMatchingPresetKey(useFloorplanStore.getState())).toBeNull();
    expect(shouldConfirmPresetSwitch(useFloorplanStore.getState())).toBe(true);

    // Undoing back to unmodified preset clears confirmation requirement again
    useFloorplanStore.getState().undo();
    expect(detectMatchingPresetKey(useFloorplanStore.getState())).toBe('standard-55');
    expect(shouldConfirmPresetSwitch(useFloorplanStore.getState())).toBe(false);
  });

  it('TopBar shows "Eigener Plan" / "Custom Plan" for custom plans so standard-55 can be chosen again', () => {
    // Unmodified standard-55: no "Eigener Plan" option, standard-55 is selected
    const htmlPreset = ReactDOMServer.renderToStaticMarkup(React.createElement(TopBar));
    expect(htmlPreset).not.toContain(`value="${CUSTOM_PRESET_VALUE}"`);
    expect(htmlPreset).toContain('<option value="standard-55" selected="">');

    // Edit the plan -> TopBar displays "Eigener Plan" as selected, and standard-55 is NOT selected
    useFloorplanStore.getState().addFurniture({
      name: 'Custom Table',
      category: 'living',
      widthCm: 100,
      heightCm: 75,
      depthCm: 60,
      x: 200,
      z: 200,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#ffffff',
    });

    const htmlCustomDe = ReactDOMServer.renderToStaticMarkup(React.createElement(TopBar));
    expect(htmlCustomDe).toContain(
      `<option value="${CUSTOM_PRESET_VALUE}" selected="">Eigener Plan</option>`
    );
    expect(htmlCustomDe).toContain('<option value="standard-55">');
    expect(htmlCustomDe).not.toContain('<option value="standard-55" selected="">');

    setGlobalLanguage('en');
    const htmlCustomEn = ReactDOMServer.renderToStaticMarkup(React.createElement(TopBar));
    expect(htmlCustomEn).toContain(
      `<option value="${CUSTOM_PRESET_VALUE}" selected="">Custom Plan</option>`
    );
  });
});
