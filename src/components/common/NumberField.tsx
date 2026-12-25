import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from '../../i18n/useTranslation';

export interface NumberFieldProps {
  id?: string;
  value: number | undefined;
  onCommit: (nextValue: number) => void;
  onClear?: () => void;
  min?: number;
  max?: number;
  step?: number;
  stepFallbackValue?: number;
  maxDecimals?: number;
  isDerived?: boolean;
  placeholder?: string;
  className?: string;
  style?: React.CSSProperties;
  disabled?: boolean;
  title?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'data-testid'?: string;
}

interface EditTargetSnapshot {
  onCommit: (nextValue: number) => void;
  onClear?: () => void;
  min?: number;
  max?: number;
  maxDecimals?: number;
  isDerived: boolean;
  initialValue: number | undefined;
}

export function parseNumericDraft(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const normalized = trimmed.replace(',', '.');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) {
    return null;
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function clampNumericValue(num: number, min?: number, max?: number): number {
  let out = num;
  if (min !== undefined && Number.isFinite(min)) out = Math.max(min, out);
  if (max !== undefined && Number.isFinite(max)) out = Math.min(max, out);
  return out;
}

function roundToMaxDecimals(value: number, maxDecimals: number): number {
  const rounded = Number(value.toFixed(maxDecimals));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function formatNumericValue(
  value: number | undefined,
  maxDecimals?: number
): string {
  if (value === undefined || !Number.isFinite(value)) return '';
  if (
    maxDecimals !== undefined &&
    Number.isInteger(maxDecimals) &&
    maxDecimals >= 0
  ) {
    return String(roundToMaxDecimals(value, maxDecimals));
  }
  return String(value);
}

function countDecimals(num: number): number {
  const text = String(num);
  const dotIdx = text.indexOf('.');
  return dotIdx >= 0 ? text.length - dotIdx - 1 : 0;
}

function isEventTargetInside(
  container: HTMLSpanElement | null,
  event: Event
): boolean {
  if (!container) return false;
  if (typeof event.composedPath === 'function') {
    const path = event.composedPath();
    if (path.includes(container)) {
      return true;
    }
  }
  const target = event.target;
  if (!target || typeof container.contains !== 'function') {
    return false;
  }
  try {
    return container.contains(target as Node);
  } catch {
    return false;
  }
}

export const NumberField: React.FC<NumberFieldProps> = ({
  id,
  value,
  onCommit,
  onClear,
  min,
  max,
  step = 1,
  stepFallbackValue,
  maxDecimals,
  isDerived = false,
  placeholder,
  className = 'number-input',
  style,
  disabled = false,
  title,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'data-testid': dataTestId,
}) => {
  const { t } = useTranslation();
  const externalText = formatNumericValue(value, maxDecimals);

  const [isDirty, setIsDirty] = useState(false);
  const [draft, setDraft] = useState(externalText);

  const containerRef = useRef<HTMLSpanElement | null>(null);
  const draftRef = useRef(externalText);
  const dirtyRef = useRef(false);
  const editSnapshotRef = useRef<EditTargetSnapshot | null>(null);
  const prevIdRef = useRef(id);
  const latestPropsRef = useRef({
    value,
    onCommit,
    onClear,
    min,
    max,
    maxDecimals,
    isDerived,
    externalText,
  });
  latestPropsRef.current = {
    value,
    onCommit,
    onClear,
    min,
    max,
    maxDecimals,
    isDerived,
    externalText,
  };

  if (!dirtyRef.current) {
    draftRef.current = externalText;
  }

  const displayedValue = isDirty && dirtyRef.current ? draft : externalText;

  const commitDraft = useCallback((updateState: boolean) => {
    if (!dirtyRef.current) {
      if (updateState) {
        const currentExternal = latestPropsRef.current.externalText;
        draftRef.current = currentExternal;
        setDraft(currentExternal);
        setIsDirty(false);
      }
      return;
    }

    const snapshot: EditTargetSnapshot = editSnapshotRef.current ?? {
      onCommit: latestPropsRef.current.onCommit,
      onClear: latestPropsRef.current.onClear,
      min: latestPropsRef.current.min,
      max: latestPropsRef.current.max,
      maxDecimals: latestPropsRef.current.maxDecimals,
      isDerived: latestPropsRef.current.isDerived,
      initialValue: latestPropsRef.current.value,
    };

    const raw = draftRef.current;
    dirtyRef.current = false;
    editSnapshotRef.current = null;

    if (raw.trim() === '' && snapshot.onClear) {
      if (updateState) {
        draftRef.current = '';
        setDraft('');
        setIsDirty(false);
      }
      if (!snapshot.isDerived && snapshot.initialValue !== undefined) {
        snapshot.onClear();
      }
      return;
    }

    const parsed = parseNumericDraft(raw);
    if (parsed === null) {
      if (updateState) {
        const currentExternal = latestPropsRef.current.externalText;
        draftRef.current = currentExternal;
        setDraft(currentExternal);
        setIsDirty(false);
      }
      return;
    }

    const next = clampNumericValue(parsed, snapshot.min, snapshot.max);
    if (updateState) {
      const nextText = formatNumericValue(next, snapshot.maxDecimals);
      draftRef.current = nextText;
      setDraft(nextText);
      setIsDirty(false);
    }

    if (
      snapshot.isDerived ||
      snapshot.initialValue === undefined ||
      Math.abs(next - snapshot.initialValue) >= 1e-9
    ) {
      snapshot.onCommit(next);
    }
  }, []);

  useEffect(() => {
    if (!isDirty || typeof window === 'undefined') return;
    const handleWindowPointerDown = (event: PointerEvent) => {
      if (!dirtyRef.current) return;
      if (isEventTargetInside(containerRef.current, event)) return;
      commitDraft(true);
    };
    window.addEventListener('pointerdown', handleWindowPointerDown, true);
    return () => {
      window.removeEventListener('pointerdown', handleWindowPointerDown, true);
    };
  }, [isDirty, commitDraft]);

  useEffect(() => {
    if (prevIdRef.current === id) return;
    prevIdRef.current = id;
    if (dirtyRef.current) {
      commitDraft(true);
    } else {
      const currentExternal = latestPropsRef.current.externalText;
      draftRef.current = currentExternal;
      setDraft(currentExternal);
      setIsDirty(false);
    }
  }, [id, commitDraft]);

  useEffect(() => {
    return () => {
      if (dirtyRef.current) {
        commitDraft(false);
      }
    };
  }, [commitDraft]);

  const stepBy = (direction: 1 | -1) => {
    if (disabled) return;
    const stepSize = Number.isFinite(step) && step > 0 ? step : 1;
    const hasOpenDraft = dirtyRef.current;
    const snapshot = hasOpenDraft ? editSnapshotRef.current : null;
    const targetMin = snapshot ? snapshot.min : min;
    const targetMax = snapshot ? snapshot.max : max;
    const targetMaxDecimals = snapshot ? snapshot.maxDecimals : maxDecimals;
    const targetInitialValue = snapshot ? snapshot.initialValue : value;
    const targetOnCommit = snapshot ? snapshot.onCommit : onCommit;

    let base: number;
    if (hasOpenDraft) {
      const parsedDraft = parseNumericDraft(draftRef.current);
      base =
        parsedDraft !== null
          ? parsedDraft
          : (targetInitialValue ?? stepFallbackValue ?? targetMin ?? 0);
    } else {
      const rawBase = value ?? stepFallbackValue ?? min ?? 0;
      base =
        targetMaxDecimals !== undefined &&
        Number.isInteger(targetMaxDecimals) &&
        targetMaxDecimals >= 0
          ? roundToMaxDecimals(rawBase, targetMaxDecimals)
          : rawBase;
    }

    const precision = Math.min(
      6,
      Math.max(countDecimals(base), countDecimals(stepSize))
    );
    const rawNext = Number((base + direction * stepSize).toFixed(precision));
    const next = clampNumericValue(rawNext, targetMin, targetMax);

    dirtyRef.current = false;
    editSnapshotRef.current = null;
    const nextText = formatNumericValue(next, targetMaxDecimals);
    draftRef.current = nextText;
    setDraft(nextText);
    setIsDirty(false);

    if (
      targetInitialValue === undefined ||
      Math.abs(next - targetInitialValue) >= 1e-9
    ) {
      targetOnCommit(next);
    }
  };

  const handleFocus = () => {
    if (!dirtyRef.current) {
      draftRef.current = externalText;
      setDraft(externalText);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextText = e.target.value;
    if (!dirtyRef.current) {
      editSnapshotRef.current = {
        onCommit: latestPropsRef.current.onCommit,
        onClear: latestPropsRef.current.onClear,
        min: latestPropsRef.current.min,
        max: latestPropsRef.current.max,
        maxDecimals: latestPropsRef.current.maxDecimals,
        isDerived: latestPropsRef.current.isDerived,
        initialValue: latestPropsRef.current.value,
      };
    }
    dirtyRef.current = true;
    draftRef.current = nextText;
    setIsDirty(true);
    setDraft(nextText);
  };

  const handleBlur = () => {
    commitDraft(true);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitDraft(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      dirtyRef.current = false;
      editSnapshotRef.current = null;
      draftRef.current = externalText;
      setDraft(externalText);
      setIsDirty(false);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      stepBy(1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      stepBy(-1);
    }
  };

  return (
    <span ref={containerRef} className="number-field" style={style}>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        role="spinbutton"
        aria-valuenow={
          value !== undefined && Number.isFinite(value)
            ? maxDecimals !== undefined &&
              Number.isInteger(maxDecimals) &&
              maxDecimals >= 0
              ? roundToMaxDecimals(value, maxDecimals)
              : value
            : undefined
        }
        aria-valuemin={min}
        aria-valuemax={max}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        data-testid={dataTestId}
        title={title}
        placeholder={placeholder}
        disabled={disabled}
        className={className}
        value={displayedValue}
        onFocus={handleFocus}
        onChange={handleChange}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
      />
      <span className="number-field-steppers">
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          className="number-field-step-btn"
          aria-label={t('planLogic.numberField.increment')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => stepBy(1)}
        >
          ▲
        </button>
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          className="number-field-step-btn"
          aria-label={t('planLogic.numberField.decrement')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => stepBy(-1)}
        >
          ▼
        </button>
      </span>
    </span>
  );
};
