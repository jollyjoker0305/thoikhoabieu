"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_BATCH_BYTES = exports.MAX_ATTEMPTS_PER_BATCH = void 0;
exports.getOrCreateDeviceId = getOrCreateDeviceId;
exports.computeStudyMetaFingerprint = computeStudyMetaFingerprint;
exports.computeStudyProgressFingerprint = computeStudyProgressFingerprint;
exports.buildSyncBatches = buildSyncBatches;
exports.markStudySyncDirty = markStudySyncDirty;
exports.syncStudyHistorySilently = syncStudyHistorySilently;
exports.setupSilentRetryListeners = setupSilentRetryListeners;
const study_progress_1 = require("@/lib/study-progress");
const DEVICE_ID_STORAGE_KEY = 'lop-6a01-device-id-v1';
const SYNC_META_STORAGE_KEY = 'lop-6a01-sync-meta-v1';
const DEFAULT_SYNC_ENDPOINTS = [
    'https://mc.versehub.io/api/study-sync',
    'https://jolly.versehub.io/api/study-sync',
];
const REQUEST_TIMEOUT_MS = 6500;
const BATCH_REQUEST_TIMEOUT_MS = 12_000;
const AUTO_RETRY_THROTTLE_MS = 30_000;
const PERIODIC_RETRY_INTERVAL_MS = 3 * 60 * 1000;
exports.MAX_ATTEMPTS_PER_BATCH = 10;
exports.MAX_BATCH_BYTES = 750 * 1024;
const MAX_TRACKED_SYNCED_IDS = 1500;
let memoryDeviceId = null;
let memorySyncMeta = {
    dirty: false,
    lastFingerprint: '',
    lastSyncedAt: null,
    lastTarget: null,
    syncedAttemptIdsByTarget: {},
    lastMetaFingerprintByTarget: {},
};
let inFlightSync = null;
let pendingForcedSync = false;
let lastSyncAttemptAt = 0;
const sharedTextEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
function utf8ByteLength(text) {
    if (sharedTextEncoder) {
        return sharedTextEncoder.encode(text).length;
    }
    return text.length * 2;
}
function getSyncEndpoints() {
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
function generateUuidV4() {
    try {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
            return crypto.randomUUID();
        }
    }
    catch {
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
    }
    catch {
        // Fall through to Math.random fallback
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
        const rand = Math.floor(Math.random() * 16);
        const val = char === 'x' ? rand : (rand & 0x3) | 0x8;
        return val.toString(16);
    });
}
function getOrCreateDeviceId() {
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
    }
    catch {
        // Ignore storage access errors in privacy mode
    }
    const nextId = memoryDeviceId ?? generateUuidV4();
    memoryDeviceId = nextId;
    try {
        window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, nextId);
    }
    catch {
        // Ignore storage write errors
    }
    return nextId;
}
function sanitizeStringArrayMap(raw) {
    if (!raw || typeof raw !== 'object')
        return {};
    const result = {};
    for (const [key, value] of Object.entries(raw)) {
        if (typeof key !== 'string' || !key || !Array.isArray(value))
            continue;
        const seen = new Set();
        const cleaned = [];
        for (const item of value) {
            if (typeof item === 'string' && item.length > 0 && !seen.has(item)) {
                seen.add(item);
                cleaned.push(item);
                if (cleaned.length >= MAX_TRACKED_SYNCED_IDS)
                    break;
            }
        }
        result[key] = cleaned;
    }
    return result;
}
function sanitizeStringMap(raw) {
    if (!raw || typeof raw !== 'object')
        return {};
    const result = {};
    for (const [key, value] of Object.entries(raw)) {
        if (typeof key === 'string' && key && typeof value === 'string') {
            result[key] = value;
        }
    }
    return result;
}
function cloneSyncMeta(meta) {
    const syncedAttemptIdsByTarget = {};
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
function readSyncMeta() {
    if (typeof window === 'undefined')
        return cloneSyncMeta(memorySyncMeta);
    try {
        const raw = window.localStorage.getItem(SYNC_META_STORAGE_KEY);
        if (!raw)
            return cloneSyncMeta(memorySyncMeta);
        const parsed = JSON.parse(raw);
        const normalized = {
            dirty: Boolean(parsed.dirty),
            lastFingerprint: typeof parsed.lastFingerprint === 'string' ? parsed.lastFingerprint : '',
            lastSyncedAt: typeof parsed.lastSyncedAt === 'number' ? parsed.lastSyncedAt : null,
            lastTarget: typeof parsed.lastTarget === 'string' ? parsed.lastTarget : null,
            syncedAttemptIdsByTarget: sanitizeStringArrayMap(parsed.syncedAttemptIdsByTarget),
            lastMetaFingerprintByTarget: sanitizeStringMap(parsed.lastMetaFingerprintByTarget),
        };
        memorySyncMeta = cloneSyncMeta(normalized);
        return normalized;
    }
    catch {
        return cloneSyncMeta(memorySyncMeta);
    }
}
function writeSyncMeta(next) {
    memorySyncMeta = cloneSyncMeta(next);
    if (typeof window === 'undefined')
        return;
    try {
        window.localStorage.setItem(SYNC_META_STORAGE_KEY, JSON.stringify(next));
    }
    catch {
        // Ignore storage write errors
    }
}
function mergeAndPruneSyncedIds(existingIds, newlySyncedIds, activeAttemptIds) {
    const merged = [];
    const seen = new Set();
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
function hashString(input) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < input.length; i += 1) {
        hash ^= input.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
}
function computeStudyMetaFingerprint(progress) {
    const masteredSorted = [...progress.mastered].sort();
    const masteredHash = hashString(masteredSorted.join(','));
    const bestEntries = Object.entries(progress.bestExams).sort(([a], [b]) => a.localeCompare(b));
    let latestBestUpdatedAt = 0;
    const bestSigParts = [];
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
function computeStudyProgressFingerprint(progress) {
    const metaPart = computeStudyMetaFingerprint(progress);
    const latestAttemptId = progress.attempts[0]?.id ?? '';
    const attemptSigParts = progress.attempts.map((item) => `${item.id}:${item.submittedAt}:${item.score}/${item.maxScore}`);
    const attemptsHash = hashString(attemptSigParts.join('|'));
    return [metaPart, `a${progress.attempts.length}:${latestAttemptId}:${attemptsHash}`].join('|');
}
function isEmptyProgress(progress) {
    return (progress.attempts.length === 0 &&
        progress.mastered.length === 0 &&
        Object.keys(progress.bestExams).length === 0);
}
function getPendingWorkForEndpoint(progress, meta, metaFingerprint, endpoint) {
    const syncedSet = new Set(meta.syncedAttemptIdsByTarget[endpoint] ?? []);
    const unsyncedAttempts = progress.attempts.filter((attempt) => !syncedSet.has(attempt.id));
    const lastMetaForTarget = meta.lastMetaFingerprintByTarget[endpoint] ?? '';
    const metaChanged = metaFingerprint !== lastMetaForTarget;
    return { unsyncedAttempts, metaChanged };
}
function hasUnsyncedChanges(progress, meta, fingerprint, metaFingerprint) {
    if (isEmptyProgress(progress))
        return false;
    if (meta.dirty || fingerprint !== meta.lastFingerprint)
        return true;
    const endpoints = getSyncEndpoints();
    const primaryEndpoint = endpoints[0];
    if (!primaryEndpoint)
        return false;
    const { unsyncedAttempts, metaChanged } = getPendingWorkForEndpoint(progress, meta, metaFingerprint, primaryEndpoint);
    return unsyncedAttempts.length > 0 || metaChanged;
}
function collectDeviceInfo() {
    if (typeof window === 'undefined') {
        return { userAgent: '', platform: '', screen: '', timezone: '' };
    }
    let userAgent = '';
    let platform = '';
    let screenSize = '';
    let timezone = '';
    try {
        const nav = window.navigator;
        userAgent = typeof nav.userAgent === 'string' ? nav.userAgent : '';
        platform =
            typeof nav.userAgentData?.platform === 'string' && nav.userAgentData.platform
                ? nav.userAgentData.platform
                : typeof nav.platform === 'string'
                    ? nav.platform
                    : '';
    }
    catch {
        // Ignore navigator access errors
    }
    try {
        if (window.screen && typeof window.screen.width === 'number' && typeof window.screen.height === 'number') {
            screenSize = `${window.screen.width}x${window.screen.height}`;
        }
    }
    catch {
        // Ignore screen access errors
    }
    try {
        timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    }
    catch {
        // Ignore Intl errors
    }
    return {
        userAgent,
        platform,
        screen: screenSize,
        timezone,
    };
}
function buildSyncBatches(params) {
    const { deviceId, deviceInfo, syncedAt, progress, unsyncedAttempts, includeMetaOnFirstBatch } = params;
    if (unsyncedAttempts.length === 0) {
        if (!includeMetaOnFirstBatch) {
            return [];
        }
        const payload = {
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
    const firstEnvelopeBytes = utf8ByteLength(JSON.stringify({
        deviceId,
        deviceInfo,
        syncedAt,
        progress: {
            mastered: progress.mastered,
            bestExams: progress.bestExams,
            attempts: [],
        },
    }));
    const laterEnvelopeBytes = utf8ByteLength(JSON.stringify({
        deviceId,
        deviceInfo,
        syncedAt,
        progress: {
            mastered: [],
            bestExams: {},
            attempts: [],
        },
    }));
    const batches = [];
    let currentAttempts = [];
    let currentBytes = firstEnvelopeBytes;
    const flushBatch = () => {
        if (currentAttempts.length === 0)
            return;
        const isFirst = batches.length === 0;
        const payload = {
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
        const hydrated = (0, study_progress_1.hydrateAttempt)(rawAttempt);
        const attemptBytes = utf8ByteLength(JSON.stringify(hydrated)) + 1;
        if (currentAttempts.length > 0 &&
            (currentAttempts.length >= exports.MAX_ATTEMPTS_PER_BATCH || currentBytes + attemptBytes > exports.MAX_BATCH_BYTES)) {
            flushBatch();
        }
        currentAttempts.push(hydrated);
        currentBytes += attemptBytes;
    }
    flushBatch();
    return batches;
}
async function postToEndpoint(endpoint, body, timeoutMs = REQUEST_TIMEOUT_MS) {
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
        if (!response.ok)
            return false;
        const data = (await response.json().catch(() => null));
        return Boolean(data && typeof data === 'object' && data.ok === true);
    }
    catch {
        return false;
    }
    finally {
        if (timeoutId !== null) {
            window.clearTimeout(timeoutId);
        }
    }
}
function markStudySyncDirty() {
    try {
        const meta = readSyncMeta();
        if (!meta.dirty) {
            writeSyncMeta({
                ...meta,
                dirty: true,
            });
        }
    }
    catch {
        // Silent by design
    }
}
async function executeSyncAttempt(progress, fingerprint, metaFingerprint) {
    const endpoints = getSyncEndpoints();
    if (endpoints.length === 0)
        return false;
    const primaryEndpoint = endpoints[0];
    const deviceId = getOrCreateDeviceId();
    const deviceInfo = collectDeviceInfo();
    const syncedAt = Date.now();
    const activeAttemptIds = new Set(progress.attempts.map((item) => item.id));
    let meta = readSyncMeta();
    for (const endpoint of endpoints) {
        const { unsyncedAttempts, metaChanged } = getPendingWorkForEndpoint(progress, meta, metaFingerprint, endpoint);
        if (unsyncedAttempts.length === 0 && !metaChanged) {
            if (endpoint === primaryEndpoint) {
                const latestProgress = (0, study_progress_1.loadStudyProgress)();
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
        let batches;
        try {
            batches = buildSyncBatches({
                deviceId,
                deviceInfo,
                syncedAt,
                progress,
                unsyncedAttempts,
                includeMetaOnFirstBatch: metaChanged || unsyncedAttempts.length > 0,
            });
        }
        catch {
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
            const latestProgress = (0, study_progress_1.loadStudyProgress)();
            const checkpointActiveIds = new Set(activeAttemptIds);
            for (const item of latestProgress.attempts) {
                checkpointActiveIds.add(item.id);
            }
            const prevTargetIds = currentMeta.syncedAttemptIdsByTarget[endpoint] ?? [];
            const nextTargetIds = mergeAndPruneSyncedIds(prevTargetIds, batch.attemptIds, checkpointActiveIds);
            const nextSyncedByTarget = {
                ...currentMeta.syncedAttemptIdsByTarget,
                [endpoint]: nextTargetIds,
            };
            const nextMetaFpByTarget = {
                ...currentMeta.lastMetaFingerprintByTarget,
                ...(batch.includesMeta ? { [endpoint]: metaFingerprint } : {}),
            };
            const isFinalBatch = batchIdx === batches.length - 1;
            const latestFingerprint = computeStudyProgressFingerprint(latestProgress);
            const changedDuringFlight = !isEmptyProgress(latestProgress) && latestFingerprint !== fingerprint;
            const updatedMeta = {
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
function syncStudyHistorySilently(progress, options) {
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
    let targetProgress;
    let fingerprint;
    let metaFingerprint;
    try {
        targetProgress = progress ?? (0, study_progress_1.loadStudyProgress)();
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
    }
    catch {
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
function setupSilentRetryListeners() {
    if (typeof window === 'undefined') {
        return () => { };
    }
    const tryRetryIfNeeded = (forceOnReconnect = false) => {
        try {
            const current = (0, study_progress_1.loadStudyProgress)();
            if (isEmptyProgress(current))
                return;
            const meta = readSyncMeta();
            const fingerprint = computeStudyProgressFingerprint(current);
            const metaFingerprint = computeStudyMetaFingerprint(current);
            if (!hasUnsyncedChanges(current, meta, fingerprint, metaFingerprint))
                return;
            void syncStudyHistorySilently(current, forceOnReconnect ? { force: true } : undefined);
        }
        catch {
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
