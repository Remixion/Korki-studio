// Rdzeń: most do Rust (Tauri), zapis stanu, układ paneli, drobne widżety.
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const App = {
  modules: {},          // każdy moduł: { serialize(): obj, load(obj) }
  isTauri: !!(window.__TAURI__ && window.__TAURI__.core),
  isAndroid: /Android/i.test(navigator.userAgent),

  /** Android: systemowe okno „Zapisz jako” (wybór folderu, np. Pobrane, Dysk Google). */
  async saveAs(filename, data) {
    const T = window.__TAURI__;
    if (!T || !T.dialog || !T.fs) return null;
    const ext = filename.split('.').pop();
    const path = await T.dialog.save({ defaultPath: filename, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (!path) return 'anulowano';
    if (typeof data === 'string') await T.fs.writeTextFile(path, data); else await T.fs.writeFile(path, data);
    return path;
  },

  async invoke(cmd, args = {}) {
    if (!this.isTauri) throw new Error('Funkcja dostępna w aplikacji desktopowej');
    return window.__TAURI__.core.invoke(cmd, args);
  },

  toast(msg, ms = 2500) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(this._tt); this._tt = setTimeout(() => t.classList.remove('show'), ms);
  },

  openUrl(url) {
    if (this.isTauri && window.__TAURI__.opener) window.__TAURI__.opener.openUrl(url);
    else window.open(url, '_blank', 'noopener');
  },

  /** Zapis pliku: w aplikacji do ~/Dokumenty/PracaInzynierska/eksport, w przeglądarce jako pobranie. */
  async exportFile(filename, contents, mime = 'text/plain') {
    if (this.isTauri && this.isAndroid) {
      try { const p = await this.saveAs(filename, contents); if (p) { if (p !== 'anulowano') this.toast('Zapisano: ' + decodeURIComponent(p).split('/').pop(), 4000); return p; } }
      catch (e) { console.error(e); this.toast('Okno zapisu niedostępne, zapisuję w folderze aplikacji…'); }
    }
    if (this.isTauri) {
      try {
        const p = await this.invoke('export_file', { filename, contents });
        this.toast('Zapisano: ' + p, 4000);
        return p;
      } catch (e) { this.toast('Błąd zapisu: ' + e); return; }
    }
    const blob = new Blob([contents], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },

  /** Zapis pliku binarnego (np. PDF). */
  async exportBinary(filename, bytes, mime) {
    if (this.isTauri && this.isAndroid) {
      try { const p = await this.saveAs(filename, bytes); if (p) { if (p !== 'anulowano') this.toast('Zapisano: ' + decodeURIComponent(p).split('/').pop(), 4000); return p; } }
      catch (e) { console.error(e); this.toast('Okno zapisu niedostępne, zapisuję w folderze aplikacji…'); }
    }
    if (this.isTauri) {
      let b64 = ''; const CH = 0x8000;
      for (let i = 0; i < bytes.length; i += CH) b64 += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
      try { const p = await this.invoke('export_file_b64', { filename, b64: btoa(b64) }); this.toast('Zapisano: ' + p, 5000); return p; }
      catch (e) { this.toast('Błąd zapisu: ' + e); return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: mime })); a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  },

  serialize() {
    const data = { version: 1, savedAt: new Date().toISOString(), layout: Layout.serialize() };
    for (const [k, m] of Object.entries(this.modules)) data[k] = m.serialize();
    return data;
  },
  load(data) {
    if (!data) return;
    for (const [k, m] of Object.entries(this.modules)) if (data[k]) { try { m.load(data[k]); } catch (e) { console.error(k, e); } }
    if (data.layout) Layout.load(data.layout);
  },

  autosave() {
    try { localStorage.setItem('korki-autosave', JSON.stringify(this.serialize())); $('#saveStatus').textContent = 'autozapis ' + new Date().toLocaleTimeString('pl-PL').slice(0, 5); }
    catch (e) { $('#saveStatus').textContent = 'autozapis: brak miejsca'; }
  },
  markDirty() { clearTimeout(this._as); this._as = setTimeout(() => this.autosave(), 1500); },

  async saveProject() {
    const name = $('#projName').value.trim() || 'praca-inzynierska';
    const json = JSON.stringify(this.serialize());
    this.autosave();
    if (this.isTauri) {
      try {
        const p = await this.invoke('save_project', { name, data: json });
        if (this.isAndroid && p.startsWith('/data/')) {
          // prywatny folder aplikacji jest niewidoczny — zaproponuj zapis kopii w wybranym miejscu
          const q = await this.saveAs(name + '.json', json).catch(() => null);
          this.toast(q && q !== 'anulowano' ? 'Projekt zapisany w aplikacji i jako kopia w wybranym folderze' : 'Projekt zapisany w aplikacji', 4000);
        } else this.toast('Projekt zapisany: ' + p, 4000);
      }
      catch (e) { this.toast('Błąd zapisu: ' + e); }
    } else {
      await this.exportFile(name + '.json', json, 'application/json');
    }
  },

  async loadProject() {
    const name = $('#projName').value.trim();
    if (this.isTauri) {
      try {
        const list = await this.invoke('list_projects');
        const pick = prompt('Dostępne projekty:\n' + (list.join('\n') || '(brak)') + '\n\nNazwa do wczytania:', name);
        if (!pick) return;
        const json = await this.invoke('load_project', { name: pick });
        if (!json) return this.toast('Nie znaleziono projektu ' + pick);
        this.load(JSON.parse(json)); $('#projName').value = pick; this.toast('Wczytano ' + pick);
      } catch (e) { this.toast('Błąd: ' + e); }
    } else {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json';
      inp.onchange = async () => { const f = inp.files[0]; if (f) { this.load(JSON.parse(await f.text())); this.toast('Wczytano ' + f.name); } };
      inp.click();
    }
  },
};

/* ---------- Układ paneli: przeciąganie, maksymalizacja, presety ---------- */
const Layout = {
  presets: {
    balanced: { colDoc: 38, colMid: 32, colRight: 30 },
    writing: { colDoc: 55, colMid: 22, colRight: 23 },
    analysis: { colDoc: 26, colMid: 34, colRight: 40 },
  },
  init() {
    $$('.gutter').forEach(g => g.addEventListener('mousedown', e => this.drag(e, g)));
    $$('.panel .max').forEach(b => b.addEventListener('click', () => {
      const p = b.closest('.panel'); p.classList.toggle('maximized');
      b.textContent = p.classList.contains('maximized') ? '⤡' : '⤢';
      window.dispatchEvent(new Event('resize'));
    }));
    $$('[data-layout]').forEach(b => b.addEventListener('click', () => this.apply(this.presets[b.dataset.layout])));
    $$('.tabs').forEach(tabs => tabs.addEventListener('click', e => {
      const t = e.target.closest('.tab'); if (!t) return;
      $$('.tab', tabs).forEach(x => x.classList.toggle('active', x === t));
      const panel = tabs.closest('.panel');
      $$('.tabpane', panel).forEach(p => p.classList.toggle('active', p.id === t.dataset.tab));
      window.dispatchEvent(new Event('resize'));
    }));
    document.addEventListener('keydown', e => { if (e.key === 'Escape') $$('.panel.maximized').forEach(p => p.querySelector('.max').click()); });
  },
  apply(p) {
    for (const [id, v] of Object.entries(p)) { const el = $('#' + id); if (el) el.style.flexBasis = v + '%'; }
    window.dispatchEvent(new Event('resize'));
  },
  drag(e, g) {
    e.preventDefault();
    const vertical = g.classList.contains('v');
    const a = $('#' + (vertical ? g.dataset.left : g.dataset.top));
    const b = $('#' + (vertical ? g.dataset.right : g.dataset.bottom));
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    const total = vertical ? ra.width + rb.width : ra.height + rb.height;
    const pa = parseFloat(a.style.flexBasis) || 50, pb = parseFloat(b.style.flexBasis) || 50;
    const sumPct = pa + pb, start = vertical ? e.clientX : e.clientY, sizeA = vertical ? ra.width : ra.height;
    const move = ev => {
      const d = (vertical ? ev.clientX : ev.clientY) - start;
      const na = Math.min(Math.max(sizeA + d, 160), total - 160);
      const fa = na / total * sumPct;
      a.style.flexBasis = fa + '%'; b.style.flexBasis = (sumPct - fa) + '%';
      window.dispatchEvent(new Event('resize'));
    };
    const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); document.body.style.cursor = ''; App.markDirty(); };
    document.body.style.cursor = vertical ? 'col-resize' : 'row-resize';
    addEventListener('mousemove', move); addEventListener('mouseup', up);
  },
  ids: ['colDoc', 'colMid', 'colRight', 'panelSheet', 'panelChart', 'panelTop', 'panelTools'],
  serialize() { const o = { light: document.body.classList.contains('light') }; this.ids.forEach(id => o[id] = $('#' + id).style.flexBasis); return o; },
  load(o) { this.ids.forEach(id => { if (o[id]) $('#' + id).style.flexBasis = o[id]; }); document.body.classList.toggle('light', !!o.light); window.dispatchEvent(new Event('resize')); },
};

/* ---------- Tryb mobilny: jeden panel na ekranie + dolny pasek nawigacji ---------- */
const Mobile = {
  active: false, current: 'panelDoc',
  init() {
    $$('#mobileNav button').forEach(b => b.addEventListener('click', () => this.show(b.dataset.m, b.dataset.t)));
    const check = () => {
      const m = innerWidth < 900;
      if (m === this.active) return;
      this.active = m; document.body.classList.toggle('mobile', m);
      $$('.panel.maximized').forEach(p => p.classList.remove('maximized'));
      if (m) this.show(this.current, this.tab);
      window.dispatchEvent(new Event('resize'));
    };
    const tb = () => document.body.style.setProperty('--tb', $('#topbar').offsetHeight + 'px');
    addEventListener('resize', () => { check(); tb(); }); check(); tb();
  },
  show(id, tab) {
    this.current = id; this.tab = tab;
    $$('.panel').forEach(p => p.classList.toggle('m-active', p.id === id));
    $$('#mobileNav button').forEach(b => b.classList.toggle('on', b.dataset.m === id && (b.dataset.t || '') === (tab || '')));
    if (tab) $(`#${id} .tab[data-tab="${tab}"]`)?.click();
    setTimeout(() => window.dispatchEvent(new Event('resize')), 30);
  },
};

/* ---------- Zegar i Pomodoro ---------- */
const Widgets = {
  init() {
    const tick = () => { $('#clock').textContent = new Date().toLocaleString('pl-PL', { weekday: 'short', hour: '2-digit', minute: '2-digit' }); };
    tick(); setInterval(tick, 10000);
    $('#btnTheme').onclick = () => { document.body.classList.toggle('light'); App.markDirty(); window.dispatchEvent(new Event('resize')); };

    let left = 25 * 60, timer = null, isBreak = false, sessions = 0;
    const box = $('#pomodoro'), lab = $('#pomoLabel');
    const draw = () => { lab.textContent = (isBreak ? '☕ ' : '🍅 ') + String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0'); };
    const beep = () => { try { const c = new AudioContext(), o = c.createOscillator(); o.frequency.value = 880; o.connect(c.destination); o.start(); o.stop(c.currentTime + 0.4); } catch (e) { } };
    $('#pomoStart').onclick = () => {
      if (timer) { clearInterval(timer); timer = null; box.classList.remove('running'); $('#pomoStart').textContent = '▶'; return; }
      box.classList.add('running'); $('#pomoStart').textContent = '⏸';
      timer = setInterval(() => {
        if (--left <= 0) {
          beep(); isBreak = !isBreak;
          if (!isBreak) sessions++;
          left = isBreak ? (sessions % 4 === 3 ? 15 : 5) * 60 : 25 * 60;
          box.classList.toggle('break', isBreak);
          App.toast(isBreak ? 'Przerwa! Wstań od biurka.' : 'Wracamy do pracy 💪', 5000);
        }
        draw();
      }, 1000);
    };
    $('#pomoReset').onclick = () => { clearInterval(timer); timer = null; isBreak = false; left = 25 * 60; box.className = ''; $('#pomoStart').textContent = '▶'; draw(); };
    draw();
  },
};
