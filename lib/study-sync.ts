import { loadStudyProgress, type StudyProgress } from '@/lib/study-progress';

const DEVICE_ID_STORAGE_KEY = 'lop-6a01-device-id-v1';
const SYNC_META_STORAGE_KEY = 'lop-6a01-sync-meta-v1';

const DEFAULT_SYNC_ENDPOINTS = [
  'https://mc.versehub.io/api/study-sync',
  'https://jolly.versehub.io/api/study-sync',
] as const;

const REQUEST_TIMEOUT_MS = 6500;
const AUTO_RETRY_THROTTLE_MS = 30_000;
const PERIODIC_RETRY_INTERVAL_MS = 3 * 60 * 1000;

export type StudySyncMeta = {
  dirty: boolean;
  lastFingerprint: string;
  lastSyncedAt: number | null;
  lastTarget: string | null;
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
};

let inFlightSync: Promise<boolean> | null = null;
let pendingForcedSync = false;
let lastSyncAttemptAt = 0;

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

function readSyncMeta(): StudySyncMeta {
  if (typeof window === 'undefined') return { ...memorySyncMeta };
  try {
    const raw = window.localStorage.getItem(SYNC_META_STORAGE_KEY);
    if (!raw) return { ...memorySyncMeta };
    const parsed = JSON.parse(raw) as Partial<StudySyncMeta>;
    const normalized: StudySyncMeta = {
      dirty: Boolean(parsed.dirty),
      lastFingerprint: typeof parsed.lastFingerprint === 'string' ? parsed.lastFingerprint : '',
      lastSyncedAt: typeof parsed.lastSyncedAt === 'number' ? parsed.lastSyncedAt : null,
      lastTarget: typeof parsed.lastTarget === 'string' ? parsed.lastTarget : null,
    };
    memorySyncMeta = normalized;
    return normalized;
  } catch {
    return { ...memorySyncMeta };
  }
}

function writeSyncMeta(next: StudySyncMeta): void {
  memorySyncMeta = { ...next };
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SYNC_META_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage write errors
  }
}

function hashString(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function computeStudyProgressFingerprint(progress: StudyProgress): string {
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

  const latestAttemptId = progress.attempts[0]?.id ?? '';
  const attemptSigParts = progress.attempts.map(
    (item) => `${item.id}:${item.submittedAt}:${item.score}/${item.maxScore}`,
  );
  const attemptsHash = hashString(attemptSigParts.join('|'));

  return [
    `m${progress.mastered.length}:${masteredHash}`,
    `b${bestEntries.length}:${latestBestUpdatedAt}:${bestHash}`,
    `a${progress.attempts.length}:${latestAttemptId}:${attemptsHash}`,
  ].join('|');
}

function isEmptyProgress(progress: StudyProgress): boolean {
  return (
    progress.attempts.length === 0 &&
    progress.mastered.length === 0 &&
    Object.keys(progress.bestExams).length === 0
  );
}

function hasUnsyncedChanges(progress: StudyProgress, meta: StudySyncMeta, fingerprint: string): boolean {
  if (isEmptyProgress(progress)) return false;
  return meta.dirty || fingerprint !== meta.lastFingerprint;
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

async function postToEndpoint(endpoint: string, body: string): Promise<boolean> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;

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

async function executeSyncAttempt(progress: StudyProgress, fingerprint: string): Promise<boolean> {
  const endpoints = getSyncEndpoints();
  const payload: StudySyncPayload = {
    deviceId: getOrCreateDeviceId(),
    deviceInfo: collectDeviceInfo(),
    syncedAt: Date.now(),
    progress,
  };

  let serializedBody: string;
  try {
    serializedBody = JSON.stringify(payload);
  } catch {
    markStudySyncDirty();
    return false;
  }

  for (const endpoint of endpoints) {
    const ok = await postToEndpoint(endpoint, serializedBody);
    if (ok) {
      const latestProgress = loadStudyProgress();
      const latestFingerprint = computeStudyProgressFingerprint(latestProgress);
      const changedDuringFlight = !isEmptyProgress(latestProgress) && latestFingerprint !== fingerprint;

      writeSyncMeta({
        dirty: changedDuringFlight,
        lastFingerprint: fingerprint,
        lastSyncedAt: Date.now(),
        lastTarget: endpoint,
      });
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
  try {
    targetProgress = progress ?? loadStudyProgress();
    if (isEmptyProgress(targetProgress)) {
      return Promise.resolve(false);
    }

    const meta = readSyncMeta();
    fingerprint = computeStudyProgressFingerprint(targetProgress);

    if (!force && !hasUnsyncedChanges(targetProgress, meta, fingerprint)) {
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

  const promise = executeSyncAttempt(targetProgress, fingerprint)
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
      if (!hasUnsyncedChanges(current, meta, fingerprint)) return;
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
