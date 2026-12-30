import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import {
  AUTOSAVE_BEFORE_SHARED_KEY,
  AUTOSAVE_DELAY_MS,
  AUTOSAVE_STORAGE_KEY,
  adoptSharedPlan,
  createAppPersistenceController,
  enterSharedPlanSession,
  getHasUserInteracted,
  onPlanEditedInSession,
  rememberPristinePlan,
  resetAutosaveRestoreForTests,
  returnToOwnPlan,
  stripPlanHashFromUrl,
  wouldClobberSavedPlan,
} from '../src/store/autosave';
import { useFloorplanStore } from '../src/store/useFloorplanStore';
import { encodeFloorplanToUrlHash, decodeFloorplanFromUrlHash } from '../src/core/export/urlSnapshot';
import { PRESET_FLOORPLANS } from '../src/core/presets';
import type { BackgroundImageOverlay } from '../src/core/types';
import { SharedPlanBanner } from '../src/App';
import { setGlobalLanguage } from '../src/i18n/i18n';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map: Record<string, string> = { ...initial };
  return {
    map,
    storage: {
      getItem: vi.fn((key: string) => map[key] ?? null),
      setItem: vi.fn((key: string, value: string) => {
        map[key] = value;
      }),
      removeItem: vi.fn((key: string) => {
        delete map[key];
      }),
    },
  };
}

describe('Point 1 & Point 4: Shared-Plan Protection and Startup Load Hygiene', () => {
  let genCounter = 1000;

  beforeEach(() => {
    vi.useFakeTimers();
    setGlobalLanguage('de');
    resetAutosaveRestoreForTests();
    useFloorplanStore.getState().loadPreset('standard-55');
    useFloorplanStore.setState({
      undoStack: [],
      redoStack: [],
      canUndo: false,
      canRedo: false,
    });
    rememberPristinePlan(useFloorplanStore.getState().exportJson());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resetAutosaveRestoreForTests();
  });

  it('pure shared-plan state machine protects an existing own plan and strips hash appropriately', () => {
    expect(stripPlanHashFromUrl('https://example.com/app/?x=1#plan=b64:abc')).toBe(
      'https://example.com/app/?x=1'
    );
    expect(stripPlanHashFromUrl('https://example.com/#foo=1&plan=b64:abc&bar=2')).toBe(
      'https://example.com/#foo=1&bar=2'
    );

    const protecting = enterSharedPlanSession('{"own":true}');
    expect(protecting.mode).toBe('shared-protecting');
    expect(protecting.showBanner).toBe(true);
    expect(protecting.autosavePaused).toBe(true);

    // Editing while protecting must NOT autosave and must NOT strip hash yet
    const editWhileProtected = onPlanEditedInSession(protecting);
    expect(editWhileProtected.shouldAutosave).toBe(false);
    expect(editWhileProtected.shouldStripHash).toBe(false);

    // Adopting backs up own plan, saves current, strips hash, resumes autosave
    const adopted = adoptSharedPlan(protecting);
    expect(adopted.backupOwnPlanJson).toBe('{"own":true}');
    expect(adopted.shouldSaveCurrentPlan).toBe(true);
    expect(adopted.shouldStripHash).toBe(true);
    expect(adopted.nextState.autosavePaused).toBe(false);
    expect(adopted.nextState.showBanner).toBe(false);

    // Returning restores own plan, strips hash, resumes autosave
    const returned = returnToOwnPlan(protecting);
    expect(returned.restoreOwnPlanJson).toBe('{"own":true}');
    expect(returned.shouldStripHash).toBe(true);
    expect(returned.nextState.autosavePaused).toBe(false);
    expect(returned.nextState.showBanner).toBe(false);

    // Without an own plan: no banner, autosave active, hash stripped on first edit
    const direct = enterSharedPlanSession(null);
    expect(direct.mode).toBe('shared-direct');
    expect(direct.showBanner).toBe(false);
    expect(direct.autosavePaused).toBe(false);
    const firstEdit = onPlanEditedInSession(direct);
    expect(firstEdit.shouldAutosave).toBe(true);
    expect(firstEdit.shouldStripHash).toBe(true);
    expect(firstEdit.nextState.mode).toBe('normal');
  });

  it('Point 1: opening #plan= with an existing own plan pauses autosave, backs up on adopt, and restores on return', async () => {
    // Prepare an own saved plan (empty-room) in localStorage
    useFloorplanStore.getState().loadPreset('empty-room');
    const ownPlanJson = useFloorplanStore.getState().exportJson();
    // Reset store to standard-55 before simulating startup
    useFloorplanStore.getState().loadPreset('standard-55');
    useFloorplanStore.setState({ undoStack: [], redoStack: [], canUndo: false, canRedo: false });
    rememberPristinePlan(useFloorplanStore.getState().exportJson());

    const { map, storage } = createMemoryStorage({
      [AUTOSAVE_STORAGE_KEY]: ownPlanJson,
    });
    vi.stubGlobal('localStorage', storage);

    const sharedHash = await encodeFloorplanToUrlHash(
      PRESET_FLOORPLANS['rectangular-room'].data
    );
    let currentHref = `https://planner.local/${sharedHash}`;
    const stripCalls: string[] = [];

    const controller = createAppPersistenceController({
      getState: () => useFloorplanStore.getState(),
      subscribe: (listener) => useFloorplanStore.subscribe(listener),
      generation: ++genCounter,
      getLocationHash: () => {
        const idx = currentHref.indexOf('#');
        return idx >= 0 ? currentHref.slice(idx) : '';
      },
      stripPlanHash: () => {
        currentHref = stripPlanHashFromUrl(currentHref);
        stripCalls.push(currentHref);
      },
      decodeSharedHash: decodeFloorplanFromUrlHash,
      readLocalSavedPlan: () => storage.getItem(AUTOSAVE_STORAGE_KEY),
      writeLocalBackupBeforeShared: (json) =>
        storage.setItem(AUTOSAVE_BEFORE_SHARED_KEY, json),
      readPlanFile: async () => null,
    });

    await controller.start();

    expect(controller.getSession().showBanner).toBe(true);
    expect(controller.getSession().autosavePaused).toBe(true);
    expect(useFloorplanStore.getState().canUndo).toBe(false);
    // Editing the shared plan must NOT overwrite wohnung_autosave
    useFloorplanStore.getState().addFurniture({
      name: 'Shared Edit Chair',
      category: 'living',
      widthCm: 50,
      heightCm: 80,
      depthCm: 50,
      x: 200,
      z: 200,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#cccccc',
    });
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS + 100);
    controller.flush();

    expect(map[AUTOSAVE_STORAGE_KEY]).toBe(ownPlanJson);
    expect(stripCalls).toHaveLength(0);

    // Clicking "Adopt as my plan" backs up own plan, saves current stand, strips hash, resumes autosave
    controller.handleAdoptSharedPlan();
    expect(map[AUTOSAVE_BEFORE_SHARED_KEY]).toBe(ownPlanJson);
    expect(map[AUTOSAVE_STORAGE_KEY]).toContain('Shared Edit Chair');
    expect(currentHref).toBe('https://planner.local/');
    expect(controller.getSession().showBanner).toBe(false);
    expect(controller.getSession().autosavePaused).toBe(false);

    // Subsequent edits now autosave normally
    useFloorplanStore.getState().addFurniture({
      name: 'After Adopt Lamp',
      category: 'decor',
      widthCm: 40,
      heightCm: 150,
      depthCm: 40,
      x: 150,
      z: 150,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#ffffff',
    });
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS + 10);
    expect(map[AUTOSAVE_STORAGE_KEY]).toContain('After Adopt Lamp');

    controller.dispose();
  });

  it('Point 1: clicking "Return to my plan" reloads own plan, strips hash, and resumes autosave without spurious save', async () => {
    useFloorplanStore.getState().loadPreset('empty-room');
    useFloorplanStore.getState().addFurniture({
      name: 'Own Unique Shelf',
      category: 'storage',
      widthCm: 100,
      heightCm: 180,
      depthCm: 40,
      x: 180,
      z: 180,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#aaaaaa',
    });
    const ownPlanJson = useFloorplanStore.getState().exportJson();

    useFloorplanStore.getState().loadPreset('standard-55');
    rememberPristinePlan(useFloorplanStore.getState().exportJson());

    const { map, storage } = createMemoryStorage({
      [AUTOSAVE_STORAGE_KEY]: ownPlanJson,
    });
    vi.stubGlobal('localStorage', storage);

    const sharedHash = await encodeFloorplanToUrlHash(
      PRESET_FLOORPLANS['rectangular-room'].data
    );
    let currentHref = `https://planner.local/${sharedHash}`;

    const controller = createAppPersistenceController({
      getState: () => useFloorplanStore.getState(),
      subscribe: (listener) => useFloorplanStore.subscribe(listener),
      generation: ++genCounter,
      getLocationHash: () => {
        const idx = currentHref.indexOf('#');
        return idx >= 0 ? currentHref.slice(idx) : '';
      },
      stripPlanHash: () => {
        currentHref = stripPlanHashFromUrl(currentHref);
      },
      decodeSharedHash: decodeFloorplanFromUrlHash,
      readLocalSavedPlan: () => storage.getItem(AUTOSAVE_STORAGE_KEY),
      writeLocalBackupBeforeShared: (json) =>
        storage.setItem(AUTOSAVE_BEFORE_SHARED_KEY, json),
      readPlanFile: async () => null,
    });

    await controller.start();
    storage.setItem.mockClear();

    controller.handleReturnToOwnPlan();
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS + 50);

    expect(
      useFloorplanStore
        .getState()
        .furniture.some((f) => f.name === 'Own Unique Shelf')
    ).toBe(true);
    expect(useFloorplanStore.getState().canUndo).toBe(false);
    expect(currentHref).toBe('https://planner.local/');
    expect(controller.getSession().showBanner).toBe(false);
    expect(controller.getSession().autosavePaused).toBe(false);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(map[AUTOSAVE_STORAGE_KEY]).toBe(ownPlanJson);

    controller.dispose();
  });

  it('Point 1: opening #plan= with NO own saved plan hides banner, autosaves normally, and strips hash on first edit', async () => {
    const { map, storage } = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);

    const sharedHash = await encodeFloorplanToUrlHash(
      PRESET_FLOORPLANS['rectangular-room'].data
    );
    let currentHref = `https://planner.local/${sharedHash}`;

    const controller = createAppPersistenceController({
      getState: () => useFloorplanStore.getState(),
      subscribe: (listener) => useFloorplanStore.subscribe(listener),
      generation: ++genCounter,
      getLocationHash: () => {
        const idx = currentHref.indexOf('#');
        return idx >= 0 ? currentHref.slice(idx) : '';
      },
      stripPlanHash: () => {
        currentHref = stripPlanHashFromUrl(currentHref);
      },
      decodeSharedHash: decodeFloorplanFromUrlHash,
      readLocalSavedPlan: () => storage.getItem(AUTOSAVE_STORAGE_KEY),
      writeLocalBackupBeforeShared: (json) =>
        storage.setItem(AUTOSAVE_BEFORE_SHARED_KEY, json),
      readPlanFile: async () => null,
    });

    await controller.start();
    expect(controller.getSession().showBanner).toBe(false);
    expect(controller.getSession().autosavePaused).toBe(false);
    expect(currentHref).toContain('#plan=');

    // First edit removes the hash and triggers normal autosave
    useFloorplanStore.getState().addFurniture({
      name: 'First Direct Edit',
      category: 'living',
      widthCm: 60,
      heightCm: 60,
      depthCm: 60,
      x: 200,
      z: 200,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#ffffff',
    });
    expect(currentHref).toBe('https://planner.local/');
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS + 10);
    expect(map[AUTOSAVE_STORAGE_KEY]).toContain('First Direct Edit');

    controller.dispose();
  });

  it('Point 1: SharedPlanBanner renders exact localized notice and buttons in DE and EN', () => {
    setGlobalLanguage('de');
    const htmlDe = ReactDOMServer.renderToStaticMarkup(
      React.createElement(SharedPlanBanner, {
        visible: true,
        onAdopt: () => {},
        onReturn: () => {},
      })
    );
    expect(htmlDe).toContain(
      'Geteilter Plan geöffnet. Dein eigener Plan ist unverändert gespeichert.'
    );
    expect(htmlDe).toContain('Als meinen Plan übernehmen');
    expect(htmlDe).toContain('Zurück zu meinem Plan');

    setGlobalLanguage('en');
    const htmlEn = ReactDOMServer.renderToStaticMarkup(
      React.createElement(SharedPlanBanner, {
        visible: true,
        onAdopt: () => {},
        onReturn: () => {},
      })
    );
    expect(htmlEn).toContain('Shared plan opened.');
    expect(htmlEn).toContain('Adopt as my plan');
    expect(htmlEn).toContain('Return to my plan');

    const hidden = ReactDOMServer.renderToStaticMarkup(
      React.createElement(SharedPlanBanner, {
        visible: false,
        onAdopt: () => {},
        onReturn: () => {},
      })
    );
    expect(hidden).toBe('');
  });

  it('Point 4: startup load from localStorage does NOT mark user interacted, trigger autosave, or populate undoStack', async () => {
    useFloorplanStore.getState().loadPreset('empty-room');
    useFloorplanStore.getState().addFurniture({
      name: 'Saved Sofa',
      category: 'living',
      widthCm: 180,
      heightCm: 80,
      depthCm: 90,
      x: 200,
      z: 200,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#64748b',
    });
    const savedJson = useFloorplanStore.getState().exportJson();

    // Reset to pristine example before simulating boot
    useFloorplanStore.getState().loadPreset('standard-55');
    useFloorplanStore.setState({ undoStack: [], redoStack: [], canUndo: false, canRedo: false });
    const pristineJson = useFloorplanStore.getState().exportJson();
    rememberPristinePlan(pristineJson);

    const { storage } = createMemoryStorage({
      [AUTOSAVE_STORAGE_KEY]: savedJson,
    });
    vi.stubGlobal('localStorage', storage);

    const controller = createAppPersistenceController({
      getState: () => useFloorplanStore.getState(),
      subscribe: (listener) => useFloorplanStore.subscribe(listener),
      generation: ++genCounter,
      getLocationHash: () => '',
      stripPlanHash: () => {},
      decodeSharedHash: decodeFloorplanFromUrlHash,
      readLocalSavedPlan: () => storage.getItem(AUTOSAVE_STORAGE_KEY),
      writeLocalBackupBeforeShared: () => {},
      readPlanFile: async () => null,
    });

    await controller.start();
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS + 100);

    expect(
      useFloorplanStore.getState().furniture.some((f) => f.name === 'Saved Sofa')
    ).toBe(true);
    expect(getHasUserInteracted()).toBe(false);
    expect(wouldClobberSavedPlan(savedJson, pristineJson)).toBe(true);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(useFloorplanStore.getState().undoStack).toHaveLength(0);
    expect(useFloorplanStore.getState().canUndo).toBe(false);

    controller.dispose();
  });

  /** Starts the app controller without a shared link; `readPlanFile` supplies the plan file. */
  function startWithPlanFile(
    storage: ReturnType<typeof createMemoryStorage>['storage'],
    readPlanFile: () => Promise<string | null>
  ) {
    vi.stubGlobal('localStorage', storage);
    const controller = createAppPersistenceController({
      getState: () => useFloorplanStore.getState(),
      subscribe: (listener) => useFloorplanStore.subscribe(listener),
      generation: ++genCounter,
      getLocationHash: () => '',
      stripPlanHash: () => {},
      decodeSharedHash: decodeFloorplanFromUrlHash,
      readLocalSavedPlan: () => storage.getItem(AUTOSAVE_STORAGE_KEY),
      writeLocalBackupBeforeShared: () => {},
      readPlanFile,
    });
    return { controller, started: controller.start() };
  }

  /** A plan with one named piece; leaves the pristine example in the store. */
  function makePlanJson(furnitureName: string): string {
    useFloorplanStore.getState().loadPreset('empty-room');
    useFloorplanStore.getState().addFurniture({
      name: furnitureName,
      category: 'living',
      widthCm: 140,
      heightCm: 75,
      depthCm: 80,
      x: 200,
      z: 200,
      elevationCm: 0,
      rotationYDeg: 0,
      color: '#94a3b8',
    });
    const json = useFloorplanStore.getState().exportJson();
    useFloorplanStore.getState().loadPreset('standard-55');
    useFloorplanStore.setState({ undoStack: [], redoStack: [], canUndo: false, canRedo: false });
    return json;
  }

  const furnitureNames = () =>
    useFloorplanStore.getState().furniture.map((f) => f.name);

  it('startup falls back to the own plan when the shared link holds an unusable plan', async () => {
    const { storage } = createMemoryStorage({
      [AUTOSAVE_STORAGE_KEY]: makePlanJson('Own Plan'),
    });
    vi.stubGlobal('localStorage', storage);
    // Passes the shape check of the link decoder, but the plan import rejects the corner.
    const broken = structuredClone(PRESET_FLOORPLANS['rectangular-room'].data);
    broken.corners[0] = { id: 'c-broken' } as (typeof broken.corners)[number];
    const onSessionChange = vi.fn();
    const controller = createAppPersistenceController({
      getState: () => useFloorplanStore.getState(),
      subscribe: (listener) => useFloorplanStore.subscribe(listener),
      generation: ++genCounter,
      getLocationHash: () => '#plan=b64:broken',
      stripPlanHash: () => {},
      decodeSharedHash: async () => broken,
      readLocalSavedPlan: () => storage.getItem(AUTOSAVE_STORAGE_KEY),
      writeLocalBackupBeforeShared: () => {},
      readPlanFile: async () => null,
      onSessionChange,
    });

    await controller.start();

    expect(controller.getSession().mode).toBe('normal');
    expect(onSessionChange).not.toHaveBeenCalledWith(
      expect.objectContaining({ showBanner: true })
    );
    expect(furnitureNames()).toContain('Own Plan');
    controller.dispose();
  });

  it('attaching the stored pixels of a background image neither saves nor counts as an edit', async () => {
    const { storage } = createMemoryStorage({
      [AUTOSAVE_STORAGE_KEY]: makePlanJson('Own Plan'),
    });
    const { controller, started } = startWithPlanFile(storage, async () => null);
    await started;
    const image: BackgroundImageOverlay = {
      id: 'bg',
      url: '',
      imageId: 'img-1',
      filename: 'plan.png',
      xCm: 0,
      zCm: 0,
      widthCm: 400,
      heightCm: 300,
      rotationDeg: 0,
      opacity: 0.5,
      visible: true,
      locked: false,
      naturalWidthPx: 800,
      naturalHeightPx: 600,
    };
    useFloorplanStore.setState({ backgroundImage: image });
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS + 100);
    storage.setItem.mockClear();

    useFloorplanStore.setState({ backgroundImage: { ...image, url: 'blob:pixels' } });
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS + 100);
    expect(storage.setItem).not.toHaveBeenCalled();

    // A real change of the image is still saved.
    useFloorplanStore.setState({ backgroundImage: { ...image, url: 'blob:pixels', xCm: 25 } });
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS + 100);
    expect(storage.setItem).toHaveBeenCalled();
    controller.dispose();
  });

  it('startup does not read the plan file when the browser already holds an own plan', async () => {
    const { storage } = createMemoryStorage({
      [AUTOSAVE_STORAGE_KEY]: makePlanJson('Own Plan'),
    });
    const readPlanFile = vi.fn(async () => null);

    const { controller, started } = startWithPlanFile(storage, readPlanFile);
    await started;

    expect(readPlanFile).not.toHaveBeenCalled();
    expect(furnitureNames()).toContain('Own Plan');
    controller.dispose();
  });

  it('startup keeps an edit made while the plan file is still loading', async () => {
    const filePlanJson = makePlanJson('From Plan File');
    const { storage } = createMemoryStorage();
    let deliver: (json: string) => void = () => {};
    const { controller, started } = startWithPlanFile(
      storage,
      () => new Promise((resolve) => (deliver = resolve))
    );

    const { furniture, updateFurniture } = useFloorplanStore.getState();
    updateFurniture(furniture[0].id, { name: 'Edited Meanwhile' });
    deliver(filePlanJson);
    await started;

    expect(furnitureNames()).toContain('Edited Meanwhile');
    expect(furnitureNames()).not.toContain('From Plan File');
    controller.dispose();
  });

  it('Point 4: startup adoption from plan-file does NOT mark user interacted, trigger autosave, or create an undo step', async () => {
    const filePlanJson = makePlanJson('From Plan File');
    const pristineJson = useFloorplanStore.getState().exportJson();
    rememberPristinePlan(pristineJson);
    const { storage } = createMemoryStorage();

    const { controller, started } = startWithPlanFile(storage, async () => filePlanJson);
    await started;
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS + 100);

    expect(furnitureNames()).toContain('From Plan File');
    expect(getHasUserInteracted()).toBe(false);
    expect(wouldClobberSavedPlan(filePlanJson, pristineJson)).toBe(true);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(useFloorplanStore.getState().undoStack).toHaveLength(0);
    expect(useFloorplanStore.getState().canUndo).toBe(false);

    controller.dispose();
  });
});
