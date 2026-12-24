// Cloudflare Worker: מקבל שינויים מעורך האתר, מאמת שהשולח מחובר עם חשבון Google מורשה,
// ושומר אותם כ-commit אחד בגיטהאב. משם GitHub Actions מעלה את האתר לשרת כרגיל.
//
// הגדרות (wrangler.toml):  GOOGLE_CLIENT_ID, REPO, BRANCH, ALLOWED_ORIGINS
// סודות (wrangler secret put):  GITHUB_TOKEN, ALLOWED_EMAILS

import { createRemoteJWKSet, jwtVerify } from 'jose';
import { validateContent, validateImages, Invalid } from './validate.js';
import { commitFiles } from './github.js';

const GOOGLE_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const MAX_BODY = 20 * 1024 * 1024;
const CONTENT_PATH = 'web/content/site.json';

const list = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean);

function json(data, status, cors) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors } });
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const cors = list(env.ALLOWED_ORIGINS).includes(origin)
      ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400', 'Vary': 'Origin' }
      : null;
    const url = new URL(req.url);

    if (req.method === 'GET' && url.pathname === '/') return json({ ok: true, service: 'shulidw-editor' }, 200, {});
    if (!cors) return json({ error: 'origin_not_allowed' }, 403, {});
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST' || url.pathname !== '/publish') return json({ error: 'not_found' }, 404, cors);

    // 1. אימות: ID token של Google, עבור ה-Client שלנו, ממייל מאומת שברשימה
    const m = /^Bearer\s+(\S+)$/.exec(req.headers.get('Authorization') || '');
    if (!m) return json({ error: 'unauthorized' }, 401, cors);
    let user;
    try {
      const { payload } = await jwtVerify(m[1], GOOGLE_JWKS, {
        issuer: ['https://accounts.google.com', 'accounts.google.com'],
        audience: env.GOOGLE_CLIENT_ID
      });
      user = payload;
    } catch {
      return json({ error: 'unauthorized' }, 401, cors);
    }
    const email = String(user.email || '').toLowerCase();
    const allowed = list(env.ALLOWED_EMAILS).map(e => e.toLowerCase());
    if (user.email_verified !== true || !allowed.includes(email)) return json({ error: 'forbidden' }, 403, cors);

    // 2. קריאה ובדיקה של התוכן והתמונות
    if (+(req.headers.get('Content-Length') || 0) > MAX_BODY) return json({ error: 'too_large' }, 413, cors);
    let body;
    try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors); }
    let files;
    try {
      files = validateImages(body.images).map(f => ({ path: 'web/' + f.path, base64: f.base64 }));
      if (body.content !== undefined) files.push({ path: CONTENT_PATH, base64: utf8ToB64(validateContent(body.content)) });
    } catch (e) {
      if (e instanceof Invalid) return json({ error: 'invalid', detail: e.message }, 400, cors);
      throw e;
    }
    if (!files.length) return json({ error: 'invalid', detail: 'אין מה לשמור' }, 400, cors);

    // 3. commit לגיטהאב
    const who = user.given_name || user.name || 'עורך האתר';
    const message = body.content !== undefined ? `עדכון תוכן מהאתר – ${who}` : `העלאת תמונות מהאתר – ${who}`;
    try {
      const sha = await commitFiles(env, files, message);
      return json({ ok: true, commit: sha }, 200, cors);
    } catch (e) {
      console.error('github', e.status, e.body);
      return json({ error: 'github_failed', detail: e.status ? `GitHub ${e.status}` : 'GitHub' }, 502, cors);
    }
  }
};

function utf8ToB64(s) {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
