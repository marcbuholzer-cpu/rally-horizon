const {
  getSql,
  ensureSchema,
  getTotalAccounts,
  setCors,
  sendJson,
} = require('./_db');

module.exports = async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== 'GET') {
    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  }

  try {
    const sql = getSql();
    await ensureSchema(sql);
    const totalAccounts = await getTotalAccounts(sql);
    return sendJson(res, 200, {
      ok: true,
      totalAccounts,
      updatedAt: Date.now(),
    });
  } catch (err) {
    console.error('[api/stats] Error:', err);
    return sendJson(res, 503, { ok: false, error: 'Database unavailable' });
  }
};
