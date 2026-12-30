import { sharedErgonomicsWorkerClient } from '../core/workers/ergonomicsWorkerClient';
import type { FloorplanData } from '../core/types';
import type { StoreDeps } from './deps';

/**
 * Recalculates walkways and scorecard in the background and writes the result to the store.
 * Superseded and cancelled requests leave the store alone; the newer request reports back.
 */
export function requestErgonomics(
  { get, set }: Pick<StoreDeps, 'get' | 'set'>,
  data: FloorplanData,
  options: { immediate: boolean; levelId: string }
): void {
  sharedErgonomicsWorkerClient.evaluateErgonomicsAsync(data, options).then(
    (res) => {
      if (!res || !get().showPassageHeatmap) return;
      set({
        passageReport: res.passageReport,
        ergonomicsScorecard: res.ergonomicsScorecard,
        isComputingErgonomics: false,
      });
    },
    () => {
      set({
        passageReport: null,
        ergonomicsScorecard: null,
        isComputingErgonomics: false,
      });
    }
  );
}
