#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const DEFAULT_PORTS = {
  mc: 25565,
  jolly: 3323,
};

const SERVER_NAMES = {
  mc: 'MC — Máy chính',
  jolly: 'Jolly — Máy dự phòng',
};

const SESSION_COOKIE = 'study_portal_session';
const SESSION_MAX_AGE_SECONDS = 604800; // 7 days

const MAX_SYNC_BODY_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_MIGRATE_BODY_BYTES = 50 * 1024 * 1024; // 50 MB for multi-device migration
const MAX_MIGRATE_ATTEMPTS_PER_BATCH = 20;
const MAX_MIGRATE_BATCH_BYTES = Math.floor(1.5 * 1024 * 1024); // ~1.5 MB per outbound migration batch
const MIGRATE_TIMEOUT_MS = 15_000;
const CHECK_TARGET_TIMEOUT_MS = 6_000;

/**
 * Load key=value pairs from .env files without overriding already-set process.env values.
 * Higher-priority files are loaded first.
 */
function loadEnvFiles() {
  if (process.env.SKIP_ENV_FILES === '1' || process.argv.includes('--no-env')) {
    return [];
  }

  const candidates = [
    path.join(__dirname, '.env.local'),
    path.join(__dirname, '.env'),
    path.join(REPO_ROOT, '.env.local'),
    path.join(REPO_ROOT, '.env'),
  ];
  const loadedFiles = [];

  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    try {
      const content = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
      loadedFiles.push(filePath);
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const cleaned = line.startsWith('export ') ? line.slice(7).trim() : line;
        const eqIdx = cleaned.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = cleaned.slice(0, eqIdx).trim();
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
        if (process.env[key] !== undefined && process.env[key] !== '') continue;

        let val = cleaned.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
          (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
        ) {
          val = val.slice(1, -1);
        }
        process.env[key] = val;
      }
    } catch {
      // Ignore unreadable env files cleanly
    }
  }

  return loadedFiles;
}

const loadedEnvFiles = loadEnvFiles();

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const eqIndex = token.indexOf('=');
    if (eqIndex !== -1) {
      const key = token.slice(2, eqIndex).trim();
      const val = token.slice(eqIndex + 1).trim();
      args[key] = val;
    } else {
      const key = token.slice(2).trim();
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        args[key] = next.trim();
        i += 1;
      } else {
        args[key] = 'true';
      }
    }
  }
  return args;
}

function normalizeRole(raw) {
  const lowered = String(raw || 'mc').trim().toLowerCase();
  if (lowered === 'jolly') return 'jolly';
  return 'mc';
}

function normalizeTargetUrl(raw) {
  const str = String(raw || '').trim();
  if (!str) return 'https://mc.versehub.io';
  return str.replace(/\/+$/, '');
}

function sha256Hex(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

function keyFingerprint(key) {
  return sha256Hex(`fp:${String(key)}`).slice(0, 8);
}

function formatLogTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function buildConfig() {
  const cli = parseCliArgs(process.argv.slice(2));
  const role = normalizeRole(cli.role || process.env.ROLE || 'mc');

  const rawPort = cli.port || process.env.PORT;
  const parsedPort = rawPort !== undefined && rawPort !== '' ? Number.parseInt(rawPort, 10) : DEFAULT_PORTS[role];
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : DEFAULT_PORTS[role];

  const rawData = cli.data || process.env.DATA_FILE;
  const dataFile = rawData
    ? path.resolve(process.cwd(), rawData)
    : path.join(__dirname, 'data', `${role}-history.json`);

  const migrateTarget = normalizeTargetUrl(cli.target || process.env.MIGRATE_TARGET || 'https://mc.versehub.io');
  const host = cli.host || process.env.HOST || '0.0.0.0';
  const serverName = process.env.SERVER_NAME || SERVER_NAMES[role];

  const portalUser = process.env.PORTAL_USER || process.env.ADMIN_USER || 'ad';
  const portalPassword = process.env.PORTAL_PASSWORD || process.env.ADMIN_PASSWORD || '6a01';
  const authSecret =
    process.env.AUTH_SECRET || process.env.MIGRATE_SECRET || 'sync-portal-default-secret-change-me';

  const explicitMigrateSecret = (process.env.MIGRATE_SECRET || '').trim();
  const hasExplicitMigrateSecret = Boolean(explicitMigrateSecret);
  const derivedMigrateSecret = sha256Hex(`${portalUser}:${portalPassword}:study-sync-migrate-v1`);
  const migrateSecret = hasExplicitMigrateSecret ? explicitMigrateSecret : derivedMigrateSecret;
  const legacyMigrateSecret = hasExplicitMigrateSecret
    ? null
    : sha256Hex(`${portalUser}:${portalPassword}:${authSecret}`);
  const migrateKeyFp = keyFingerprint(migrateSecret);

  return {
    role,
    roleTag: role.toUpperCase(),
    serverName,
    host,
    port,
    dataFile,
    migrateTarget,
    portalUser,
    portalPassword,
    authSecret,
    hasExplicitMigrateSecret,
    migrateSecret,
    legacyMigrateSecret,
    migrateKeyFp,
    envLoaded: loadedEnvFiles,
    portalPath: path.join(__dirname, 'portal.html'),
  };
}

const config = buildConfig();

function logInfo(message) {
  console.log(`[${formatLogTimestamp()}] [${config.roleTag}] ${message}`);
}

function logWarn(message) {
  console.warn(`[${formatLogTimestamp()}] [${config.roleTag}] ${message}`);
}

function logError(message, err) {
  if (err !== undefined) {
    console.error(`[${formatLogTimestamp()}] [${config.roleTag}] ${message}`, err);
  } else {
    console.error(`[${formatLogTimestamp()}] [${config.roleTag}] ${message}`);
  }
}

// ---------------------------------------------------------------------------
// Authentication & Session helpers (zero external dependencies)
// ---------------------------------------------------------------------------

function safeEqual(a, b) {
  const left = crypto.createHash('sha256').update(String(a)).digest();
  const right = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(left, right);
}

function credentialsMatch(username, password) {
  if (typeof username !== 'string' || typeof password !== 'string') return false;
  const u = username.slice(0, 128);
  const p = password.slice(0, 256);
  const userOk = safeEqual(u, config.portalUser);
  const passOk = safeEqual(p, config.portalPassword);
  return userOk && passOk;
}

function createSessionToken(username) {
  const payload = {
    u: username,
    exp: Date.now() + SESSION_MAX_AGE_SECONDS * 1000,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', config.authSecret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifySessionToken(token) {
  if (typeof token !== 'string' || !token) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', config.authSecret).update(body).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
    if (typeof parsed.u !== 'string' || !safeEqual(parsed.u, config.portalUser)) return null;
    return config.portalUser;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie;
  const result = {};
  if (typeof header !== 'string' || !header) return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function isSecureRequest(req) {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return forwardedProto === 'https' || Boolean(req.socket?.encrypted);
}

function buildSessionCookie(req, value, maxAgeSeconds) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(value)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isSecureRequest(req)) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function getAuthenticatedUser(req) {
  const cookies = parseCookies(req);
  return verifySessionToken(cookies[SESSION_COOKIE]);
}

function verifyMigrateKeyValue(rawValue, sourceLabel = 'X-Migrate-Key') {
  const provided = typeof rawValue === 'string' ? rawValue.trim() : '';

  if (!provided) {
    return {
      ok: false,
      provided: false,
      reason: `missing ${sourceLabel}`,
    };
  }

  if (safeEqual(provided, config.migrateSecret)) {
    return { ok: true, provided: true, via: `${sourceLabel}:primary` };
  }

  if (!config.hasExplicitMigrateSecret) {
    if (config.legacyMigrateSecret && safeEqual(provided, config.legacyMigrateSecret)) {
      return { ok: true, provided: true, via: `${sourceLabel}:legacy` };
    }
    // Support optional UI migrateKey entered as MC's "user:password" or raw password when MIGRATE_SECRET is unset
    if (
      safeEqual(sha256Hex(`${provided}:study-sync-migrate-v1`), config.migrateSecret) ||
      safeEqual(sha256Hex(`${config.portalUser}:${provided}:study-sync-migrate-v1`), config.migrateSecret)
    ) {
      return { ok: true, provided: true, via: `${sourceLabel}:credential` };
    }
  }

  return {
    ok: false,
    provided: true,
    reason: `${sourceLabel} mismatch (got fp=${keyFingerprint(provided)}, expected fp=${config.migrateKeyFp})`,
  };
}

function verifyMigrateKeyDetailed(req) {
  const rawHeader = Array.isArray(req.headers['x-migrate-key'])
    ? req.headers['x-migrate-key'][0]
    : req.headers['x-migrate-key'];
  const check = verifyMigrateKeyValue(rawHeader, 'X-Migrate-Key');
  if (!check.provided) {
    return {
      ...check,
      reason: 'missing X-Migrate-Key header',
    };
  }
  return check;
}

function hasValidMigrateKey(req) {
  return verifyMigrateKeyDetailed(req).ok;
}

function requireSession(req, res, pathname = '') {
  const user = getAuthenticatedUser(req);
  if (!user) {
    const route = pathname || String(req.url || '/').split('?')[0];
    logWarn(`${(req.method || 'GET').toUpperCase()} ${route} -> 401 unauthorized (missing or invalid session cookie)`);
    sendJson(res, 401, {
      ok: false,
      error: 'Vui lòng đăng nhập để truy cập chức năng này.',
    });
    return null;
  }
  return user;
}

// ---------------------------------------------------------------------------
// Store & Idempotent Merge
// ---------------------------------------------------------------------------

function createEmptyStore() {
  return {
    version: 1,
    updatedAt: 0,
    lastMigratedAt: null,
    devices: {},
  };
}

function sanitizeString(value, maxLen = 500) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeDeviceInfo(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  if (typeof raw.userAgent === 'string') out.userAgent = raw.userAgent.slice(0, 500);
  if (typeof raw.platform === 'string') out.platform = raw.platform.slice(0, 120);
  if (typeof raw.screen === 'string') out.screen = raw.screen.slice(0, 64);
  if (typeof raw.timezone === 'string') out.timezone = raw.timezone.slice(0, 100);
  return out;
}

function sanitizeBestExams(raw) {
  const result = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const [examId, rec] of Object.entries(raw)) {
    if (!examId || typeof examId !== 'string' || !rec || typeof rec !== 'object') continue;
    const score = Number(rec.score);
    const maxScore = Number(rec.maxScore);
    const updatedAt = Number(rec.updatedAt);
    if (!Number.isFinite(score) || !Number.isFinite(maxScore)) continue;
    result[examId] = {
      score,
      maxScore: maxScore > 0 ? maxScore : 10,
      updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now(),
    };
  }
  return result;
}

function isValidAttempt(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  return (
    typeof item.id === 'string' &&
    item.id.trim().length > 0 &&
    typeof item.subjectId === 'string' &&
    typeof item.examId === 'string' &&
    typeof item.examTitle === 'string' &&
    typeof item.submittedAt === 'number' &&
    Number.isFinite(item.submittedAt)
  );
}

function normalizeAttempt(item) {
  const rawImages =
    item.essayImages && typeof item.essayImages === 'object' && !Array.isArray(item.essayImages)
      ? Object.fromEntries(
          Object.entries(item.essayImages).filter(
            ([k, v]) => typeof k === 'string' && typeof v === 'string' && v.startsWith('data:image/'),
          ),
        )
      : undefined;
  const essayImages = rawImages && Object.keys(rawImages).length > 0 ? rawImages : undefined;

  return {
    ...item,
    id: item.id.trim(),
    mode: item.mode === 'sample' ? 'sample' : 'practice',
    score: Number.isFinite(Number(item.score)) ? Number(item.score) : 0,
    maxScore: Number.isFinite(Number(item.maxScore)) && Number(item.maxScore) > 0 ? Number(item.maxScore) : 10,
    objectiveScore: Number.isFinite(Number(item.objectiveScore)) ? Number(item.objectiveScore) : 0,
    objectiveMax: Number.isFinite(Number(item.objectiveMax)) ? Number(item.objectiveMax) : 0,
    essayScore: Number.isFinite(Number(item.essayScore)) ? Number(item.essayScore) : 0,
    essayMax: Number.isFinite(Number(item.essayMax)) ? Number(item.essayMax) : 0,
    mcqAnswers: item.mcqAnswers && typeof item.mcqAnswers === 'object' ? item.mcqAnswers : {},
    tfAnswers: item.tfAnswers && typeof item.tfAnswers === 'object' ? item.tfAnswers : {},
    essayAnswers: item.essayAnswers && typeof item.essayAnswers === 'object' ? item.essayAnswers : {},
    essayGrades: item.essayGrades && typeof item.essayGrades === 'object' ? item.essayGrades : {},
    imperfectIds: Array.isArray(item.imperfectIds)
      ? item.imperfectIds.filter((x) => typeof x === 'string')
      : [],
    ...(essayImages ? { essayImages } : {}),
  };
}

function normalizeStore(raw) {
  const base = createEmptyStore();
  if (!raw || typeof raw !== 'object') return base;

  base.version = 1;
  base.updatedAt = Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : 0;
  base.lastMigratedAt =
    raw.lastMigratedAt !== null && Number.isFinite(Number(raw.lastMigratedAt))
      ? Number(raw.lastMigratedAt)
      : null;

  if (raw.devices && typeof raw.devices === 'object' && !Array.isArray(raw.devices)) {
    for (const [key, dev] of Object.entries(raw.devices)) {
      if (!dev || typeof dev !== 'object') continue;
      const deviceId = sanitizeString(dev.deviceId || key, 128);
      if (!deviceId) continue;

      const attemptsMap = {};
      if (dev.attempts && typeof dev.attempts === 'object') {
        const list = Array.isArray(dev.attempts) ? dev.attempts : Object.values(dev.attempts);
        for (const item of list) {
          if (isValidAttempt(item)) {
            const normalized = normalizeAttempt(item);
            attemptsMap[normalized.id] = normalized;
          }
        }
      }

      const mastered = Array.isArray(dev.mastered)
        ? Array.from(new Set(dev.mastered.filter((m) => typeof m === 'string' && m.trim().length > 0)))
        : [];

      const now = Date.now();
      const firstSeenAt = Number.isFinite(Number(dev.firstSeenAt)) && Number(dev.firstSeenAt) > 0
        ? Number(dev.firstSeenAt)
        : now;
      const lastSeenAt = Number.isFinite(Number(dev.lastSeenAt)) && Number(dev.lastSeenAt) > 0
        ? Number(dev.lastSeenAt)
        : firstSeenAt;

      base.devices[deviceId] = {
        deviceId,
        nickname: sanitizeString(dev.nickname, 80),
        deviceInfo: sanitizeDeviceInfo(dev.deviceInfo),
        firstSeenAt,
        lastSeenAt,
        mastered,
        bestExams: sanitizeBestExams(dev.bestExams),
        attempts: attemptsMap,
      };
    }
  }

  return base;
}

function loadStore(filePath) {
  try {
    if (!fs.existsSync(filePath)) {
      return createEmptyStore();
    }
    const content = fs.readFileSync(filePath, 'utf8');
    if (!content.trim()) {
      return createEmptyStore();
    }
    const parsed = JSON.parse(content);
    return normalizeStore(parsed);
  } catch (err) {
    console.error(`[sync-server] Failed to load ${filePath}, starting with empty store:`, err.message);
    return createEmptyStore();
  }
}

function saveStoreAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  const serialized = JSON.stringify(data, null, 2);
  fs.writeFileSync(tmpPath, serialized, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

let store = loadStore(config.dataFile);

/**
 * Idempotently merges a device payload (from /api/study-sync or /api/migrate-receive)
 * into the in-memory store.
 */
function mergeDevice(targetStore, incoming) {
  const deviceId = sanitizeString(incoming.deviceId, 128);
  if (!deviceId) {
    throw new Error('Missing deviceId');
  }

  const now = Date.now();
  const existing = targetStore.devices[deviceId];

  const candidateTimestamps = [
    existing?.firstSeenAt,
    incoming.firstSeenAt,
    incoming.syncedAt,
    now,
  ].filter((t) => typeof t === 'number' && Number.isFinite(t) && t > 0);
  const firstSeenAt = Math.min(...candidateTimestamps);

  const lastCandidates = [
    existing?.lastSeenAt,
    incoming.lastSeenAt,
    incoming.syncedAt,
    now,
  ].filter((t) => typeof t === 'number' && Number.isFinite(t) && t > 0);
  const lastSeenAt = Math.max(...lastCandidates);

  // Preserve existing non-empty nickname unless explicitly updated via /api/device-label.
  // If existing has no nickname yet, accept incoming non-empty nickname (e.g. from Jolly migration).
  const incomingNickname = sanitizeString(incoming.nickname, 80);
  const nickname = existing?.nickname ? existing.nickname : incomingNickname;

  const incomingInfo = sanitizeDeviceInfo(incoming.deviceInfo);
  const deviceInfo = {
    ...(existing?.deviceInfo || {}),
    ...incomingInfo,
  };

  // Union mastered (deduplicated)
  const masteredSet = new Set(existing?.mastered || []);
  const incomingMastered = Array.isArray(incoming.mastered) ? incoming.mastered : [];
  for (const item of incomingMastered) {
    if (typeof item === 'string' && item.trim().length > 0) {
      masteredSet.add(item);
    }
  }
  const mastered = Array.from(masteredSet);

  // Merge bestExams keeping highest score per examId (latest updatedAt if tied)
  const bestExams = { ...(existing?.bestExams || {}) };
  const incomingBest = sanitizeBestExams(incoming.bestExams);
  for (const [examId, rec] of Object.entries(incomingBest)) {
    const prev = bestExams[examId];
    if (
      !prev ||
      rec.score > prev.score ||
      (rec.score === prev.score && rec.updatedAt > prev.updatedAt)
    ) {
      bestExams[examId] = rec;
    }
  }

  // Merge attempts keyed by attempt.id (never duplicate, never drop older server attempts)
  const attempts = { ...(existing?.attempts || {}) };
  const rawIncomingAttempts = incoming.attempts;
  const incomingList = Array.isArray(rawIncomingAttempts)
    ? rawIncomingAttempts
    : rawIncomingAttempts && typeof rawIncomingAttempts === 'object'
      ? Object.values(rawIncomingAttempts)
      : [];

  let addedAttempts = 0;
  for (const rawAttempt of incomingList) {
    if (!isValidAttempt(rawAttempt)) continue;
    const normalized = normalizeAttempt(rawAttempt);
    const prevAttempt = attempts[normalized.id];
    if (!prevAttempt) {
      attempts[normalized.id] = normalized;
      addedAttempts += 1;
    } else if (!prevAttempt.essayImages && normalized.essayImages) {
      // Enrich missing photo thumbnails without counting as a duplicate
      attempts[normalized.id] = {
        ...prevAttempt,
        essayImages: normalized.essayImages,
      };
    }
  }

  targetStore.devices[deviceId] = {
    deviceId,
    nickname,
    deviceInfo,
    firstSeenAt,
    lastSeenAt,
    mastered,
    bestExams,
    attempts,
  };

  return {
    addedAttempts,
    totalDeviceAttempts: Object.keys(attempts).length,
  };
}

function countAllAttempts(targetStore) {
  let total = 0;
  for (const dev of Object.values(targetStore.devices)) {
    total += Object.keys(dev.attempts || {}).length;
  }
  return total;
}

/**
 * Splits all devices and attempts in the local store into sequential migration batches.
 * Each batch stays within MAX_MIGRATE_ATTEMPTS_PER_BATCH attempts and ~MAX_MIGRATE_BATCH_BYTES
 * serialized JSON (always allowing at least 1 attempt per batch if an individual attempt with
 * handwritten photos is large). Devices with 0 attempts are still included so their nickname,
 * mastered list, and bestExams migrate cleanly.
 */
function buildMigrationBatches(targetStore, migratedAt = Date.now()) {
  const baseEnvelopeBytes = Buffer.byteLength(
    JSON.stringify({
      sourceRole: config.role,
      sourceServerName: config.serverName,
      migratedAt,
      batchIndex: 9999,
      batchTotal: 9999,
      devices: {},
    }),
    'utf8',
  );

  const batches = [];
  let batchDevices = {};
  let batchAttemptCount = 0;
  let batchBytes = baseEnvelopeBytes;

  const flushBatch = () => {
    if (Object.keys(batchDevices).length === 0) return;
    batches.push({ devices: batchDevices });
    batchDevices = {};
    batchAttemptCount = 0;
    batchBytes = baseEnvelopeBytes;
  };

  for (const dev of Object.values(targetStore.devices || {})) {
    if (!dev || !dev.deviceId) continue;

    const fullDeviceMeta = {
      deviceId: dev.deviceId,
      nickname: dev.nickname || '',
      deviceInfo: dev.deviceInfo || {},
      firstSeenAt: dev.firstSeenAt,
      lastSeenAt: dev.lastSeenAt,
      mastered: Array.isArray(dev.mastered) ? [...dev.mastered] : [],
      bestExams: dev.bestExams ? { ...dev.bestExams } : {},
      attempts: [],
    };

    const makeContinuationStub = () => ({
      deviceId: dev.deviceId,
      firstSeenAt: dev.firstSeenAt,
      lastSeenAt: dev.lastSeenAt,
      attempts: [],
    });

    const attemptList = Object.values(dev.attempts || {});

    if (attemptList.length === 0) {
      const entryBytes =
        Buffer.byteLength(`${JSON.stringify(dev.deviceId)}:${JSON.stringify(fullDeviceMeta)}`, 'utf8') + 2;
      if (Object.keys(batchDevices).length > 0 && batchBytes + entryBytes > MAX_MIGRATE_BATCH_BYTES) {
        flushBatch();
      }
      batchDevices[dev.deviceId] = fullDeviceMeta;
      batchBytes += entryBytes;
      continue;
    }

    let deviceMentioned = false;

    for (const attempt of attemptList) {
      const attemptBytes = Buffer.byteLength(JSON.stringify(attempt), 'utf8') + 2;

      const calcHeaderBytes = () => {
        if (batchDevices[dev.deviceId]) return 0;
        const stub = deviceMentioned ? makeContinuationStub() : fullDeviceMeta;
        return Buffer.byteLength(`${JSON.stringify(dev.deviceId)}:${JSON.stringify(stub)}`, 'utf8') + 2;
      };

      let headerBytes = calcHeaderBytes();
      const batchHasContent = batchAttemptCount > 0 || Object.keys(batchDevices).length > 0;
      const exceedsCount = batchAttemptCount >= MAX_MIGRATE_ATTEMPTS_PER_BATCH;
      const exceedsBytes = batchHasContent && batchBytes + headerBytes + attemptBytes > MAX_MIGRATE_BATCH_BYTES;

      if (exceedsCount || exceedsBytes) {
        flushBatch();
        headerBytes = calcHeaderBytes();
      }

      if (!batchDevices[dev.deviceId]) {
        batchDevices[dev.deviceId] = deviceMentioned
          ? makeContinuationStub()
          : {
              ...fullDeviceMeta,
              attempts: [],
            };
        batchBytes += headerBytes;
        deviceMentioned = true;
      }

      batchDevices[dev.deviceId].attempts.push(attempt);
      batchAttemptCount += 1;
      batchBytes += attemptBytes;
    }
  }

  flushBatch();

  if (batches.length === 0) {
    batches.push({ devices: {} });
  }

  return batches;
}

function buildHistoryPayload(targetStore) {
  const deviceEntries = Object.values(targetStore.devices);
  let totalAttempts = 0;
  let scoreSumScaled10 = 0;
  let lastSyncedAt = targetStore.updatedAt || null;
  const allMastered = new Set();

  const devices = deviceEntries
    .map((dev) => {
      for (const m of dev.mastered || []) allMastered.add(m);
      if (dev.lastSeenAt && (!lastSyncedAt || dev.lastSeenAt > lastSyncedAt)) {
        lastSyncedAt = dev.lastSeenAt;
      }

      const attemptObjs = Object.values(dev.attempts || {}).sort(
        (a, b) => (b.submittedAt || 0) - (a.submittedAt || 0),
      );

      let devScoreSum = 0;
      const attemptSummaries = attemptObjs.map((a) => {
        const maxScore = a.maxScore > 0 ? a.maxScore : 10;
        const scaled = (a.score / maxScore) * 10;
        devScoreSum += scaled;
        scoreSumScaled10 += scaled;
        totalAttempts += 1;

        return {
          id: a.id,
          subjectId: a.subjectId,
          examId: a.examId,
          examTitle: a.examTitle,
          mode: a.mode,
          submittedAt: a.submittedAt,
          score: a.score,
          maxScore: a.maxScore,
          objectiveScore: a.objectiveScore,
          objectiveMax: a.objectiveMax,
          essayScore: a.essayScore,
          essayMax: a.essayMax,
          imperfectCount: Array.isArray(a.imperfectIds) ? a.imperfectIds.length : 0,
          hasEssayImages: Boolean(a.essayImages && Object.keys(a.essayImages).length > 0),
          questionCount: Array.isArray(a.examSnapshot?.questions) ? a.examSnapshot.questions.length : 0,
        };
      });

      return {
        deviceId: dev.deviceId,
        nickname: dev.nickname || '',
        deviceInfo: dev.deviceInfo || {},
        firstSeenAt: dev.firstSeenAt,
        lastSeenAt: dev.lastSeenAt,
        masteredCount: (dev.mastered || []).length,
        bestExamCount: Object.keys(dev.bestExams || {}).length,
        attemptCount: attemptSummaries.length,
        averageScore:
          attemptSummaries.length > 0
            ? Math.round((devScoreSum / attemptSummaries.length) * 100) / 100
            : null,
        attempts: attemptSummaries,
      };
    })
    .sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0));

  return {
    ok: true,
    role: config.role,
    serverName: config.serverName,
    migrateTarget: config.migrateTarget,
    lastMigratedAt: targetStore.lastMigratedAt,
    stats: {
      deviceCount: devices.length,
      attemptCount: totalAttempts,
      averageScore:
        totalAttempts > 0 ? Math.round((scoreSumScaled10 / totalAttempts) * 100) / 100 : null,
      uniqueMasteredCount: allMastered.size,
      lastSyncedAt,
    },
    devices,
  };
}

// ---------------------------------------------------------------------------
// HTTP Helpers
// ---------------------------------------------------------------------------

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Migrate-Key');
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  setCorsHeaders(res);
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        settled = true;
        const err = new Error('Payload too large');
        err.statusCode = 413;
        reject(err);
        req.resume();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('Invalid JSON');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function isValidHttpUrl(urlString) {
  try {
    const parsed = new URL(urlString);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function formatExportTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

// ---------------------------------------------------------------------------
// Request Router
// ---------------------------------------------------------------------------

async function handleRequest(req, res) {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = reqUrl.pathname;
  const method = (req.method || 'GET').toUpperCase();

  // CORS preflight for all /api/* routes (PUBLIC)
  if (pathname.startsWith('/api/')) {
    setCorsHeaders(res);
    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
  }

  // PUBLIC: GET / -> Vietnamese HTML Portal (login screen shown until authenticated)
  if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
    try {
      const html = fs.readFileSync(config.portalPath, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(html);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`Không thể tải trang quản trị portal.html: ${err.message}`);
    }
    return;
  }

  // PUBLIC (minimal): GET /api/health
  // Does NOT expose counts/data unless authenticated (session cookie or X-Migrate-Key).
  if (method === 'GET' && pathname === '/api/health') {
    const sessionUser = getAuthenticatedUser(req);
    const keyCheck = verifyMigrateKeyDetailed(req);
    const isAuthed = Boolean(sessionUser) || keyCheck.ok;
    if (!isAuthed && keyCheck.provided) {
      logWarn(`GET /api/health -> 200 (public only) ${keyCheck.reason}`);
    }
    if (isAuthed) {
      sendJson(res, 200, {
        ok: true,
        role: config.role,
        serverName: config.serverName,
        port: config.port,
        migrateTarget: config.migrateTarget,
        deviceCount: Object.keys(store.devices).length,
        attemptCount: countAllAttempts(store),
        lastMigratedAt: store.lastMigratedAt,
      });
    } else {
      sendJson(res, 200, {
        ok: true,
        role: config.role,
        serverName: config.serverName,
      });
    }
    return;
  }

  // PUBLIC: Auth endpoints
  if (method === 'GET' && pathname === '/api/auth/me') {
    const user = getAuthenticatedUser(req);
    sendJson(res, 200, {
      authenticated: Boolean(user),
      ...(user ? { username: user } : {}),
      role: config.role,
      serverName: config.serverName,
    });
    return;
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    let body;
    try {
      body = await readJsonBody(req, 16 * 1024);
    } catch (err) {
      logWarn(`POST /api/auth/login -> ${err.statusCode || 400} invalid JSON body`);
      sendJson(res, err.statusCode || 400, { ok: false, error: 'Dữ liệu JSON không hợp lệ.' });
      return;
    }

    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!credentialsMatch(username, password)) {
      logWarn(`POST /api/auth/login -> 401 invalid credentials for user="${sanitizeString(username, 64)}"`);
      sendJson(res, 401, {
        ok: false,
        error: 'Sai tài khoản hoặc mật khẩu.',
      });
      return;
    }

    const token = createSessionToken(config.portalUser);
    logInfo(`POST /api/auth/login -> 200 user="${config.portalUser}"`);
    sendJson(
      res,
      200,
      {
        ok: true,
        username: config.portalUser,
        role: config.role,
        serverName: config.serverName,
      },
      {
        'Set-Cookie': buildSessionCookie(req, token, SESSION_MAX_AGE_SECONDS),
      },
    );
    return;
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    logInfo('POST /api/auth/logout -> 200');
    sendJson(
      res,
      200,
      { ok: true },
      {
        'Set-Cookie': buildSessionCookie(req, '', 0),
      },
    );
    return;
  }

  // PUBLIC: POST /api/study-sync (open with CORS so student devices at https://a01.versehub.io report silently)
  if (method === 'POST' && pathname === '/api/study-sync') {
    let body;
    try {
      body = await readJsonBody(req, MAX_SYNC_BODY_BYTES);
    } catch (err) {
      const status = err.statusCode || 400;
      logWarn(`POST /api/study-sync -> ${status} reason=${err.message}`);
      sendJson(res, status, {
        ok: false,
        error: err.statusCode === 413 ? 'Dữ liệu đồng bộ vượt quá giới hạn 15 MB.' : 'Dữ liệu JSON không hợp lệ.',
      });
      return;
    }

    const deviceId = sanitizeString(body.deviceId, 128);
    if (!deviceId || !body.progress || typeof body.progress !== 'object' || Array.isArray(body.progress)) {
      logWarn(`POST /api/study-sync -> 400 missing deviceId or progress`);
      sendJson(res, 400, {
        ok: false,
        error: 'Thiếu deviceId hoặc progress hợp lệ.',
      });
      return;
    }

    const { addedAttempts, totalDeviceAttempts } = mergeDevice(store, {
      deviceId,
      deviceInfo: body.deviceInfo,
      syncedAt: Number.isFinite(Number(body.syncedAt)) ? Number(body.syncedAt) : Date.now(),
      mastered: body.progress.mastered,
      bestExams: body.progress.bestExams,
      attempts: body.progress.attempts,
    });

    store.updatedAt = Date.now();
    saveStoreAtomic(config.dataFile, store);

    logInfo(`POST /api/study-sync -> 200 device=${deviceId} added=${addedAttempts} total=${totalDeviceAttempts}`);
    sendJson(res, 200, {
      ok: true,
      role: config.role,
      deviceId,
      addedAttempts,
      totalDeviceAttempts,
    });
    return;
  }

  // SERVER-TO-SERVER PROTECTED: POST /api/migrate-receive (requires X-Migrate-Key header, body.migrateKey fallback, OR valid session cookie)
  if (method === 'POST' && pathname === '/api/migrate-receive') {
    const headerCheck = verifyMigrateKeyDetailed(req);
    const sessionUser = headerCheck.ok ? null : getAuthenticatedUser(req);

    // If X-Migrate-Key header was explicitly sent and did NOT match (and no session cookie), reject immediately.
    if (headerCheck.provided && !headerCheck.ok && !sessionUser) {
      logWarn(`POST /api/migrate-receive -> 401 ${headerCheck.reason}`);
      sendJson(res, 401, {
        ok: false,
        error: 'Không có quyền đẩy dữ liệu vào máy chủ này (thiếu hoặc sai X-Migrate-Key).',
        reason: headerCheck.reason,
      });
      return;
    }

    let body;
    try {
      body = await readJsonBody(req, MAX_MIGRATE_BODY_BYTES);
    } catch (err) {
      const status = err.statusCode || 400;
      logWarn(`POST /api/migrate-receive -> ${status} reason=${err.message}`);
      sendJson(res, status, {
        ok: false,
        error: err.statusCode === 413 ? 'Gói dữ liệu migrate quá lớn.' : 'Dữ liệu JSON không hợp lệ.',
      });
      return;
    }

    let authVia = headerCheck.ok ? headerCheck.via : sessionUser ? 'session' : null;
    if (!authVia) {
      // Fallback for proxies/redirects that strip custom X-Migrate-Key headers
      const bodyKeyCheck = verifyMigrateKeyValue(body?.migrateKey, 'body.migrateKey');
      if (bodyKeyCheck.ok) {
        authVia = bodyKeyCheck.via;
      } else {
        const reason = bodyKeyCheck.provided ? bodyKeyCheck.reason : 'missing X-Migrate-Key header';
        logWarn(`POST /api/migrate-receive -> 401 ${reason}`);
        sendJson(res, 401, {
          ok: false,
          error: 'Không có quyền đẩy dữ liệu vào máy chủ này (thiếu hoặc sai X-Migrate-Key).',
          reason,
        });
        return;
      }
    }

    const rawDevices = body.devices;
    if (!rawDevices || typeof rawDevices !== 'object') {
      logWarn('POST /api/migrate-receive -> 400 missing devices');
      sendJson(res, 400, { ok: false, error: 'Thiếu danh sách devices để đồng bộ.' });
      return;
    }

    const deviceList = Array.isArray(rawDevices)
      ? rawDevices
      : Object.entries(rawDevices).map(([key, val]) => ({
          ...(val && typeof val === 'object' ? val : {}),
          deviceId: val?.deviceId || key,
        }));

    let mergedDevices = 0;
    let addedAttempts = 0;

    for (const dev of deviceList) {
      if (!dev || typeof dev !== 'object') continue;
      const devId = sanitizeString(dev.deviceId, 128);
      if (!devId) continue;
      const result = mergeDevice(store, {
        ...dev,
        deviceId: devId,
      });
      mergedDevices += 1;
      addedAttempts += result.addedAttempts;
    }

    store.updatedAt = Date.now();
    saveStoreAtomic(config.dataFile, store);

    const fromLabel = sanitizeString(body.sourceRole || body.sourceServerName || 'unknown', 64) || 'unknown';
    const batchTag =
      Number.isInteger(body.batchIndex) && Number.isInteger(body.batchTotal)
        ? ` batch=${body.batchIndex}/${body.batchTotal}`
        : '';
    const totalDevices = Object.keys(store.devices).length;
    const totalAttempts = countAllAttempts(store);
    logInfo(
      `POST /api/migrate-receive -> 200 from=${fromLabel}${batchTag} via=${authVia} mergedDevices=${mergedDevices} addedAttempts=${addedAttempts} totalDevices=${totalDevices} totalAttempts=${totalAttempts}`,
    );

    sendJson(res, 200, {
      ok: true,
      mergedDevices,
      addedAttempts,
      totalDevices,
      totalAttempts,
    });
    return;
  }

  // PROTECTED: GET /api/history
  if (method === 'GET' && pathname === '/api/history') {
    if (!requireSession(req, res, pathname)) return;
    sendJson(res, 200, buildHistoryPayload(store));
    return;
  }

  // PROTECTED: GET /api/attempt?deviceId=...&attemptId=...
  if (method === 'GET' && pathname === '/api/attempt') {
    if (!requireSession(req, res, pathname)) return;
    const deviceId = sanitizeString(reqUrl.searchParams.get('deviceId') || '', 128);
    const attemptId = sanitizeString(reqUrl.searchParams.get('attemptId') || '', 256);

    if (!deviceId || !attemptId) {
      sendJson(res, 400, { ok: false, error: 'Thiếu tham số deviceId hoặc attemptId.' });
      return;
    }

    const device = store.devices[deviceId];
    const attempt = device?.attempts?.[attemptId];
    if (!attempt) {
      sendJson(res, 404, { ok: false, error: 'Không tìm thấy bài làm yêu cầu.' });
      return;
    }

    sendJson(res, 200, {
      ok: true,
      deviceId: device.deviceId,
      deviceNickname: device.nickname || '',
      ...attempt,
    });
    return;
  }

  // PROTECTED: POST /api/device-label
  if (method === 'POST' && pathname === '/api/device-label') {
    if (!requireSession(req, res, pathname)) return;
    let body;
    try {
      body = await readJsonBody(req, 64 * 1024);
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: 'Dữ liệu JSON không hợp lệ.' });
      return;
    }

    const deviceId = sanitizeString(body.deviceId, 128);
    if (!deviceId || typeof body.nickname !== 'string') {
      sendJson(res, 400, { ok: false, error: 'Thiếu deviceId hoặc nickname.' });
      return;
    }

    const device = store.devices[deviceId];
    if (!device) {
      sendJson(res, 404, { ok: false, error: 'Không tìm thấy thiết bị.' });
      return;
    }

    device.nickname = sanitizeString(body.nickname, 80);
    store.updatedAt = Date.now();
    saveStoreAtomic(config.dataFile, store);

    sendJson(res, 200, {
      ok: true,
      deviceId,
      nickname: device.nickname,
    });
    return;
  }

  // PROTECTED: POST /api/check-target (helper for portal "Kiểm tra kết nối MC")
  if (method === 'POST' && pathname === '/api/check-target') {
    if (!requireSession(req, res, pathname)) return;
    let body = {};
    try {
      body = await readJsonBody(req, 32 * 1024);
    } catch {
      body = {};
    }

    const target = normalizeTargetUrl(body.targetUrl || config.migrateTarget);
    if (!isValidHttpUrl(target)) {
      logWarn(`POST /api/check-target -> 400 invalid target="${target}"`);
      sendJson(res, 400, { ok: false, error: 'Địa chỉ máy đích (Target URL) không hợp lệ.' });
      return;
    }

    const customKey = typeof body.migrateKey === 'string' && body.migrateKey.trim() ? body.migrateKey.trim() : '';
    const effectiveMigrateKey = customKey || config.migrateSecret;

    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CHECK_TARGET_TIMEOUT_MS);
    try {
      const response = await fetch(`${target}/api/health`, {
        method: 'GET',
        headers: { 'X-Migrate-Key': effectiveMigrateKey },
        signal: controller.signal,
      });
      clearTimeout(timer);
      const latencyMs = Date.now() - startedAt;
      if (!response.ok) {
        logWarn(`POST /api/check-target -> 502 target=${target} upstreamStatus=${response.status} latency=${latencyMs}ms`);
        sendJson(res, 502, {
          ok: false,
          target,
          error: `Không kết nối được tới MC (${target}). Hãy kiểm tra xem máy MC đã bật và chạy server chưa.`,
        });
        return;
      }
      const health = await response.json();
      const authOk = typeof health?.deviceCount === 'number';
      logInfo(
        `POST /api/check-target -> 200 target=${target} remoteRole=${health?.role || 'unknown'} auth=${authOk ? 'ok' : 'mismatch'} latency=${latencyMs}ms`,
      );
      sendJson(res, 200, { ok: true, target, health, authOk });
    } catch (err) {
      clearTimeout(timer);
      const latencyMs = Date.now() - startedAt;
      const errMsg = err?.name === 'AbortError' ? 'timeout' : err?.message || 'fetch failed';
      logWarn(`POST /api/check-target -> 502 target=${target} latency=${latencyMs}ms error=${errMsg}`);
      sendJson(res, 502, {
        ok: false,
        target,
        error: `Không kết nối được tới MC (${target}). Hãy kiểm tra xem máy MC đã bật và chạy server chưa.`,
      });
    }
    return;
  }

  // PROTECTED: POST /api/migrate-to-mc
  if (method === 'POST' && pathname === '/api/migrate-to-mc') {
    if (!requireSession(req, res, pathname)) return;
    let body = {};
    try {
      body = await readJsonBody(req, 32 * 1024);
    } catch (err) {
      logWarn(`POST /api/migrate-to-mc -> ${err.statusCode || 400} invalid JSON body`);
      sendJson(res, err.statusCode || 400, { ok: false, error: 'Dữ liệu JSON không hợp lệ.' });
      return;
    }

    const target = normalizeTargetUrl(body.targetUrl || config.migrateTarget);
    if (!isValidHttpUrl(target)) {
      logWarn(`POST /api/migrate-to-mc -> 400 invalid target="${target}"`);
      sendJson(res, 400, { ok: false, error: 'Địa chỉ máy đích (Target URL) không hợp lệ.' });
      return;
    }

    const customKey = typeof body.migrateKey === 'string' && body.migrateKey.trim() ? body.migrateKey.trim() : '';
    const effectiveMigrateKey = customKey || config.migrateSecret;
    const keySource = customKey ? 'ui-override' : config.hasExplicitMigrateSecret ? 'env-secret' : 'derived';

    const clearAfterMigrate = body.clearAfterMigrate === true;
    const migrationStartedAt = Date.now();
    const localDevices = Object.keys(store.devices).length;
    const localAttempts = countAllAttempts(store);
    const batches = buildMigrationBatches(store, migrationStartedAt);
    const totalBatches = batches.length;

    logInfo(
      `POST /api/migrate-to-mc START target=${target} devices=${localDevices} attempts=${localAttempts} batches=${totalBatches} keySource=${keySource} keyFp=${keyFingerprint(effectiveMigrateKey)}`,
    );

    let batchesSent = 0;
    let totalAddedAttempts = 0;
    let lastTotalDevices = 0;
    let lastTotalAttempts = 0;
    const migratedDeviceIds = new Set();

    for (let i = 0; i < totalBatches; i += 1) {
      const batch = batches[i];
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), MIGRATE_TIMEOUT_MS);

      let response;
      try {
        response = await fetch(`${target}/api/migrate-receive`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Migrate-Key': effectiveMigrateKey,
          },
          body: JSON.stringify({
            sourceRole: config.role,
            sourceServerName: config.serverName,
            migratedAt: migrationStartedAt,
            batchIndex: i + 1,
            batchTotal: totalBatches,
            migrateKey: effectiveMigrateKey,
            devices: batch.devices,
          }),
          signal: controller.signal,
        });
        if (response.redirected) {
          logWarn(`POST /api/migrate-to-mc batch ${i + 1}/${totalBatches} redirected -> ${response.url}`);
        }
      } catch (err) {
        clearTimeout(timer);
        const errMsg = err?.name === 'AbortError' ? 'timeout' : err?.message || 'fetch failed';
        logWarn(`POST /api/migrate-to-mc batch ${i + 1}/${totalBatches} -> FAILED HTTP 502 reason=${errMsg}`);
        const partialNote =
          batchesSent > 0
            ? ` Đã chuyển thành công ${batchesSent}/${totalBatches} đợt (thêm ${totalAddedAttempts} lượt) trước khi gián đoạn; dữ liệu trên Jolly vẫn được giữ nguyên để đẩy lại.`
            : '';
        sendJson(res, 502, {
          ok: false,
          target,
          batchesSent,
          totalBatches,
          addedAttempts: totalAddedAttempts,
          error: `Không kết nối được tới MC (${target}). Hãy kiểm tra xem máy MC đã bật và chạy server chưa.${partialNote}`,
        });
        return;
      }

      if (response.status === 401 || response.status === 403) {
        let remoteErr = null;
        try {
          remoteErr = await response.json();
        } catch {
          remoteErr = null;
        } finally {
          clearTimeout(timer);
        }
        const upstreamReason =
          typeof remoteErr?.reason === 'string' && remoteErr.reason.trim()
            ? remoteErr.reason.trim()
            : typeof remoteErr?.error === 'string' && remoteErr.error.trim()
              ? remoteErr.error.trim()
              : 'unauthorized';
        logWarn(
          `POST /api/migrate-to-mc batch ${i + 1}/${totalBatches} -> FAILED HTTP ${response.status} reason=${upstreamReason}`,
        );
        const partialNote =
          batchesSent > 0
            ? ` Đã chuyển thành công ${batchesSent}/${totalBatches} đợt trước khi bị từ chối ở đợt ${i + 1}/${totalBatches}; dữ liệu trên Jolly vẫn được giữ nguyên.`
            : '';
        sendJson(res, 502, {
          ok: false,
          target,
          upstreamStatus: response.status,
          upstreamReason,
          batchesSent,
          totalBatches,
          addedAttempts: totalAddedAttempts,
          error: `MC (${target}) từ chối xác thực migrate (HTTP ${response.status}). Hãy kiểm tra PORTAL_USER/PORTAL_PASSWORD hoặc đặt cùng MIGRATE_SECRET giữa Jolly và MC.${partialNote}`,
        });
        return;
      }

      if (!response.ok) {
        clearTimeout(timer);
        logWarn(`POST /api/migrate-to-mc batch ${i + 1}/${totalBatches} -> FAILED HTTP ${response.status}`);
        const partialNote =
          batchesSent > 0
            ? ` Đã chuyển thành công ${batchesSent}/${totalBatches} đợt (thêm ${totalAddedAttempts} lượt) trước khi gặp lỗi ở đợt ${i + 1}/${totalBatches}; dữ liệu trên Jolly vẫn được giữ nguyên.`
            : '';
        sendJson(res, 502, {
          ok: false,
          target,
          upstreamStatus: response.status,
          batchesSent,
          totalBatches,
          addedAttempts: totalAddedAttempts,
          error: `Không kết nối được tới MC (${target}) (HTTP ${response.status}). Hãy kiểm tra xem máy MC đã bật và chạy server chưa.${partialNote}`,
        });
        return;
      }

      let remote;
      try {
        remote = await response.json();
      } catch {
        clearTimeout(timer);
        logWarn(`POST /api/migrate-to-mc batch ${i + 1}/${totalBatches} -> FAILED HTTP 502 reason=invalid JSON response`);
        const partialNote =
          batchesSent > 0
            ? ` Đã chuyển thành công ${batchesSent}/${totalBatches} đợt trước khi gặp phản hồi lỗi ở đợt ${i + 1}/${totalBatches}; dữ liệu trên Jolly vẫn được giữ nguyên.`
            : '';
        sendJson(res, 502, {
          ok: false,
          target,
          batchesSent,
          totalBatches,
          addedAttempts: totalAddedAttempts,
          error: `Phản hồi từ MC (${target}) không hợp lệ.${partialNote}`,
        });
        return;
      } finally {
        clearTimeout(timer);
      }

      if (!remote || remote.ok !== true) {
        logWarn(`POST /api/migrate-to-mc batch ${i + 1}/${totalBatches} -> FAILED HTTP 502 reason=remote ok!==true`);
        const partialNote =
          batchesSent > 0
            ? ` Đã chuyển thành công ${batchesSent}/${totalBatches} đợt trước khi gián đoạn ở đợt ${i + 1}/${totalBatches}; dữ liệu trên Jolly vẫn được giữ nguyên.`
            : '';
        sendJson(res, 502, {
          ok: false,
          target,
          batchesSent,
          totalBatches,
          addedAttempts: totalAddedAttempts,
          error: `Không kết nối được tới MC (${target}). Hãy kiểm tra xem máy MC đã bật và chạy server chưa.${partialNote}`,
        });
        return;
      }

      batchesSent += 1;
      totalAddedAttempts += Number(remote.addedAttempts || 0);
      lastTotalDevices = Number(remote.totalDevices || 0);
      lastTotalAttempts = Number(remote.totalAttempts || 0);
      for (const devId of Object.keys(batch.devices)) {
        migratedDeviceIds.add(devId);
      }
      logInfo(
        `POST /api/migrate-to-mc batch ${i + 1}/${totalBatches} -> HTTP 200 mergedDevices=${remote.mergedDevices ?? 0} addedAttempts=${remote.addedAttempts ?? 0}`,
      );
    }

    const migratedAt = Date.now();
    store.lastMigratedAt = migratedAt;
    store.updatedAt = migratedAt;
    if (clearAfterMigrate) {
      store.devices = {};
    }
    saveStoreAtomic(config.dataFile, store);

    logInfo(
      `POST /api/migrate-to-mc DONE target=${target} batches=${batchesSent}/${totalBatches} mergedDevices=${migratedDeviceIds.size} addedAttempts=${totalAddedAttempts} remoteTotal=${lastTotalAttempts} clearedLocal=${clearAfterMigrate} duration=${migratedAt - migrationStartedAt}ms`,
    );

    sendJson(res, 200, {
      ok: true,
      target,
      mergedDevices: migratedDeviceIds.size,
      addedAttempts: totalAddedAttempts,
      totalDevices: lastTotalDevices,
      totalAttempts: lastTotalAttempts,
      batchesSent,
      clearedLocal: clearAfterMigrate,
      migratedAt,
    });
    return;
  }

  // PROTECTED: GET /api/export
  if (method === 'GET' && pathname === '/api/export') {
    if (!requireSession(req, res, pathname)) return;
    setCorsHeaders(res);
    const filename = `lop-6a01-${config.role}-history-${formatExportTimestamp()}.json`;
    const payload = JSON.stringify(
      {
        exportedAt: Date.now(),
        role: config.role,
        serverName: config.serverName,
        ...store,
      },
      null,
      2,
    );
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    });
    res.end(payload);
    return;
  }

  sendJson(res, 404, { ok: false, error: 'Không tìm thấy đường dẫn API.' });
}

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((err) => {
    logError('Unhandled request error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { ok: false, error: 'Lỗi máy chủ nội bộ.' });
    } else {
      res.end();
    }
  });
});

server.listen(config.port, config.host, () => {
  const envSummary = `[${config.envLoaded.join(', ')}]`;
  const keyMode = config.hasExplicitMigrateSecret ? 'explicit (MIGRATE_SECRET)' : 'derived (user:pass)';
  console.log('==============================================================');
  console.log(`  Lớp 6A01 — Sync Server (${config.serverName})`);
  console.log(`  Role          : ${config.role}`);
  console.log(`  Portal URL    : http://localhost:${config.port}`);
  console.log(`  Portal Auth   : enabled (user: ${config.portalUser})`);
  console.log(`  Env Loaded    : ${envSummary}`);
  console.log(`  Migrate Key   : ${keyMode} [fp=${config.migrateKeyFp}]`);
  console.log(`  Data File     : ${config.dataFile}`);
  if (config.role === 'jolly') {
    console.log(`  Migrate Target: ${config.migrateTarget}`);
  }
  console.log(`  Loaded        : ${Object.keys(store.devices).length} devices, ${countAllAttempts(store)} attempts`);
  console.log('==============================================================');
  logInfo(`Listening on http://${config.host}:${config.port} (portalUser=${config.portalUser}, envFilesLoaded=${envSummary}, keyFp=${config.migrateKeyFp})`);
});

function shutdown(signal) {
  logInfo(`Received ${signal}, shutting down cleanly...`);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
