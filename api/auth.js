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

    const username = normalizeUsername(body.username);
    const password = String(body.password || '');

    if (username.length < 2 || username.length > 20) {
      return sendJson(res, 400, { ok: false, errKey: 'authErrShortUser' });
    }

    const key = username.toLowerCase();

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
