'use strict';
/**
 * admin-media.js — private media library and safe image uploads to the portfolio repo.
 *
 * Writes only new raster images beneath images/achievements/. Existing assets cannot
 * be overwritten or deleted through this endpoint. Every request requires a signed
 * admin session; writes also require the existing same-origin/CSRF request guard.
 */
const crypto = require('crypto');
const L = require('./_lib');

const ROOT = 'images';
const UPLOAD_DIR = 'images/achievements';
const MAX_BYTES = 4 * 1024 * 1024;
const ALLOWED = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
};

function site() {
  const token = process.env.SITE_GITHUB_TOKEN;
  const owner = process.env.SITE_GITHUB_OWNER || process.env.GITHUB_REPO_OWNER;
  const repo = process.env.SITE_GITHUB_REPO;
  if (!token || !owner || !repo) {
    const e = new Error('not configured');
    e.code = 'CONFIG';
    throw e;
  }
  return { token, owner, repo, branch: process.env.SITE_GITHUB_BRANCH || 'main' };
}
function headers(s) {
  return {
    Authorization: `Bearer ${s.token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'ar-ppm-media-manager',
    'X-GitHub-Api-Version': '2022-11-28'
  };
}
function enc(path) { return path.split('/').map(encodeURIComponent).join('/'); }
function isImageName(name) { return /\.(png|jpe?g|webp|gif)$/i.test(String(name || '')); }

async function listDirectory(s, path) {
  const res = await fetch(`https://api.github.com/repos/${s.owner}/${s.repo}/contents/${enc(path)}?ref=${encodeURIComponent(s.branch)}`, {
    headers: headers(s)
  });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error('GitHub media listing failed');
  const data = await res.json();
  if (!Array.isArray(data)) return [];
  return data.filter((f) => f && f.type === 'file' && isImageName(f.name)).map((f) => ({
    name: f.name,
    path: f.path,
    publicPath: '/' + f.path,
    size: Number(f.size) || 0,
    category: path === UPLOAD_DIR ? 'Achievements' : 'Portfolio images'
  }));
}

function decodeImage(body) {
  if (!body || typeof body.base64 !== 'string' || typeof body.filename !== 'string' || typeof body.mimeType !== 'string') {
    const e = new Error('Choose a PNG, JPEG or WebP image first');
    e.status = 400;
    throw e;
  }
  if (!body.filename.trim() || body.filename.length > 255) {
    const e = new Error('Image filename must be between 1 and 255 characters');
    e.status = 400;
    throw e;
  }
  const ext = ALLOWED[body.mimeType.toLowerCase()];
  if (!ext) {
    const e = new Error('Only PNG, JPEG and WebP images are accepted');
    e.status = 415;
    throw e;
  }
  const encoded = body.base64;
  if (!encoded || encoded.length > Math.ceil(MAX_BYTES * 4 / 3) + 8 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    const e = new Error('Image is too large or its data is invalid (maximum 4 MB)');
    e.status = 413;
    throw e;
  }
  const bytes = Buffer.from(encoded, 'base64');
  if (!bytes.length || bytes.length > MAX_BYTES || bytes.toString('base64') !== encoded) {
    const e = new Error('Image is too large or its data is invalid (maximum 4 MB)');
    e.status = 413;
    throw e;
  }

  const png = bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) &&
    bytes.toString('ascii', 12, 16) === 'IHDR' && bytes.readUInt32BE(16) > 0 && bytes.readUInt32BE(20) > 0;
  const jpeg = bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const webp = bytes.length >= 16 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  if ((ext === 'png' && !png) || (ext === 'jpg' && !jpeg) || (ext === 'webp' && !webp)) {
    const e = new Error('The file contents do not match the selected image format');
    e.status = 415;
    throw e;
  }
  const base = String(body.filename).replace(/\.[^.]*$/, '').normalize('NFKD')
    .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 48) || 'achievement';
  const unique = crypto.randomBytes(4).toString('hex');
  const filename = `${base}-${Date.now()}-${unique}.${ext}`;
  return { bytes, filename };
}

exports.handler = async (event) => {
  if (!L.getSession(event)) return L.json(401, { ok: false, error: 'Not signed in' });

  try {
    const s = site();
    if (event.httpMethod === 'GET') {
      const q = event.queryStringParameters || {};
      if (q.action !== 'list') return L.json(400, { ok: false, error: 'Unknown action' });
      const [root, achievements] = await Promise.all([
        listDirectory(s, ROOT),
        listDirectory(s, UPLOAD_DIR)
      ]);
      const unique = new Map();
      root.concat(achievements).forEach((item) => unique.set(item.path, item));
      return L.json(200, { ok: true, images: Array.from(unique.values()).sort((a, b) => a.name.localeCompare(b.name)) });
    }

    if (event.httpMethod === 'POST') {
      const guard = L.checkWriteRequest(event);
      if (guard) return L.json(403, { ok: false, error: guard });
      let body;
      try { body = JSON.parse(event.body || '{}'); } catch (e) {
        return L.json(400, { ok: false, error: 'Invalid request' });
      }
      if (body.action !== 'upload') return L.json(400, { ok: false, error: 'Unknown action' });
      const image = decodeImage(body);
      const path = UPLOAD_DIR + '/' + image.filename;
      const url = `https://api.github.com/repos/${s.owner}/${s.repo}/contents/${enc(path)}`;
      const response = await fetch(url, {
        method: 'PUT',
        headers: Object.assign({ 'Content-Type': 'application/json' }, headers(s)),
        body: JSON.stringify({
          message: `portfolio: upload achievement image ${image.filename}`,
          content: image.bytes.toString('base64'),
          branch: s.branch
        })
      });
      if (response.status === 409 || response.status === 422) {
        return L.json(409, { ok: false, error: 'That filename already exists. Please upload again.' });
      }
      if (!response.ok) throw new Error('GitHub image upload failed');
      const result = await response.json();
      return L.json(201, {
        ok: true,
        image: {
          name: image.filename,
          path,
          publicPath: '/' + path,
          size: image.bytes.length,
          sha: result.content && result.content.sha,
          commit: result.commit && result.commit.sha
        }
      });
    }
    return L.json(405, { ok: false, error: 'Method not allowed' });
  } catch (err) {
    if (err && err.code === 'CONFIG') return L.json(503, { ok: false, code: 'not_configured', error: 'Media uploads are not configured yet' });
    if (err && err.status) return L.json(err.status, { ok: false, error: err.message });
    console.error('admin-media error:', err && err.message);
    return L.json(500, { ok: false, error: 'Media request failed. Please try again.' });
  }
};
