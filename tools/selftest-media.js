'use strict';
// Offline tests for the private AR. PPM media endpoint. Run: node tools/selftest-media.js
const assert = require('assert');

process.env.ADMIN_SESSION_SECRET = 'test-session-secret-abcdefghijklmnopqrstuvwxyz-123456';
process.env.SITE_GITHUB_TOKEN = 'site-token';
process.env.SITE_GITHUB_OWNER = 'portfolio-owner';
process.env.SITE_GITHUB_REPO = 'portfolio-site';
process.env.SITE_GITHUB_BRANCH = 'main';

const L = require('../netlify/functions/_lib');
const media = require('../netlify/functions/admin-media').handler;

const stored = [];
global.fetch = async (url, options) => {
  const u = new URL(url);
  const root = '/repos/portfolio-owner/portfolio-site/contents/';
  const path = u.pathname.indexOf(root) === 0 ? decodeURIComponent(u.pathname.slice(root.length)) : '';
  const response = (status, data) => ({ status, ok: status >= 200 && status < 300, json: async () => data });
  assert.strictEqual(options.headers.Authorization, 'Bearer site-token');

  if (options.method === 'PUT') {
    const payload = JSON.parse(options.body);
    const bytes = Buffer.from(payload.content, 'base64');
    stored.push({ path, bytes, message: payload.message, branch: payload.branch });
    return response(201, { content: { sha: 'new-image-blob' }, commit: { sha: 'new-image-commit' } });
  }
  if (path === 'images') return response(200, [
    { type: 'file', name: 'profile.jpg', path: 'images/profile.jpg', size: 1000 },
    { type: 'dir', name: 'achievements', path: 'images/achievements' },
    { type: 'file', name: 'notes.txt', path: 'images/notes.txt', size: 20 }
  ]);
  if (path === 'images/achievements') return response(200, [
    { type: 'file', name: 'old-award.webp', path: 'images/achievements/old-award.webp', size: 2000 },
    { type: 'file', name: 'script.js', path: 'images/achievements/script.js', size: 12 }
  ]);
  return response(404, {});
};

const headers = { host: 'admin.test', origin: 'https://admin.test', 'x-admin-request': '1' };
const cookie = L.COOKIE_NAME + '=' + L.signSession(
  { u: 'admin', exp: Math.floor(Date.now() / 1000) + 600 },
  process.env.ADMIN_SESSION_SECRET
);
const get = (query, signed) => media({
  httpMethod: 'GET',
  headers: Object.assign({}, headers, signed === false ? {} : { cookie }),
  queryStringParameters: query || {}
});
const post = (body, extraHeaders) => media({
  httpMethod: 'POST',
  headers: Object.assign({}, headers, { cookie }, extraHeaders || {}),
  body: JSON.stringify(body)
});

function pngSample() {
  const b = Buffer.alloc(24);
  Buffer.from([137,80,78,71,13,10,26,10]).copy(b, 0);
  b.write('IHDR', 12, 'ascii');
  b.writeUInt32BE(1, 16);
  b.writeUInt32BE(1, 20);
  return b.toString('base64');
}

(async () => {
  let r = await get({ action: 'list' }, false);
  assert.strictEqual(r.statusCode, 401, 'media listing requires a signed session');

  r = await get({ action: 'list' });
  let body = JSON.parse(r.body);
  assert.strictEqual(r.statusCode, 200);
  assert(body.ok);
  assert.deepStrictEqual(body.images.map((x) => x.publicPath).sort(), [
    '/images/achievements/old-award.webp',
    '/images/profile.jpg'
  ]);
  console.log('ok  signed media listing returns only supported image files');

  r = await post({ action: 'upload', filename: 'award-certificate.png', mimeType: 'image/png', base64: pngSample() }, { 'x-admin-request': undefined });
  assert.strictEqual(r.statusCode, 403, 'uploads require the write guard');

  r = await post({ action: 'upload', filename: 'payload.svg', mimeType: 'image/svg+xml', base64: 'PHN2Zz48L3N2Zz4=' });
  assert.strictEqual(r.statusCode, 415, 'SVG and other active formats are refused');

  r = await post({ action: 'upload', filename: 'fake.png', mimeType: 'image/png', base64: Buffer.from('not a PNG').toString('base64') });
  assert.strictEqual(r.statusCode, 415, 'MIME type must match file signature');

  r = await post({ action: 'upload', filename: 'award-certificate.png', mimeType: 'image/png', base64: pngSample() });
  body = JSON.parse(r.body);
  assert.strictEqual(r.statusCode, 201, r.body);
  assert(body.ok);
  assert(/^images\/achievements\/award-certificate-\d+-[a-f0-9]{8}\.png$/.test(body.image.path));
  assert.strictEqual(body.image.publicPath, '/' + body.image.path);
  assert.strictEqual(stored.length, 1);
  assert.strictEqual(stored[0].branch, 'main');
  assert(stored[0].message.indexOf('portfolio: upload achievement image') === 0);
  assert(stored[0].bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])));
  console.log('ok  valid raster image uploads only into the achievements folder');

  r = await post({ action: 'upload', filename: 'too-big.png', mimeType: 'image/png', base64: 'A'.repeat(6 * 1024 * 1024) });
  assert([413,400].includes(r.statusCode), 'oversize data is rejected');
  console.log('ok  invalid, unsupported and oversized upload payloads are rejected');

  console.log('\nMEDIA TESTS PASSED');
})().catch((error) => { console.error('FAILED:', error); process.exit(1); });
