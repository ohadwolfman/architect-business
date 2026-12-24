(async function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const EDIT = /[?&]edit\b/.test(location.search);
  const V = ((document.currentScript && document.currentScript.src) || '').split('?v=')[1] || 'dev';
  if (EDIT) document.body.classList.add('edit');

  /* ---------- helpers ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // תכונות לאלמנט טקסט: data-path מקשר אותו לשדה בתוכן; במצב עריכה הוא גם ניתן לעריכה (ro = לקריאה בלבד)
  const ed = (path, ro) => ' data-path="' + path + '"' + (EDIT && !ro ? ' contenteditable="plaintext-only" spellcheck="true"' : '');
  function bindText(el, path, value, ro) {
    el.textContent = value == null ? '' : value;
    el.dataset.path = path;
    if (EDIT && !ro) { el.setAttribute('contenteditable', 'plaintext-only'); el.spellcheck = true; }
  }

  /* ---------- local store (מצב עריכה: טיוטות ותמונות שעוד לא פורסמו) ---------- */
  let db = null;
  const dbReady = !EDIT ? Promise.resolve() : new Promise(res => {
    try {
      const rq = indexedDB.open('shuli-site', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('img');
      rq.onsuccess = () => { db = rq.result; res(); };
      rq.onerror = () => res();
    } catch (e) { res(); }
  });
  const idbGet = k => new Promise(r => { if (!db) return r(null); const q = db.transaction('img').objectStore('img').get(k); q.onsuccess = () => r(q.result || null); q.onerror = () => r(null); });
  const idbSet = (k, v) => new Promise(r => { if (!db) return r(); const t = db.transaction('img', 'readwrite'); t.objectStore('img').put(v, k); t.oncomplete = r; t.onerror = r; });
  const idbDel = k => new Promise(r => { if (!db) return r(); const t = db.transaction('img', 'readwrite'); t.objectStore('img').delete(k); t.oncomplete = r; t.onerror = r; });
  const UPLOAD = /^images\/uploads\//;

  /* ---------- content ---------- */
  let S;
  try {
    const r = await fetch('content/site.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    S = await r.json();
  } catch (e) {
    $('main').insertAdjacentHTML('afterbegin', '<p style="padding:140px 20px;text-align:center">לא הצלחנו לטעון את תוכן האתר. נסו לרענן את הדף.</p>');
    return;
  }

  // במצב עריכה: אם יש טיוטה שמורה בדפדפן, מציגים אותה במקום הגרסה החיה
  let draft = null;
  if (EDIT) {
    await dbReady;
    draft = await idbGet('__draft__');
    if (draft) {
      const live = JSON.stringify(S), mine = JSON.stringify(draft.content);
      const drop = live === mine || (mine === draft.base && live !== draft.pendingFrom);
      if (drop) {
        for (const k of draft.uploads || []) await idbDel(k);
        await idbDel('__draft__'); draft = null;
      } else {
        draft.stale = live !== draft.base && live !== draft.pendingFrom;
        S = draft.content;
      }
    }
  }
  window.SITE = S;

  /* ---------- image element with graceful placeholder ---------- */
  function setSrc(box, src) {
    const im = box.querySelector('img');
    if (!src) { box.classList.add('ph'); im.removeAttribute('src'); return; }
    box.classList.remove('ph');
    im.onerror = () => box.classList.add('ph');
    im.src = src;
  }
  function makeImg(src, label, tone, extraClass = '', path = '') {
    const box = document.createElement('div');
    box.className = 'img ' + extraClass;
    box.dataset.label = label || '';
    if (tone) box.style.setProperty('--tone', tone);
    box.innerHTML = '<img alt="' + esc(label) + '" loading="lazy">';
    if (EDIT && UPLOAD.test(src || '')) idbGet(src).then(b => setSrc(box, b ? URL.createObjectURL(b) : src));
    else setSrc(box, src);
    if (EDIT && path) {
      box.dataset.path = path;
      const up = document.createElement('label');
      up.className = 'upl';
      up.innerHTML = 'החלפת תמונה<input type="file" accept="image/*" hidden>';
      up.querySelector('input').onchange = e => {
        const f = e.target.files[0]; e.target.value = '';
        if (f && window.Editor) window.Editor.replaceImage(path, f, box);
      };
      up.addEventListener('click', e => e.stopPropagation());
      box.appendChild(up);
    }
    return box;
  }

  /* ---------- static texts ---------- */
  $('#logo').innerHTML = '<span' + ed('name') + '>' + esc(S.name) + '</span><small' + ed('title') + '>' + esc(S.title) + '</small>';
  if (EDIT) $('#logo').setAttribute('draggable', 'false');
  bindText($('#heroTitle'), 'title', S.title);
  bindText($('#heroTagline'), 'tagline', S.tagline);
  bindText($('#heroIntro'), 'intro', S.intro);
  $('#aboutName').textContent = 'נעים להכיר, אני ' + S.name.split(' ')[0];
  $('#aboutBody').innerHTML = S.about.map((p, i) => '<p' + ed('about.' + i) + '>' + esc(p) + '</p>').join('');
  $('#aboutImg').replaceWith((() => { const b = makeImg(S.portrait, 'תמונה של שולי', '#c8b8a4', 'about-img reveal', 'portrait'); b.id = 'aboutImg'; return b; })());
  bindText($('#footName'), 'name', S.name, true);
  $('#year').textContent = new Date().getFullYear();
  $('#waFloat').href = 'https://wa.me/' + encodeURIComponent(S.whatsapp);
  $('#contactList').innerHTML =
    '<li><a href="tel:' + esc(S.phone) + '">' + esc(S.phone) + '</a></li>' +
    '<li><a href="mailto:' + esc(S.email) + '">' + esc(S.email) + '</a></li>' +
    '<li><a href="' + esc(S.instagram) + '" target="_blank" rel="noopener">אינסטגרם</a></li>' +
    '<li>' + esc(S.location) + '</li>';

  /* ---------- hero slider ---------- */
  const slides = S.heroImages.map((src, i) => {
    const s = makeImg(src, '', ['#8b7d6b', '#a89a86', '#6f6a60'][i % 3], 'slide' + (i ? '' : ' on'), 'heroImages.' + i);
    $('#heroSlides').appendChild(s);
    const d = document.createElement('button');
    d.setAttribute('aria-label', 'שקופית ' + (i + 1));
    d.onclick = () => { go(i); restart(); };
    $('#heroDots').appendChild(d);
    return s;
  });
  const dots = $$('#heroDots button');
  let cur = 0, timer;
  function go(i) {
    slides[cur].classList.remove('on'); dots[cur].classList.remove('on');
    cur = (i + slides.length) % slides.length;
    slides[cur].classList.add('on'); dots[cur].classList.add('on');
  }
  // במצב עריכה הסליידר לא מתחלף לבד, כדי שאפשר יהיה להחליף תמונה בנחת
  const restart = () => { clearInterval(timer); if (!EDIT) timer = setInterval(() => go(cur + 1), 6500); };
  if (dots.length) { dots[0].classList.add('on'); restart(); }

  /* ---------- stats count-up ---------- */
  $('#stats').innerHTML = S.stats.map((s, i) => '<div class="stat reveal">' +
    (EDIT
      ? '<b><span' + ed('stats.' + i + '.value') + '>' + esc(s.value) + '</span><span' + ed('stats.' + i + '.suffix') + '>' + esc(s.suffix) + '</span></b>'
      : '<b data-to="' + esc(s.value) + '" data-suf="' + esc(s.suffix) + '">0</b>') +
    '<span' + ed('stats.' + i + '.label') + '>' + esc(s.label) + '</span></div>').join('');
  function countUp(el) {
    const to = +el.dataset.to, suf = el.dataset.suf, t0 = performance.now();
    (function tick(t) {
      const p = Math.min((t - t0) / 1600, 1), e = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(to * e) + suf;
      if (p < 1) requestAnimationFrame(tick);
    })(t0);
  }

  /* ---------- projects grid + filters ---------- */
  const grid = $('#grid');
  S.projects.forEach((p, idx) => {
    const P = 'projects.' + idx + '.';
    const c = document.createElement('article');
    c.className = 'card reveal'; c.dataset.cat = p.category; c.tabIndex = 0;
    c.style.transitionDelay = (idx % 3) * 90 + 'ms';
    c.appendChild(makeImg(p.images[0], p.title, p.tone, '', P + 'images.0'));
    c.insertAdjacentHTML('beforeend',
      '<div class="card-info"><small><span' + ed(P + 'place', 1) + '>' + esc(p.place) + '</span> · <span' + ed(P + 'year', 1) + '>' + esc(p.year) + '</span></small>' +
      '<h3' + ed(P + 'title', 1) + '>' + esc(p.title) + '</h3><em' + ed(P + 'summary', 1) + '>' + esc(p.summary) + '</em></div><span class="more">+</span>');
    c.onclick = () => openModal(p.id);
    c.onkeydown = e => { if (e.key === 'Enter') openModal(p.id); };
    // subtle 3D tilt
    c.addEventListener('mousemove', e => {
      const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      c.style.transform = 'perspective(900px) rotateY(' + x * 5 + 'deg) rotateX(' + -y * 5 + 'deg)';
    });
    c.addEventListener('mouseleave', () => c.style.transform = '');
    grid.appendChild(c);
  });
  $('#filters').innerHTML = S.categories.map((c, i) => '<button class="chip' + (i ? '' : ' on') + '" data-f="' + esc(c.id) + '">' + esc(c.label) + '</button>').join('');
  $('#filters').onclick = e => {
    const b = e.target.closest('.chip'); if (!b) return;
    $$('.chip').forEach(x => x.classList.toggle('on', x === b));
    $$('.card').forEach(c => {
      const show = b.dataset.f === 'all' || c.dataset.cat === b.dataset.f;
      c.classList.toggle('hide', !show);
      if (show) { c.classList.remove('in'); requestAnimationFrame(() => requestAnimationFrame(() => c.classList.add('in'))); }
    });
    $('#gridEmpty').hidden = $$('.card:not(.hide)').length > 0;
  };

  /* ---------- reusable before/after slider ---------- */
  // base: נתיב האובייקט בתוכן (למשל "beforeAfter"), כדי שבמצב עריכה אפשר יהיה להחליף את התמונות
  function makeBA(before, after, tone, base) {
    const box = document.createElement('div');
    box.className = 'ba-box';
    const a = document.createElement('div'); a.className = 'ba-layer'; a.appendChild(makeImg(after, 'אחרי', tone || '#b9a98f'));
    const b = document.createElement('div'); b.className = 'ba-layer ba-before'; b.appendChild(makeImg(before, 'לפני', '#7d756a'));
    box.append(a, b);
    box.insertAdjacentHTML('beforeend', '<span class="ba-tag t-before">לפני</span><span class="ba-tag t-after">אחרי</span><div class="ba-handle"><b>⇆</b></div><input class="ba-range" type="range" min="0" max="100" value="50" aria-label="לפני ואחרי">');
    box.querySelector('.ba-range').addEventListener('input', e => box.style.setProperty('--pos', e.target.value + '%'));
    if (EDIT && base) {
      const bar = document.createElement('div'); bar.className = 'ba-edit';
      bar.innerHTML = '<label class="upl-btn">החלפת "לפני"<input type="file" accept="image/*" hidden></label><label class="upl-btn">החלפת "אחרי"<input type="file" accept="image/*" hidden></label>';
      const [ib, ia] = bar.querySelectorAll('input');
      const pick = (input, which, layer) => input.onchange = e => {
        const f = e.target.files[0]; e.target.value = '';
        if (f && window.Editor) window.Editor.replaceImage(base + '.' + which, f, layer.querySelector('.img'));
      };
      pick(ib, 'before', b); pick(ia, 'after', a);
      box.appendChild(bar);
    }
    return box;
  }

  /* ---------- modal ---------- */
  const modal = $('#modal'), mBody = $('#mBody');
  let openIdx = 0, imgIdx = 0;
  function openModal(id) {
    openIdx = S.projects.findIndex(p => p.id === id); imgIdx = 0; renderModal();
    modal.classList.add('open'); modal.setAttribute('aria-hidden', 'false'); document.body.style.overflow = 'hidden'; modal.scrollTop = 0;
  }
  function closeModal() { modal.classList.remove('open'); modal.setAttribute('aria-hidden', 'true'); document.body.style.overflow = ''; }
  function renderModal() {
    const p = S.projects[openIdx], P = 'projects.' + openIdx + '.';
    mBody.innerHTML = '';
    const main = makeImg(p.images[imgIdx], p.title, p.tone, 'm-main', P + 'images.' + imgIdx);
    const thumbs = document.createElement('div'); thumbs.className = 'm-thumbs';
    p.images.forEach((src, i) => {
      const b = document.createElement('button'); b.className = i === imgIdx ? 'on' : '';
      b.appendChild(makeImg(src, '', p.tone)); b.onclick = () => { imgIdx = i; renderModal(); };
      thumbs.appendChild(b);
    });
    const info = document.createElement('div');
    info.innerHTML = '<div class="m-meta"><span>מיקום<b' + ed(P + 'place') + '>' + esc(p.place) + '</b></span><span>שנה<b' + ed(P + 'year') + '>' + esc(p.year) + '</b></span><span>שטח<b' + ed(P + 'area') + '>' + esc(p.area) + '</b></span></div>' +
      '<h2' + ed(P + 'title') + '>' + esc(p.title) + '</h2><p><strong' + ed(P + 'summary') + '>' + esc(p.summary) + '</strong></p><p' + ed(P + 'story') + '>' + esc(p.story) + '</p>' +
      '<p><a class="btn solid" href="#contact" id="mCta">רוצים משהו דומה? ליצירת קשר</a>' +
      (EDIT ? ' <button class="btn ed-manage" id="mManage" type="button">עריכת פרטי הפרויקט והתמונות</button>' : '') + '</p>';
    mBody.append(main, thumbs, info);
    // לפני/אחרי מוצג רק לפרויקט שיש לו תמונות כאלה (במצב עריכה תמיד, כדי שאפשר יהיה להוסיף)
    const ba = p.beforeAfter || (EDIT ? { before: '', after: '' } : null);
    if (ba) {
      const baWrap = document.createElement('div'); baWrap.className = 'm-ba';
      baWrap.innerHTML = '<h3>לפני ואחרי</h3><p class="m-hint">גררו את הקו כדי לראות את ההבדל</p>';
      baWrap.appendChild(makeBA(ba.before, ba.after, p.tone, P + 'beforeAfter'));
      mBody.appendChild(baWrap);
    }
    $('#mCta').onclick = () => {
      closeModal();
      const cat = S.categories.find(c => c.id === p.category);
      if (cat) $('#form [name="type"]').value = cat.label;
      $('#form [name="msg"]').value = 'היי שולי, ראיתי את הפרויקט שלך "' + p.title + '" וזה משהו שנראה לי מאוד בכיוון של מה שאני רוצה...';
      setTimeout(() => $('#form [name="name"]').focus({ preventScroll: true }), 600);
    };
    if (EDIT) $('#mManage').onclick = () => window.Editor && window.Editor.openProject(openIdx);
  }
  const step = d => { openIdx = (openIdx + d + S.projects.length) % S.projects.length; imgIdx = 0; renderModal(); modal.scrollTop = 0; };
  $('#mClose').onclick = closeModal;
  $('#mPrev').onclick = () => step(1); $('#mNext').onclick = () => step(-1);
  modal.addEventListener('click', e => { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', e => {
    if (!modal.classList.contains('open')) return;
    if (e.key === 'Escape') closeModal();
    if (e.target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
  });

  /* ---------- before / after ---------- */
  $('#baBox').replaceWith(makeBA(S.beforeAfter.before, S.beforeAfter.after, '#b9a98f', 'beforeAfter'));
  bindText($('#baCaption'), 'beforeAfter.caption', S.beforeAfter.caption);
  $('#ba .ba-box').classList.add('reveal');

  /* ---------- services accordion ---------- */
  $('#acc').innerHTML = S.services.map((s, i) =>
    '<div class="acc-item reveal"><div class="acc-q" role="button" tabindex="0" aria-expanded="false"><span' + ed('services.' + i + '.title') + '>' + esc(s.title) + '</span><i>+</i></div>' +
    '<div class="acc-a"><p' + ed('services.' + i + '.text') + '>' + esc(s.text) + '</p></div></div>').join('');
  function toggleAcc(q) {
    const item = q.parentElement, was = item.classList.contains('open');
    $$('.acc-item').forEach(i => { i.classList.remove('open'); $('.acc-q', i).setAttribute('aria-expanded', 'false'); $('.acc-a', i).style.maxHeight = 0; });
    if (!was) { item.classList.add('open'); q.setAttribute('aria-expanded', 'true'); const a = $('.acc-a', item); a.style.maxHeight = a.scrollHeight + 'px'; }
  }
  $('#acc').onclick = e => {
    const q = e.target.closest('.acc-q'); if (!q || e.target.isContentEditable) return;
    toggleAcc(q);
  };
  $('#acc').onkeydown = e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('acc-q')) { e.preventDefault(); toggleAcc(e.target); }
  };

  /* ---------- process ---------- */
  $('#steps').innerHTML = S.process.map((s, i) =>
    '<div class="step reveal" style="transition-delay:' + i * 110 + 'ms"><b>' + esc(s.n) + '</b><h3' + ed('process.' + i + '.title') + '>' + esc(s.title) + '</h3><p' + ed('process.' + i + '.text') + '>' + esc(s.text) + '</p></div>').join('');

  /* ---------- testimonials ---------- */
  $('#qWrap').innerHTML = S.testimonials.map((q, i) => '<div class="q' + (i ? '' : ' on') + '"><p>״<span' + ed('testimonials.' + i + '.text') + '>' + esc(q.text) + '</span>״</p><span' + ed('testimonials.' + i + '.who') + '>' + esc(q.who) + '</span></div>').join('');
  $('#qDots').innerHTML = S.testimonials.map((q, i) => '<button class="' + (i ? '' : 'on') + '" aria-label="המלצה ' + (i + 1) + '"></button>').join('');
  let qi = 0, qt;
  const showQ = i => { qi = i; $$('.q').forEach((x, k) => x.classList.toggle('on', k === i)); $$('#qDots button').forEach((x, k) => x.classList.toggle('on', k === i)); };
  const qLoop = () => { clearInterval(qt); if (!EDIT) qt = setInterval(() => showQ((qi + 1) % S.testimonials.length), 6000); };
  $$('#qDots button').forEach((b, i) => b.onclick = () => { showQ(i); qLoop(); }); qLoop();

  /* ---------- contact form -> WhatsApp ---------- */
  $('#form').onsubmit = e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const msg = (f.get('msg') || '').trim();
    const details = 'שמי ' + f.get('name') + '.\nסוג פרויקט: ' + f.get('type') + '\nטלפון: ' + f.get('phone');
    // אם ההודעה כבר פותחת בפנייה (למשל מכפתור "רוצים משהו דומה?"), לא מוסיפים פתיחה נוספת
    const text = /^(היי|שלום)\s+שולי/.test(msg)
      ? msg + '\n\n' + details
      : 'שלום שולי, ' + details + (msg ? '\n' + msg : '');
    window.open('https://wa.me/' + encodeURIComponent(S.whatsapp) + '?text=' + encodeURIComponent(text), '_blank');
  };

  /* ---------- nav, progress, cursor, reveal ---------- */
  const nav = $('#nav'), prog = $('#progress');
  addEventListener('scroll', () => {
    nav.classList.toggle('solid', scrollY > 60);
    const h = document.documentElement;
    prog.style.width = scrollY / (h.scrollHeight - h.clientHeight) * 100 + '%';
  }, { passive: true });
  const menu = $('#menu');
  $('#burger').onclick = () => { menu.classList.toggle('open'); nav.classList.toggle('menu-open'); };
  $$('#menu a').forEach(a => a.onclick = () => { menu.classList.remove('open'); nav.classList.remove('menu-open'); });

  const cur_ = $('#cursor');
  addEventListener('mousemove', e => { cur_.style.transform = 'translate(' + e.clientX + 'px,' + e.clientY + 'px)'; }, { passive: true });
  document.addEventListener('mouseover', e => cur_.classList.toggle('big', !!e.target.closest('.card,.ba-box,a,button,.acc-q')));

  const io = new IntersectionObserver(es => es.forEach(en => {
    if (!en.isIntersecting) return;
    en.target.classList.add('in');
    const b = $('b[data-to]', en.target); if (b) countUp(b);
    io.unobserve(en.target);
  }), { threshold: .15 });
  $$('.reveal').forEach(el => io.observe(el));

  /* ---------- edit mode: טוענים את העורך ---------- */
  if (EDIT) {
    window.SITE_EDIT = { draft, idbGet, idbSet, idbDel, setSrc, openModal, closeModal };
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/editor.css?v=' + V; document.head.appendChild(l);
    const sc = document.createElement('script'); sc.src = 'js/editor.js?v=' + V; document.body.appendChild(sc);
  }
})();
