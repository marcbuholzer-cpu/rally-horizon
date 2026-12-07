const {
  getSql,
  ensureSchema,
  getTotalAccounts,
  setCors,
  sendJson,
  readJsonBody,
  verifyToken,
  extractBearerToken,
} = require('./_db');

const VALID_TRACK_RE = /^[a-z0-9_]{2,32}$/;

function formatRow(r) {
  return {
    key: r.user_key,
    username: r.username,
    timeMs: Number(r.time_ms),
    topSpeed: Number(r.top_speed) || 0,
    maxJump: Number(r.max_jump) || 0,
    updatedAt: r.updated_at ? new Date(r.updated_at).getTime() : Date.now(),
  };
}

module.exports = async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }

  let sql;
  try {
    sql = getSql();
    await ensureSchema(sql);
  } catch (err) {
    console.error('[api/leaderboard] DB init error:', err);
    return sendJson(res, 503, { ok: false, error: 'Database unavailable' });
  }

  try {
    if (req.method === 'GET') {
      const urlObj = new URL(req.url || '/', 'http://localhost');
      const trackParam = urlObj.searchParams.get('track');

      if (trackParam) {
        if (!VALID_TRACK_RE.test(trackParam)) {
          return sendJson(res, 400, { ok: false, error: 'Invalid track' });
        }
        const [rows, totalAccounts] = await Promise.all([
          sql`
            SELECT track_id, user_key, username, time_ms, top_speed, max_jump, updated_at
            FROM rh_scores
            WHERE track_id = ${trackParam}
            ORDER BY time_ms ASC, updated_at ASC
            LIMIT 50
          `,
          getTotalAccounts(sql),
        ]);
        return sendJson(res, 200, {
          ok: true,
          tracks: { [trackParam]: rows.map(formatRow) },
          totalAccounts,
          updatedAt: Date.now(),
        });
      }

      const [rows, totalAccounts] = await Promise.all([
        sql`
          SELECT track_id, user_key, username, time_ms, top_speed, max_jump, updated_at
          FROM (
            SELECT
              track_id,
              user_key,
              username,
              time_ms,
              top_speed,
              max_jump,
              updated_at,
              ROW_NUMBER() OVER (PARTITION BY track_id ORDER BY time_ms ASC, updated_at ASC) AS rn
            FROM rh_scores
          ) ranked
          WHERE rn <= 50
          ORDER BY track_id ASC, time_ms ASC, updated_at ASC
        `,
        getTotalAccounts(sql),
      ]);

      const tracks = {};
      for (const r of rows) {
        if (!tracks[r.track_id]) tracks[r.track_id] = [];
        tracks[r.track_id].push(formatRow(r));
      }

      return sendJson(res, 200, {
        ok: true,
        tracks,
        totalAccounts,
        updatedAt: Date.now(),
      });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const token = extractBearerToken(req) || String(body.token || '');
      const claims = verifyToken(token);
      if (!claims) {
        return sendJson(res, 401, { ok: false, errKey: 'authErrSession' });
      }

      const trackId = String(body.trackId || '').trim();
      const timeMs = Math.round(Number(body.timeMs));
      const topSpeed = Math.max(0, Math.min(600, Math.round(Number(body.topSpeed) || 0)));
      const maxJump = Math.max(0, Math.min(500, Math.round(Number(body.maxJump) || 0)));

      if (!VALID_TRACK_RE.test(trackId)) {
        return sendJson(res, 400, { ok: false, error: 'Invalid trackId' });
      }
      if (!Number.isFinite(timeMs) || timeMs < 5000 || timeMs > 3600000) {
        return sendJson(res, 400, { ok: false, error: 'Invalid timeMs' });
      }

      const users = await sql`
        UPDATE rh_users
        SET races = races + 1
        WHERE user_key = ${claims.key}
        RETURNING user_key, username, races
      `;
      if (!users.length) {
        return sendJson(res, 401, { ok: false, errKey: 'authErrSession' });
      }
      const user = users[0];

      await sql`
        INSERT INTO rh_scores (track_id, user_key, username, time_ms, top_speed, max_jump, updated_at)
        VALUES (${trackId}, ${user.user_key}, ${user.username}, ${timeMs}, ${topSpeed}, ${maxJump}, NOW())
        ON CONFLICT (track_id, user_key) DO UPDATE SET
          username = EXCLUDED.username,
          time_ms = LEAST(rh_scores.time_ms, EXCLUDED.time_ms),
          top_speed = CASE
            WHEN EXCLUDED.time_ms < rh_scores.time_ms THEN EXCLUDED.top_speed
            ELSE GREATEST(rh_scores.top_speed, EXCLUDED.top_speed)
          END,
          max_jump = CASE
            WHEN EXCLUDED.time_ms < rh_scores.time_ms THEN EXCLUDED.max_jump
            ELSE GREATEST(rh_scores.max_jump, EXCLUDED.max_jump)
          END,
          updated_at = CASE
            WHEN EXCLUDED.time_ms < rh_scores.time_ms THEN NOW()
            ELSE rh_scores.updated_at
          END
      `;

      const topRows = await sql`
        SELECT track_id, user_key, username, time_ms, top_speed, max_jump, updated_at
        FROM rh_scores
        WHERE track_id = ${trackId}
        ORDER BY time_ms ASC, updated_at ASC
        LIMIT 50
      `;

      return sendJson(res, 200, {
        ok: true,
        trackId,
        rows: topRows.map(formatRow),
        updatedAt: Date.now(),
      });
    }

    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  } catch (err) {
    console.error('[api/leaderboard] Error:', err);
    return sendJson(res, 500, { ok: false, error: 'Internal server error' });
  }
};
