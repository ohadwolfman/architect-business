/* =========================================================
   עורך האתר — נטען רק במצב ?edit (מתוך main.js)
   עריכת טקסטים בלחיצה, החלפת תמונות, הוספת פרויקטים ופרסום.
   השינויים נשמרים כטיוטה בדפדפן (IndexedDB) עד ללחיצה על "פרסום",
   ואז נשלחים ל-Cloudflare Worker שמאמת את ההתחברות ושומר אותם בגיטהאב.
   ========================================================= */
(function () {
  'use strict';

  const CONFIG = {
    // כתובת ה-Worker אחרי `wrangler deploy`, למשל https://shulidw-editor.<subdomain>.workers.dev
    WORKER_URL: 'https://shulidw-editor.ohad1696.workers.dev',
    // OAuth Client ID מ-Google Cloud (לא סודי), מסתיים ב-.apps.googleusercontent.com
    GOOGLE_CLIENT_ID: '308015250536-moo5inn30bvdvgmov2trsiah82j8pp7k.apps.googleusercontent.com'
  };

  const API = window.SITE_EDIT, S = window.SITE;
  if (!API || !S) return;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DRAFT_KEY = '__draft__';
  const MAX_SIDE = 2000;

  /* ---------- טיוטה ---------- */
  const draft = API.draft || { base: JSON.stringify(S), pendingFrom: null, uploads: [] };
  draft.uploads = draft.uploads || [];
  const isDirty = () => JSON.stringify(S) !== draft.base;
  let saveT = null;
  const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(saveNow, 400); updateBar(); };
  async function saveNow() {
    clearTimeout(saveT);
    await API.idbSet(DRAFT_KEY, { base: draft.base, pendingFrom: draft.pendingFrom || null, uploads: draft.uploads, content: JSON.parse(JSON.stringify(S)) });
    updateBar();
  }

  /* ---------- גישה לשדות לפי נתיב ("projects.2.title") ---------- */
  const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  function setPath(obj, path, val) {
    const ks = path.split('.');
    let o = obj;
    for (let i = 0; i < ks.length - 1; i++) {
      if (o[ks[i]] == null) o[ks[i]] = /^\d+$/.test(ks[i + 1]) ? [] : {};
      o = o[ks[i]];
    }
    o[ks[ks.length - 1]] = val;
  }

  /* ---------- סרגל העריכה ---------- */
  const bar = document.createElement('div');
  bar.className = 'ed-bar';
  bar.innerHTML =
    '<span class="ed-title">מצב עריכה</span>' +
    '<span class="ed-status" id="edStatus"></span>' +
    '<button class="ed-btn" type="button" data-act="details">פרטי קשר</button>' +
    '<button class="ed-btn" type="button" data-act="project">+ פרויקט חדש</button>' +
    '<button class="ed-btn" type="button" data-act="discard">ביטול שינויים</button>' +
    '<button class="ed-btn primary" type="button" data-act="publish">פרסום</button>' +
    '<a class="ed-btn" href="./">יציאה</a>';
  document.body.appendChild(bar);
  const statusEl = $('#edStatus', bar);
  let statusOverride = null;
  function setStatus(text, kind) { statusOverride = text ? { text, kind } : null; updateBar(); }
  function updateBar() {
    let text, kind = '';
    if (statusOverride) ({ text, kind } = statusOverride);
    else if (isDirty()) { text = 'יש שינויים שעוד לא פורסמו (נשמרו בדפדפן הזה)'; kind = 'warn'; }
    else if (draft.pendingFrom) { text = 'נשמר! מעלה לאתר… (בדרך כלל חצי דקה)'; kind = 'ok'; }
    else text = 'לחצי על טקסט כדי לערוך אותו, או על "החלפת תמונה"';
    if (draft.stale && isDirty() && !statusOverride) { text = 'שימי לב: האתר החי עודכן מאז שהתחלת לערוך. פרסום ידרוס את העדכון הזה.'; kind = 'warn'; }
    statusEl.textContent = text;
    statusEl.className = 'ed-status' + (kind ? ' ' + kind : '');
  }
  bar.addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act;
    if (act === 'publish') publish();
    if (act === 'project') openProject(null);
    if (act === 'details') openDetails();
    if (act === 'discard') discard();
  });
  updateBar();

  /* ---------- עריכת טקסט ---------- */
  document.addEventListener('input', e => {
    const el = e.target.closest && e.target.closest('[data-path][contenteditable]');
    if (!el) return;
    const path = el.dataset.path, txt = el.textContent.replace(/\s+/g, ' ').trim();
    const old = getPath(S, path);
    if (typeof old === 'number') {
      const n = Number(txt);
      const ok = txt !== '' && isFinite(n);
      el.classList.toggle('ed-bad', !ok);
      if (!ok) return;
      setPath(S, path, n);
    } else setPath(S, path, txt);
    // מעדכנים מקומות נוספים שמציגים את אותו שדה (למשל שם הפרויקט בכרטיס ובחלון)
    document.querySelectorAll('[data-path="' + CSS.escape(path) + '"]').forEach(x => { if (x !== el && !x.classList.contains('img')) x.textContent = txt; });
    saveSoon();
  });
  // Enter מסיים עריכה (כל שדה הוא פסקה אחת)
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.isContentEditable) { e.preventDefault(); e.target.blur(); }
  });
  // הדבקה כטקסט נקי בלבד
  document.addEventListener('paste', e => {
    if (!e.target.isContentEditable) return;
    e.preventDefault();
    const t = (e.clipboardData || window.clipboardData).getData('text/plain').replace(/\s*\n\s*/g, ' ');
    document.execCommand('insertText', false, t);
  });
  // לחיצה על טקסט לעריכה לא מפעילה קישורים, כפתורים או כרטיסים שמסביבו
  document.addEventListener('click', e => {
    if (e.target.closest && e.target.closest('[contenteditable]')) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  /* ---------- תמונות ---------- */
  const rand = () => Math.random().toString(36).slice(2, 8);
  const newName = ext => 'images/uploads/' + Date.now().toString(36) + '-' + rand() + '.' + ext;
  function loadViaImg(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file), im = new Image();
      im.onload = () => { URL.revokeObjectURL(url); res(im); };
      im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('decode')); };
      im.src = url;
    });
  }
  // דוחסים בדפדפן: צלע ארוכה עד 2000px, WebP (ובדפדפנים שלא תומכים, כמו חלק מגרסאות ספארי: JPEG)
  async function compress(file) {
    let src;
    try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { src = await loadViaImg(file); }
    const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight;
    const k = Math.min(1, MAX_SIDE / Math.max(w0, h0));
    const c = document.createElement('canvas');
    c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(src, 0, 0, c.width, c.height);
    let blob = await new Promise(r => c.toBlob(r, 'image/webp', 0.82));
    if (blob && blob.type === 'image/webp') return { blob, ext: 'webp' };
    blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
    if (!blob) throw new Error('encode');
    return { blob, ext: 'jpg' };
  }
  // מעבדים קובץ, שומרים אותו בדפדפן ומחזירים את הנתיב שבו הוא יישמר באתר
  async function storeImage(file) {
    const { blob, ext } = await compress(file);
    const name = newName(ext);
    await API.idbSet(name, blob);
    draft.uploads.push(name);
    return { name, blob };
  }
  async function previewUrl(path) {
    if (!path) return '';
    if (/^images\/uploads\//.test(path)) { const b = await API.idbGet(path); if (b) return URL.createObjectURL(b); }
    return path;
  }

  async function replaceImage(path, file, box) {
    setStatus('מעבדת את התמונה…');
    try {
      const { name, blob } = await storeImage(file);
      setPath(S, path, name);
      const url = URL.createObjectURL(blob);
      if (box) API.setSrc(box, url);
      document.querySelectorAll('.img[data-path="' + CSS.escape(path) + '"]').forEach(b => { if (b !== box) API.setSrc(b, url); });
      setStatus(null);
      await saveNow();
    } catch (e) {
      setStatus('לא הצלחנו לקרוא את התמונה. נסי קובץ JPG או PNG אחר.', 'err');
    }
  }

  /* ---------- חלון: פרויקט חדש / עריכת פרויקט ---------- */
  function dialog(id, html) {
    let d = document.getElementById(id);
    if (!d) { d = document.createElement('dialog'); d.id = id; d.className = 'ed-dlg'; document.body.appendChild(d); }
    d.innerHTML = html;
    return d;
  }

  function openProject(idx) {
    const p = idx == null ? null : S.projects[idx];
    const cats = S.categories.filter(c => c.id !== 'all');
    const d = dialog('edProject',
      '<form novalidate>' +
      '<h3>' + (p ? 'עריכת פרויקט' : 'פרויקט חדש') + '</h3>' +
      '<p class="ed-help">התמונה הראשונה היא תמונת השער שמופיעה ברשת הפרויקטים.</p>' +
      '<label>קטגוריה<select name="category">' + cats.map(c => '<option value="' + esc(c.id) + '">' + esc(c.label) + '</option>').join('') + '</select></label>' +
      '<label>שם הפרויקט<input name="title" required maxlength="120" placeholder="למשל: דירת קבלן ברמת גן"></label>' +
      '<div class="ed-row"><label>מיקום<input name="place" maxlength="60"></label><label>שנה<input name="year" inputmode="numeric" maxlength="4"></label><label>שטח<input name="area" maxlength="30" placeholder="120 מ״ר"></label></div>' +
      '<label>תקציר (משפט אחד, מופיע בכרטיס)<textarea name="summary" rows="2" maxlength="300"></textarea></label>' +
      '<label>הסיפור של הפרויקט<textarea name="story" rows="5" maxlength="3000"></textarea></label>' +
      '<fieldset><legend>תמונות</legend><div class="ed-imgs" id="edImgs"></div>' +
      '<label class="ed-add">+ הוספת תמונות<input type="file" accept="image/*" multiple hidden id="edAddImgs"></label><span class="ed-progress" id="edProg"></span></fieldset>' +
      '<fieldset><legend>לפני / אחרי (לא חובה)</legend><div class="ed-ba" id="edBA"></div></fieldset>' +
      '<div class="ed-actions">' +
      (p ? '<button type="button" class="ed-btn danger" data-x="delete">מחיקת הפרויקט</button>' : '') +
      '<button type="button" class="ed-btn" data-x="cancel">ביטול</button>' +
      '<button type="submit" class="ed-btn primary">שמירה</button></div>' +
      '</form>');
    const f = $('form', d);
    f.category.value = p ? p.category : (cats.find(c => c.id === 'styling') || cats[0]).id;
    f.title.value = p ? p.title : '';
    f.place.value = p ? p.place : '';
    f.year.value = p ? p.year : new Date().getFullYear();
    f.area.value = p ? p.area : '';
    f.summary.value = p ? p.summary : '';
    f.story.value = p ? p.story : '';
    const imgs = p ? p.images.slice() : [];
    const ba = { before: (p && p.beforeAfter && p.beforeAfter.before) || '', after: (p && p.beforeAfter && p.beforeAfter.after) || '' };
    let busy = false;

    async function renderImgs() {
      const box = $('#edImgs', d);
      box.innerHTML = imgs.length ? '' : '<div class="ed-empty">עוד אין תמונות</div>';
      for (let i = 0; i < imgs.length; i++) {
        const it = document.createElement('div'); it.className = 'ed-img';
        it.innerHTML = '<img alt="">' + (i === 0 ? '<span class="ed-cover">שער</span>' : '') +
          '<div class="ed-tools"><button type="button" title="להזיז קדימה" data-m="-1"' + (i === 0 ? ' disabled' : '') + '>→</button>' +
          '<button type="button" title="להסיר" data-m="x">✕</button>' +
          '<button type="button" title="להזיז אחורה" data-m="1"' + (i === imgs.length - 1 ? ' disabled' : '') + '>←</button></div>';
        it.querySelector('img').src = await previewUrl(imgs[i]);
        it.querySelector('.ed-tools').onclick = e => {
          const m = e.target.closest('button'); if (!m) return;
          if (m.dataset.m === 'x') imgs.splice(i, 1);
          else { const j = i + +m.dataset.m; [imgs[i], imgs[j]] = [imgs[j], imgs[i]]; }
          renderImgs();
        };
        box.appendChild(it);
      }
    }
    async function renderBA() {
      const box = $('#edBA', d); box.innerHTML = '';
      for (const which of ['before', 'after']) {
        const slot = document.createElement('div'); slot.className = 'ed-slot';
        slot.innerHTML = (which === 'before' ? 'לפני' : 'אחרי') +
          '<div class="ed-img">' + (ba[which] ? '<img alt="">' : '<div class="ed-empty">אין תמונה</div>') + '</div>' +
          '<div><label class="ed-btn small" style="display:inline-block">בחירת תמונה<input type="file" accept="image/*" hidden></label> ' +
          (ba[which] ? '<button type="button" class="ed-btn small">הסרה</button>' : '') + '</div>';
        if (ba[which]) slot.querySelector('img').src = await previewUrl(ba[which]);
        slot.querySelector('input').onchange = async e => {
          const file = e.target.files[0]; if (!file) return;
          busy = true; $('#edProg', d).textContent = 'מעבדת תמונה…';
          try { ba[which] = (await storeImage(file)).name; } catch (err) { alert('לא הצלחנו לקרוא את התמונה.'); }
          busy = false; $('#edProg', d).textContent = ''; renderBA();
        };
        const rm = slot.querySelector('button'); if (rm) rm.onclick = () => { ba[which] = ''; renderBA(); };
        box.appendChild(slot);
      }
    }
    $('#edAddImgs', d).onchange = async e => {
      const files = [...e.target.files]; e.target.value = '';
      busy = true;
      for (let i = 0; i < files.length; i++) {
        $('#edProg', d).textContent = 'מעבדת תמונה ' + (i + 1) + ' מתוך ' + files.length + '…';
        try { imgs.push((await storeImage(files[i])).name); } catch (err) { alert('לא הצלחנו לקרוא את "' + files[i].name + '".'); }
        await renderImgs();
      }
      busy = false; $('#edProg', d).textContent = '';
    };
    d.querySelector('.ed-actions').onclick = async e => {
      const x = e.target.closest('[data-x]'); if (!x) return;
      if (x.dataset.x === 'cancel') d.close();
      if (x.dataset.x === 'delete' && confirm('למחוק את הפרויקט "' + p.title + '"? (אפשר לבטל עד שלוחצים "פרסום")')) {
        S.projects.splice(idx, 1);
        await saveNow(); location.reload();
      }
    };
    f.onsubmit = async e => {
      e.preventDefault();
      if (busy) return alert('רגע, התמונות עדיין בעיבוד.');
      const title = f.title.value.trim();
      if (!title) { f.title.focus(); return alert('צריך שם לפרויקט.'); }
      if (!imgs.length) return alert('צריך לפחות תמונה אחת (תמונת השער).');
      const data = {
        title, category: f.category.value,
        year: parseInt(f.year.value, 10) || new Date().getFullYear(),
        place: f.place.value.trim(), area: f.area.value.trim(),
        summary: f.summary.value.trim(), story: f.story.value.trim(),
        images: imgs.slice()
      };
      const target = p || { id: 'p' + Date.now().toString(36), tone: '#c9b8a3' };
      Object.assign(target, data);
      if (ba.before || ba.after) target.beforeAfter = { before: ba.before, after: ba.after };
      else delete target.beforeAfter;
      if (!p) S.projects.unshift(target);
      await saveNow();
      location.reload();
    };
    renderImgs(); renderBA();
    d.showModal();
  }

  /* ---------- חלון: פרטי קשר ---------- */
  function openDetails() {
    const fields = [
      ['name', 'שם', 'text'], ['title', 'תואר (מופיע ליד השם)', 'text'],
      ['phone', 'טלפון', 'tel'], ['whatsapp', 'וואטסאפ, בפורמט בינלאומי (למשל 972541234567)', 'text'],
      ['email', 'אימייל', 'email'], ['instagram', 'קישור לאינסטגרם', 'url'], ['location', 'אזור', 'text']
    ];
    const d = dialog('edDetails',
      '<form novalidate><h3>פרטי קשר</h3>' +
      fields.map(([k, l, t]) => '<label>' + l + '<input name="' + k + '" type="' + t + '" dir="' + (/phone|whatsapp|email|instagram/.test(k) ? 'ltr' : 'rtl') + '"></label>').join('') +
      '<div class="ed-actions"><button type="button" class="ed-btn" data-x="cancel">ביטול</button><button type="submit" class="ed-btn primary">שמירה</button></div></form>');
    const f = $('form', d);
    fields.forEach(([k]) => { f[k].value = S[k] || ''; });
    d.querySelector('[data-x="cancel"]').onclick = () => d.close();
    f.onsubmit = async e => {
      e.preventDefault();
      const v = {}; fields.forEach(([k]) => { v[k] = f[k].value.trim(); });
      v.whatsapp = v.whatsapp.replace(/\D/g, '').replace(/^0/, '972');
      if (!/^\d{8,15}$/.test(v.whatsapp)) return alert('מספר הוואטסאפ צריך להיות בפורמט בינלאומי, למשל 972541234567');
      if (v.instagram && !/^https:\/\//.test(v.instagram)) return alert('קישור האינסטגרם צריך להתחיל ב-https://');
      if (!v.name) return alert('צריך שם.');
      Object.assign(S, v);
      await saveNow();
      location.reload();
    };
    d.showModal();
  }

  /* ---------- ביטול שינויים ---------- */
  async function discard() {
    if (!isDirty() && !draft.pendingFrom) return setStatus('אין שינויים לבטל');
    if (!confirm('לבטל את כל השינויים שעוד לא פורסמו?')) return;
    for (const k of draft.uploads) await API.idbDel(k);
    await API.idbDel(DRAFT_KEY);
    location.reload();
  }

  /* ---------- התחברות עם Google ---------- */
  const jwtExp = t => { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000; } catch (e) { return 0; } };
  let gisLoaded = null, loginResolve = null;
  function loadGis() {
    if (!gisLoaded) gisLoaded = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = () => {
        google.accounts.id.initialize({
          client_id: CONFIG.GOOGLE_CLIENT_ID,
          callback: r => { sessionStorage.setItem('ed_token', r.credential); if (loginResolve) loginResolve(r.credential); }
        });
        res();
      };
      s.onerror = () => { gisLoaded = null; rej(new Error('gis')); };
      document.head.appendChild(s);
    });
    return gisLoaded;
  }
  async function getToken() {
    const t = sessionStorage.getItem('ed_token');
    if (t && jwtExp(t) > Date.now() + 2 * 60 * 1000) return t;
    await loadGis();
    const d = dialog('edLogin',
      '<form novalidate><h3>התחברות לפרסום</h3><p class="ed-help">כדי לפרסם את השינויים באתר, התחברי עם חשבון Google המורשה.</p>' +
      '<div id="edGbtn"></div><div class="ed-actions"><button type="button" class="ed-btn" data-x="cancel">ביטול</button></div></form>');
    google.accounts.id.renderButton($('#edGbtn', d), { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', locale: 'he' });
    return new Promise((res, rej) => {
      loginResolve = tok => { loginResolve = null; d.close(); res(tok); };
      d.querySelector('[data-x="cancel"]').onclick = () => { loginResolve = null; d.close(); rej(new Error('cancel')); };
      d.showModal();
    });
  }

  /* ---------- פרסום ---------- */
  function collectImages(o, out = new Set()) {
    if (typeof o === 'string') { if (/^images\/uploads\//.test(o)) out.add(o); }
    else if (o && typeof o === 'object') Object.values(o).forEach(v => collectImages(v, out));
    return out;
  }
  const blobToB64 = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(b); });
  async function post(token, body) {
    const r = await fetch(CONFIG.WORKER_URL.replace(/\/$/, '') + '/publish', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'http_' + r.status), { status: r.status, detail: j.detail });
    return j;
  }
  let publishing = false;
  async function publish() {
    if (publishing) return;
    if (!CONFIG.WORKER_URL || !CONFIG.GOOGLE_CLIENT_ID) return setStatus('העורך עדיין לא מחובר לשרת הפרסום (חסרות הגדרות ב-editor.js).', 'err');
    if (document.activeElement && document.activeElement.isContentEditable) document.activeElement.blur();
    await saveNow();
    if (!isDirty()) return setStatus('אין שינויים חדשים לפרסום');
    if (document.querySelector('.ed-bad')) return setStatus('יש שדה מספרי עם ערך לא תקין (מסומן באדום).', 'err');
    let token;
    try { token = await getToken(); } catch (e) { if (e.message !== 'cancel') setStatus('לא הצלחנו לטעון את ההתחברות של Google. בדקי את החיבור לאינטרנט.', 'err'); return; }

    publishing = true;
    bar.querySelectorAll('.ed-btn').forEach(b => b.disabled = true);
    try {
      const json = JSON.stringify(S);
      const used = collectImages(S);
      const files = [];
      for (const p of new Set(draft.uploads)) {
        if (!used.has(p)) continue;
        const b = await API.idbGet(p);
        if (b) files.push({ path: p, data: await blobToB64(b) });
      }
      // מחלקים לחבילות קטנות, כדי שבקשה אחת לא תהיה כבדה מדי. התוכן נשלח עם החבילה האחרונה.
      const chunks = [[]];
      let size = 0;
      for (const f of files) {
        const last = chunks[chunks.length - 1];
        if (last.length && (last.length >= 8 || size + f.data.length > 12e6)) { chunks.push([]); size = 0; }
        chunks[chunks.length - 1].push(f); size += f.data.length;
      }
      for (let i = 0; i < chunks.length; i++) {
        setStatus(chunks.length > 1 ? 'מפרסמת… (' + (i + 1) + ' מתוך ' + chunks.length + ')' : 'מפרסמת…');
        const body = { images: chunks[i] };
        if (i === chunks.length - 1) body.content = S;
        await post(token, body);
      }
      draft.pendingFrom = draft.base;
      draft.base = json;
      draft.stale = false;
      await saveNow();
      setStatus('נשמר! מעלה לאתר… (בדרך כלל חצי דקה)', 'ok');
      watchLive();
    } catch (e) {
      if (e.status === 401) { sessionStorage.removeItem('ed_token'); setStatus('ההתחברות פגה. לחצי שוב על "פרסום".', 'err'); }
      else if (e.status === 403) { sessionStorage.removeItem('ed_token'); setStatus('החשבון הזה לא מורשה לערוך את האתר.', 'err'); }
      else if (e.status === 400) setStatus('השרת דחה את השינויים: ' + (e.detail || e.message), 'err');
      else setStatus('הפרסום נכשל (' + (e.status || 'אין חיבור') + '). השינויים שמורים, נסי שוב בעוד רגע.', 'err');
    } finally {
      publishing = false;
      bar.querySelectorAll('.ed-btn').forEach(b => b.disabled = false);
    }
  }

  /* ---------- אחרי פרסום: בודקים מתי הגרסה החדשה באמת באוויר ---------- */
  let watchT = null;
  function watchLive(started = Date.now()) {
    clearTimeout(watchT);
    watchT = setTimeout(async () => {
      try {
        const r = await fetch('content/site.json', { cache: 'no-store' });
        const live = JSON.stringify(await r.json());
        if (live === draft.base) {
          draft.pendingFrom = null;
          if (!isDirty()) {
            // הכול באוויר: התמונות כבר בשרת, אין צורך בעותק בדפדפן
            for (const k of draft.uploads) await API.idbDel(k);
            draft.uploads = [];
            await API.idbDel(DRAFT_KEY);
          } else await saveNow();
          setStatus('השינויים באוויר ✓ אפשר לרענן את האתר ולראות אותם', 'ok');
          setTimeout(() => { if (statusOverride && statusOverride.kind === 'ok') setStatus(null); }, 12000);
          return;
        }
      } catch (e) { /* ננסה שוב */ }
      if (Date.now() - started < 5 * 60 * 1000) watchLive(started);
      else setStatus('השינויים נשמרו, אבל האתר עוד לא התעדכן. אם זה נמשך, כדאי לבדוק את GitHub Actions.', 'warn');
    }, 5000);
  }
  // אם נכנסו לעורך בזמן שפרסום קודם עדיין בדרך
  if (draft.pendingFrom) watchLive();

  window.Editor = { replaceImage, openProject };
})();
