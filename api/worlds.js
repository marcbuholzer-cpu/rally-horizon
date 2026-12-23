/**
 * Worlds saved from the Free World editor (/editor/) in Vercel Blob, the same API as in the Free World project.
 *
 *   GET    /api/worlds          list of saved worlds, newest first (public)
 *   POST   /api/worlds          client upload handshake (@vercel/blob/client upload()): a token for
 *                               worlds/<name>.json.gz only (editor login needed)
 *   DELETE /api/worlds?url=...  removes one saved world (editor login needed)
 *
 * Needs a Blob store with public access connected to the Vercel project (sets BLOB_READ_WRITE_TOKEN).
 */
const { del, list } = require('@vercel/blob');
const { handleUpload } = require('@vercel/blob/client');
const { isEditor, readJsonBody, sendJson: json } = require('./_editorAuth');

const PREFIX = 'worlds/';
const MAX_BYTES = 64 * 1024 * 1024;

function failure(res, e) {
  const message = e instanceof Error ? e.message : String(e);
  const missing = !process.env.BLOB_READ_WRITE_TOKEN;
  json(res, missing ? 503 : 400, { error: missing ? 'Kein Blob-Speicher verbunden (BLOB_READ_WRITE_TOKEN fehlt)' : message });
}

module.exports = async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const worlds = [];
      let cursor;
      do {
        const page = await list({ prefix: PREFIX, cursor, limit: 1000 });
        for (const b of page.blobs) {
          // worlds/<name>-<random suffix>.json.gz
          const name = b.pathname.slice(PREFIX.length).replace(/\.json\.gz$/, '').replace(/-[A-Za-z0-9]{20,}$/, '');
          worlds.push({ name, url: b.url, size: b.size, uploadedAt: new Date(b.uploadedAt).toISOString() });
        }
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);
      worlds.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
      return json(res, 200, { worlds });
    }
    if (req.method !== 'POST' && req.method !== 'DELETE') return json(res, 405, { error: 'Method not allowed' });
    if (!isEditor(req)) return json(res, 401, { error: 'Nur mit Editor-Anmeldung' });
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = await handleUpload({
        body,
        request: req,
        onBeforeGenerateToken: async (pathname) => {
          if (!pathname.startsWith(PREFIX) || !pathname.endsWith('.json.gz') || pathname.includes('..')) {
            throw new Error('Ungültiger Pfad');
          }
          return { allowedContentTypes: ['application/gzip'], maximumSizeInBytes: MAX_BYTES, addRandomSuffix: true };
        },
      });
      return json(res, 200, result);
    }
    const url = new URL(req.url, 'http://localhost').searchParams.get('url') || '';
    // Only blobs of this store under worlds/
    if (!/^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/worlds\//.test(url)) {
      return json(res, 400, { error: 'Ungültige Welt-URL' });
    }
    await del(url);
    return json(res, 200, { ok: true });
  } catch (e) {
    return failure(res, e);
  }
};
