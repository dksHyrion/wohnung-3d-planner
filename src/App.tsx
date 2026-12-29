import React, { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { floorplanStoreGeneration, useFloorplanStore } from './store/useFloorplanStore';
import {
  AUTOSAVE_BEFORE_SHARED_KEY,
  AUTOSAVE_STORAGE_KEY,
  createAppPersistenceController,
  createNormalPlanSession,
  hasBackupBeforeSharedContent,
  stripPlanHashFromUrl,
  type SharedPlanSessionState,
} from './store/autosave';
import { readPlanFile } from './store/planFile';
import { decodeFloorplanFromUrlHash } from './core/export/urlSnapshot';
import { createKeyboardShortcutController } from './core/keyboardShortcuts';
import { TopBar } from './components/layout/TopBar';
import { ConfirmDialog } from './components/layout/ConfirmDialog';
import { FloorplanCanvas2D } from './components/editor2d/FloorplanCanvas2D';
import { InspectorSidebar } from './components/sidebar/InspectorSidebar';
import { MobileNoticeBanner } from './components/layout/MobileNoticeBanner';
import { useTranslation } from './i18n/useTranslation';

const LazyScene3D = React.lazy(() =>
  import('./components/viewer3d/Scene3D').then((m) => ({ default: m.Scene3D }))
);

function readLocalStorageKeySafe(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

export interface SharedPlanBannerProps {
  visible: boolean;
  onAdopt: () => void;
  onReturn: () => void;
  errorMessage?: string | null;
}

export const SharedPlanBanner: React.FC<SharedPlanBannerProps> = ({
  visible,
  onAdopt,
  onReturn,
  errorMessage,
}) => {
  const { t } = useTranslation();
  if (!visible) return null;

  return (
    <div
      className="shared-plan-banner"
      role="status"
      aria-live="polite"
      data-testid="shared-plan-banner"
    >
      <span className="shared-plan-banner-text">
        {t('planSafety.sharedBannerText')}
      </span>
      <div className="shared-plan-banner-actions">
        <button
          type="button"
          className="btn active"
          onClick={onAdopt}
          data-testid="shared-plan-adopt"
        >
          {t('planSafety.adoptSharedButton')}
        </button>
        <button
          type="button"
          className="btn btn-outline"
          onClick={onReturn}
          data-testid="shared-plan-return"
        >
          {t('planSafety.returnToOwnButton')}
        </button>
      </div>
      {errorMessage && (
        <div
          role="alert"
          data-testid="shared-plan-error"
          style={{ color: '#fca5a5', fontWeight: 500, flexBasis: '100%' }}
        >
          {errorMessage}
        </div>
      )}
    </div>
  );
};

export const App: React.FC = () => {
  const { t, language } = useTranslation();
  const viewMode = useFloorplanStore((s) => s.viewMode);
  const [sharedSession, setSharedSession] = useState<SharedPlanSessionState>(
    createNormalPlanSession
  );
  const [hasBackupBeforeShared, setHasBackupBeforeShared] = useState<boolean>(() =>
    hasBackupBeforeSharedContent(readLocalStorageKeySafe(AUTOSAVE_BEFORE_SHARED_KEY))
  );
  const [confirmOverwriteBackup, setConfirmOverwriteBackup] = useState<boolean>(false);
  const [adoptError, setAdoptError] = useState<string | null>(null);
  const [restoreBackupError, setRestoreBackupError] = useState<string | null>(null);
  const persistenceRef = useRef<ReturnType<typeof createAppPersistenceController> | null>(
    null
  );

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = t('documentTitle');
      document.documentElement.lang = language;
    }
  }, [language, t]);

  useEffect(() => {
    const controller = createKeyboardShortcutController({
      getState: () => useFloorplanStore.getState(),
    });
    const handleKeyDown = (e: KeyboardEvent) => {
      controller.handleKeyDown(e);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useLayoutEffect(() => {
    const controller = createAppPersistenceController({
      getState: () => useFloorplanStore.getState(),
      subscribe: (listener) => useFloorplanStore.subscribe(listener),
      generation: floorplanStoreGeneration,
      getLocationHash: () =>
        typeof window !== 'undefined' ? window.location.hash : '',
      stripPlanHash: () => {
        if (typeof window === 'undefined' || !window.history?.replaceState) return;
        const nextUrl = stripPlanHashFromUrl(window.location.href);
        if (nextUrl !== window.location.href) {
          window.history.replaceState(window.history.state, '', nextUrl);
        }
      },
      decodeSharedHash: decodeFloorplanFromUrlHash,
      readLocalSavedPlan: () => readLocalStorageKeySafe(AUTOSAVE_STORAGE_KEY),
      readLocalBackupBeforeShared: () =>
        readLocalStorageKeySafe(AUTOSAVE_BEFORE_SHARED_KEY),
      writeLocalBackupBeforeShared: (json) => {
        try {
          if (typeof localStorage === 'undefined') return false;
          localStorage.setItem(AUTOSAVE_BEFORE_SHARED_KEY, json);
          return true;
        } catch {
          return false;
        }
      },
      readPlanFile,
      onSessionChange: (next) => {
        setSharedSession(next);
      },
      onBackupChange: (hasBackup) => {
        setHasBackupBeforeShared(hasBackup);
      },
    });
    persistenceRef.current = controller;
    void controller.start();

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      controller.handleBeforeUnload(e);
    };
    const handleHide = () => {
      if (document.visibilityState === 'hidden') controller.flush();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleHide);
    return () => {
      persistenceRef.current = null;
      controller.dispose();
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleHide);
    };
  }, []);

  const performAdoptShared = (allowOverwriteBackup: boolean) => {
    const controller = persistenceRef.current;
    if (!controller) return;
    setAdoptError(null);
    const res = controller.handleAdoptSharedPlan({ allowOverwriteBackup });
    if (res.ok) {
      setConfirmOverwriteBackup(false);
      setRestoreBackupError(null);
      return;
    }
    if (res.reason === 'confirm-overwrite-backup') {
      setConfirmOverwriteBackup(true);
      return;
    }
    setConfirmOverwriteBackup(false);
    setAdoptError(t('planSafety.backupWriteError'));
  };

  const handleReturnToOwn = () => {
    setAdoptError(null);
    setConfirmOverwriteBackup(false);
    persistenceRef.current?.handleReturnToOwnPlan();
  };

  const handleRestorePreviousOwnPlan = () => {
    const controller = persistenceRef.current;
    if (!controller) return;
    setRestoreBackupError(null);
    const res = controller.handleSwapWithBackupPlan();
    if (!res.ok && res.reason !== 'shared-plan-open') {
      setRestoreBackupError(t('planSafety.restoreBackupError'));
    }
  };

  const show2D = viewMode === '2d' || viewMode === 'split';
  const show3D =
    viewMode === 'split' || viewMode === '3d-iso' || viewMode === '3d-persp';

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        {t('common.skipToMain')}
      </a>
      <TopBar
        hasBackupBeforeShared={
          hasBackupBeforeShared && sharedSession.mode !== 'shared-protecting'
        }
        onRestoreBackupBeforeShared={handleRestorePreviousOwnPlan}
        backupError={restoreBackupError}
      />
      <SharedPlanBanner
        visible={sharedSession.showBanner}
        onAdopt={() => performAdoptShared(false)}
        onReturn={handleReturnToOwn}
        errorMessage={adoptError}
      />
      <ConfirmDialog
        isOpen={confirmOverwriteBackup}
        title={t('planSafety.overwriteBackupTitle')}
        message={t('planSafety.overwriteBackupMessage')}
        confirmLabel={t('planSafety.overwriteBackupConfirm')}
        onCancel={() => setConfirmOverwriteBackup(false)}
        onConfirm={() => performAdoptShared(true)}
      />
      <MobileNoticeBanner />
      <main id="main-content" tabIndex={-1} className="workspace-main">
        <div className="viewports-area">
          {show2D && (
            <div className="viewport-pane">
              <FloorplanCanvas2D />
            </div>
          )}
          {show3D && (
            <div className="viewport-pane">
              <Suspense
                fallback={
                  <div className="viewport-loading" role="status">
                    {t('common.loading')}
                  </div>
                }
              >
                <LazyScene3D />
              </Suspense>
            </div>
          )}
        </div>
        <InspectorSidebar />
      </main>
    </div>
  );
};

export default App;
