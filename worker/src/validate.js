// בדיקת התוכן והתמונות שמגיעים מהעורך, לפני שהם נשמרים בגיטהאב.
// כל מה שלא עובר בדיקה נדחה עם הודעה ברורה (מוצגת לעורכת).

export const IMG_UPLOAD_RE = /^images\/uploads\/[a-z0-9-]{1,80}\.(webp|jpg)$/;
const IMG_REF_RE = /^images\/[A-Za-z0-9_\-./]{1,200}\.(webp|jpe?g|png|gif|avif)$/;
const MAX_STR = 5000;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
export const MAX_IMAGES_PER_REQUEST = 10;

class Invalid extends Error {}
const fail = (path, why) => { throw new Invalid(`${path || 'content'}: ${why}`); };

// סוגי שדות
const T = {
  str: (v, p) => { if (typeof v !== 'string') fail(p, 'צריך להיות טקסט'); if (v.length > MAX_STR) fail(p, 'טקסט ארוך מדי'); },
  num: (v, p) => { if (typeof v !== 'number' || !isFinite(v) || Math.abs(v) > 1e7) fail(p, 'צריך להיות מספר'); },
  id: (v, p) => { if (typeof v !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(v)) fail(p, 'מזהה לא תקין'); },
  color: (v, p) => { if (typeof v !== 'string' || !/^#[0-9a-fA-F]{3,8}$/.test(v)) fail(p, 'צבע לא תקין'); },
  // נתיב לתמונה באתר, או מחרוזת ריקה (= מקום שמור)
  img: (v, p) => { if (typeof v !== 'string' || (v !== '' && (!IMG_REF_RE.test(v) || v.includes('..')))) fail(p, 'נתיב תמונה לא תקין'); },
  https: (v, p) => { if (typeof v !== 'string' || (v !== '' && !/^https:\/\/[^\s"'<>]{1,300}$/.test(v))) fail(p, 'קישור צריך להתחיל ב-https://'); },
  digits: (v, p) => { if (typeof v !== 'string' || !/^\d{8,15}$/.test(v)) fail(p, 'מספר בפורמט בינלאומי, ספרות בלבד'); }
};

// מבנה site.json. "?" בסוף שם שדה = לא חובה. [schema, min, max] = רשימה.
const SCHEMA = {
  name: 'str', title: 'str', tagline: 'str', intro: 'str',
  phone: 'str', whatsapp: 'digits', email: 'str', instagram: 'https', location: 'str',
  heroImages: ['img', 1, 10],
  portrait: 'img',
  about: ['str', 1, 10],
  stats: [{ value: 'num', suffix: 'str', label: 'str' }, 0, 10],
  categories: [{ id: 'id', label: 'str' }, 1, 12],
  projects: [{
    id: 'id', title: 'str', category: 'id', year: 'num', place: 'str', area: 'str', tone: 'color',
    summary: 'str', story: 'str', images: ['img', 1, 60],
    'beforeAfter?': { before: 'img', after: 'img', 'caption?': 'str' }
  }, 0, 200],
  beforeAfter: { before: 'img', after: 'img', caption: 'str' },
  services: [{ title: 'str', text: 'str' }, 0, 20],
  process: [{ n: 'str', title: 'str', text: 'str' }, 0, 20],
  testimonials: [{ text: 'str', who: 'str' }, 0, 30]
};

function check(v, schema, path) {
  if (typeof schema === 'string') return T[schema](v, path);
  if (Array.isArray(schema)) {
    const [item, min, max] = schema;
    if (!Array.isArray(v)) fail(path, 'צריך להיות רשימה');
    if (v.length < min || v.length > max) fail(path, `צריך בין ${min} ל-${max} פריטים`);
    v.forEach((x, i) => check(x, item, `${path}.${i}`));
    return;
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail(path, 'מבנה לא תקין');
  for (const [k0, s] of Object.entries(schema)) {
    const opt = k0.endsWith('?'), k = opt ? k0.slice(0, -1) : k0;
    if (v[k] === undefined) { if (opt) continue; fail(path ? `${path}.${k}` : k, 'שדה חסר'); }
    check(v[k], s, path ? `${path}.${k}` : k);
  }
}

export function validateContent(content) {
  check(content, SCHEMA, '');
  const ids = new Set(content.projects.map(p => p.id));
  if (ids.size !== content.projects.length) fail('projects', 'יש שני פרויקטים עם אותו מזהה');
  const cats = new Set(content.categories.map(c => c.id));
  content.projects.forEach((p, i) => { if (!cats.has(p.category)) fail(`projects.${i}.category`, 'קטגוריה לא קיימת'); });
  const json = JSON.stringify(content, null, 2) + '\n';
  if (json.length > 1_000_000) fail('', 'התוכן גדול מדי');
  return json;
}

export function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const isWebp = b => b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
const isJpeg = b => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

// מחזיר [{path, base64}] אחרי בדיקה שכל קובץ הוא באמת תמונה מהסוג שמופיע בשם שלו
export function validateImages(images) {
  if (images === undefined) return [];
  if (!Array.isArray(images)) fail('images', 'צריך להיות רשימה');
  if (images.length > MAX_IMAGES_PER_REQUEST) fail('images', `עד ${MAX_IMAGES_PER_REQUEST} תמונות בבקשה`);
  const seen = new Set();
  return images.map((img, i) => {
    const p = `images.${i}`;
    if (!img || typeof img.path !== 'string' || typeof img.data !== 'string') fail(p, 'מבנה לא תקין');
    if (!IMG_UPLOAD_RE.test(img.path)) fail(p, 'שם קובץ לא תקין');
    if (seen.has(img.path)) fail(p, 'קובץ כפול');
    seen.add(img.path);
    let bytes;
    try { bytes = b64ToBytes(img.data); } catch { fail(p, 'קידוד לא תקין'); }
    if (bytes.length > MAX_IMAGE_BYTES) fail(p, 'התמונה גדולה מדי');
    const ext = img.path.split('.').pop();
    if (ext === 'webp' ? !isWebp(bytes) : !isJpeg(bytes)) fail(p, 'הקובץ אינו תמונה תקינה');
    return { path: img.path, base64: img.data };
  });
}

export { Invalid };
