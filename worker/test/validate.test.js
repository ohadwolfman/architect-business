// בדיקות לולידציה של ה-Worker:  npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateContent, validateImages } from '../src/validate.js';

const site = JSON.parse(readFileSync(new URL('../../web/content/site.json', import.meta.url), 'utf8'));
const clone = () => structuredClone(site);
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('✓', name); };
const bad = (name, fn, re) => { assert.throws(fn, re); n++; console.log('✓', name); };

ok('site.json הנוכחי עובר', () => {
  const out = validateContent(clone());
  assert.equal(out, JSON.stringify(site, null, 2) + '\n');
});
ok('פרויקט חדש עם תמונות שהועלו ולפני/אחרי', () => {
  const s = clone();
  s.projects.unshift({ id: 'pabc123', tone: '#c9b8a3', title: 'דירת קבלן', category: 'styling', year: 2026, place: 'רמת גן', area: '90 מ״ר', summary: 'x', story: 'y', images: ['images/uploads/abc-123.webp', 'images/uploads/abd-456.jpg'], beforeAfter: { before: 'images/uploads/b-1.webp', after: '' } });
  validateContent(s);
});
bad('שדה חסר', () => { const s = clone(); delete s.tagline; validateContent(s); }, /tagline/);
bad('מספר כטקסט', () => { const s = clone(); s.stats[0].value = '6'; validateContent(s); }, /stats\.0\.value/);
bad('קישור javascript', () => { const s = clone(); s.instagram = 'javascript:alert(1)'; validateContent(s); }, /instagram/);
bad('נתיב תמונה עם ..', () => { const s = clone(); s.portrait = 'images/../../etc/passwd.jpg'; validateContent(s); }, /portrait/);
bad('נתיב תמונה חיצוני', () => { const s = clone(); s.heroImages[0] = 'https://evil.example/x.jpg'; validateContent(s); }, /heroImages\.0/);
bad('קטגוריה שלא קיימת', () => { const s = clone(); s.projects[0].category = 'nope'; validateContent(s); }, /category/);
bad('מזהה פרויקט כפול', () => { const s = clone(); s.projects[1].id = s.projects[0].id; validateContent(s); }, /מזהה/);
bad('פרויקט בלי תמונות', () => { const s = clone(); s.projects[0].images = []; validateContent(s); }, /images/);
bad('וואטסאפ לא תקין', () => { const s = clone(); s.whatsapp = '054-1234567'; validateContent(s); }, /whatsapp/);

const b64 = bytes => Buffer.from(bytes).toString('base64');
const webp = b64([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);
const jpeg = b64([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
ok('תמונות WebP ו-JPEG תקינות', () => {
  const out = validateImages([{ path: 'images/uploads/a-1.webp', data: webp }, { path: 'images/uploads/b-2.jpg', data: jpeg }]);
  assert.equal(out.length, 2);
});
ok('בלי תמונות', () => assert.deepEqual(validateImages(undefined), []));
bad('סיומת לא תואמת לתוכן', () => validateImages([{ path: 'images/uploads/a.webp', data: jpeg }]), /תמונה/);
bad('קובץ HTML מוסווה', () => validateImages([{ path: 'images/uploads/a.jpg', data: b64([...Buffer.from('<script>')]) }]), /תמונה/);
bad('נתיב מחוץ ל-uploads', () => validateImages([{ path: 'index.html', data: jpeg }]), /שם קובץ/);
bad('נתיב עם תיקיות', () => validateImages([{ path: 'images/uploads/../x.jpg', data: jpeg }]), /שם קובץ/);
bad('יותר מדי תמונות', () => validateImages(Array.from({ length: 11 }, (_, i) => ({ path: `images/uploads/a${i}.jpg`, data: jpeg }))), /עד/);

console.log(`\n${n} בדיקות עברו`);
