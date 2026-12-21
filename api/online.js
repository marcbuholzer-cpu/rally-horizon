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

const ONLINE_WINDOW_SEC = 20;
const STALE_ROOM_HOST_SEC = 45;
const INVITE_TTL_SEC = 90;

const VALID_TRACKS = new Set([
  'grand_canyon',
  'moon',
  'jungle',
  'candy',
  'snow_peak',
  'magma_rift',
  'aquarium',
  'dino_volcano',
  'freeride',
  'freeride_fw', 'freeride_glb',
  'halloween',
  'christmas',
  'easter',
  'summer',
  'valentine',
  'newyear',
]);

function sanitizeTrack(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (VALID_TRACKS.has(s)) return s;
  if (/^[a-z0-9_-]{2,32}$/.test(s)) return s;
  return 'freeride';
}

function makeId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function sanitizeTelemetry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const num = (v, fb = 0) => (Number.isFinite(Number(v)) ? Number(v) : fb);
  return {
    t: Date.now(),
    x: Math.round(num(raw.x) * 100) / 100,
    y: Math.round(num(raw.y) * 100) / 100,
    z: Math.round(num(raw.z) * 100) / 100,
    vx: Math.round(num(raw.vx) * 100) / 100,
    vy: Math.round(num(raw.vy) * 100) / 100,
    vz: Math.round(num(raw.vz) * 100) / 100,
    h: Math.round(num(raw.h) * 1000) / 1000,
    p: Math.round(num(raw.p) * 1000) / 1000,
    r: Math.round(num(raw.r) * 1000) / 1000,
    st: Math.round(num(raw.st) * 1000) / 1000,
    spd: Math.round(num(raw.spd) * 10) / 10,
    gear: Math.max(0, Math.min(8, Math.round(num(raw.gear, 1)))),
    brk: !!raw.brk,
    air: !!raw.air,
    gnd: raw.gnd !== false,
    slp: Math.round(num(raw.slp) * 100) / 100,
    s: Math.round(num(raw.s) * 10) / 10,
    foot: !!raw.foot,
    fmode: Math.max(0, Math.min(3, Math.round(num(raw.fmode, raw.foot ? 2 : 0)))),
    fx: Math.round(num(raw.fx) * 100) / 100,
    fy: Math.round(num(raw.fy) * 100) / 100,
    fz: Math.round(num(raw.fz) * 100) / 100,
    fyaw: Math.round(num(raw.fyaw) * 1000) / 1000,
    fby: Math.round(num(raw.fby, num(raw.fyaw)) * 1000) / 1000,
    fpit: Math.round(num(raw.fpit) * 1000) / 1000,
    fvx: Math.round(num(raw.fvx) * 100) / 100,
    fvz: Math.round(num(raw.fvz) * 100) / 100,
    fair: !!raw.fair,
    aim: !!raw.aim,
    rfst: Math.max(0, Math.min(3, Math.round(num(raw.rfst, raw.aim ? 2 : 0)))),
    rft: Math.max(0, Math.min(1, Math.round(num(raw.rft, raw.aim ? 1 : 0) * 100) / 100)),
    fdead: !!raw.fdead,
    fhp: Math.max(0, Math.min(100, Math.round(num(raw.fhp, 100)))),
  };
}

async function resolveUser(sql, req, body) {
  const token = extractBearerToken(req) || (body && body.token ? String(body.token) : '');
  const claims = verifyToken(token);
  if (!claims) return null;
  const rows = await sql`
    SELECT user_key, username
    FROM rh_users
    WHERE user_key = ${claims.key}
    LIMIT 1
  `;
  if (!rows.length) return null;
  return { key: rows[0].user_key, username: rows[0].username };
}

async function cleanupStale(sql) {
  // Remove rooms whose host has been offline longer than 45s and has no recent kick notice
  await sql`
    DELETE FROM rh_online_rooms r
    WHERE NOT EXISTS (
      SELECT 1 FROM rh_online_presence p
      WHERE p.user_key = r.host_key
        AND p.last_seen > NOW() - INTERVAL '45 seconds'
    )
    AND (r.kicked_at IS NULL OR r.kicked_at < NOW() - INTERVAL '30 seconds')
  `;

  // Detach guests who went offline longer than 45s
  await sql`
    UPDATE rh_online_rooms r
    SET guest_key = NULL,
        guest_name = NULL,
        updated_at = NOW()
    WHERE r.guest_key IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM rh_online_presence p
        WHERE p.user_key = r.guest_key
          AND p.last_seen > NOW() - INTERVAL '45 seconds'
      )
  `;

  // Expire old pending invites (>90s)
  await sql`
    UPDATE rh_online_invites
    SET status = 'expired', updated_at = NOW()
    WHERE status = 'pending'
      AND updated_at < NOW() - INTERVAL '90 seconds'
  `;
}

async function touchPresence(sql, user, trackId, inGame) {
  const trk = sanitizeTrack(trackId);
  const ig = !!inGame;
  await sql`
    INSERT INTO rh_online_presence (user_key, username, track_id, in_game, last_seen)
    VALUES (${user.key}, ${user.username}, ${trk}, ${ig}, NOW())
    ON CONFLICT (user_key) DO UPDATE
    SET username = EXCLUDED.username,
        track_id = EXCLUDED.track_id,
        in_game = EXCLUDED.in_game,
        last_seen = NOW()
  `;
}

async function buildSnapshot(sql, user) {
  await cleanupStale(sql);

  const playerRows = await sql`
    SELECT
      u.user_key,
      u.username,
      p.track_id,
      p.in_game,
      p.last_seen,
      (p.last_seen IS NOT NULL AND p.last_seen > NOW() - INTERVAL '20 seconds') AS is_online,
      EXISTS (
        SELECT 1 FROM rh_online_rooms r
        WHERE (r.host_key = u.user_key AND r.guest_key IS NOT NULL)
           OR r.guest_key = u.user_key
      ) AS in_room
    FROM rh_users u
    LEFT JOIN rh_online_presence p ON p.user_key = u.user_key
    ORDER BY
      (p.last_seen IS NOT NULL AND p.last_seen > NOW() - INTERVAL '20 seconds') DESC,
      LOWER(u.username) ASC
    LIMIT 250
  `;

  const players = playerRows.map((row) => ({
    key: row.user_key,
    username: row.username,
    online: !!row.is_online,
    inGame: !!row.is_online && !!row.in_game,
    trackId: row.track_id || 'freeride',
    inRoom: !!row.in_room,
  }));

  if (!user) {
    return {
      ok: true,
      serverTime: Date.now(),
      players,
      room: null,
      incomingInvites: [],
      outgoingInvite: null,
      kickedNotice: null,
      peerState: null,
      signals: [],
    };
  }

  // Check if user was recently kicked from a room
  let kickedNotice = null;
  const kickedRows = await sql`
    SELECT room_id, host_name, kicked_at
    FROM rh_online_rooms
    WHERE kicked_guest_key = ${user.key}
      AND kicked_at > NOW() - INTERVAL '30 seconds'
    ORDER BY kicked_at DESC
    LIMIT 1
  `;
  if (kickedRows.length) {
    kickedNotice = {
      hostName: kickedRows[0].host_name,
      at: new Date(kickedRows[0].kicked_at).getTime(),
    };
    await sql`
      UPDATE rh_online_rooms
      SET kicked_guest_key = NULL
      WHERE room_id = ${kickedRows[0].room_id}
        AND kicked_guest_key = ${user.key}
    `;
  }

  // Fetch user's active room (either as host with/without guest, or as guest)
  const roomRows = await sql`
    SELECT room_id, host_key, host_name, guest_key, guest_name, track_id, phase, launch_seq, updated_at
    FROM rh_online_rooms
    WHERE host_key = ${user.key} OR guest_key = ${user.key}
    ORDER BY (guest_key IS NOT NULL) DESC, updated_at DESC
    LIMIT 1
  `;

  let room = null;
  let peerState = null;
  let signals = [];

  if (roomRows.length) {
    const r = roomRows[0];
    const role = r.host_key === user.key ? 'host' : 'guest';
    // Only surface a host room as "active" when a guest is actually attached
    if (role === 'guest' || r.guest_key) {
      room = {
        roomId: r.room_id,
        role,
        hostKey: r.host_key,
        hostName: r.host_name,
        guestKey: r.guest_key || null,
        guestName: r.guest_name || null,
        trackId: r.track_id || 'freeride',
        phase: r.phase || 'lobby',
        launchSeq: Number(r.launch_seq) || 0,
        updatedAt: new Date(r.updated_at).getTime(),
      };

      const peerKey = role === 'host' ? r.guest_key : r.host_key;
      if (peerKey) {
        const [stRows, sigRows] = await Promise.all([
          sql`
            SELECT payload, EXTRACT(EPOCH FROM (NOW() - updated_at)) * 1000 AS age_ms
            FROM rh_online_state
            WHERE room_id = ${r.room_id} AND user_key = ${peerKey}
            LIMIT 1
          `,
          sql`
            SELECT id, from_key, kind, payload
            FROM rh_online_signal
            WHERE room_id = ${r.room_id}
              AND to_key = ${user.key}
              AND created_at > NOW() - INTERVAL '60 seconds'
            ORDER BY id ASC
            LIMIT 40
          `,
        ]);
        if (stRows.length) {
          peerState = {
            payload: stRows[0].payload,
            ageMs: Math.max(0, Math.round(Number(stRows[0].age_ms) || 0)),
          };
        }
        if (sigRows.length) {
          signals = sigRows.map((row) => ({
            id: Number(row.id),
            fromKey: row.from_key,
            kind: row.kind,
            payload: row.payload,
          }));
          const maxId = Number(sigRows[sigRows.length - 1].id);
          await sql`
            DELETE FROM rh_online_signal
            WHERE room_id = ${r.room_id}
              AND to_key = ${user.key}
              AND id <= ${maxId}
          `;
        }
      }
    }
  }

  // Pending incoming invites addressed to this user (from currently online senders)
  const inRows = await sql`
    SELECT i.invite_id, i.from_key, i.from_name, i.to_key, i.to_name, i.created_at
    FROM rh_online_invites i
    INNER JOIN rh_online_presence p ON p.user_key = i.from_key
    WHERE i.to_key = ${user.key}
      AND i.status = 'pending'
      AND i.updated_at > NOW() - INTERVAL '90 seconds'
      AND p.last_seen > NOW() - INTERVAL '20 seconds'
    ORDER BY i.updated_at DESC
    LIMIT 5
  `;
  const incomingInvites = inRows.map((row) => ({
    inviteId: row.invite_id,
    fromKey: row.from_key,
    fromName: row.from_name,
    createdAt: new Date(row.created_at).getTime(),
  }));

  // Pending outgoing invite sent by this user
  const outRows = await sql`
    SELECT i.invite_id, i.to_key, i.to_name, i.status, i.updated_at
    FROM rh_online_invites i
    WHERE i.from_key = ${user.key}
      AND i.status = 'pending'
      AND i.updated_at > NOW() - INTERVAL '90 seconds'
    ORDER BY i.updated_at DESC
    LIMIT 1
  `;
  const outgoingInvite = outRows.length
    ? {
        inviteId: outRows[0].invite_id,
        toKey: outRows[0].to_key,
        toName: outRows[0].to_name,
        status: outRows[0].status,
        updatedAt: new Date(outRows[0].updated_at).getTime(),
      }
    : null;

  return {
    ok: true,
    serverTime: Date.now(),
    players,
    room,
    incomingInvites,
    outgoingInvite,
    kickedNotice,
    peerState,
    signals,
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
    console.error('[api/online] DB init error:', err);
    return sendJson(res, 503, { ok: false, error: 'Database unavailable' });
  }

  try {
    if (req.method === 'GET') {
      const user = await resolveUser(sql, req, null);
      if (user) {
        const urlObj = new URL(req.url || '/api/online', 'http://localhost');
        const trackId = urlObj.searchParams.get('trackId') || 'freeride';
        const inGame = urlObj.searchParams.get('inGame') === '1';
        await touchPresence(sql, user, trackId, inGame);
      }
      const snap = await buildSnapshot(sql, user);
      return sendJson(res, 200, snap);
    }

    if (req.method !== 'POST') {
      return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    }

    const body = await readJsonBody(req);
    const action = String(body.action || 'sync').toLowerCase();
    const user = await resolveUser(sql, req, body);

    if (!user) {
      return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
    }

    if (action === 'offline') {
      await sql`DELETE FROM rh_online_presence WHERE user_key = ${user.key}`;
      return sendJson(res, 200, { ok: true });
    }

    // Touch presence on every authenticated action
    await touchPresence(sql, user, body.trackId, body.inGame);

    if (action === 'sync' || action === 'heartbeat') {
      const tele = sanitizeTelemetry(body.state);
      if (tele) {
        const activeRooms = await sql`
          SELECT room_id
          FROM rh_online_rooms
          WHERE (host_key = ${user.key} AND guest_key IS NOT NULL)
             OR guest_key = ${user.key}
          LIMIT 1
        `;
        if (activeRooms.length) {
          const rid = activeRooms[0].room_id;
          const payloadJson = JSON.stringify(tele);
          await sql`
            INSERT INTO rh_online_state (room_id, user_key, payload, updated_at)
            VALUES (${rid}, ${user.key}, ${payloadJson}::jsonb, NOW())
            ON CONFLICT (room_id, user_key) DO UPDATE
            SET payload = EXCLUDED.payload,
                updated_at = NOW()
          `;
        }
      }
      const snap = await buildSnapshot(sql, user);
      return sendJson(res, 200, snap);
    }

    if (action === 'invite') {
      const targetKey = String(body.targetKey || '').trim().toLowerCase();
      if (!targetKey || targetKey === user.key) {
        return sendJson(res, 400, { ok: false, error: 'Invalid target player' });
      }

      // Locked guests cannot invite others while inside someone else's server
      const guestCheck = await sql`
        SELECT room_id FROM rh_online_rooms WHERE guest_key = ${user.key} LIMIT 1
      `;
      if (guestCheck.length) {
        return sendJson(res, 403, { ok: false, error: 'Leave your current server before inviting others' });
      }

      // Host who already has a guest must kick or leave first
      const hostBusyCheck = await sql`
        SELECT room_id, guest_key FROM rh_online_rooms WHERE host_key = ${user.key} AND guest_key IS NOT NULL LIMIT 1
      `;
      if (hostBusyCheck.length) {
        return sendJson(res, 409, { ok: false, error: 'Your server already has a player' });
      }

      // Verify target exists and is online
      const tgtRows = await sql`
        SELECT u.user_key, u.username,
               (p.last_seen IS NOT NULL AND p.last_seen > NOW() - INTERVAL '20 seconds') AS is_online
        FROM rh_users u
        LEFT JOIN rh_online_presence p ON p.user_key = u.user_key
        WHERE u.user_key = ${targetKey}
        LIMIT 1
      `;
      if (!tgtRows.length) {
        return sendJson(res, 404, { ok: false, error: 'Player not found' });
      }
      if (!tgtRows[0].is_online) {
        return sendJson(res, 409, { ok: false, error: 'Player is currently offline' });
      }

      const tgt = tgtRows[0];

      // Cancel previous pending outgoing invites from this user to other targets
      await sql`
        UPDATE rh_online_invites
        SET status = 'cancelled', updated_at = NOW()
        WHERE from_key = ${user.key} AND status = 'pending' AND to_key <> ${tgt.user_key}
      `;

      const inviteId = makeId('inv');
      await sql`
        INSERT INTO rh_online_invites (invite_id, from_key, from_name, to_key, to_name, status, created_at, updated_at)
        VALUES (${inviteId}, ${user.key}, ${user.username}, ${tgt.user_key}, ${tgt.username}, 'pending', NOW(), NOW())
        ON CONFLICT (from_key, to_key) DO UPDATE
        SET invite_id = EXCLUDED.invite_id,
            from_name = EXCLUDED.from_name,
            to_name = EXCLUDED.to_name,
            status = 'pending',
            created_at = NOW(),
            updated_at = NOW()
      `;

      const snap = await buildSnapshot(sql, user);
      return sendJson(res, 200, { ...snap, inviteId });
    }

    if (action === 'cancel_invite') {
      await sql`
        UPDATE rh_online_invites
        SET status = 'cancelled', updated_at = NOW()
        WHERE from_key = ${user.key} AND status = 'pending'
      `;
      const snap = await buildSnapshot(sql, user);
      return sendJson(res, 200, snap);
    }

    if (action === 'respond') {
      const inviteId = String(body.inviteId || '').trim();
      const accept = !!body.accept;
      if (!inviteId) {
        return sendJson(res, 400, { ok: false, error: 'Missing inviteId' });
      }

      const invRows = await sql`
        SELECT invite_id, from_key, from_name, to_key, to_name, status
        FROM rh_online_invites
        WHERE invite_id = ${inviteId} AND to_key = ${user.key}
        LIMIT 1
      `;
      if (!invRows.length || invRows[0].status !== 'pending') {
        const snap = await buildSnapshot(sql, user);
        return sendJson(res, 409, { ...snap, ok: false, error: 'Invite no longer valid' });
      }
      const inv = invRows[0];

      if (!accept) {
        await sql`
          UPDATE rh_online_invites
          SET status = 'declined', updated_at = NOW()
          WHERE invite_id = ${inviteId}
        `;
        const snap = await buildSnapshot(sql, user);
        return sendJson(res, 200, snap);
      }

      // Check sender is still online
      const hostPresence = await sql`
        SELECT track_id
        FROM rh_online_presence
        WHERE user_key = ${inv.from_key}
          AND last_seen > NOW() - INTERVAL '20 seconds'
        LIMIT 1
      `;
      if (!hostPresence.length) {
        await sql`
          UPDATE rh_online_invites
          SET status = 'expired', updated_at = NOW()
          WHERE invite_id = ${inviteId}
        `;
        const snap = await buildSnapshot(sql, user);
        return sendJson(res, 409, { ...snap, ok: false, error: 'Host is no longer online' });
      }

      // Detach responder from any previous room they were hosting or visiting
      await sql`DELETE FROM rh_online_rooms WHERE host_key = ${user.key}`;
      await sql`
        UPDATE rh_online_rooms
        SET guest_key = NULL, guest_name = NULL, updated_at = NOW()
        WHERE guest_key = ${user.key}
      `;

      // Upsert host's room and attach responder as guest in lobby phase (host now chooses the world!)
      const hostTrack = sanitizeTrack(hostPresence[0].track_id);
      const newRoomId = makeId('srv');
      await sql`
        INSERT INTO rh_online_rooms (
          room_id, host_key, host_name, guest_key, guest_name,
          track_id, phase, launch_seq, kicked_guest_key, kicked_at, updated_at
        )
        VALUES (
          ${newRoomId}, ${inv.from_key}, ${inv.from_name}, ${user.key}, ${user.username},
          ${hostTrack}, 'lobby', 0, NULL, NULL, NOW()
        )
        ON CONFLICT (host_key) DO UPDATE
        SET host_name = EXCLUDED.host_name,
            guest_key = EXCLUDED.guest_key,
            guest_name = EXCLUDED.guest_name,
            track_id = EXCLUDED.track_id,
            phase = 'lobby',
            kicked_guest_key = NULL,
            kicked_at = NULL,
            updated_at = NOW()
      `;

      // Clear any stale telemetry & WebRTC signals for this room
      await sql`
        DELETE FROM rh_online_state
        WHERE room_id = (SELECT room_id FROM rh_online_rooms WHERE host_key = ${inv.from_key} LIMIT 1)
      `;
      await sql`
        DELETE FROM rh_online_signal
        WHERE room_id = (SELECT room_id FROM rh_online_rooms WHERE host_key = ${inv.from_key} LIMIT 1)
      `;

      // Mark invite accepted and cancel other pending invites for either player
      await sql`
        UPDATE rh_online_invites
        SET status = 'accepted', updated_at = NOW()
        WHERE invite_id = ${inviteId}
      `;
      await sql`
        UPDATE rh_online_invites
        SET status = 'cancelled', updated_at = NOW()
        WHERE status = 'pending'
          AND (from_key = ${inv.from_key} OR to_key = ${user.key} OR from_key = ${user.key})
      `;

      const snap = await buildSnapshot(sql, user);
      return sendJson(res, 200, snap);
    }

    if (action === 'signal') {
      const kind = String(body.kind || '').trim().toLowerCase();
      if (!['offer', 'answer', 'ice', 'reset', 'event'].includes(kind)) {
        return sendJson(res, 400, { ok: false, error: 'Invalid signal kind' });
      }
      const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};
      const activeRooms = await sql`
        SELECT room_id, host_key, guest_key
        FROM rh_online_rooms
        WHERE (host_key = ${user.key} AND guest_key IS NOT NULL)
           OR guest_key = ${user.key}
        LIMIT 1
      `;
      if (!activeRooms.length) {
        return sendJson(res, 409, { ok: false, error: 'No active room for signaling' });
      }
      const r = activeRooms[0];
      const toKey = r.host_key === user.key ? r.guest_key : r.host_key;
      const payloadJson = JSON.stringify(payload);
      if (payloadJson.length > 24576) {
        return sendJson(res, 413, { ok: false, error: 'Signal payload too large' });
      }
      await sql`
        INSERT INTO rh_online_signal (room_id, from_key, to_key, kind, payload, created_at)
        VALUES (${r.room_id}, ${user.key}, ${toKey}, ${kind}, ${payloadJson}::jsonb, NOW())
      `;
      // Prune old signals >60s to keep table tiny
      await sql`
        DELETE FROM rh_online_signal
        WHERE room_id = ${r.room_id} AND created_at < NOW() - INTERVAL '60 seconds'
      `;
      return sendJson(res, 200, { ok: true });
    }

    if (action === 'host_world') {
      const trackId = sanitizeTrack(body.trackId);
      const start = !!body.start;
      const phase = start ? 'playing' : body.phase === 'playing' ? 'playing' : 'lobby';

      const updated = start
        ? await sql`
            UPDATE rh_online_rooms
            SET track_id = ${trackId},
                phase = 'playing',
                launch_seq = launch_seq + 1,
                updated_at = NOW()
            WHERE host_key = ${user.key} AND guest_key IS NOT NULL
            RETURNING room_id, track_id, phase, launch_seq
          `
        : await sql`
            UPDATE rh_online_rooms
            SET track_id = ${trackId},
                phase = ${phase},
                updated_at = NOW()
            WHERE host_key = ${user.key} AND guest_key IS NOT NULL
            RETURNING room_id, track_id, phase, launch_seq
          `;

      if (!updated.length) {
        const snap = await buildSnapshot(sql, user);
        return sendJson(res, 403, { ...snap, ok: false, error: 'Only the server host can select the world' });
      }

      if (start) {
        await sql`DELETE FROM rh_online_state WHERE room_id = ${updated[0].room_id}`;
      }

      const snap = await buildSnapshot(sql, user);
      return sendJson(res, 200, snap);
    }

    if (action === 'kick') {
      const rooms = await sql`
        SELECT room_id, guest_key
        FROM rh_online_rooms
        WHERE host_key = ${user.key} AND guest_key IS NOT NULL
        LIMIT 1
      `;
      if (!rooms.length) {
        const snap = await buildSnapshot(sql, user);
        return sendJson(res, 200, snap);
      }

      const rid = rooms[0].room_id;
      const gKey = rooms[0].guest_key;

      await sql`
        UPDATE rh_online_rooms
        SET guest_key = NULL,
            guest_name = NULL,
            phase = 'lobby',
            kicked_guest_key = ${gKey},
            kicked_at = NOW(),
            updated_at = NOW()
        WHERE room_id = ${rid}
      `;
      await sql`
        DELETE FROM rh_online_state
        WHERE room_id = ${rid} AND user_key = ${gKey}
      `;
      await sql`
        DELETE FROM rh_online_signal
        WHERE room_id = ${rid}
      `;

      const snap = await buildSnapshot(sql, user);
      return sendJson(res, 200, snap);
    }

    if (action === 'leave') {
      // If guest, leave the room
      const guestRooms = await sql`
        SELECT room_id FROM rh_online_rooms WHERE guest_key = ${user.key}
      `;
      if (guestRooms.length) {
        await sql`
          DELETE FROM rh_online_state
          WHERE user_key = ${user.key}
        `;
        await sql`
          DELETE FROM rh_online_signal
          WHERE room_id = ${guestRooms[0].room_id}
        `;
        await sql`
          UPDATE rh_online_rooms
          SET guest_key = NULL,
              guest_name = NULL,
              phase = 'lobby',
              updated_at = NOW()
          WHERE guest_key = ${user.key}
        `;
      }

      // If host, close the room and cancel pending invites
      await sql`DELETE FROM rh_online_rooms WHERE host_key = ${user.key}`;
      await sql`
        UPDATE rh_online_invites
        SET status = 'cancelled', updated_at = NOW()
        WHERE from_key = ${user.key} AND status = 'pending'
      `;

      const snap = await buildSnapshot(sql, user);
      return sendJson(res, 200, snap);
    }

    return sendJson(res, 400, { ok: false, error: 'Invalid action' });
  } catch (err) {
    console.error('[api/online] Error:', err);
    return sendJson(res, 500, { ok: false, error: 'Internal server error' });
  }
};
