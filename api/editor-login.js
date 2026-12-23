// POST /api/editor-login { password }  -> sets the editor cookie (see _editorAuth.js)
// POST /api/editor-login { logout: true } -> removes it
const { COOKIE, MAX_AGE_S, editorToken, same, sendJson, readJsonBody } = require('./_editorAuth');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  const body = await readJsonBody(req);
  const secure = 'Path=/; HttpOnly; Secure; SameSite=Lax';
  if (body && body.logout) {
    res.setHeader('Set-Cookie', `${COOKIE}=; ${secure}; Max-Age=0`);
    return sendJson(res, 200, { ok: true });
  }
  const password = process.env.EDITOR_PASSWORD;
  if (!password) return sendJson(res, 503, { ok: false, error: 'Editor gesperrt: EDITOR_PASSWORD ist nicht gesetzt' });
  // A short pause against guessing
  await new Promise((r) => setTimeout(r, 400));
  if (!same(String((body && body.password) || ''), password)) {
    return sendJson(res, 401, { ok: false, error: 'Falsches Passwort' });
  }
  res.setHeader('Set-Cookie', `${COOKIE}=${editorToken(password)}; ${secure}; Max-Age=${MAX_AGE_S}`);
  return sendJson(res, 200, { ok: true });
};
