import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import {
  SCENE3D_READY_TIMEOUT_MS,
  isScene3DReady,
  markScene3DReady,
  runWhen3DSceneReady,
  whenScene3DReady,
} from '../src/core/scene3dReady';
import { PlanExportDialog } from '../src/components/layout/PlanExportDialog';
import { TopBar } from '../src/components/layout/TopBar';
import { useFloorplanStore } from '../src/store/useFloorplanStore';
import { setGlobalLanguage } from '../src/i18n/i18n';

describe('Point 3 & Point 9: Scene3D Ready Handshake for 3D Export and File Menu Structure', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    markScene3DReady(false);
    setGlobalLanguage('de');
    useFloorplanStore.getState().loadPreset('standard-55');
  });

  afterEach(() => {
    markScene3DReady(false);
    vi.useRealTimers();
  });

  it('whenScene3DReady resolves immediately when ready, waits for delayed ready, and times out cleanly', async () => {
    expect(isScene3DReady()).toBe(false);

    // Delayed readiness (> 250ms, e.g., 3500ms lazy chunk load)
    const pending = whenScene3DReady(SCENE3D_READY_TIMEOUT_MS);
    vi.advanceTimersByTime(3500);
    markScene3DReady(true);
    expect(await pending).toBe(true);
    expect(isScene3DReady()).toBe(true);

    // Already ready resolves immediately
    expect(await whenScene3DReady(100)).toBe(true);

    // Unmount resets readiness; timeout resolves false after 20s
    markScene3DReady(false);
    expect(isScene3DReady()).toBe(false);
    const timedOut = whenScene3DReady(SCENE3D_READY_TIMEOUT_MS);
    vi.advanceTimersByTime(SCENE3D_READY_TIMEOUT_MS);
    expect(await timedOut).toBe(false);
  });

  it('runWhen3DSceneReady switches from 2D to 3d-persp and triggers export only after 3D signals readiness', async () => {
    const setViewMode = vi.fn();
    const onReady = vi.fn();

    const exportPromise = runWhen3DSceneReady({
      viewMode: '2d',
      setViewMode,
      onReady,
      timeoutMs: SCENE3D_READY_TIMEOUT_MS,
    });

    expect(setViewMode).toHaveBeenCalledWith('3d-persp');
    // After 250 ms (the old fixed delay) 3D is still not ready -> export must NOT have fired
    vi.advanceTimersByTime(250);
    expect(onReady).not.toHaveBeenCalled();

    // After 4 seconds 3D finishes mounting and renders a frame
    vi.advanceTimersByTime(3750);
    markScene3DReady(true);
    expect(await exportPromise).toBe(true);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('runWhen3DSceneReady returns false and skips export callback when 3D does not become ready within 20 s', async () => {
    const setViewMode = vi.fn();
    const onReady = vi.fn();

    const exportPromise = runWhen3DSceneReady({
      viewMode: '2d',
      setViewMode,
      onReady,
      timeoutMs: SCENE3D_READY_TIMEOUT_MS,
    });

    vi.advanceTimersByTime(SCENE3D_READY_TIMEOUT_MS);
    expect(await exportPromise).toBe(false);
    expect(onReady).not.toHaveBeenCalled();
  });

  it('PlanExportDialog renders visible waiting state on GLB/USDZ button and displays timeout error alert', () => {
    const htmlWaiting = ReactDOMServer.renderToStaticMarkup(
      React.createElement(PlanExportDialog, {
        isOpen: true,
        handleDownloadGlb: () => {},
        handleDownloadUsdz: () => {},
        pending3dFormat: 'glb',
      })
    );
    expect(htmlWaiting).toContain('aria-busy="true"');
    expect(htmlWaiting).toContain('disabled=""');
    expect(htmlWaiting).toContain('3D wird geladen…');

    const htmlError = ReactDOMServer.renderToStaticMarkup(
      React.createElement(PlanExportDialog, {
        isOpen: true,
        handleDownloadGlb: () => {},
        export3dError: 'Die 3D-Ansicht konnte nicht rechtzeitig geladen werden.',
      })
    );
    expect(htmlError).toContain('role="alert"');
    expect(htmlError).toContain(
      'Die 3D-Ansicht konnte nicht rechtzeitig geladen werden.'
    );
  });

  it('Point 9: TopBar places Plan (SVG) inside the File & Export <details> menu in DE and EN', () => {
    const htmlDe = ReactDOMServer.renderToStaticMarkup(React.createElement(TopBar));
    const fileMenuMatchDe = htmlDe.match(
      /<details class="topbar-menu"><summary[^>]*>.*?Datei &amp; Export.*?<\/summary>.*?<\/details>/
    );
    expect(fileMenuMatchDe).not.toBeNull();
    expect(fileMenuMatchDe![0]).toContain('Plan (SVG)');

    setGlobalLanguage('en');
    const htmlEn = ReactDOMServer.renderToStaticMarkup(React.createElement(TopBar));
    const fileMenuMatchEn = htmlEn.match(
      /<details class="topbar-menu"><summary[^>]*>.*?File &amp; Export.*?<\/summary>.*?<\/details>/
    );
    expect(fileMenuMatchEn).not.toBeNull();
    expect(fileMenuMatchEn![0]).toContain('Plan (SVG)');
  });
});
