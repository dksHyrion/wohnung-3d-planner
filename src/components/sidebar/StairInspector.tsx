import React, { useMemo } from 'react';
import { Trash2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useFloorplanStore } from '../../store/useFloorplanStore';
import { useTranslation } from '../../i18n/useTranslation';
import { computeStairGeometry } from '../../core/stairsMath';
import type { Staircase, StaircaseType } from '../../core/types';
import { NumberField } from '../common/NumberField';

export const StairInspector: React.FC<{ selectedStair: Staircase }> = ({
  selectedStair,
}) => {
  const { t } = useTranslation();
  const levels = useFloorplanStore((s) => s.levels);
  const updateStair = useFloorplanStore((s) => s.updateStair);
  const removeStair = useFloorplanStore((s) => s.removeStair);

  const fromLevel = levels.find((l) => l.id === selectedStair.fromLevelId);
  const toLevel = levels.find((l) => l.id === selectedStair.toLevelId);

  const geom = useMemo(
    () => computeStairGeometry(selectedStair, fromLevel, toLevel),
    [selectedStair, fromLevel, toLevel]
  );

  return (
    <section className="sidebar-section" data-testid="stair-inspector-section">
      <div className="sidebar-title">
        <span>{t('stairs.inspectorTitle')}</span>
      </div>

      {/* DIN 18065 live check */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 6,
          padding: '6px 8px',
          borderRadius: 6,
          marginBottom: 8,
          background: geom.din18065Ok
            ? 'rgba(16, 185, 129, 0.14)'
            : 'rgba(245, 158, 11, 0.14)',
          border: `1px solid ${geom.din18065Ok ? '#10b981' : '#f59e0b'}`,
          fontSize: '0.72rem',
          color: geom.din18065Ok ? '#6ee7b7' : '#fcd34d',
        }}
      >
        {geom.din18065Ok ? (
          <CheckCircle2 size={14} style={{ flexShrink: 0, marginTop: 1 }} />
        ) : (
          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
        )}
        <div>
          <div style={{ fontWeight: 700 }}>
            {geom.din18065Ok ? t('stairs.dinOk') : t('stairs.dinWarn')}
          </div>
          <div style={{ fontSize: '0.68rem', opacity: 0.9 }}>
            {t('stairs.dinDetails', {
              s: geom.riserHeightCm.toFixed(1),
              a: geom.treadDepthCm,
              stride: geom.strideMeasureCm.toFixed(1),
            })}
          </div>
        </div>
      </div>

      <div className="form-grid">
        <div className="form-field full">
          <label htmlFor={`stair-type-${selectedStair.id}`} className="form-label">{t('stairs.type')}</label>
          <select
            id={`stair-type-${selectedStair.id}`}
            className="text-input"
            value={selectedStair.type}
            onChange={(e) =>
              updateStair(selectedStair.id, {
                type: e.target.value as StaircaseType,
              })
            }
          >
            <option value="straight">{t('stairs.typeStraight')}</option>
            <option value="l-shaped">{t('stairs.typeLShaped')}</option>
            <option value="u-shaped">{t('stairs.typeUShaped')}</option>
          </select>
        </div>

        <div className="form-field">
          <label htmlFor={`stair-from-${selectedStair.id}`} className="form-label">{t('stairs.fromLevel')}</label>
          <select
            id={`stair-from-${selectedStair.id}`}
            className="text-input"
            value={selectedStair.fromLevelId}
            onChange={(e) =>
              updateStair(selectedStair.id, { fromLevelId: e.target.value })
            }
          >
            {levels.map((l) => (
              <option key={l.id} value={l.id} disabled={l.id === selectedStair.toLevelId}>
                {l.name}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label htmlFor={`stair-to-${selectedStair.id}`} className="form-label">{t('stairs.toLevel')}</label>
          <select
            id={`stair-to-${selectedStair.id}`}
            className="text-input"
            value={selectedStair.toLevelId}
            onChange={(e) =>
              updateStair(selectedStair.id, { toLevelId: e.target.value })
            }
          >
            {levels.map((l) => (
              <option key={l.id} value={l.id} disabled={l.id === selectedStair.fromLevelId}>
                {l.name}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label htmlFor={`stair-width-${selectedStair.id}`} className="form-label">{t('stairs.widthCm')}</label>
          <NumberField
            id={`stair-width-${selectedStair.id}`}
            min={60}
            max={250}
            step={5}
            maxDecimals={1}
            value={selectedStair.widthCm}
            onCommit={(val) =>
              updateStair(selectedStair.id, {
                widthCm: val,
              })
            }
          />
        </div>

        <div className="form-field">
          <label htmlFor={`stair-tread-${selectedStair.id}`} className="form-label">{t('stairs.treadDepthCm')}</label>
          <NumberField
            id={`stair-tread-${selectedStair.id}`}
            min={18}
            max={40}
            step={1}
            maxDecimals={1}
            value={selectedStair.treadDepthCm}
            onCommit={(val) =>
              updateStair(selectedStair.id, {
                treadDepthCm: val,
              })
            }
          />
        </div>

        <div className="form-field">
          <label htmlFor={`stair-risers-${selectedStair.id}`} className="form-label">{t('stairs.riserCount')}</label>
          <NumberField
            id={`stair-risers-${selectedStair.id}`}
            min={3}
            max={40}
            step={1}
            stepFallbackValue={geom.riserCount}
            placeholder={String(geom.riserCount)}
            value={selectedStair.riserCount}
            onCommit={(val) =>
              updateStair(selectedStair.id, {
                riserCount: val,
              })
            }
            onClear={() =>
              updateStair(selectedStair.id, {
                riserCount: undefined,
              })
            }
          />
        </div>

        <div className="form-field">
          <label htmlFor={`stair-rot-${selectedStair.id}`} className="form-label">{t('stairs.rotationDeg')}</label>
          <NumberField
            id={`stair-rot-${selectedStair.id}`}
            step={15}
            maxDecimals={1}
            value={selectedStair.rotationYDeg}
            onCommit={(val) =>
              updateStair(selectedStair.id, {
                rotationYDeg: val,
              })
            }
          />
        </div>

        {selectedStair.type !== 'straight' && (
          <>
            <div className="form-field">
              <label htmlFor={`stair-turn-${selectedStair.id}`} className="form-label">{t('stairs.turnDirection')}</label>
              <select
                id={`stair-turn-${selectedStair.id}`}
                className="text-input"
                value={selectedStair.turnDirection ?? 'right'}
                onChange={(e) =>
                  updateStair(selectedStair.id, {
                    turnDirection: e.target.value as 'left' | 'right',
                  })
                }
              >
                <option value="right">{t('stairs.turnRight')}</option>
                <option value="left">{t('stairs.turnLeft')}</option>
              </select>
            </div>
            <div className="form-field">
              <label htmlFor={`stair-landing-${selectedStair.id}`} className="form-label">{t('stairs.landingLengthCm')}</label>
              <NumberField
                id={`stair-landing-${selectedStair.id}`}
                min={60}
                max={250}
                step={5}
                maxDecimals={1}
                isDerived={selectedStair.landingLengthCm === undefined}
                value={selectedStair.landingLengthCm ?? selectedStair.widthCm}
                onCommit={(val) =>
                  updateStair(selectedStair.id, {
                    landingLengthCm: val,
                  })
                }
              />
            </div>
          </>
        )}

        <div className="form-field full">
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: '0.76rem',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={selectedStair.hasRailing !== false}
              onChange={(e) =>
                updateStair(selectedStair.id, { hasRailing: e.target.checked })
              }
            />
            <span>{t('stairs.hasRailing')}</span>
          </label>
        </div>

        <div className="form-field full">
          <button
            type="button"
            className="btn btn-danger"
            style={{ width: '100%' }}
            onClick={() => removeStair(selectedStair.id)}
          >
            <Trash2 size={14} />
            <span>{t('stairs.deleteStair')}</span>
          </button>
        </div>
      </div>
    </section>
  );
};
