import {
  hydrateAttempt,
  loadStudyProgress,
  type ExamAttemptRecord,
  type StudyProgress,
} from '@/lib/study-progress';

const DEVICE_ID_STORAGE_KEY = 'lop-6a01-device-id-v1';
const SYNC_META_STORAGE_KEY = 'lop-6a01-sync-meta-v1';

const DEFAULT_SYNC_ENDPOINTS = [
  'https://mc.versehub.io/api/study-sync',
  'https://jolly.versehub.io/api/study-sync',
] as const;

const REQUEST_TIMEOUT_MS = 6500;
const BATCH_REQUEST_TIMEOUT_MS = 12_000;
const AUTO_RETRY_THROTTLE_MS = 30_000;
const PERIODIC_RETRY_INTERVAL_MS = 3 * 60 * 1000;

export const MAX_ATTEMPTS_PER_BATCH = 10;
export const MAX_BATCH_BYTES = 750 * 1024;
const MAX_TRACKED_SYNCED_IDS = 1500;

export type StudySyncMeta = {
  dirty: boolean;
  lastFingerprint: string;
  lastSyncedAt: number | null;
  lastTarget: string | null;
  syncedAttemptIdsByTarget: Record<string, string[]>;
  lastMetaFingerprintByTarget: Record<string, string>;
};

type DeviceInfoPayload = {
  userAgent: string;
  platform: string;
  screen: string;
  timezone: string;
};

type StudySyncPayload = {
  deviceId: string;
  deviceInfo: DeviceInfoPayload;
  syncedAt: number;
  progress: StudyProgress;
};

type SyncBatch = {
  attemptIds: string[];
  includesMeta: boolean;
  body: string;
};

type NavigatorWithUAData = Navigator & {
  userAgentData?: {
    platform?: string;
  };
};

let memoryDeviceId: string | null = null;
let memorySyncMeta: StudySyncMeta = {
  dirty: false,
  lastFingerprint: '',
  lastSyncedAt: null,
  lastTarget: null,
  syncedAttemptIdsByTarget: {},
  lastMetaFingerprintByTarget: {},
};

let inFlightSync: Promise<boolean> | null = null;
let pendingForcedSync = false;
let lastSyncAttemptAt = 0;

const sharedTextEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

function utf8ByteLength(text: string): number {
  if (sharedTextEncoder) {
    return sharedTextEncoder.encode(text).length;
  }
  return text.length * 2;
}

function getSyncEndpoints(): string[] {
  const raw = process.env.NEXT_PUBLIC_SYNC_ENDPOINTS;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    const parsed = raw
      .split(',')
      .map((item) => item.trim())
      .filter((item) => /^https?:\/\//i.test(item));
    if (parsed.length > 0) {
      return parsed;
    }
  }
  return [...DEFAULT_SYNC_ENDPOINTS];
}

function generateUuidV4(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // Fall through to getRandomValues / Math.random fallback
  }

  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'));
      return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex
        .slice(8, 10)
        .join('')}-${hex.slice(10, 16).join('')}`;
    }
  } catch {
    // Fall through to Math.random fallback
  }

  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const rand = Math.floor(Math.random() * 16);
    const val = char === 'x' ? rand : (rand & 0x3) | 0x8;
    return val.toString(16);
  });
}

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') {
    if (!memoryDeviceId) {
      memoryDeviceId = generateUuidV4();
    }
    return memoryDeviceId;
  }

  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY)?.trim();
    if (existing && existing.length >= 8) {
      memoryDeviceId = existing;
      return existing;
    }
  } catch {
    // Ignore storage access errors in privacy mode
  }

  const nextId = memoryDeviceId ?? generateUuidV4();
  memoryDeviceId = nextId;

  try {
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, nextId);
  } catch {
    // Ignore storage write errors
  }

  return nextId;
}

function sanitizeStringArrayMap(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof key !== 'string' || !key || !Array.isArray(value)) continue;
    const seen = new Set<string>();
    const cleaned: string[] = [];
    for (const item of value) {
      if (typeof item === 'string' && item.length > 0 && !seen.has(item)) {
        seen.add(item);
        cleaned.push(item);
        if (cleaned.length >= MAX_TRACKED_SYNCED_IDS) break;
      }
    }
    result[key] = cleaned;
  }
  return result;
}

function sanitizeStringMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof key === 'string' && key && typeof value === 'string') {
      result[key] = value;
    }
  }
  return result;
}

function cloneSyncMeta(meta: StudySyncMeta): StudySyncMeta {
  const syncedAttemptIdsByTarget: Record<string, string[]> = {};
  for (const [key, list] of Object.entries(meta.syncedAttemptIdsByTarget)) {
    syncedAttemptIdsByTarget[key] = [...list];
  }
  return {
    dirty: meta.dirty,
    lastFingerprint: meta.lastFingerprint,
    lastSyncedAt: meta.lastSyncedAt,
    lastTarget: meta.lastTarget,
    syncedAttemptIdsByTarget,
    lastMetaFingerprintByTarget: { ...meta.lastMetaFingerprintByTarget },
  };
}

function readSyncMeta(): StudySyncMeta {
  if (typeof window === 'undefined') return cloneSyncMeta(memorySyncMeta);
  try {
    const raw = window.localStorage.getItem(SYNC_META_STORAGE_KEY);
    if (!raw) return cloneSyncMeta(memorySyncMeta);
    const parsed = JSON.parse(raw) as Partial<StudySyncMeta>;
    const normalized: StudySyncMeta = {
      dirty: Boolean(parsed.dirty),
      lastFingerprint: typeof parsed.lastFingerprint === 'string' ? parsed.lastFingerprint : '',
      lastSyncedAt: typeof parsed.lastSyncedAt === 'number' ? parsed.lastSyncedAt : null,
      lastTarget: typeof parsed.lastTarget === 'string' ? parsed.lastTarget : null,
      syncedAttemptIdsByTarget: sanitizeStringArrayMap(parsed.syncedAttemptIdsByTarget),
      lastMetaFingerprintByTarget: sanitizeStringMap(parsed.lastMetaFingerprintByTarget),
    };
    memorySyncMeta = cloneSyncMeta(normalized);
    return normalized;
  } catch {
    return cloneSyncMeta(memorySyncMeta);
  }
}

function writeSyncMeta(next: StudySyncMeta): void {
  memorySyncMeta = cloneSyncMeta(next);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SYNC_META_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage write errors
  }
}

function mergeAndPruneSyncedIds(
  existingIds: readonly string[],
  newlySyncedIds: readonly string[],
  activeAttemptIds: Set<string>,
): string[] {
  const merged: string[] = [];
  const seen = new Set<string>();

  for (const id of newlySyncedIds) {
    if (typeof id === 'string' && id && !seen.has(id)) {
      seen.add(id);
      merged.push(id);
    }
  }
  for (const id of existingIds) {
    if (typeof id === 'string' && id && !seen.has(id)) {
      seen.add(id);
      merged.push(id);
    }
  }

  // Prune to IDs still present in progress.attempts (or newly synced in this batch), capped at 1500
  const pruned = merged.filter((id) => activeAttemptIds.has(id) || newlySyncedIds.includes(id));
  return pruned.slice(0, MAX_TRACKED_SYNCED_IDS);
}

function hashString(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function computeStudyMetaFingerprint(progress: StudyProgress): string {
  const masteredSorted = [...progress.mastered].sort();
  const masteredHash = hashString(masteredSorted.join(','));

  const bestEntries = Object.entries(progress.bestExams).sort(([a], [b]) => a.localeCompare(b));
  let latestBestUpdatedAt = 0;
  const bestSigParts: string[] = [];
  for (const [examId, record] of bestEntries) {
    if (record && typeof record.updatedAt === 'number' && record.updatedAt > latestBestUpdatedAt) {
      latestBestUpdatedAt = record.updatedAt;
    }
    bestSigParts.push(`${examId}:${record?.score ?? 0}/${record?.maxScore ?? 0}@${record?.updatedAt ?? 0}`);
  }
  const bestHash = hashString(bestSigParts.join('|'));

  return [
    `m${progress.mastered.length}:${masteredHash}`,
    `b${bestEntries.length}:${latestBestUpdatedAt}:${bestHash}`,
  ].join('|');
}

export function computeStudyProgressFingerprint(progress: StudyProgress): string {
  const metaPart = computeStudyMetaFingerprint(progress);
  const latestAttemptId = progress.attempts[0]?.id ?? '';
  const attemptSigParts = progress.attempts.map(
    (item) => `${item.id}:${item.submittedAt}:${item.score}/${item.maxScore}`,
  );
  const attemptsHash = hashString(attemptSigParts.join('|'));

  return [metaPart, `a${progress.attempts.length}:${latestAttemptId}:${attemptsHash}`].join('|');
}

function isEmptyProgress(progress: StudyProgress): boolean {
  return (
    progress.attempts.length === 0 &&
    progress.mastered.length === 0 &&
    Object.keys(progress.bestExams).length === 0
  );
}

function getPendingWorkForEndpoint(
  progress: StudyProgress,
  meta: StudySyncMeta,
  metaFingerprint: string,
  endpoint: string,
): { unsyncedAttempts: ExamAttemptRecord[]; metaChanged: boolean } {
  const syncedSet = new Set(meta.syncedAttemptIdsByTarget[endpoint] ?? []);
  const unsyncedAttempts = progress.attempts.filter((attempt) => !syncedSet.has(attempt.id));
  const lastMetaForTarget = meta.lastMetaFingerprintByTarget[endpoint] ?? '';
  const metaChanged = metaFingerprint !== lastMetaForTarget;
  return { unsyncedAttempts, metaChanged };
}

function hasUnsyncedChanges(
  progress: StudyProgress,
  meta: StudySyncMeta,
  fingerprint: string,
  metaFingerprint: string,
): boolean {
  if (isEmptyProgress(progress)) return false;
  if (meta.dirty || fingerprint !== meta.lastFingerprint) return true;

  const endpoints = getSyncEndpoints();
  const primaryEndpoint = endpoints[0];
  if (!primaryEndpoint) return false;

  const { unsyncedAttempts, metaChanged } = getPendingWorkForEndpoint(
    progress,
    meta,
    metaFingerprint,
    primaryEndpoint,
  );
  return unsyncedAttempts.length > 0 || metaChanged;
}

function collectDeviceInfo(): DeviceInfoPayload {
  if (typeof window === 'undefined') {
    return { userAgent: '', platform: '', screen: '', timezone: '' };
  }

  let userAgent = '';
  let platform = '';
  let screenSize = '';
  let timezone = '';

  try {
    const nav = window.navigator as NavigatorWithUAData;
    userAgent = typeof nav.userAgent === 'string' ? nav.userAgent : '';
    platform =
      typeof nav.userAgentData?.platform === 'string' && nav.userAgentData.platform
        ? nav.userAgentData.platform
        : typeof nav.platform === 'string'
          ? nav.platform
          : '';
  } catch {
    // Ignore navigator access errors
  }

  try {
    if (window.screen && typeof window.screen.width === 'number' && typeof window.screen.height === 'number') {
      screenSize = `${window.screen.width}x${window.screen.height}`;
    }
  } catch {
    // Ignore screen access errors
  }

  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    // Ignore Intl errors
  }

  return {
    userAgent,
    platform,
    screen: screenSize,
    timezone,
  };
}

export function buildSyncBatches(params: {
  deviceId: string;
  deviceInfo: DeviceInfoPayload;
  syncedAt: number;
  progress: StudyProgress;
  unsyncedAttempts: ExamAttemptRecord[];
  includeMetaOnFirstBatch: boolean;
}): SyncBatch[] {
  const { deviceId, deviceInfo, syncedAt, progress, unsyncedAttempts, includeMetaOnFirstBatch } = params;

  if (unsyncedAttempts.length === 0) {
    if (!includeMetaOnFirstBatch) {
      return [];
    }
    const payload: StudySyncPayload = {
      deviceId,
      deviceInfo,
      syncedAt,
      progress: {
        mastered: progress.mastered,
        bestExams: progress.bestExams,
        attempts: [],
      },
    };
    return [
      {
        attemptIds: [],
        includesMeta: true,
        body: JSON.stringify(payload),
      },
    ];
  }

  const firstEnvelopeBytes = utf8ByteLength(
    JSON.stringify({
      deviceId,
      deviceInfo,
      syncedAt,
      progress: {
        mastered: progress.mastered,
        bestExams: progress.bestExams,
        attempts: [],
      },
    } satisfies StudySyncPayload),
  );

  const laterEnvelopeBytes = utf8ByteLength(
    JSON.stringify({
      deviceId,
      deviceInfo,
      syncedAt,
      progress: {
        mastered: [],
        bestExams: {},
        attempts: [],
      },
    } satisfies StudySyncPayload),
  );

  const batches: SyncBatch[] = [];
  let currentAttempts: ExamAttemptRecord[] = [];
  let currentBytes = firstEnvelopeBytes;

  const flushBatch = () => {
    if (currentAttempts.length === 0) return;
    const isFirst = batches.length === 0;
    const payload: StudySyncPayload = {
      deviceId,
      deviceInfo,
      syncedAt,
      progress: {
        mastered: isFirst ? progress.mastered : [],
        bestExams: isFirst ? progress.bestExams : {},
        attempts: currentAttempts,
      },
    };
    batches.push({
      attemptIds: currentAttempts.map((item) => item.id),
      includesMeta: isFirst,
      body: JSON.stringify(payload),
    });
    currentAttempts = [];
    currentBytes = laterEnvelopeBytes;
  };

  for (const rawAttempt of unsyncedAttempts) {
    const hydrated = hydrateAttempt(rawAttempt);
    const attemptBytes = utf8ByteLength(JSON.stringify(hydrated)) + 1;

    if (
      currentAttempts.length > 0 &&
      (currentAttempts.length >= MAX_ATTEMPTS_PER_BATCH || currentBytes + attemptBytes > MAX_BATCH_BYTES)
    ) {
      flushBatch();
    }

    currentAttempts.push(hydrated);
    currentBytes += attemptBytes;
  }

  flushBatch();
  return batches;
}

async function postToEndpoint(
  endpoint: string,
  body: string,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): Promise<boolean> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      mode: 'cors',
      headers: {
        'Content-Type': 'application/json',
      },
      body,
      ...(controller ? { signal: controller.signal } : {}),
    });

    if (!response.ok) return false;

    const data = (await response.json().catch(() => null)) as { ok?: unknown } | null;
    return Boolean(data && typeof data === 'object' && data.ok === true);
  } catch {
    return false;
  } finally {
    if (timeoutId !== null) {
      window.clearTimeout(timeoutId);
    }
  }
}

export function markStudySyncDirty(): void {
  try {
    const meta = readSyncMeta();
    if (!meta.dirty) {
      writeSyncMeta({
        ...meta,
        dirty: true,
      });
    }
  } catch {
    // Silent by design
  }
}

async function executeSyncAttempt(
  progress: StudyProgress,
  fingerprint: string,
  metaFingerprint: string,
): Promise<boolean> {
  const endpoints = getSyncEndpoints();
  if (endpoints.length === 0) return false;

  const primaryEndpoint = endpoints[0];
  const deviceId = getOrCreateDeviceId();
  const deviceInfo = collectDeviceInfo();
  const syncedAt = Date.now();
  const activeAttemptIds = new Set(progress.attempts.map((item) => item.id));

  let meta = readSyncMeta();

  for (const endpoint of endpoints) {
    const { unsyncedAttempts, metaChanged } = getPendingWorkForEndpoint(
      progress,
      meta,
      metaFingerprint,
      endpoint,
    );

    if (unsyncedAttempts.length === 0 && !metaChanged) {
      if (endpoint === primaryEndpoint) {
        const latestProgress = loadStudyProgress();
        const latestFingerprint = computeStudyProgressFingerprint(latestProgress);
        const changedDuringFlight = !isEmptyProgress(latestProgress) && latestFingerprint !== fingerprint;
        writeSyncMeta({
          ...meta,
          dirty: changedDuringFlight,
          lastFingerprint: fingerprint,
        });
        return true;
      }
      // Primary endpoint failed earlier, and this fallback endpoint already has all attempts & metadata.
      // Avoid sending a redundant request; keep dirty so primary is retried silently later.
      markStudySyncDirty();
      return false;
    }

    let batches: SyncBatch[];
    try {
      batches = buildSyncBatches({
        deviceId,
        deviceInfo,
        syncedAt,
        progress,
        unsyncedAttempts,
        includeMetaOnFirstBatch: metaChanged || unsyncedAttempts.length > 0,
      });
    } catch {
      markStudySyncDirty();
      return false;
    }

    if (batches.length === 0) {
      continue;
    }

    let failedOnProbe = false;

    for (let batchIdx = 0; batchIdx < batches.length; batchIdx += 1) {
      const batch = batches[batchIdx];
      const timeoutMs = batchIdx === 0 ? REQUEST_TIMEOUT_MS : BATCH_REQUEST_TIMEOUT_MS;
      const ok = await postToEndpoint(endpoint, batch.body, timeoutMs);

      if (!ok) {
        if (batchIdx === 0) {
          // Connectivity probe failed on this endpoint -> fail over immediately to next endpoint
          failedOnProbe = true;
          break;
        }
        // Mid-stream failure: earlier batches are already checkpointed; keep remaining IDs dirty
        markStudySyncDirty();
        return false;
      }

      // Checkpoint immediately after EVERY successful batch so progress survives browser close
      const currentMeta = readSyncMeta();
      const latestProgress = loadStudyProgress();
      const checkpointActiveIds = new Set(activeAttemptIds);
      for (const item of latestProgress.attempts) {
        checkpointActiveIds.add(item.id);
      }

      const prevTargetIds = currentMeta.syncedAttemptIdsByTarget[endpoint] ?? [];
      const nextTargetIds = mergeAndPruneSyncedIds(prevTargetIds, batch.attemptIds, checkpointActiveIds);

      const nextSyncedByTarget: Record<string, string[]> = {
        ...currentMeta.syncedAttemptIdsByTarget,
        [endpoint]: nextTargetIds,
      };
      const nextMetaFpByTarget: Record<string, string> = {
        ...currentMeta.lastMetaFingerprintByTarget,
        ...(batch.includesMeta ? { [endpoint]: metaFingerprint } : {}),
      };

      const isFinalBatch = batchIdx === batches.length - 1;
      const latestFingerprint = computeStudyProgressFingerprint(latestProgress);
      const changedDuringFlight = !isEmptyProgress(latestProgress) && latestFingerprint !== fingerprint;

      const updatedMeta: StudySyncMeta = {
        dirty: isFinalBatch ? changedDuringFlight : true,
        lastFingerprint: isFinalBatch ? fingerprint : currentMeta.lastFingerprint,
        lastSyncedAt: Date.now(),
        lastTarget: endpoint,
        syncedAttemptIdsByTarget: nextSyncedByTarget,
        lastMetaFingerprintByTarget: nextMetaFpByTarget,
      };

      writeSyncMeta(updatedMeta);
      meta = updatedMeta;
    }

    if (!failedOnProbe) {
      return true;
    }
  }

  markStudySyncDirty();
  return false;
}

export function syncStudyHistorySilently(
  progress?: StudyProgress,
  options?: { force?: boolean },
): Promise<boolean> {
  if (typeof window === 'undefined') {
    return Promise.resolve(false);
  }

  const force = Boolean(options?.force);

  if (inFlightSync) {
    if (force) {
      pendingForcedSync = true;
    }
    return inFlightSync;
  }

  let targetProgress: StudyProgress;
  let fingerprint: string;
  let metaFingerprint: string;
  try {
    targetProgress = progress ?? loadStudyProgress();
    if (isEmptyProgress(targetProgress)) {
      return Promise.resolve(false);
    }

    const meta = readSyncMeta();
    fingerprint = computeStudyProgressFingerprint(targetProgress);
    metaFingerprint = computeStudyMetaFingerprint(targetProgress);

    if (!force && !hasUnsyncedChanges(targetProgress, meta, fingerprint, metaFingerprint)) {
      return Promise.resolve(false);
    }

    const now = Date.now();
    if (!force && lastSyncAttemptAt > 0 && now - lastSyncAttemptAt < AUTO_RETRY_THROTTLE_MS) {
      return Promise.resolve(false);
    }

    if (typeof window.navigator !== 'undefined' && window.navigator.onLine === false) {
      markStudySyncDirty();
      return Promise.resolve(false);
    }

    lastSyncAttemptAt = now;
  } catch {
    markStudySyncDirty();
    return Promise.resolve(false);
  }

  const promise = executeSyncAttempt(targetProgress, fingerprint, metaFingerprint)
    .catch(() => {
      markStudySyncDirty();
      return false;
    })
    .finally(() => {
      if (inFlightSync === promise) {
        inFlightSync = null;
      }
      if (pendingForcedSync) {
        pendingForcedSync = false;
        void syncStudyHistorySilently(undefined, { force: true });
      }
    });

  inFlightSync = promise;
  return promise;
}

export function setupSilentRetryListeners(): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const tryRetryIfNeeded = (forceOnReconnect = false) => {
    try {
      const current = loadStudyProgress();
      if (isEmptyProgress(current)) return;
      const meta = readSyncMeta();
      const fingerprint = computeStudyProgressFingerprint(current);
      const metaFingerprint = computeStudyMetaFingerprint(current);
      if (!hasUnsyncedChanges(current, meta, fingerprint, metaFingerprint)) return;
      void syncStudyHistorySilently(current, forceOnReconnect ? { force: true } : undefined);
    } catch {
      // Silent by design
    }
  };

  const handleOnline = () => {
    tryRetryIfNeeded(true);
  };

  const handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      tryRetryIfNeeded(false);
    }
  };

  window.addEventListener('online', handleOnline);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  const intervalId = window.setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }
    tryRetryIfNeeded(false);
  }, PERIODIC_RETRY_INTERVAL_MS);

  return () => {
    window.removeEventListener('online', handleOnline);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    window.clearInterval(intervalId);
  };
}
