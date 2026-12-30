import type { PassageClearanceReport } from '../ergonomicsEngine';
import type { ErgonomicsScorecardReport } from '../ergonomicsScorecard';
import {
  compareLayoutVariants,
  type VariantComparisonReport,
} from '../layoutVariants';
import type { FloorplanData, LayoutVariant } from '../types';
import {
  processErgonomicsWorkerRequest,
  type ErgonomicsWorkerRequest,
  type ErgonomicsWorkerResponse,
} from './ergonomicsWorkerProtocol';

export interface WorkerLike {
  postMessage: (data: unknown) => void;
  addEventListener: (
    type: 'message' | 'error' | 'messageerror',
    listener: (event: MessageEvent) => void
  ) => void;
  removeEventListener: (
    type: 'message' | 'error' | 'messageerror',
    listener: (event: MessageEvent) => void
  ) => void;
  terminate: () => void;
}

export interface ErgonomicsEvalResult {
  passageReport: PassageClearanceReport;
  ergonomicsScorecard: ErgonomicsScorecardReport;
}

export interface ErgonomicsWorkerClientOptions {
  workerFactory?: () => WorkerLike;
  debounceMs?: number;
}

export interface ErgonomicsWorkerClient {
  isWorkerSupported: () => boolean;
  /**
   * Resolves to null only if a newer request or `cancelPending` replaced this one. A crashed
   * worker is covered by calculating on the main thread; rejects if the evaluation itself fails.
   */
  evaluateErgonomicsAsync: (
    data: FloorplanData,
    options?: { immediate?: boolean; levelId?: string }
  ) => Promise<ErgonomicsEvalResult | null>;
  compareVariantsAsync: (
    baseArchitecture: Omit<FloorplanData, 'furniture' | 'rugs'>,
    variants: LayoutVariant[]
  ) => Promise<VariantComparisonReport | null>;
  cancelPending: () => void;
  dispose: () => void;
}

function defaultWorkerFactory(): WorkerLike {
  return new Worker(new URL('./ergonomicsWorker.ts', import.meta.url), {
    type: 'module',
  });
}

export function createErgonomicsWorkerClient(
  options: ErgonomicsWorkerClientOptions = {}
): ErgonomicsWorkerClient {
  const debounceMs = options.debounceMs ?? 80;
  const hasCustomFactory = typeof options.workerFactory === 'function';
  const isWorkerSupported = () =>
    hasCustomFactory || typeof Worker !== 'undefined';

  let worker: WorkerLike | null = null;
  let nextRequestId = 1;
  let latestErgonomicsId = 0;
  let latestVariantsId = 0;
  let ergonomicsDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  interface PendingRequest {
    request: ErgonomicsWorkerRequest;
    resolve: (val: unknown) => void;
    reject: (err: Error) => void;
  }
  const pendingResolvers = new Map<number, PendingRequest>();

  const settle = (entry: PendingRequest, res: ErgonomicsWorkerResponse) => {
    if (res.kind === 'evaluate-ergonomics') {
      entry.resolve({
        passageReport: res.passageReport,
        ergonomicsScorecard: res.ergonomicsScorecard,
      });
    } else if (res.kind === 'compare-variants') {
      entry.resolve(res.report);
    } else if (entry.request.kind === 'evaluate-ergonomics') {
      entry.reject(new Error(res.message));
    } else {
      entry.resolve(null);
    }
  };

  const calculateOnMainThread = (entry: PendingRequest) =>
    settle(entry, processErgonomicsWorkerRequest(entry.request));

  const handleWorkerMessage = (event: MessageEvent<ErgonomicsWorkerResponse>) => {
    const res = event.data;
    if (!res || typeof res.requestId !== 'number') return;
    const entry = pendingResolvers.get(res.requestId);
    if (!entry) return;
    pendingResolvers.delete(res.requestId);

    const latestId =
      entry.request.kind === 'evaluate-ergonomics' ? latestErgonomicsId : latestVariantsId;
    if (res.requestId !== latestId) {
      entry.resolve(null);
      return;
    }
    settle(entry, res);
  };

  const resetBrokenWorker = () => {
    const unanswered = [...pendingResolvers.values()];
    pendingResolvers.clear();
    if (worker) {
      try {
        worker.removeEventListener('message', handleWorkerMessage);
        worker.removeEventListener('error', handleWorkerError);
        worker.removeEventListener('messageerror', handleWorkerError);
        worker.terminate();
      } catch {
        // Ignore cleanup errors on broken worker
      }
      worker = null;
    }
    unanswered.forEach(calculateOnMainThread);
  };

  const handleWorkerError = () => {
    resetBrokenWorker();
  };

  const ensureWorker = (): WorkerLike => {
    if (!worker) {
      const factory = options.workerFactory ?? defaultWorkerFactory;
      worker = factory();
      worker.addEventListener('message', handleWorkerMessage);
      worker.addEventListener('error', handleWorkerError);
      worker.addEventListener('messageerror', handleWorkerError);
    }
    return worker;
  };

  const safePostMessage = (requestId: number, req: ErgonomicsWorkerRequest) => {
    try {
      ensureWorker().postMessage(req);
    } catch {
      const entry = pendingResolvers.get(requestId);
      if (entry) {
        pendingResolvers.delete(requestId);
        calculateOnMainThread(entry);
      }
    }
  };

  const clearDebounce = () => {
    if (ergonomicsDebounceTimer !== null) {
      clearTimeout(ergonomicsDebounceTimer);
      ergonomicsDebounceTimer = null;
    }
  };

  const supersedePendingByKind = (
    kind: 'evaluate-ergonomics' | 'compare-variants'
  ) => {
    for (const [id, entry] of pendingResolvers) {
      if (entry.request.kind === kind) {
        pendingResolvers.delete(id);
        entry.resolve(null);
      }
    }
  };

  return {
    isWorkerSupported,

    evaluateErgonomicsAsync: (data, opts) => {
      const requestId = nextRequestId++;
      const request: ErgonomicsWorkerRequest = {
        requestId,
        kind: 'evaluate-ergonomics',
        payload: data,
        ...(opts?.levelId ? { levelId: opts.levelId } : {}),
      };

      return new Promise((resolve, reject) => {
        const entry: PendingRequest = {
          request,
          resolve: resolve as (val: unknown) => void,
          reject,
        };
        if (!isWorkerSupported()) {
          calculateOnMainThread(entry);
          return;
        }

        latestErgonomicsId = requestId;
        clearDebounce();
        supersedePendingByKind('evaluate-ergonomics');
        pendingResolvers.set(requestId, entry);

        if (opts?.immediate || debounceMs <= 0) {
          safePostMessage(requestId, request);
          return;
        }
        ergonomicsDebounceTimer = setTimeout(() => {
          ergonomicsDebounceTimer = null;
          // Answered already if the worker broke while this request was waiting.
          if (pendingResolvers.has(requestId)) safePostMessage(requestId, request);
        }, debounceMs);
      });
    },

    compareVariantsAsync: (baseArchitecture, variants) => {
      if (!isWorkerSupported()) {
        return Promise.resolve(compareLayoutVariants(baseArchitecture, variants));
      }
      const requestId = nextRequestId++;
      latestVariantsId = requestId;
      supersedePendingByKind('compare-variants');

      return new Promise((resolve, reject) => {
        const request: ErgonomicsWorkerRequest = {
          requestId,
          kind: 'compare-variants',
          payload: { baseArchitecture, variants },
        };
        pendingResolvers.set(requestId, {
          request,
          resolve: resolve as (val: unknown) => void,
          reject,
        });
        safePostMessage(requestId, request);
      });
    },

    cancelPending: () => {
      latestErgonomicsId = nextRequestId++;
      clearDebounce();
      supersedePendingByKind('evaluate-ergonomics');
    },

    dispose: () => {
      clearDebounce();
      for (const [, entry] of pendingResolvers) {
        entry.resolve(null);
      }
      pendingResolvers.clear();
      if (worker) {
        worker.removeEventListener('message', handleWorkerMessage);
        worker.terminate();
        worker = null;
      }
    },
  };
}

export const sharedErgonomicsWorkerClient = createErgonomicsWorkerClient();
