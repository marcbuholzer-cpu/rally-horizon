const crypto = require('crypto');
const { neon } = require('@neondatabase/serverless');

let cachedSql = null;
let cachedDbUrl = '';
let schemaPromise = null;

function getDbUrl() {
  return (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.NEON_DATABASE_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.STORAGE_URL ||
    process.env.STORAGE_DATABASE_URL ||
    ''
  );
}

function getSql() {
  const url = getDbUrl();
  if (!url) {
    const err = new Error('DATABASE_URL is not configured');
    err.code = 'NO_DB';
    throw err;
  }
  if (!cachedSql || cachedDbUrl !== url) {
    cachedDbUrl = url;
    cachedSql = neon(url);
    schemaPromise = null;
  }
  return cachedSql;
}

async function ensureSchema(sql) {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS rh_users (
          user_key TEXT PRIMARY KEY,
          username TEXT NOT NULL,
          salt TEXT NOT NULL,
          pass_hash TEXT NOT NULL,
          races INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      // play time on the road (menu not counted), reported by the game in small steps
      await sql`ALTER TABLE rh_users ADD COLUMN IF NOT EXISTS play_seconds INTEGER NOT NULL DEFAULT 0`;
      await sql`ALTER TABLE rh_users ADD COLUMN IF NOT EXISTS play_updated_at TIMESTAMPTZ`;
      await sql`ALTER TABLE rh_users ADD COLUMN IF NOT EXISTS play_imported BOOLEAN NOT NULL DEFAULT FALSE`;
      await sql`
        CREATE TABLE IF NOT EXISTS rh_scores (
          track_id TEXT NOT NULL,
          user_key TEXT NOT NULL REFERENCES rh_users(user_key) ON DELETE CASCADE,
          username TEXT NOT NULL,
          time_ms INTEGER NOT NULL,
          top_speed INTEGER NOT NULL DEFAULT 0,
          max_jump INTEGER NOT NULL DEFAULT 0,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (track_id, user_key)
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_rh_scores_track_time
        ON rh_scores (track_id, time_ms ASC)
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS rh_stats (
          stat_key TEXT PRIMARY KEY,
          stat_value BIGINT NOT NULL DEFAULT 0
        )
      `;
      await sql`
        INSERT INTO rh_stats (stat_key, stat_value)
        VALUES ('total_accounts_created', (SELECT COUNT(*)::BIGINT FROM rh_users))
        ON CONFLICT (stat_key) DO UPDATE
        SET stat_value = GREATEST(rh_stats.stat_value, EXCLUDED.stat_value)
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS rh_online_presence (
          user_key TEXT PRIMARY KEY REFERENCES rh_users(user_key) ON DELETE CASCADE,
          username TEXT NOT NULL,
          track_id TEXT NOT NULL DEFAULT 'freeride',
          in_game BOOLEAN NOT NULL DEFAULT FALSE,
          last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS rh_online_rooms (
          room_id TEXT PRIMARY KEY,
          host_key TEXT NOT NULL UNIQUE REFERENCES rh_users(user_key) ON DELETE CASCADE,
          host_name TEXT NOT NULL,
          guest_key TEXT REFERENCES rh_users(user_key) ON DELETE SET NULL,
          guest_name TEXT,
          track_id TEXT NOT NULL DEFAULT 'freeride',
          phase TEXT NOT NULL DEFAULT 'lobby',
          launch_seq INTEGER NOT NULL DEFAULT 0,
          kicked_guest_key TEXT,
          kicked_at TIMESTAMPTZ,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_rh_online_rooms_guest
        ON rh_online_rooms (guest_key)
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS rh_online_invites (
          invite_id TEXT PRIMARY KEY,
          from_key TEXT NOT NULL REFERENCES rh_users(user_key) ON DELETE CASCADE,
          from_name TEXT NOT NULL,
          to_key TEXT NOT NULL REFERENCES rh_users(user_key) ON DELETE CASCADE,
          to_name TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (from_key, to_key)
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_rh_online_invites_to
        ON rh_online_invites (to_key, status)
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS rh_online_state (
          room_id TEXT NOT NULL REFERENCES rh_online_rooms(room_id) ON DELETE CASCADE,
          user_key TEXT NOT NULL REFERENCES rh_users(user_key) ON DELETE CASCADE,
          payload JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (room_id, user_key)
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS rh_online_signal (
          id BIGSERIAL PRIMARY KEY,
          room_id TEXT NOT NULL REFERENCES rh_online_rooms(room_id) ON DELETE CASCADE,
          from_key TEXT NOT NULL,
          to_key TEXT NOT NULL,
          kind TEXT NOT NULL,
          payload JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_rh_online_signal_room_to
        ON rh_online_signal (room_id, to_key, id ASC)
      `;
    })().catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  await schemaPromise;
}

async function incrementTotalAccounts(sql) {
  const rows = await sql`
    INSERT INTO rh_stats (stat_key, stat_value)
    VALUES ('total_accounts_created', 1)
    ON CONFLICT (stat_key) DO UPDATE
    SET stat_value = rh_stats.stat_value + 1
    RETURNING stat_value
  `;
  return rows.length ? Number(rows[0].stat_value) || 0 : 0;
}

async function getTotalAccounts(sql) {
  const rows = await sql`
    SELECT GREATEST(
      COALESCE((SELECT stat_value FROM rh_stats WHERE stat_key = 'total_accounts_created'), 0),
      (SELECT COUNT(*)::BIGINT FROM rh_users)
    ) AS total
  `;
  return rows.length ? Number(rows[0].total) || 0 : 0;
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Chat-Key');
  res.setHeader('Cache-Control', 'no-store');
}

function sendJson(res, status, data) {
  setCors(res);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 65536) raw = raw.slice(0, 65536);
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function normalizeUsername(raw) {
  return String(raw || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
}

function createSalt() {
  return crypto.randomBytes(16).toString('hex');
}

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), String(salt), 32).toString('hex');
}

function verifyPassword(password, salt, expectedHex) {
  try {
    const actual = Buffer.from(hashPassword(password, salt), 'hex');
    const expected = Buffer.from(String(expectedHex || ''), 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function getTokenSecret() {
  const seed = process.env.AUTH_SECRET || getDbUrl() || 'rally-horizon-fallback-secret';
  return crypto.createHash('sha256').update('rh-token-v1:' + seed).digest();
}

function signToken(userKey, username) {
  const payload = Buffer.from(
    JSON.stringify({
      k: userKey,
      u: username,
      exp: Date.now() + 180 * 24 * 60 * 60 * 1000,
    }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getTokenSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  try {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payload, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', getTokenSecret())
      .update(payload)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || !data.k || !data.u || !data.exp || data.exp < Date.now()) return null;
    return { key: String(data.k), username: String(data.u) };
  } catch {
    return null;
  }
}

function extractBearerToken(req) {
  const auth = req.headers && (req.headers.authorization || req.headers.Authorization);
  if (!auth || typeof auth !== 'string') return '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}

module.exports = {
  getSql,
  ensureSchema,
  incrementTotalAccounts,
  getTotalAccounts,
  setCors,
  sendJson,
  readJsonBody,
  normalizeUsername,
  createSalt,
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  extractBearerToken,
};
