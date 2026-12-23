/**
 * The Free World editor under /editor/ is only served with the editor cookie (api/editor-login.js sets it after
 * the password from EDITOR_PASSWORD). Without it every editor file, its code included, redirects to the login page.
 */
import { next } from '@vercel/functions';

export const config = { matcher: ['/editor', '/editor/:path*'] };

const COOKIE = 'fw_editor';
const MESSAGE = 'free-world-editor-v1';

async function editorToken(password) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(MESSAGE)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}

function readCookie(request, name) {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

function sameText(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export default async function middleware(request) {
  const password = process.env.EDITOR_PASSWORD;
  if (password && sameText(readCookie(request, COOKIE), await editorToken(password))) return next();
  const url = new URL(request.url);
  const login = new URL('/editor-login.html', url);
  login.searchParams.set('next', url.pathname + url.search);
  return Response.redirect(login, 302);
}
