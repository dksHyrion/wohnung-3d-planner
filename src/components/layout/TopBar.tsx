import React, { Suspense, useState, useRef, useEffect } from 'react';
import {
  MousePointer,
  PenTool,
  DoorOpen,
  AppWindow,
  Layers,
  Columns,
  Box,
  Eye,
  EyeOff,
  Magnet,
  Download,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Ruler,
  Sun,
  Moon,
  Camera,
  Undo2,
  Redo2,
  RotateCcw,
  FileText,
  FileUp,
  Footprints,
  HelpCircle,
  Share2,
  SlidersHorizontal,
  FolderOpen,
} from 'lucide-react';
import { useFloorplanStore, CameraPreset } from '../../store/useFloorplanStore';
import { useTranslation } from '../../i18n/useTranslation';
import { getTranslation } from '../../i18n/i18n';
import type { TranslationKey } from '../../i18n/types';
import { formatTimeOfDay } from './formatTimeOfDay';
export { formatTimeOfDay };
import { LanguageSwitch } from './LanguageSwitch';
import { LightingControls } from './LightingControls';
import { JsonPlanDialog } from './JsonPlanDialog';
import { PlanExportDialog } from './PlanExportDialog';
import { KeyboardShortcutsDialog } from './KeyboardShortcutsDialog';
import { ConfirmDialog } from './ConfirmDialog';
import { TopBarMenu } from './TopBarMenu';
import { NumberField } from '../common/NumberField';
import { PRESET_FLOORPLANS } from '../../core/presets';
import {
  CUSTOM_PRESET_VALUE,
  detectMatchingPresetKey,
  shouldConfirmPresetSwitch,
} from '../../core/presetMatch';
import {
  SCENE3D_READY_TIMEOUT_MS,
  runWhen3DSceneReady,
} from '../../core/scene3dReady';
import { EditorTool, ViewMode } from '../../core/types';
import { buildSharePlanUrl } from '../../core/export/urlSnapshot';
import { fitOverlayToViewport } from '../../core/tracingMath';
import { computeFitViewBox } from '../../core/wallMath';
import { prepareOverlayImage } from '../../core/overlayImageStore';

const LazyPlanImportDialog = React.lazy(() =>
  import('./PlanImportDialog').then((m) => ({ default: m.PlanImportDialog }))
);

export async function handleOverlayImageFile(
  file: File,
  dataUrl?: string,
  dimensions?: { naturalWidth: number; naturalHeight: number }
): Promise<void> {
  try {
    const prepared = await prepareOverlayImage(file, dataUrl, dimensions);
    const freshState = useFloorplanStore.getState();
    const naturalWidth = dimensions?.naturalWidth ?? prepared.naturalWidthPx;
    const naturalHeight = dimensions?.naturalHeight ?? prepared.naturalHeightPx;
    const currentViewBox = computeFitViewBox(freshState.corners);
    const placement = fitOverlayToViewport(naturalWidth, naturalHeight, currentViewBox);

    freshState.setOverlayError(null);
    freshState.setBackgroundImage({
      id: prepared.imageId,
      imageId: prepared.imageId,
      url: prepared.url,
      filename: file.name,
      xCm: placement?.xCm ?? 0,
      zCm: placement?.zCm ?? 0,
      widthCm: placement?.widthCm ?? naturalWidth * 0.5,
      heightCm: placement?.heightCm ?? naturalHeight * 0.5,
      opacity: 0.65,
      visible: true,
      locked: false,
      rotationDeg: 0,
      naturalWidthPx: naturalWidth,
      naturalHeightPx: naturalHeight,
    });

    if (freshState.viewMode !== '2d') {
      freshState.setViewMode('2d');
    }
  } catch {
    const lang = useFloorplanStore.getState().language;
    useFloorplanStore
      .getState()
      .setOverlayError(getTranslation(lang, 'topbar.actions.underlayError'));
    return;
  }
}

export function capture3DCanvasSnapshot(
  canvas: { toDataURL: (type: string) => string },
  filenamePrefix: string = 'wohnung-3d'
): boolean {
  try {
    const dataUrl = canvas.toDataURL('image/png');
    if (typeof document !== 'undefined') {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.png`;
      if (document.body) {
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } else {
        a.click();
      }
    }
    return true;
  } catch (err) {
    console.error('Failed to capture 3D canvas snapshot:', err);
    return false;
  }
}

export interface TopBarProps {
  hasBackupBeforeShared?: boolean;
  onRestoreBackupBeforeShared?: () => void;
  backupError?: string | null;
}

export const TopBar: React.FC<TopBarProps> = ({
  hasBackupBeforeShared = false,
  onRestoreBackupBeforeShared,
  backupError = null,
}) => {
  const { t, language } = useTranslation();
  const viewMode = useFloorplanStore((s) => s.viewMode);
  const activeTool = useFloorplanStore((s) => s.activeTool);
  const cutawayEnabled = useFloorplanStore((s) => s.cutawayEnabled);
  const snapToWallEnabled = useFloorplanStore((s) => s.snapToWallEnabled);
  const renderTheme = useFloorplanStore((s) => s.renderTheme);
  const showDimensions3D = useFloorplanStore((s) => s.showDimensions3D);
  const cameraPreset = useFloorplanStore((s) => s.cameraPreset);
  // Primitive selector: TopBar only re-renders when the count changes, not on every drag step.
  const collisionCount = useFloorplanStore(
    (s) => Object.values(s.collisionReports).filter((r) => r.hasCollision).length
  );
  const cameraEyeLevelCm = useFloorplanStore((s) => s.cameraEyeLevelCm);
  const showDecor = useFloorplanStore((s) => s.showDecor);
  const canUndo = useFloorplanStore((s) => s.canUndo);
  const canRedo = useFloorplanStore((s) => s.canRedo);
  const undo = useFloorplanStore((s) => s.undo);
  const redo = useFloorplanStore((s) => s.redo);
  const toggleKeyboardShortcuts = useFloorplanStore((s) => s.toggleKeyboardShortcuts);

  const setViewMode = useFloorplanStore((s) => s.setViewMode);
  const setActiveTool = useFloorplanStore((s) => s.setActiveTool);
  const setCutawayEnabled = useFloorplanStore((s) => s.setCutawayEnabled);
  const setSnapToWallEnabled = useFloorplanStore((s) => s.setSnapToWallEnabled);
  const setRenderTheme = useFloorplanStore((s) => s.setRenderTheme);
  const setShowDimensions3D = useFloorplanStore((s) => s.setShowDimensions3D);
  const setCameraPreset = useFloorplanStore((s) => s.setCameraPreset);
  const setCameraEyeLevelCm = useFloorplanStore((s) => s.setCameraEyeLevelCm);
  const setShowDecor = useFloorplanStore((s) => s.setShowDecor);
  const loadPreset = useFloorplanStore((s) => s.loadPreset);
  const exportJson = useFloorplanStore((s) => s.exportJson);
  const importJson = useFloorplanStore((s) => s.importJson);
  const showPassageHeatmap = useFloorplanStore((s) => s.showPassageHeatmap);
  const setShowPassageHeatmap = useFloorplanStore((s) => s.setShowPassageHeatmap);
  const passageReport = useFloorplanStore((s) => s.passageReport);
  const overlayError = useFloorplanStore((s) => s.overlayError);
  // Primitive selector: returns matching preset key or null, avoiding re-renders during drag.
  const matchedPresetKey = useFloorplanStore(detectMatchingPresetKey);
  const presetSelectValue = matchedPresetKey ?? CUSTOM_PRESET_VALUE;
  const exportSlug = matchedPresetKey ?? 'custom';

  const [pendingPresetKey, setPendingPresetKey] = useState<string | null>(null);
  const [pending3dExport, setPending3dExport] = useState<
    'snapshot' | 'glb' | 'usdz' | null
  >(null);
  const [export3dError, setExport3dError] = useState<string | null>(null);
  const [jsonModalMode, setJsonModalMode] = useState<'export' | 'import' | null>(null);
  const [jsonText, setJsonText] = useState<string>('');
  const [importError, setImportError] = useState<string | null>(null);

  const [planExportModalOpen, setPlanExportModalOpen] = useState<boolean>(false);
  const [structuredImportOpen, setStructuredImportOpen] = useState<boolean>(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState<boolean>(false);
  const [planScale, setPlanScale] = useState<'1:50' | '1:100'>('1:50');
  const [planPaper, setPlanPaper] = useState<'A4' | 'A3'>('A4');
  const [planOrientation, setPlanOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const [planIncludeFurniture, setPlanIncludeFurniture] = useState<boolean>(true);
  const [planIncludeDimensions, setPlanIncludeDimensions] = useState<boolean>(true);
  const [planTitle, setPlanTitle] = useState<string>('Grundriss Plan');
  const [shareFeedback, setShareFeedback] = useState<'copied' | 'too-large' | 'error' | null>(null);

  const overlayFileInputRef = useRef<HTMLInputElement | null>(null);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const mountedRef = useRef<boolean>(true);

  const scheduleTimer = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timersRef.current.delete(id);
      fn();
    }, ms);
    timersRef.current.add(id);
  };

  useEffect(() => {
    mountedRef.current = true;
    const timers = timersRef.current;
    return () => {
      mountedRef.current = false;
      for (const id of timers) clearTimeout(id);
      timers.clear();
    };
  }, []);

  const triggerDownload = (content: string, mimeType: string, filename: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    scheduleTimer(() => URL.revokeObjectURL(url), 1000);
    setPlanExportModalOpen(false);
  };

  const getPlanExportData = () => {
    const {
      corners,
      walls,
      openings,
      furniture,
      rugs,
      roomLabels,
      roofSlopes,
      fixtures,
      levels,
      stairs,
    } = useFloorplanStore.getState();
    return {
      corners,
      walls,
      openings,
      furniture,
      rugs,
      roomLabels,
      roofSlopes,
      fixtures,
      levels,
      stairs,
    };
  };

  const handleDownloadPlanSvg = async () => {
    const { exportScaledFloorplanSvg } = await import('../../core/export/planSvgExport');
    const data = getPlanExportData();
    const activeLevelId = useFloorplanStore.getState().activeLevelId;
    const svg = exportScaledFloorplanSvg(data, {
      scale: planScale,
      paperSize: planPaper,
      orientation: planOrientation,
      includeFurniture: planIncludeFurniture,
      includeDimensions: planIncludeDimensions,
      projectTitle: planTitle.trim() || (language === 'en' ? 'Floorplan Plan' : 'Grundriss Plan'),
      language,
      levelId: activeLevelId,
    });
    triggerDownload(
      svg,
      'image/svg+xml;charset=utf-8',
      `plan-${planScale.replace(':', '_')}-${exportSlug}.svg`
    );
  };

  const handleDownloadPlanDxf = async () => {
    const { exportFloorplanDxf } = await import('../../core/export/dxfExport');
    const data = getPlanExportData();
    const activeLevelId = useFloorplanStore.getState().activeLevelId;
    const dxf = exportFloorplanDxf(data, {
      includeFurniture: planIncludeFurniture,
      includeDimensions: planIncludeDimensions,
      language,
      levelId: activeLevelId,
    });
    triggerDownload(dxf, 'application/dxf;charset=utf-8', `plan-${exportSlug}.dxf`);
  };

  const handleDownloadBomCsv = async () => {
    const { exportFurnitureBomCsv } = await import('../../core/export/bomExport');
    const data = getPlanExportData();
    const csv = exportFurnitureBomCsv(data, { language });
    triggerDownload(csv, 'text/csv;charset=utf-8', `stueckliste-${exportSlug}.csv`);
  };

  const handleDownloadBomMd = async () => {
    const { exportFurnitureBomMarkdown } = await import('../../core/export/bomExport');
    const data = getPlanExportData();
    const md = exportFurnitureBomMarkdown(data, {
      projectTitle: planTitle.trim() || undefined,
      language,
    });
    triggerDownload(md, 'text/markdown;charset=utf-8', `stueckliste-${exportSlug}.md`);
  };

  const handleExportSnapshot = async () => {
    if (pending3dExport !== null) return;
    setExport3dError(null);
    setPending3dExport('snapshot');
    const ok = await runWhen3DSceneReady({
      viewMode: useFloorplanStore.getState().viewMode,
      setViewMode,
      timeoutMs: SCENE3D_READY_TIMEOUT_MS,
      onReady: () => {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('wohnung-capture-snapshot', {
              detail: { prefix: `architektur-render-${exportSlug}` },
            })
          );
        }
      },
    });
    if (!mountedRef.current) return;
    setPending3dExport(null);
    if (!ok) {
      setExport3dError(t('planSafety.export3dTimeoutError'));
    }
  };

  const trigger3dModelExport = async (format: 'glb' | 'usdz', filename: string) => {
    if (pending3dExport !== null) return;
    setExport3dError(null);
    setPending3dExport(format);
    const ok = await runWhen3DSceneReady({
      viewMode: useFloorplanStore.getState().viewMode,
      setViewMode,
      timeoutMs: SCENE3D_READY_TIMEOUT_MS,
      onReady: () => {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('wohnung-export-3d', {
              detail: { format, filename },
            })
          );
        }
      },
    });
    if (!mountedRef.current) return;
    setPending3dExport(null);
    if (ok) {
      setPlanExportModalOpen(false);
    } else {
      setExport3dError(t('planSafety.export3dTimeoutError'));
    }
  };

  const handleDownloadGlb = () => {
    void trigger3dModelExport('glb', `wohnung-${exportSlug}.glb`);
  };

  const handleDownloadUsdz = () => {
    void trigger3dModelExport('usdz', `wohnung-${exportSlug}.usdz`);
  };

  const handleCopyShareLink = async (): Promise<'copied' | 'too-large' | 'error'> => {
    const s = useFloorplanStore.getState();
    const baseUrl =
      typeof window !== 'undefined' ? window.location.href : 'https://localhost/';
    const res = await buildSharePlanUrl(baseUrl, {
      corners: s.corners,
      walls: s.walls,
      openings: s.openings,
      furniture: s.furniture,
      rugs: s.rugs,
      roomLabels: s.roomLabels,
      roofSlopes: s.roofSlopes,
      fixtures: s.fixtures,
      levels: s.levels,
      stairs: s.stairs,
      variants: s.layoutVariants,
      activeVariantId: s.activeVariantId,
    });
    if (!res.ok) {
      setShareFeedback('too-large');
      scheduleTimer(() => setShareFeedback(null), 2600);
      return 'too-large';
    }
    try {
      await navigator.clipboard?.writeText(res.url);
      setShareFeedback('copied');
      scheduleTimer(() => setShareFeedback(null), 2000);
      return 'copied';
    } catch {
      setShareFeedback('error');
      scheduleTimer(() => setShareFeedback(null), 2600);
      return 'error';
    }
  };

  const viewButtons: { mode: ViewMode; label: string; icon: React.ReactNode }[] = [
    { mode: '2d', label: t('topbar.views.mode2d'), icon: <Layers size={14} /> },
    { mode: 'split', label: t('topbar.views.split'), icon: <Columns size={14} /> },
    { mode: '3d-iso', label: `3D ${t('topbar.cameraPresets.isometric')}`, icon: <Box size={14} /> },
    { mode: '3d-persp', label: `3D ${t('topbar.cameraPresets.perspective')}`, icon: <Eye size={14} /> },
  ];

  const toolButtons: { tool: EditorTool; label: string; icon: React.ReactNode }[] = [
    { tool: 'select', label: t('topbar.tools.select'), icon: <MousePointer size={14} /> },
    { tool: 'draw-wall', label: t('topbar.tools.wall'), icon: <PenTool size={14} /> },
    { tool: 'add-door', label: t('topbar.tools.door'), icon: <DoorOpen size={14} /> },
    { tool: 'add-window', label: t('topbar.tools.window'), icon: <AppWindow size={14} /> },
    { tool: 'measure', label: t('topbar.tools.measure'), icon: <Ruler size={14} /> },
  ];

  const handleOpenExport = () => {
    setJsonText(exportJson());
    setImportError(null);
    setJsonModalMode('export');
  };

  const handleDownloadJson = () => {
    const content = exportJson();
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `grundriss-${exportSlug}-cm.json`;
    a.click();
    scheduleTimer(() => URL.revokeObjectURL(url), 1000);
  };

  const handleOpenImport = () => {
    setJsonText('');
    setImportError(null);
    setJsonModalMode('import');
  };

  const handleConfirmImport = () => {
    const ok = importJson(jsonText);
    if (!ok) {
      setImportError(t('dialogs.json.invalidJson'));
      return;
    }
    setJsonModalMode(null);
  };

  return (
    <>
      <header className="topbar">
        <div className="topbar-brand">
          <Ruler size={18} color="#818cf8" aria-hidden="true" />
          <h1 className="topbar-brand-heading">{t('topbar.brand')}</h1>
          <span className="topbar-brand-badge">1 Unit = 1 cm</span>
        </div>

        {/* View Mode Switcher */}
        <div className="topbar-group" role="group" aria-label={t('topbar.groups.views')}>
          {viewButtons.map((btn) => (
            <button
              key={btn.mode}
              type="button"
              className={`btn ${viewMode === btn.mode ? 'active' : ''}`}
              onClick={() => setViewMode(btn.mode)}
            >
              {btn.icon}
              <span>{btn.label}</span>
            </button>
          ))}
        </div>

        {/* 2D Editor Tool Selector */}
        <div className="topbar-group" role="group" aria-label={t('topbar.groups.tools')}>
          {toolButtons.map((btn) => (
            <button
              key={btn.tool}
              type="button"
              className={`btn ${activeTool === btn.tool ? 'active' : ''}`}
              onClick={() => setActiveTool(btn.tool)}
            >
              {btn.icon}
              <span>{btn.label}</span>
            </button>
          ))}
        </div>

        {/* Undo / Redo History */}
        <div className="topbar-group" role="group" aria-label={t('topbar.groups.history')}>
          <button
            type="button"
            className="btn btn-outline"
            onClick={undo}
            disabled={!canUndo}
            title={t('topbar.actions.undoTooltip')}
            style={{ opacity: canUndo ? 1 : 0.45 }}
          >
            <Undo2 size={14} />
            <span>{t('topbar.actions.undo')}</span>
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={redo}
            disabled={!canRedo}
            title={t('topbar.actions.redoTooltip')}
            style={{ opacity: canRedo ? 1 : 0.45 }}
          >
            <Redo2 size={14} />
            <span>{t('topbar.actions.redo')}</span>
          </button>
        </div>

        {/* Display & Overlay Options Dropdown */}
        <TopBarMenu
          label={t('topbar.groups.displayMenu')}
          icon={<SlidersHorizontal size={14} aria-hidden="true" />}
          badge={
            passageReport && passageReport.criticalCount > 0
              ? passageReport.criticalCount
              : null
          }
        >
          <button
            type="button"
            className={`btn ${cutawayEnabled ? 'active' : ''}`}
            aria-pressed={cutawayEnabled}
            onClick={() => setCutawayEnabled(!cutawayEnabled)}
            title={t('topbar.actions.cutawayTitle')}
          >
            {cutawayEnabled ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
            <span>{t('topbar.actions.cutawayLabel')}</span>
          </button>
          <button
            type="button"
            className={`btn ${snapToWallEnabled ? 'active' : ''}`}
            aria-pressed={snapToWallEnabled}
            onClick={() => setSnapToWallEnabled(!snapToWallEnabled)}
            title={t('topbar.actions.wallSnapping')}
          >
            <Magnet size={14} aria-hidden="true" />
            <span>{t('topbar.actions.wallSnapLabel')}</span>
          </button>
          <button
            type="button"
            className={`btn ${renderTheme === 'studio' ? 'active' : ''}`}
            aria-pressed={renderTheme === 'studio'}
            onClick={() =>
              setRenderTheme(renderTheme === 'studio' ? 'blueprint' : 'studio')
            }
            title={
              renderTheme === 'studio'
                ? t('topbar.actions.themeBlueprintTitle')
                : t('topbar.actions.themeStudioTitle')
            }
          >
            {renderTheme === 'studio' ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
            <span>{renderTheme === 'studio' ? 'Studio' : 'Blueprint'}</span>
          </button>
          <button
            type="button"
            className={`btn ${showDimensions3D ? 'active' : ''}`}
            aria-pressed={showDimensions3D}
            onClick={() => setShowDimensions3D(!showDimensions3D)}
            title={t('topbar.actions.dimensions')}
          >
            <Ruler size={14} aria-hidden="true" />
            <span>{t('topbar.actions.dimensionsLabel')}</span>
          </button>
          <button
            type="button"
            className={`btn ${showDecor ? 'active' : ''}`}
            aria-pressed={showDecor}
            onClick={() => setShowDecor(!showDecor)}
            title={showDecor ? t('topbar.actions.decorTitleActive') : t('topbar.actions.decorTitleInactive')}
          >
            <span>{showDecor ? t('topbar.actions.decorLabelActive') : t('topbar.actions.decorLabelInactive')}</span>
          </button>
          <button
            type="button"
            className={`btn ${showPassageHeatmap ? 'active' : ''}`}
            aria-pressed={showPassageHeatmap}
            onClick={() => setShowPassageHeatmap(!showPassageHeatmap)}
            title={t('topbar.actions.passagesTitle')}
          >
            <Footprints size={14} aria-hidden="true" />
            <span>
              {passageReport && passageReport.criticalCount > 0
                ? `${t('topbar.actions.passagesLabel')} (${passageReport.criticalCount} ⚠️)`
                : t('topbar.actions.passagesLabel')}
            </span>
          </button>
        </TopBarMenu>

        {/* Architectural Camera Presets */}
        <div className="topbar-group" role="group" aria-label={t('topbar.groups.camera')}>
          <Camera size={14} color="#818cf8" />
          <select
            aria-label={t('topbar.groups.camera')}
            className="select-input"
            style={{ width: '210px' }}
            value={cameraPreset}
            onChange={(e) => {
              const val = e.target.value as CameraPreset;
              setCameraPreset(val);
              if (viewMode === '2d') {
                setViewMode('3d-persp');
              }
            }}
          >
            <option value="axonometric">
              {t('topbar.cameraPresets.axonometric')}
            </option>
            <option value="isometric">
              {t('topbar.cameraPresets.isometric')} 45°
            </option>
            <option value="top-down">
              {t('topbar.cameraPresets.topDown')} (Top-Down)
            </option>
            <option value="first-person">
              {t('topbar.cameraPresets.eyeLevelOption', { cm: cameraEyeLevelCm })}
            </option>
          </select>
          {cameraPreset === 'first-person' && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <button
                type="button"
                className={`btn ${cameraEyeLevelCm === 170 ? 'active' : ''}`}
                onClick={() => setCameraEyeLevelCm(170)}
                title={t('topbar.cameraPresets.adultTitle')}
              >
                <span>170 cm</span>
              </button>
              <button
                type="button"
                className={`btn ${cameraEyeLevelCm === 115 ? 'active' : ''}`}
                onClick={() => setCameraEyeLevelCm(115)}
                title={t('topbar.cameraPresets.childTitle')}
              >
                <span>115 cm</span>
              </button>
              <NumberField
                min={50}
                max={250}
                step={5}
                value={cameraEyeLevelCm}
                onCommit={setCameraEyeLevelCm}
                aria-label={t('topbar.cameraPresets.eyeLevelAria')}
                title={t('topbar.cameraPresets.eyeLevelTitle')}
                className="select-input"
                style={{ width: '72px' }}
              />
            </div>
          )}
        </div>

        {/* Atmosphere & Lighting Controls (only when 3D is active) */}
        <LightingControls />

        {/* Preset Selector & File/Export Dropdown */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <select
            aria-label={t('topbar.actions.presetAria')}
            className="select-input"
            style={{ width: '215px' }}
            value={presetSelectValue}
            onChange={(e) => {
              const key = e.target.value;
              if (key === CUSTOM_PRESET_VALUE || !(key in PRESET_FLOORPLANS)) {
                return;
              }
              if (shouldConfirmPresetSwitch(useFloorplanStore.getState())) {
                setPendingPresetKey(key);
              } else {
                loadPreset(key);
              }
            }}
          >
            {matchedPresetKey === null && (
              <option value={CUSTOM_PRESET_VALUE}>
                {t('planSafety.customPlanOption')}
              </option>
            )}
            {Object.entries(PRESET_FLOORPLANS).map(([key, preset]) => {
              const translatedLabel = t(`topbar.presets.${key}` as TranslationKey);
              const label =
                translatedLabel && !translatedLabel.startsWith('topbar.presets.')
                  ? translatedLabel
                  : preset.label;
              return (
                <option key={key} value={key}>
                  {label}
                </option>
              );
            })}
          </select>

          <input
            ref={overlayFileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                handleOverlayImageFile(file).catch(() =>
                  useFloorplanStore
                    .getState()
                    .setOverlayError(t('topbar.actions.underlayError'))
                );
              }
              e.target.value = '';
            }}
          />

          <TopBarMenu
            label={
              pending3dExport !== null
                ? t('planSafety.waiting3dExport')
                : t('topbar.groups.fileMenu')
            }
            icon={<FolderOpen size={14} aria-hidden="true" />}
            align="right"
          >
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setExport3dError(null);
                setPlanExportModalOpen(true);
              }}
              title={t('topbar.actions.export')}
            >
              <FileText size={14} aria-hidden="true" />
              <span>{t('topbar.actions.planSvgLabel')}</span>
            </button>

            <button
              type="button"
              className="btn btn-outline"
              disabled={pending3dExport !== null}
              aria-busy={pending3dExport === 'snapshot'}
              onClick={() => void handleExportSnapshot()}
              title={t('topbar.actions.exportRenderTitle')}
            >
              <Camera size={14} aria-hidden="true" />
              <span>
                {pending3dExport === 'snapshot'
                  ? t('planSafety.waiting3dExport')
                  : t('topbar.actions.exportRenderLabel')}
              </span>
            </button>

            <button
              type="button"
              className="btn btn-outline"
              onClick={handleOpenExport}
              title={t('topbar.actions.jsonExportTitle')}
            >
              <Download size={14} aria-hidden="true" />
              <span>{t('topbar.actions.jsonExportLabel')}</span>
            </button>

            <button
              type="button"
              className="btn btn-outline"
              onClick={() => void handleCopyShareLink()}
              title={t('dialogs.json.copyShareLink')}
            >
              <Share2 size={14} aria-hidden="true" />
              <span>
                {shareFeedback === 'copied'
                  ? t('dialogs.json.shareCopied')
                  : shareFeedback === 'too-large'
                    ? t('dialogs.json.shareTooLarge')
                    : t('dialogs.json.copyShareLink')}
              </span>
            </button>

            <div className="topbar-menu-divider" />

            <button
              type="button"
              className="btn btn-outline"
              onClick={() => overlayFileInputRef.current?.click()}
              title={t('topbar.actions.overlay')}
            >
              <FileUp size={14} aria-hidden="true" />
              <span>{t('topbar.actions.underlayLabel')}</span>
            </button>

            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setStructuredImportOpen(true)}
              title={t('dialogs.structuredImport.buttonTitle')}
            >
              <FileUp size={14} aria-hidden="true" />
              <span>{t('dialogs.structuredImport.buttonLabel')}</span>
            </button>

            <button
              type="button"
              className="btn btn-outline"
              onClick={handleOpenImport}
              title={t('topbar.actions.jsonImportTitle')}
            >
              <Upload size={14} aria-hidden="true" />
              <span>{t('topbar.actions.jsonImportLabel')}</span>
            </button>

            <div className="topbar-menu-divider" />

            {hasBackupBeforeShared && onRestoreBackupBeforeShared && (
              <button
                type="button"
                className="btn btn-outline"
                data-testid="restore-previous-own-plan"
                onClick={onRestoreBackupBeforeShared}
                title={t('planSafety.restorePreviousOwnPlanTitle')}
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>{t('planSafety.restorePreviousOwnPlanButton')}</span>
              </button>
            )}

            <button
              type="button"
              className="btn btn-danger"
              onClick={() => setResetConfirmOpen(true)}
              title={t('topbar.actions.resetPlan')}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>{t('topbar.actions.resetLabel')}</span>
            </button>
          </TopBarMenu>

          {overlayError && <span className="form-label" role="alert">{overlayError}</span>}
          {backupError && (
            <span className="form-label" role="alert" data-testid="restore-backup-error">
              {backupError}
            </span>
          )}
          {export3dError && (
            <span className="form-label" role="alert" data-testid="export-3d-error">
              {export3dError}
            </span>
          )}

          <button
            type="button"
            className="btn btn-outline"
            onClick={toggleKeyboardShortcuts}
            title={t('topbar.actions.shortcuts')}
            aria-label={t('topbar.actions.shortcuts')}
          >
            <HelpCircle size={14} aria-hidden="true" />
          </button>

          <LanguageSwitch />

          {/* Global Collision Status Badge */}
          <div
            className={`status-badge ${collisionCount === 0 ? 'ok' : 'conflict'}`}
            role="status"
            aria-live="polite"
            title={t('topbar.actions.collisionTitle')}
          >
            {collisionCount === 0 ? (
              <>
                <CheckCircle2 size={14} />
                <span>{t('topbar.actions.collisionStatusZero')}</span>
              </>
            ) : (
              <>
                <AlertTriangle size={14} />
                <span>
                  {collisionCount === 1
                    ? t('topbar.actions.collisionStatusSingular')
                    : t('topbar.actions.collisionStatusPlural', { count: collisionCount })}
                </span>
              </>
            )}
          </div>
        </div>
      </header>

      <JsonPlanDialog
        jsonModalMode={jsonModalMode}
        setJsonModalMode={setJsonModalMode}
        jsonText={jsonText}
        setJsonText={setJsonText}
        importError={importError}
        handleDownloadJson={handleDownloadJson}
        handleConfirmImport={handleConfirmImport}
        handleCopyShareLink={handleCopyShareLink}
      />
      <PlanExportDialog
        planExportModalOpen={planExportModalOpen}
        setPlanExportModalOpen={setPlanExportModalOpen}
        planScale={planScale}
        setPlanScale={setPlanScale}
        planPaper={planPaper}
        setPlanPaper={setPlanPaper}
        planOrientation={planOrientation}
        setPlanOrientation={setPlanOrientation}
        planIncludeFurniture={planIncludeFurniture}
        setPlanIncludeFurniture={setPlanIncludeFurniture}
        planIncludeDimensions={planIncludeDimensions}
        setPlanIncludeDimensions={setPlanIncludeDimensions}
        planTitle={planTitle}
        setPlanTitle={setPlanTitle}
        handleDownloadPlanSvg={handleDownloadPlanSvg}
        handleDownloadPlanDxf={handleDownloadPlanDxf}
        handleDownloadBomCsv={handleDownloadBomCsv}
        handleDownloadBomMd={handleDownloadBomMd}
        handleDownloadGlb={handleDownloadGlb}
        handleDownloadUsdz={handleDownloadUsdz}
        pending3dFormat={
          pending3dExport === 'glb' || pending3dExport === 'usdz'
            ? pending3dExport
            : null
        }
        export3dError={export3dError}
      />
      {structuredImportOpen && (
        <Suspense fallback={null}>
          <LazyPlanImportDialog
            isOpen={structuredImportOpen}
            onClose={() => setStructuredImportOpen(false)}
          />
        </Suspense>
      )}
      <KeyboardShortcutsDialog />
      <ConfirmDialog
        isOpen={pendingPresetKey !== null}
        title={t('planSafety.presetSwitchTitle')}
        message={t('planSafety.presetSwitchMessage')}
        confirmLabel={t('planSafety.presetSwitchConfirm')}
        onCancel={() => setPendingPresetKey(null)}
        onConfirm={() => {
          const key = pendingPresetKey;
          setPendingPresetKey(null);
          if (key) {
            loadPreset(key);
          }
        }}
      />
      <ConfirmDialog
        isOpen={resetConfirmOpen}
        title={t('dialogs.confirm.resetTitle')}
        message={t('dialogs.confirm.resetMessage')}
        confirmLabel={t('dialogs.confirm.resetConfirm')}
        onCancel={() => setResetConfirmOpen(false)}
        onConfirm={() => {
          setResetConfirmOpen(false);
          loadPreset('standard-55');
        }}
      />
    </>
  );
};
