const {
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
} = require('./_db');
const crypto = require('crypto');

// time skip in free ride (+1 h play time) for players who know the team password: TIMESKIP_PASSWORD (Vercel
// environment) when set, otherwise the team password, kept here only as its SHA-256 because this repository is public
const TEAM_PASSWORD_SHA256 = '1b445625312210b6b92f6482849142f401834145dd70780ce16a4aa0b0c5f337';
const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest();
function teamPasswordOk(given) {
  given = String(given || '').trim();
  if (!given || given.length > 128) return false;
  const env = String(process.env.TIMESKIP_PASSWORD || '').trim();
  const want = env ? sha256(env) : Buffer.from(TEAM_PASSWORD_SHA256, 'hex');
  return crypto.timingSafeEqual(sha256(given), want);
}

module.exports = async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  }

  let sql;
  try {
    sql = getSql();
    await ensureSchema(sql);
  } catch (err) {
    console.error('[api/auth] DB init error:', err);
    return sendJson(res, 503, { ok: false, errKey: 'authErrServer' });
  }

  const body = await readJsonBody(req);
  const action = String(body.action || '').toLowerCase();

  try {
    if (action === 'verify') {
      const token = extractBearerToken(req) || String(body.token || '');
      const claims = verifyToken(token);
      if (!claims) return sendJson(res, 401, { ok: false, errKey: 'authErrSession' });
      const [rows, totalAccounts] = await Promise.all([
        sql`
          SELECT user_key, username, races, play_seconds
          FROM rh_users
          WHERE user_key = ${claims.key}
          LIMIT 1
        `,
        getTotalAccounts(sql),
      ]);
      if (!rows.length) return sendJson(res, 401, { ok: false, errKey: 'authErrSession' });
      const u = rows[0];
      return sendJson(res, 200, {
        ok: true,
        user: { key: u.user_key, username: u.username, races: Number(u.races) || 0, playSeconds: Number(u.play_seconds) || 0 },
        totalAccounts,
      });
    }

    // play time is checked before the username: these requests carry only the session token
    if (action === 'playtime') {
      // adds the seconds the game counted, but never more than the real time since the last report
      const claims = verifyToken(extractBearerToken(req) || String(body.token || ''));
      if (!claims) return sendJson(res, 401, { ok: false, errKey: 'authErrSession' });
      const want = Math.max(0, Math.min(3600, Math.floor(Number(body.seconds) || 0)));
      const rows = await sql`
        UPDATE rh_users
        SET play_seconds = play_seconds + LEAST(
              ${want}::int,
              COALESCE(EXTRACT(EPOCH FROM (NOW() - play_updated_at))::int + 15, ${want}::int)
            ),
            play_updated_at = NOW()
        WHERE user_key = ${claims.key}
        RETURNING play_seconds
      `;
      if (!rows.length) return sendJson(res, 401, { ok: false, errKey: 'authErrSession' });
      return sendJson(res, 200, { ok: true, playSeconds: Number(rows[0].play_seconds) || 0 });
    }

    if (action === 'playimport') {
      // once per account: the play time a browser counted while the server did not store it yet (up to 500 h);
      // a second browser gets imported:false and drops its old count, so time from two devices is not added up
      const claims = verifyToken(extractBearerToken(req) || String(body.token || ''));
      if (!claims) return sendJson(res, 401, { ok: false, errKey: 'authErrSession' });
      const want = Math.max(0, Math.min(500 * 3600, Math.floor(Number(body.seconds) || 0)));
      const done = await sql`
        UPDATE rh_users
        SET play_seconds = play_seconds + ${want}::int, play_imported = TRUE, play_updated_at = NOW()
        WHERE user_key = ${claims.key} AND play_imported = FALSE
        RETURNING play_seconds
      `;
      if (done.length) return sendJson(res, 200, { ok: true, imported: true, playSeconds: Number(done[0].play_seconds) || 0 });
      const rows = await sql`SELECT play_seconds FROM rh_users WHERE user_key = ${claims.key} LIMIT 1`;
      if (!rows.length) return sendJson(res, 401, { ok: false, errKey: 'authErrSession' });
      return sendJson(res, 200, { ok: true, imported: false, playSeconds: Number(rows[0].play_seconds) || 0 });
    }

    if (action === 'skiphour') {
      const claims = verifyToken(extractBearerToken(req) || String(body.token || ''));
      if (!claims) return sendJson(res, 401, { ok: false, errKey: 'authErrSession' });
      if (!teamPasswordOk(body.password)) return sendJson(res, 403, { ok: false, errKey: 'skipErrPass' });
      // dir -1 winds the play time back by an hour (never below zero), anything else forward
      const delta = Number(body.dir) === -1 ? -3600 : 3600;
      const rows = await sql`
        UPDATE rh_users SET play_seconds = GREATEST(0, play_seconds + ${delta}::int)
        WHERE user_key = ${claims.key}
        RETURNING play_seconds
      `;
      if (!rows.length) return sendJson(res, 401, { ok: false, errKey: 'authErrSession' });
      return sendJson(res, 200, { ok: true, playSeconds: Number(rows[0].play_seconds) || 0 });
    }

    const username = normalizeUsername(body.username);
    const password = String(body.password || '');

    if (username.length < 2 || username.length > 20) {
      return sendJson(res, 400, { ok: false, errKey: 'authErrShortUser' });
    }

    const key = username.toLowerCase();

    if (action === 'register') {
      if (password.length < 4 || password.length > 64) {
        return sendJson(res, 400, { ok: false, errKey: 'authErrShortPass' });
      }
      const salt = createSalt();
      const passHash = hashPassword(password, salt);
      const inserted = await sql`
        INSERT INTO rh_users (user_key, username, salt, pass_hash)
        VALUES (${key}, ${username}, ${salt}, ${passHash})
        ON CONFLICT (user_key) DO NOTHING
        RETURNING user_key, username, races, play_seconds
      `;
      if (!inserted.length) {
        return sendJson(res, 409, { ok: false, errKey: 'authErrTaken' });
      }
      const totalAccounts = await incrementTotalAccounts(sql);
      const u = inserted[0];
      const token = signToken(u.user_key, u.username);
      return sendJson(res, 201, {
        ok: true,
        user: { key: u.user_key, username: u.username, races: Number(u.races) || 0, playSeconds: Number(u.play_seconds) || 0 },
        token,
        totalAccounts,
      });
    }

    if (action === 'login') {
      if (!password) {
        return sendJson(res, 400, { ok: false, errKey: 'authErrWrongPass' });
      }
      const [rows, totalAccounts] = await Promise.all([
        sql`
          SELECT user_key, username, salt, pass_hash, races, play_seconds
          FROM rh_users
          WHERE user_key = ${key}
          LIMIT 1
        `,
        getTotalAccounts(sql),
      ]);
      if (!rows.length) {
        return sendJson(res, 404, { ok: false, errKey: 'authErrNotFound' });
      }
      const u = rows[0];
      if (!verifyPassword(password, u.salt, u.pass_hash)) {
        return sendJson(res, 401, { ok: false, errKey: 'authErrWrongPass' });
      }
      const token = signToken(u.user_key, u.username);
      return sendJson(res, 200, {
        ok: true,
        user: { key: u.user_key, username: u.username, races: Number(u.races) || 0, playSeconds: Number(u.play_seconds) || 0 },
        token,
        totalAccounts,
      });
    }

    return sendJson(res, 400, { ok: false, error: 'Invalid action' });
  } catch (err) {
    console.error('[api/auth] Error:', err);
    return sendJson(res, 500, { ok: false, errKey: 'authErrServer' });
  }
};
