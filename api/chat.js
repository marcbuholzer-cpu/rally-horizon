// Global in-game chat, for players who know the chat password (header X-Chat-Key, URI-encoded).
// GET  /api/chat?after=<id>  messages newer than id (the latest 50 without after)
// POST /api/chat {text}      signed-in players (Bearer token of api/auth)
// The password is CHAT_PASSWORD (Vercel environment) when set, otherwise the team password, kept here only as
// its SHA-256 because this repository is public.
const crypto = require('crypto');
const {
  getSql,
  ensureSchema,
  setCors,
  sendJson,
  readJsonBody,
  verifyToken,
  extractBearerToken,
} = require('./_db');

const CHAT_PASSWORD_SHA256 = '1b445625312210b6b92f6482849142f401834145dd70780ce16a4aa0b0c5f337';

const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest();

function chatKeyOk(req) {
  let given;
  try {
    given = decodeURIComponent(String(req.headers['x-chat-key'] || '')).trim();
  } catch {
    return false;
  }
  if (!given) return false;
  const env = String(process.env.CHAT_PASSWORD || '').trim();
  const want = env ? sha256(env) : Buffer.from(CHAT_PASSWORD_SHA256, 'hex');
  return crypto.timingSafeEqual(sha256(given), want);
}

const MAX_LEN = 200;
const PAGE = 50;
const KEEP = 500; // messages kept in the table
const MIN_GAP_MS = 1500; // per player

let chatSchema = null;
function ensureChatSchema(sql) {
  if (!chatSchema) {
    chatSchema = (async () => {
      await ensureSchema(sql);
      await sql`
        CREATE TABLE IF NOT EXISTS rh_chat (
          id BIGSERIAL PRIMARY KEY,
          user_key TEXT NOT NULL REFERENCES rh_users(user_key) ON DELETE CASCADE,
          username TEXT NOT NULL,
          body TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
    })().catch((err) => {
      chatSchema = null;
      throw err;
    });
  }
  return chatSchema;
}

function cleanText(raw) {
  return String(raw || '')
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toMessage(r) {
  return {
    id: Number(r.id),
    user: r.username,
    text: r.body,
    at: new Date(r.created_at).toISOString(),
  };
}

module.exports = async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }
  res.setHeader('Cache-Control', 'no-store');
  if (!chatKeyOk(req)) return sendJson(res, 403, { ok: false, error: 'Wrong chat password' });

  let sql;
  try {
    sql = getSql();
    await ensureChatSchema(sql);
  } catch (err) {
    console.error('[api/chat] DB init error:', err);
    return sendJson(res, 503, { ok: false, error: 'Database unavailable' });
  }

  try {
    if (req.method === 'GET') {
      const after = Number(new URL(req.url || '/api/chat', 'http://localhost').searchParams.get('after')) || 0;
      const rows = after > 0
        ? await sql`
            SELECT id, username, body, created_at FROM rh_chat
            WHERE id > ${after} ORDER BY id ASC LIMIT ${PAGE}
          `
        : (await sql`
            SELECT id, username, body, created_at FROM rh_chat
            ORDER BY id DESC LIMIT ${PAGE}
          `).reverse();
      return sendJson(res, 200, { ok: true, messages: rows.map(toMessage) });
    }

    if (req.method === 'POST') {
      const claims = verifyToken(extractBearerToken(req));
      if (!claims) return sendJson(res, 401, { ok: false, error: 'Sign in to chat' });
      const users = await sql`SELECT user_key, username FROM rh_users WHERE user_key = ${claims.key} LIMIT 1`;
      if (!users.length) return sendJson(res, 401, { ok: false, error: 'Sign in to chat' });
      const user = users[0];

      const body = await readJsonBody(req);
      const text = cleanText(body && body.text);
      if (!text) return sendJson(res, 400, { ok: false, error: 'Empty message' });
      if (text.length > MAX_LEN) return sendJson(res, 400, { ok: false, error: 'Message too long' });

      // Insert only if this player's last message is older than MIN_GAP_MS (one statement, no race).
      const rows = await sql`
        INSERT INTO rh_chat (user_key, username, body)
        SELECT ${user.user_key}, ${user.username}, ${text}
        WHERE NOT EXISTS (
          SELECT 1 FROM rh_chat
          WHERE user_key = ${user.user_key}
            AND created_at > NOW() - (${MIN_GAP_MS} * INTERVAL '1 millisecond')
        )
        RETURNING id, username, body, created_at
      `;
      if (!rows.length) return sendJson(res, 429, { ok: false, error: 'Too fast' });
      const msg = toMessage(rows[0]);
      if (msg.id % 50 === 0) {
        await sql`DELETE FROM rh_chat WHERE id <= ${msg.id - KEEP}`;
      }
      return sendJson(res, 200, { ok: true, message: msg });
    }

    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  } catch (err) {
    console.error('[api/chat] error:', err);
    return sendJson(res, 500, { ok: false, error: 'Server error' });
  }
};
