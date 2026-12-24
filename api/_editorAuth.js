// Editor access: the password lives only in the environment variable EDITOR_PASSWORD. After a correct login the
// browser holds an HttpOnly session cookie with an HMAC of a fixed text under that password; middleware.js and the
// world storage check it. The editor page itself asks again in every new or restored tab (web/src/editorSession.ts). Changing the password signs everyone out.
const crypto = require('crypto');

const COOKIE = 'fw_editor';
const MESSAGE = 'free-world-editor-v1';

function editorToken(password) {
  return crypto.createHmac('sha256', password).update(MESSAGE).digest('hex');
}

function same(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

/** True when the request carries the editor cookie for the current password. */
function isEditor(req) {
  const password = process.env.EDITOR_PASSWORD;
  if (!password) return false;
  return same(readCookie(req, COOKIE), editorToken(password));
}

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

/** The JSON body (Vercel parses it into req.body; a plain Node request is read here). */
async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let text = typeof req.body === 'string' ? req.body : '';
  if (!text && typeof req.on === 'function') {
    text = await new Promise((resolve) => {
      let data = '';
      req.on('data', (c) => (data += c));
      req.on('end', () => resolve(data));
      req.on('error', () => resolve(''));
    });
  }
  try {
    return JSON.parse(text || '{}');
  } catch {
    return {};
  }
}

module.exports = { COOKIE, editorToken, same, isEditor, sendJson, readJsonBody };
