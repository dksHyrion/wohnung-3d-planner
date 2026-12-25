import React from 'react';
import { Trash2, RotateCw, Upload, X, Copy } from 'lucide-react';
import { useFloorplanStore } from '../../store/useFloorplanStore';
import { useTranslation } from '../../i18n/useTranslation';
import { useContinuousUndo } from '../../hooks/useContinuousUndo';
import { FurnitureClearanceSection } from './FurnitureClearanceSection';
import type { FurnitureItem } from '../../core/types';
import { isFurnitureVisualType, resolveFurnitureVisual } from '../../core/furnitureVisual';
import {
  parseGlbSceneAndDimensionsCm,
  putCustomModelBlob,
} from '../../core/customModelStore';
import {
  FURNITURE_VISUAL_OPTIONS,
  getFurnitureVisualLabel,
} from '../../core/furnitureVisualCatalog';
import {
  OSAKA_POSES,
  MASTERLIFT_HEIGHT,
  clampMasterliftHeightCm,
  FurniturePose,
} from '../../core/knownFurniture';
import { disposeObjectSubtree } from '../viewer3d/furniture/CustomGlbModel';
import { NumberField } from '../common/NumberField';

export function FurnitureInspector({
  selectedFurniture,
}: {
  selectedFurniture: FurnitureItem;
}) {
  const { t, language } = useTranslation();
  const collisionReports = useFloorplanStore((s) => s.collisionReports);
  const updateFurniture = useFloorplanStore((s) => s.updateFurniture);
  const duplicateFurniture = useFloorplanStore((s) => s.duplicateFurniture);
  const removeFurniture = useFloorplanStore((s) => s.removeFurniture);
  const masterliftUndo = useContinuousUndo();
  const colorUndo = useContinuousUndo();
  const toggleFurnitureRealStatus = useFloorplanStore((s) => s.toggleFurnitureRealStatus);
  const resetFurnitureToCatalogDimensions = useFloorplanStore(
    (s) => s.resetFurnitureToCatalogDimensions
  );

  const idBrand = React.useId();
  const idModel = React.useId();
  const idName = React.useId();
  const idVisual = React.useId();
  const idWidth = React.useId();
  const idMasterlift = React.useId();
  const idHeight = React.useId();
  const idDepth = React.useId();
  const idElevation = React.useId();
  const idPosX = React.useId();
  const idPosZ = React.useId();
  const idRotation = React.useId();
  const idColor = React.useId();
  const idClearanceZone = React.useId();
  const glbInputRef = React.useRef<HTMLInputElement | null>(null);
  const [glbError, setGlbError] = React.useState<string | null>(null);

  const handleGlbFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setGlbError(null);
      const buffer = await file.arrayBuffer();
      const parsed = await parseGlbSceneAndDimensionsCm(buffer);
      let widthCm: number;
      let heightCm: number;
      let depthCm: number;
      try {
        widthCm = Math.round(parsed.widthCm);
        heightCm = Math.round(parsed.heightCm);
        depthCm = Math.round(parsed.depthCm);
      } finally {
        disposeObjectSubtree(parsed.scene);
      }
      const modelId = `glb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      await putCustomModelBlob(modelId, file);
      updateFurniture(selectedFurniture.id, {
        customModelId: modelId,
        customModelFilename: file.name,
        widthCm,
        heightCm,
        depthCm,
      });
    } catch {
      setGlbError(t('inspector.furniture.customGlb.error'));
    }
  };

  const report = collisionReports[selectedFurniture.id];

  const effectiveVisual =
    selectedFurniture.visual ?? resolveFurnitureVisual(selectedFurniture);

  const hasCatalogDims =
    selectedFurniture.catalogWidthCm !== undefined &&
    selectedFurniture.catalogHeightCm !== undefined &&
    selectedFurniture.catalogDepthCm !== undefined;
  const hasCatalogDeviation =
    hasCatalogDims &&
    (Math.abs(selectedFurniture.widthCm - selectedFurniture.catalogWidthCm!) > 0.05 ||
      Math.abs(selectedFurniture.heightCm - selectedFurniture.catalogHeightCm!) > 0.05 ||
      Math.abs(selectedFurniture.depthCm - selectedFurniture.catalogDepthCm!) > 0.05);

  return (
    <section className="sidebar-section">
      <div className="sidebar-title">
        <span>{t('inspector.furniture.titleWithUnit')}</span>
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => removeFurniture(selectedFurniture.id)}
        >
          <Trash2 size={13} />
          <span>{t('inspector.furniture.deleteFurniture')}</span>
        </button>
      </div>

      {/* Furniture Inventory Status Badge & Toggle */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          padding: '2px 0',
        }}
      >
        <div
          style={{
            background: selectedFurniture.isRealFurniture
              ? 'rgba(16, 185, 129, 0.15)'
              : 'rgba(148, 163, 184, 0.12)',
            color: selectedFurniture.isRealFurniture ? '#34d399' : '#cbd5e1',
            border: `1px solid ${
              selectedFurniture.isRealFurniture
                ? 'rgba(16, 185, 129, 0.35)'
                : 'rgba(148, 163, 184, 0.3)'
            }`,
            fontSize: '0.74rem',
            padding: '3px 8px',
            borderRadius: '999px',
            fontWeight: 600,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
          }}
        >
          <span>{selectedFurniture.isRealFurniture ? '🟢' : '⚪'}</span>
          <span>
            {selectedFurniture.isRealFurniture
              ? t('inspector.furniture.realBadge')
              : t('inspector.furniture.placeholderBadge')}
          </span>
        </div>
      </div>

      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          fontSize: '0.78rem',
          cursor: 'pointer',
          userSelect: 'none',
          color: '#e2e8f0',
          padding: '2px 0 6px 0',
        }}
      >
        <input
          type="checkbox"
          checked={Boolean(selectedFurniture.isRealFurniture)}
          onChange={() => toggleFurnitureRealStatus(selectedFurniture.id)}
          style={{ cursor: 'pointer', accentColor: '#6366f1' }}
        />
        <span>{t('inspector.furniture.markAsReal')}</span>
      </label>

      {selectedFurniture.isRealFurniture && (
        <div className="form-grid" style={{ marginBottom: '4px' }}>
          <div className="form-field">
            <label htmlFor={idBrand} className="form-label">{t('inspector.furniture.brand')}</label>
            <input
              id={idBrand}
              type="text"
              className="text-input"
              placeholder={t('inspector.furniture.brandPlaceholder')}
              value={selectedFurniture.brand ?? ''}
              onChange={(e) =>
                updateFurniture(selectedFurniture.id, {
                  brand: e.target.value,
                })
              }
            />
          </div>
          <div className="form-field">
            <label htmlFor={idModel} className="form-label">{t('inspector.furniture.model')}</label>
            <input
              id={idModel}
              type="text"
              className="text-input"
              placeholder={t('inspector.furniture.modelPlaceholder')}
              value={selectedFurniture.modelName ?? ''}
              onChange={(e) =>
                updateFurniture(selectedFurniture.id, {
                  modelName: e.target.value,
                })
              }
            />
          </div>
        </div>
      )}

      <div className="form-grid">
        <div className="form-field full">
          <label htmlFor={idName} className="form-label">{t('inspector.furniture.name')}</label>
          <input
            id={idName}
            type="text"
            className="text-input"
            value={selectedFurniture.name}
            onChange={(e) =>
              updateFurniture(selectedFurniture.id, {
                name: e.target.value,
              })
            }
          />
        </div>

        <div className="form-field full">
          <label htmlFor={idVisual} className="form-label">{t('inspector.furniture.visualRepresentation')}</label>
          <select
            id={idVisual}
            className="select-input"
            value={selectedFurniture.visual ?? ''}
            onChange={(e) => {
              const value = e.target.value;
              updateFurniture(selectedFurniture.id, {
                visual: isFurnitureVisualType(value) ? value : undefined,
              });
            }}
          >
            <option value="">{t('inspector.furniture.visualAuto')}</option>
            {FURNITURE_VISUAL_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {getFurnitureVisualLabel(option.value, language)}
              </option>
            ))}
          </select>
        </div>

        <div
          className="form-field full"
          data-testid="custom-glb-upload-section"
          style={{
            padding: '8px',
            borderRadius: '6px',
            background: 'rgba(30, 41, 59, 0.45)',
            border: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <span className="form-label" style={{ margin: 0 }}>
            {t('inspector.furniture.customGlb.title')}
          </span>
          <input
            ref={glbInputRef}
            type="file"
            accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
            style={{ display: 'none' }}
            onChange={(e) => void handleGlbFileChange(e)}
          />
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-outline"
              style={{ flex: 1, fontSize: '0.74rem' }}
              onClick={() => glbInputRef.current?.click()}
            >
              <Upload size={13} />
              <span>{t('inspector.furniture.customGlb.upload')}</span>
            </button>
            {selectedFurniture.customModelId && (
              <button
                type="button"
                className="btn btn-danger"
                style={{ fontSize: '0.74rem' }}
                onClick={() =>
                  updateFurniture(selectedFurniture.id, {
                    customModelId: undefined,
                    customModelFilename: undefined,
                  })
                }
              >
                <X size={13} />
                <span>{t('inspector.furniture.customGlb.remove')}</span>
              </button>
            )}
          </div>
          {selectedFurniture.customModelId && (
            <div style={{ fontSize: '0.71rem', color: '#38bdf8' }}>
              {t('inspector.furniture.customGlb.activeFile', {
                filename: selectedFurniture.customModelFilename ?? selectedFurniture.customModelId,
              })}
            </div>
          )}
          <div style={{ fontSize: '0.68rem', color: '#94a3b8' }}>
            {t('inspector.furniture.customGlb.hint')}
          </div>
          {glbError && (
            <div className="diagnostic-box error" style={{ fontSize: '0.72rem' }}>
              {glbError}
            </div>
          )}
        </div>

        <div className="form-field">
          <label htmlFor={idWidth} className="form-label">{t('inspector.furniture.width')}</label>
          <NumberField
            id={idWidth}
            min={1}
            step={1}
            value={selectedFurniture.widthCm}
            onCommit={(val) =>
              updateFurniture(selectedFurniture.id, {
                widthCm: val,
              })
            }
          />
        </div>

        {effectiveVisual === 'boconcept-osaka' && (
          <div className="form-field full">
            <label className="form-label">Osaka</label>
            <div style={{ display: 'flex', gap: '6px' }}>
              {(['closed', 'open'] as FurniturePose[]).map((pose) => {
                const active = (selectedFurniture.pose ?? 'closed') === pose;
                return (
                  <button
                    key={pose}
                    type="button"
                    className={`btn ${active ? 'active' : ''}`}
                    aria-pressed={active}
                    onClick={() => {
                      const spec = OSAKA_POSES[pose];
                      updateFurniture(selectedFurniture.id, {
                        pose,
                        widthCm: spec.widthCm,
                        heightCm: spec.heightCm,
                        depthCm: spec.depthCm,
                        catalogWidthCm: spec.widthCm,
                        catalogHeightCm: spec.heightCm,
                        catalogDepthCm: spec.depthCm,
                      });
                    }}
                  >
                    {pose === 'closed' ? t('inspector.furniture.osakaClosed') : t('inspector.furniture.osakaOpen')}
                  </button>
                );
              })}
            </div>
            {(selectedFurniture.pose ?? 'closed') === 'open' && (
              <p className="form-label" style={{ marginTop: '6px' }}>
                {t('inspector.furniture.osakaHint')}
              </p>
            )}
          </div>
        )}

        {effectiveVisual === 'inwerk-masterlift' && (
          <div className="form-field full">
            <label htmlFor={idMasterlift} className="form-label">
              {t('inspector.furniture.masterliftHeight', {
                min: MASTERLIFT_HEIGHT.minCm,
                max: MASTERLIFT_HEIGHT.maxCm,
              })}
            </label>
            <input
              id={idMasterlift}
              type="range"
              min={MASTERLIFT_HEIGHT.minCm}
              max={MASTERLIFT_HEIGHT.maxCm}
              step={0.5}
              value={clampMasterliftHeightCm(selectedFurniture.heightCm)}
              {...masterliftUndo.handlers}
              onChange={(e) => {
                masterliftUndo.begin();
                updateFurniture(
                  selectedFurniture.id,
                  {
                    heightCm: clampMasterliftHeightCm(Number(e.target.value)),
                  },
                  { recordHistory: false }
                );
              }}
            />
            {(selectedFurniture.heightCm < MASTERLIFT_HEIGHT.minCm ||
              selectedFurniture.heightCm > MASTERLIFT_HEIGHT.maxCm) && (
              <p className="form-label">
                {t('inspector.furniture.masterliftOutOfRange')}
              </p>
            )}
          </div>
        )}

        <div className="form-field">
          <label htmlFor={idHeight} className="form-label">{t('inspector.furniture.height')}</label>
          <NumberField
            id={idHeight}
            min={effectiveVisual === 'inwerk-masterlift' ? MASTERLIFT_HEIGHT.minCm : 1}
            max={effectiveVisual === 'inwerk-masterlift' ? MASTERLIFT_HEIGHT.maxCm : undefined}
            step={effectiveVisual === 'inwerk-masterlift' ? 0.5 : 1}
            value={selectedFurniture.heightCm}
            onCommit={(raw) => {
              const heightCm =
                effectiveVisual === 'inwerk-masterlift'
                  ? clampMasterliftHeightCm(raw)
                  : raw;
              updateFurniture(selectedFurniture.id, { heightCm });
            }}
          />
        </div>

        <div className="form-field">
          <label htmlFor={idDepth} className="form-label">{t('inspector.furniture.depth')}</label>
          <NumberField
            id={idDepth}
            min={1}
            step={1}
            value={selectedFurniture.depthCm}
            onCommit={(val) =>
              updateFurniture(selectedFurniture.id, {
                depthCm: val,
              })
            }
          />
        </div>

        {hasCatalogDeviation && (
          <div
            className="form-field full"
            style={{
              background: 'rgba(234, 179, 8, 0.12)',
              border: '1px solid rgba(234, 179, 8, 0.35)',
              borderRadius: '6px',
              padding: '8px 10px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            <div
              style={{
                fontSize: '0.74rem',
                color: '#fef08a',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontWeight: 600,
              }}
            >
              <span>
                {t('inspector.furniture.catalogDeviation', {
                  width: selectedFurniture.catalogWidthCm ?? 0,
                  height: selectedFurniture.catalogHeightCm ?? 0,
                  depth: selectedFurniture.catalogDepthCm ?? 0,
                })}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-outline"
              style={{ fontSize: '0.72rem', padding: '4px 8px', alignSelf: 'flex-start' }}
              onClick={() => resetFurnitureToCatalogDimensions(selectedFurniture.id)}
            >
              {t('inspector.furniture.resetToCatalog')}
            </button>
          </div>
        )}

        <div className="form-field">
          <label htmlFor={idElevation} className="form-label">{t('inspector.furniture.elevation')}</label>
          <NumberField
            id={idElevation}
            min={0}
            step={5}
            value={selectedFurniture.elevationCm}
            onCommit={(val) =>
              updateFurniture(selectedFurniture.id, {
                elevationCm: val,
              })
            }
          />
          {(effectiveVisual === 'wall-picture' ||
            effectiveVisual === 'picture-rail') && (
            <div style={{ fontSize: '0.68rem', color: '#94a3b8', marginTop: '4px' }}>
              {t('inspector.furniture.elevationHint')}
            </div>
          )}
        </div>

        <div className="form-field">
          <label htmlFor={idPosX} className="form-label">{t('inspector.furniture.posX')}</label>
          <NumberField
            id={idPosX}
            step={5}
            value={selectedFurniture.x}
            onCommit={(val) =>
              updateFurniture(selectedFurniture.id, {
                x: val,
              })
            }
          />
        </div>

        <div className="form-field">
          <label htmlFor={idPosZ} className="form-label">{t('inspector.furniture.posZ')}</label>
          <NumberField
            id={idPosZ}
            step={5}
            value={selectedFurniture.z}
            onCommit={(val) =>
              updateFurniture(selectedFurniture.id, {
                z: val,
              })
            }
          />
        </div>

        <div className="form-field">
          <label htmlFor={idRotation} className="form-label">{t('inspector.furniture.rotation')}</label>
          <NumberField
            id={idRotation}
            step={15}
            value={selectedFurniture.rotationYDeg}
            onCommit={(val) =>
              updateFurniture(selectedFurniture.id, {
                rotationYDeg: val,
              })
            }
          />
        </div>

        <div className="form-field">
          <label htmlFor={idColor} className="form-label">{t('inspector.furniture.color')}</label>
          <input
            id={idColor}
            type="color"
            className="number-input"
            style={{ height: '31px', padding: '2px 4px' }}
            value={selectedFurniture.color}
            {...colorUndo.handlers}
            onChange={(e) => {
              colorUndo.begin();
              updateFurniture(
                selectedFurniture.id,
                {
                  color: e.target.value,
                },
                { recordHistory: false }
              );
            }}
          />
        </div>

        {/* Auszugszonen-Steuerung */}
        {(selectedFurniture.clearanceZoneCm !== undefined ||
          effectiveVisual === 'wardrobe' ||
          effectiveVisual === 'kitchen-unit' ||
          effectiveVisual === 'kitchen-island' ||
          effectiveVisual === 'generic-storage') && (
          <>
            <div className="form-field">
              <label htmlFor={idClearanceZone} className="form-label">{t('inspector.furniture.clearanceZone')}</label>
              <NumberField
                id={idClearanceZone}
                min={0}
                step={5}
                value={selectedFurniture.clearanceZoneCm ?? 0}
                onCommit={(val) =>
                  updateFurniture(selectedFurniture.id, {
                    clearanceZoneCm: Math.max(0, val),
                  })
                }
              />
            </div>
            <div className="form-field full">
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '0.78rem',
                  cursor: 'pointer',
                  userSelect: 'none',
                  color: '#e2e8f0',
                }}
              >
                <input
                  type="checkbox"
                  checked={(selectedFurniture.clearanceZoneCm ?? 0) > 0}
                  onChange={(e) =>
                    updateFurniture(selectedFurniture.id, {
                      clearanceZoneCm: e.target.checked ? 50 : 0,
                    })
                  }
                  style={{ cursor: 'pointer', accentColor: '#6366f1' }}
                />
                <span>{t('inspector.furniture.checkClearanceZone')}</span>
              </label>
            </div>
          </>
        )}

        {/* Bett Nachttisch-Option */}
        {(effectiveVisual === 'bed' ||
          (!selectedFurniture.visual && selectedFurniture.category === 'bedroom' && selectedFurniture.widthCm >= 190)) && (
          <div className="form-field full">
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '0.78rem',
                cursor: 'pointer',
                userSelect: 'none',
                color: '#e2e8f0',
              }}
            >
              <input
                type="checkbox"
                checked={
                  selectedFurniture.hasNightstands === true ||
                  (selectedFurniture.hasNightstands !== false && selectedFurniture.widthCm >= 190)
                }
                onChange={(e) =>
                  updateFurniture(selectedFurniture.id, {
                    hasNightstands: e.target.checked,
                  })
                }
                style={{ cursor: 'pointer', accentColor: '#6366f1' }}
              />
              <span>{t('inspector.furniture.hasNightstandsLabel')}</span>
            </label>
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: '6px' }}>
        <button
          type="button"
          className="btn btn-outline"
          style={{ flex: 1 }}
          onClick={() =>
            updateFurniture(selectedFurniture.id, {
              rotationYDeg: (selectedFurniture.rotationYDeg + 45) % 360,
            })
          }
        >
          <RotateCw size={13} />
          <span>{t('inspector.furniture.rotate45')}</span>
        </button>
        <button
          type="button"
          className="btn btn-outline"
          style={{ flex: 1 }}
          onClick={() =>
            updateFurniture(selectedFurniture.id, {
              rotationYDeg: (selectedFurniture.rotationYDeg + 90) % 360,
            })
          }
        >
          <RotateCw size={13} />
          <span>{t('inspector.furniture.rotate90')}</span>
        </button>
      </div>

      <button
        type="button"
        className="btn btn-outline"
        style={{ width: '100%' }}
        data-testid="duplicate-furniture-btn"
        onClick={() => duplicateFurniture([selectedFurniture.id])}
      >
        <Copy size={13} />
        <span>{t('inspector.furniture.duplicate')}</span>
      </button>

      {/* Live Collision & Wall Fit Diagnostics + Clearances */}
      <FurnitureClearanceSection
        selectedFurniture={selectedFurniture}
        report={report}
      />
    </section>
  );
}
