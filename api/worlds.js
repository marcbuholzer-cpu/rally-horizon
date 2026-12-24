/**
 * Worlds saved from the Free World editor (/editor/) in Vercel Blob, the same API as in the Free World project.
 *
 *   GET    /api/worlds          list of saved worlds, newest first (public)
 *   POST   /api/worlds          client upload handshake (@vercel/blob/client upload()): a token for
 *                               worlds/<name>.json.gz only (editor login needed)
 *   DELETE /api/worlds?url=...  removes one saved world (editor login needed)
 *
 * Freeride worlds published from the editor for the game (freeride/<id>/: world.glb.gz, phys.json, height.bin,
 * then meta.json, which makes the world complete and listed):
 *
 *   GET    /api/worlds?kind=freeride   list of published worlds with their file URLs, newest first (public)
 *   POST   /api/worlds                 the same upload handshake, for those four files (editor login needed)
 *   DELETE /api/worlds?freeride=<id>   removes a published world (editor login needed)
 *   GET    /api/worlds?check=1         { editor, storage }: whether this browser may publish and storage is connected
 *
 * Needs a Blob store with public access connected to the Vercel project (sets BLOB_READ_WRITE_TOKEN).
 */
const { del, list } = require('@vercel/blob');
const { handleUpload } = require('@vercel/blob/client');
const { isEditor, readJsonBody, sendJson: json } = require('./_editorAuth');

const PREFIX = 'worlds/';
const MAX_BYTES = 64 * 1024 * 1024;
const FREERIDE = 'freeride/';
/** Allowed files of a freeride world: content type and size limit */
const FREERIDE_FILES = {
  'world.glb.gz': ['application/gzip', 256 * 1024 * 1024],
  'phys.json': ['application/json', 64 * 1024 * 1024],
  'height.bin': ['application/octet-stream', 16 * 1024 * 1024],
  'meta.json': ['application/json', 64 * 1024],
};
/** A published world's id: what the editor makes (time and random, base 36); the game uses it in its track id */
const FREERIDE_ID = /^[a-z0-9]{6,24}$/;

async function listAll(prefix) {
  const blobs = [];
  let cursor;
  do {
    const page = await list({ prefix, cursor, limit: 1000 });
    blobs.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return blobs;
}

/** Complete published worlds (with meta.json), newest first */
async function listFreeride() {
  const byId = new Map();
  for (const b of await listAll(FREERIDE)) {
    const [, id, file] = b.pathname.split('/');
    if (!FREERIDE_ID.test(id || '') || !FREERIDE_FILES[file]) continue;
    if (!byId.has(id)) byId.set(id, { id, files: {} });
    byId.get(id).files[file] = b.url;
  }
  const complete = [...byId.values()].filter((w) => ['world.glb.gz', 'phys.json', 'height.bin', 'meta.json'].every((f) => w.files[f]));
  const worlds = await Promise.all(
    complete.map(async (w) => {
      try {
        const res = await fetch(w.files['meta.json']);
        const meta = res.ok ? await res.json() : {};
        return {
          id: w.id,
          name: String(meta.name || w.id).slice(0, 60),
          createdAt: String(meta.createdAt || ''),
          size: Number(meta.size) || 0,
          glb: w.files['world.glb.gz'],
          phys: w.files['phys.json'],
          height: w.files['height.bin'],
        };
      } catch {
        return null;
      }
    })
  );
  return worlds.filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function failure(res, e) {
  const message = e instanceof Error ? e.message : String(e);
  const missing = !process.env.BLOB_READ_WRITE_TOKEN;
  console.error('api/worlds:', message);
  json(res, missing ? 503 : 400, { error: missing ? 'Kein Blob-Speicher verbunden (BLOB_READ_WRITE_TOKEN fehlt)' : message });
}

module.exports = async function handler(req, res) {
  try {
    const query = new URL(req.url, 'http://localhost').searchParams;
    if (req.method === 'GET' && query.get('check') !== null) {
      return json(res, 200, { editor: isEditor(req), storage: Boolean(process.env.BLOB_READ_WRITE_TOKEN) });
    }
    if (req.method === 'GET' && query.get('kind') === 'freeride') {
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=15');
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ worlds: await listFreeride() }));
    }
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
          if (pathname.startsWith(FREERIDE)) {
            const [, id, file, extra] = pathname.split('/');
            const rule = FREERIDE_FILES[file];
            if (extra !== undefined || !FREERIDE_ID.test(id || '') || !rule) throw new Error('Ungültiger Pfad');
            return { allowedContentTypes: [rule[0]], maximumSizeInBytes: rule[1], addRandomSuffix: false };
          }
          if (!pathname.startsWith(PREFIX) || !pathname.endsWith('.json.gz') || pathname.includes('..')) {
            throw new Error('Ungültiger Pfad');
          }
          return { allowedContentTypes: ['application/gzip'], maximumSizeInBytes: MAX_BYTES, addRandomSuffix: true };
        },
      });
      return json(res, 200, result);
    }
    const freerideId = query.get('freeride');
    if (freerideId !== null) {
      if (!FREERIDE_ID.test(freerideId)) return json(res, 400, { error: 'Ungültige Welt' });
      const urls = (await listAll(`${FREERIDE}${freerideId}/`)).map((b) => b.url);
      // meta.json first: the world leaves the list before its files go
      urls.sort((a, b) => Number(b.endsWith('/meta.json')) - Number(a.endsWith('/meta.json')));
      for (const u of urls) await del(u);
      return json(res, 200, { ok: true, removed: urls.length });
    }
    const url = query.get('url') || '';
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
