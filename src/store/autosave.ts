import type { BackgroundImageOverlay, FloorplanData } from '../core/types';
import { extractPlanHashParam } from '../core/export/urlSnapshot';
import { backgroundImageForExport } from '../core/overlayImageStore';
import { parsePlanJson } from './planImport';

export const AUTOSAVE_DELAY_MS = 400;
export const AUTOSAVE_STORAGE_KEY = 'wohnung_autosave';
export const AUTOSAVE_BEFORE_SHARED_KEY = 'wohnung_autosave.before_shared';
export const AUTOSAVE_CORRUPT_KEY = 'wohnung_autosave.corrupt';

export interface PlanSlice {
  levels?: unknown;
  stairs?: unknown;
  corners: unknown;
  walls: unknown;
  openings: unknown;
  furniture: unknown;
  rugs: unknown;
  roomLabels: unknown;
  roofSlopes?: unknown;
  fixtures?: unknown;
  layoutVariants?: unknown;
  activeVariantId?: unknown;
  backgroundImage: BackgroundImageOverlay | null | undefined;
}

/** Ignores the runtime address of the pixels, which is attached later and never saved. */
function backgroundImageChanged(
  prev: PlanSlice['backgroundImage'],
  next: PlanSlice['backgroundImage']
): boolean {
  if (prev === next) return false;
  return (
    JSON.stringify(backgroundImageForExport(prev)) !==
    JSON.stringify(backgroundImageForExport(next))
  );
}

export function planContentChanged(prev: PlanSlice, next: PlanSlice): boolean {
  return (
    prev.levels !== next.levels ||
    prev.stairs !== next.stairs ||
    prev.corners !== next.corners ||
    prev.walls !== next.walls ||
    prev.openings !== next.openings ||
    prev.furniture !== next.furniture ||
    prev.rugs !== next.rugs ||
    prev.roomLabels !== next.roomLabels ||
    prev.roofSlopes !== next.roofSlopes ||
    prev.fixtures !== next.fixtures ||
    prev.layoutVariants !== next.layoutVariants ||
    prev.activeVariantId !== next.activeVariantId ||
    backgroundImageChanged(prev.backgroundImage, next.backgroundImage)
  );
}

let pristinePlanJson: string | null = null;
let hasUserInteracted = false;

export function markUserInteracted(): void {
  hasUserInteracted = true;
}

export function getHasUserInteracted(): boolean {
  return hasUserInteracted;
}

export function resetUserInteractionForTests(): void {
  hasUserInteracted = false;
}

const generationHost = globalThis as {
  __wohnungStoreGeneration?: number;
  __wohnungAutosaveLoadedGeneration?: number;
};

/** true, wenn das Beispiel einen anderen, schon gespeicherten Plan ersetzen würde. */
export function wouldClobberSavedPlan(existingJson: string | null, nextJson: string): boolean {
  if (hasUserInteracted) return false;
  return Boolean(
    existingJson &&
      pristinePlanJson &&
      nextJson === pristinePlanJson &&
      existingJson !== nextJson
  );
}

export function rememberPristinePlan(json: string): void {
  pristinePlanJson = json;
}

export function isPristinePlan(json: string): boolean {
  return pristinePlanJson !== null && json === pristinePlanJson;
}

export function hasSavedOwnPlan(savedJson: string | null | undefined): savedJson is string {
  if (!savedJson || savedJson.trim().length === 0) return false;
  return !isPristinePlan(savedJson);
}

export function nextFloorplanStoreGeneration(): number {
  const next = (generationHost.__wohnungStoreGeneration ?? 0) + 1;
  generationHost.__wohnungStoreGeneration = next;
  return next;
}

/**
 * Liest den gespeicherten Plan, wenn der Speicher neu erzeugt wurde.
 * Ein erneuter Aufruf für dieselbe Erzeugung lässt den offenen Plan stehen.
 */
export function restoreAutosaveForGeneration(generation: number, load: () => boolean): boolean {
  if (generationHost.__wohnungAutosaveLoadedGeneration === generation) return false;
  generationHost.__wohnungAutosaveLoadedGeneration = generation;
  return load();
}

export function resetAutosaveRestoreForTests(): void {
  delete generationHost.__wohnungAutosaveLoadedGeneration;
  pristinePlanJson = null;
  hasUserInteracted = false;
}

export function createAutosaveScheduler(
  save: (json: string) => void,
  delayMs = AUTOSAVE_DELAY_MS
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pendingJson: string | null = null;
  let pendingSerializer: (() => string) | null = null;

  const writePending = () => {
    if (pendingSerializer) {
      pendingJson = pendingSerializer();
      pendingSerializer = null;
    }
    const json = pendingJson;
    pendingJson = null;
    if (json) save(json);
  };

  return {
    /**
     * Der Text wird beim ersten Ändern festgehalten. Weitere Änderungen während des
     * Timers werden erst beim Ablaufen oder Flush serialisiert (lazy).
     */
    notify(prev: PlanSlice, next: PlanSlice, toJson: () => string) {
      if (!planContentChanged(prev, next)) return;
      markUserInteracted();
      if (timer === undefined) {
        pendingJson = toJson();
      } else {
        pendingSerializer = toJson;
      }
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        writePending();
      }, delayMs);
    },
    /** Schreibt sofort, wenn noch ein verzögertes Speichern wartet. */
    flush() {
      if (timer === undefined && !pendingJson && !pendingSerializer) return;
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      writePending();
    },
    /** Verwirft ein wartendes Speichern, ohne zu schreiben. */
    cancel() {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      pendingJson = null;
      pendingSerializer = null;
    },
  };
}

export type SharedPlanMode = 'normal' | 'shared-protecting' | 'shared-direct';

export interface SharedPlanSessionState {
  mode: SharedPlanMode;
  showBanner: boolean;
  autosavePaused: boolean;
  hashPresent: boolean;
  savedOwnPlanJson: string | null;
  hasUnsavedChanges: boolean;
}

export function createNormalPlanSession(): SharedPlanSessionState {
  return {
    mode: 'normal',
    showBanner: false,
    autosavePaused: false,
    hashPresent: false,
    savedOwnPlanJson: null,
    hasUnsavedChanges: false,
  };
}

export function enterSharedPlanSession(
  savedOwnPlanJson: string | null | undefined
): SharedPlanSessionState {
  if (hasSavedOwnPlan(savedOwnPlanJson)) {
    return {
      mode: 'shared-protecting',
      showBanner: true,
      autosavePaused: true,
      hashPresent: true,
      savedOwnPlanJson,
      hasUnsavedChanges: false,
    };
  }
  return {
    mode: 'shared-direct',
    showBanner: false,
    autosavePaused: false,
    hashPresent: true,
    savedOwnPlanJson: null,
    hasUnsavedChanges: false,
  };
}

export function onPlanEditedInSession(session: SharedPlanSessionState): {
  nextState: SharedPlanSessionState;
  shouldAutosave: boolean;
  shouldStripHash: boolean;
} {
  if (session.mode === 'shared-protecting') {
    const nextState = session.hasUnsavedChanges
      ? session
      : { ...session, hasUnsavedChanges: true };
    return {
      nextState,
      shouldAutosave: false,
      shouldStripHash: false,
    };
  }
  if (session.mode === 'shared-direct') {
    return {
      nextState: createNormalPlanSession(),
      shouldAutosave: true,
      shouldStripHash: session.hashPresent,
    };
  }
  return {
    nextState: session,
    shouldAutosave: true,
    shouldStripHash: false,
  };
}

export function adoptSharedPlan(session: SharedPlanSessionState): {
  nextState: SharedPlanSessionState;
  backupOwnPlanJson: string | null;
  shouldSaveCurrentPlan: boolean;
  shouldStripHash: boolean;
} {
  return {
    nextState: createNormalPlanSession(),
    backupOwnPlanJson: session.savedOwnPlanJson,
    shouldSaveCurrentPlan: true,
    shouldStripHash: session.hashPresent,
  };
}

export function returnToOwnPlan(session: SharedPlanSessionState): {
  nextState: SharedPlanSessionState;
  restoreOwnPlanJson: string | null;
  shouldStripHash: boolean;
} {
  return {
    nextState: createNormalPlanSession(),
    restoreOwnPlanJson: session.savedOwnPlanJson,
    shouldStripHash: session.hashPresent,
  };
}

export function stripPlanHashFromUrl(href: string): string {
  const hashIndex = href.indexOf('#');
  if (hashIndex < 0) return href;
  const base = href.slice(0, hashIndex);
  const rawHash = href.slice(hashIndex + 1);
  if (!rawHash) return base;
  const remaining = rawHash
    .split('&')
    .filter((part) => part.length > 0 && !part.startsWith('plan='));
  return remaining.length > 0 ? `${base}#${remaining.join('&')}` : base;
}

export interface PersistenceStoreLike extends PlanSlice {
  exportJson: () => string;
  importJson: (json: string, options?: { clearHistory?: boolean }) => boolean;
  saveToLocalStorage: (jsonOverride?: string) => void;
  loadFromLocalStorage: () => boolean;
}

export type AdoptSharedPlanResult =
  | { ok: true }
  | { ok: false; reason: 'confirm-overwrite-backup' | 'backup-write-failed' };

export type SwapWithBackupResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'shared-plan-open' | 'no-backup' | 'invalid-backup' | 'backup-write-failed';
    };

export interface BeforeUnloadEventLike {
  preventDefault: () => void;
  returnValue?: unknown;
}

export function hasBackupBeforeSharedContent(
  backupJson: string | null | undefined
): backupJson is string {
  return typeof backupJson === 'string' && backupJson.trim().length > 0;
}

export interface AppPersistenceControllerDeps {
  getState: () => PersistenceStoreLike;
  subscribe: (
    listener: (state: PersistenceStoreLike, prev: PersistenceStoreLike) => void
  ) => () => void;
  generation: number;
  getLocationHash: () => string;
  stripPlanHash: () => void;
  decodeSharedHash: (hash: string) => Promise<FloorplanData | null>;
  readLocalSavedPlan: () => string | null;
  readLocalBackupBeforeShared?: () => string | null;
  writeLocalBackupBeforeShared: (json: string) => boolean | void;
  readPlanFile: () => Promise<string | null>;
  onSessionChange?: (session: SharedPlanSessionState) => void;
  onBackupChange?: (hasBackup: boolean) => void;
  autosaveDelayMs?: number;
}

export function createAppPersistenceController(deps: AppPersistenceControllerDeps) {
  let cancelled = false;
  let suppressAutosave = false;
  let session: SharedPlanSessionState = createNormalPlanSession();
  let initialSharedPlanJson: string | null = null;
  let unsub: (() => void) | null = null;

  const readBackup = (): string | null => {
    if (deps.readLocalBackupBeforeShared) {
      try {
        return deps.readLocalBackupBeforeShared();
      } catch {
        return null;
      }
    }
    try {
      return typeof localStorage !== 'undefined'
        ? localStorage.getItem(AUTOSAVE_BEFORE_SHARED_KEY)
        : null;
    } catch {
      return null;
    }
  };

  const tryWriteBackup = (json: string): boolean => {
    try {
      const res = deps.writeLocalBackupBeforeShared(json);
      return res !== false;
    } catch {
      return false;
    }
  };

  const notifyBackupChange = (hasBackup?: boolean) => {
    const exists = hasBackup ?? hasBackupBeforeSharedContent(readBackup());
    deps.onBackupChange?.(exists);
  };

  const setSession = (next: SharedPlanSessionState) => {
    session = next;
    deps.onSessionChange?.(next);
  };

  const runWithoutAutosave = <T>(fn: () => T): T => {
    const prev = suppressAutosave;
    suppressAutosave = true;
    try {
      return fn();
    } finally {
      suppressAutosave = prev;
    }
  };

  const scheduler = createAutosaveScheduler((json) => {
    if (session.autosavePaused) return;
    deps.getState().saveToLocalStorage(json);
  }, deps.autosaveDelayMs);

  const attachSubscriber = () => {
    if (unsub) return;
    unsub = deps.subscribe((state, prev) => {
      if (suppressAutosave) return;
      if (!planContentChanged(prev, state)) return;
      const decision = onPlanEditedInSession(session);
      if (decision.nextState !== session) {
        setSession(decision.nextState);
      }
      if (decision.shouldStripHash) {
        deps.stripPlanHash();
      }
      if (!decision.shouldAutosave) return;
      scheduler.notify(prev, state, () => deps.getState().exportJson());
    });
  };

  /**
   * Restores the plan saved in the browser. If that is only the example, the plan file next to the
   * dev server is used instead, unless the user edits something while it loads.
   */
  const restoreLocalFallback = async (): Promise<void> => {
    runWithoutAutosave(() => {
      restoreAutosaveForGeneration(deps.generation, () =>
        deps.getState().loadFromLocalStorage()
      );
    });
    const before = deps.getState().exportJson();
    if (!isPristinePlan(before)) return;
    const remote = await deps.readPlanFile();
    if (cancelled || !remote || isPristinePlan(remote)) return;
    if (deps.getState().exportJson() !== before) return;
    runWithoutAutosave(() => {
      deps.getState().importJson(remote, { clearHistory: true });
    });
  };

  const start = (): Promise<void> => {
    notifyBackupChange();
    const rawHash = deps.getLocationHash();
    const hasSharedHash = extractPlanHashParam(rawHash) !== null;

    if (!hasSharedHash) {
      const pending = restoreLocalFallback();
      attachSubscriber();
      return pending;
    }

    // Pause autosave while the shared link is decoding so nothing can clobber the user's plan.
    setSession({
      mode: 'shared-protecting',
      showBanner: false,
      autosavePaused: true,
      hashPresent: true,
      savedOwnPlanJson: null,
      hasUnsavedChanges: false,
    });
    attachSubscriber();

    return (async () => {
      const sharedPlan = await deps.decodeSharedHash(rawHash);
      if (cancelled) return;
      if (sharedPlan) {
        let ownPlan = deps.readLocalSavedPlan();
        if (!hasSavedOwnPlan(ownPlan)) {
          const filePlan = await deps.readPlanFile();
          if (cancelled) return;
          if (hasSavedOwnPlan(filePlan)) {
            ownPlan = filePlan;
          }
        }
        const imported = runWithoutAutosave(() =>
          deps.getState().importJson(JSON.stringify(sharedPlan), { clearHistory: true })
        );
        if (imported) {
          const nextSession = enterSharedPlanSession(ownPlan);
          initialSharedPlanJson =
            nextSession.mode === 'shared-protecting'
              ? deps.getState().exportJson()
              : null;
          setSession(nextSession);
          return;
        }
      }
      // Unreadable link or unusable plan: carry on with the user's own plan.
      initialSharedPlanJson = null;
      setSession(createNormalPlanSession());
      await restoreLocalFallback();
    })();
  };

  const handleAdoptSharedPlan = (
    options?: { allowOverwriteBackup?: boolean }
  ): AdoptSharedPlanResult => {
    const action = adoptSharedPlan(session);
    if (action.backupOwnPlanJson) {
      const existingBackup = readBackup();
      if (hasBackupBeforeSharedContent(existingBackup) && !options?.allowOverwriteBackup) {
        return { ok: false, reason: 'confirm-overwrite-backup' };
      }
      const backupWritten = tryWriteBackup(action.backupOwnPlanJson);
      if (!backupWritten) {
        return { ok: false, reason: 'backup-write-failed' };
      }
      notifyBackupChange(true);
    }
    initialSharedPlanJson = null;
    setSession(action.nextState);
    if (action.shouldStripHash) {
      deps.stripPlanHash();
    }
    if (action.shouldSaveCurrentPlan) {
      markUserInteracted();
      const currentJson = deps.getState().exportJson();
      deps.getState().saveToLocalStorage(currentJson);
    }
    return { ok: true };
  };

  const handleReturnToOwnPlan = () => {
    const action = returnToOwnPlan(session);
    scheduler.cancel();
    initialSharedPlanJson = null;
    setSession(action.nextState);
    runWithoutAutosave(() => {
      if (action.restoreOwnPlanJson) {
        deps.getState().importJson(action.restoreOwnPlanJson, { clearHistory: true });
      } else {
        deps.getState().loadFromLocalStorage();
      }
    });
    if (action.shouldStripHash) {
      deps.stripPlanHash();
    }
  };

  const handleSwapWithBackupPlan = (): SwapWithBackupResult => {
    // The swap moves the plan on screen into the backup slot. While a shared plan is open that is
    // not the user's own plan, which would then be overwritten in both slots.
    if (session.mode === 'shared-protecting') {
      return { ok: false, reason: 'shared-plan-open' };
    }
    const backupJson = readBackup();
    if (!hasBackupBeforeSharedContent(backupJson)) {
      notifyBackupChange(false);
      return { ok: false, reason: 'no-backup' };
    }
    if (!parsePlanJson(backupJson)) {
      return { ok: false, reason: 'invalid-backup' };
    }
    const currentJson = deps.getState().exportJson();
    const backupWritten = tryWriteBackup(currentJson);
    if (!backupWritten) {
      return { ok: false, reason: 'backup-write-failed' };
    }
    scheduler.cancel();
    initialSharedPlanJson = null;
    const shouldStripHash = session.hashPresent;
    if (session.mode !== 'normal') {
      setSession(createNormalPlanSession());
    }
    if (shouldStripHash) {
      deps.stripPlanHash();
    }
    const imported = runWithoutAutosave(() =>
      deps.getState().importJson(backupJson, { clearHistory: true })
    );
    if (!imported) {
      tryWriteBackup(backupJson);
      return { ok: false, reason: 'invalid-backup' };
    }
    markUserInteracted();
    deps.getState().saveToLocalStorage(deps.getState().exportJson());
    notifyBackupChange(true);
    return { ok: true };
  };

  const shouldWarnBeforeUnload = (): boolean => {
    if (session.mode !== 'shared-protecting' || !session.hasUnsavedChanges) {
      return false;
    }
    if (initialSharedPlanJson !== null) {
      return deps.getState().exportJson() !== initialSharedPlanJson;
    }
    return true;
  };

  const handleBeforeUnload = (event?: BeforeUnloadEventLike): boolean => {
    if (shouldWarnBeforeUnload()) {
      if (event) {
        event.preventDefault();
        event.returnValue = '';
      }
      return true;
    }
    flush();
    return false;
  };

  const flush = () => {
    if (!session.autosavePaused) {
      scheduler.flush();
    }
  };

  const dispose = () => {
    cancelled = true;
    if (unsub) {
      unsub();
      unsub = null;
    }
    if (!session.autosavePaused) {
      scheduler.flush();
    } else {
      scheduler.cancel();
    }
  };

  return {
    start,
    getSession: () => session,
    hasBackupBeforeShared: () => hasBackupBeforeSharedContent(readBackup()),
    handleAdoptSharedPlan,
    handleReturnToOwnPlan,
    handleSwapWithBackupPlan,
    shouldWarnBeforeUnload,
    handleBeforeUnload,
    flush,
    dispose,
  };
}
