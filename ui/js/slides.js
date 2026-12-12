// Skaner slajdów: zdjęcia slajdów (np. z wykładu) → wyprostowane, poprawione slajdy → PDF.
// Całość działa lokalnie w przeglądarce/WebView (canvas), bez wysyłania zdjęć gdziekolwiek.
'use strict';

/* ---------- Przechowywanie zdjęć między uruchomieniami (IndexedDB) ---------- */
const SlideDB = {
  db: null,
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('korki-slides', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('slides', { keyPath: 'id' });
      r.onsuccess = () => { this.db = r.result; res(this.db); };
      r.onerror = () => rej(r.error);
    });
  },
  async tx(mode, fn) { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction('slides', mode); const st = t.objectStore('slides'); const out = fn(st); t.oncomplete = () => res(out && out.result); t.onerror = () => rej(t.error); }); },
  put(rec) { return this.tx('readwrite', st => st.put(rec)).catch(() => { }); },
  del(id) { return this.tx('readwrite', st => st.delete(id)).catch(() => { }); },
  all() { return this.tx('readonly', st => st.getAll()).catch(() => []); },
};

/* ---------- Geometria i obróbka obrazu ---------- */
const Img = {
  /** Wczytuje plik, obraca wg orientacji (przeglądarka robi to sama) i zmniejsza do maks. 2600 px. */
  async fromFile(file, maxSide = 2600) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(async () => {
      const url = URL.createObjectURL(file); const im = new Image(); im.src = url; await im.decode(); return im;
    });
    const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return c;
  },
  toBlob(canvas, q = 0.9) { return new Promise(r => canvas.toBlob(r, 'image/jpeg', q)); },
  async fromBlob(blob) { const bmp = await createImageBitmap(blob); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0); return c; },
  rotate90(src) { const c = document.createElement('canvas'); c.width = src.height; c.height = src.width; const x = c.getContext('2d'); x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(src, 0, 0); return c; },

  /** Automatyczne wykrycie jasnego prostokąta (ekranu/slajdu): Otsu + największa spójna składowa + skrajne narożniki. */
  detect(src) {
    const W = 360, s = W / src.width, H = Math.max(1, Math.round(src.height * s));
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, W, H);
    const d = x.getImageData(0, 0, W, H).data, n = W * H, g = new Float32Array(n);
    for (let i = 0; i < n; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    const b = this.boxBlur(g, W, H, 3);
    // progi Otsu: dwuklasowy (jasny slajd) i trzyklasowy (slajd z ciemnym paskiem tytułu na ciemnym tle)
    const hist = new Float64Array(256); for (let i = 0; i < n; i++) hist[Math.min(255, b[i] | 0)]++;
    const P = new Float64Array(257), S = new Float64Array(257);
    for (let t = 0; t < 256; t++) { P[t + 1] = P[t] + hist[t]; S[t + 1] = S[t] + t * hist[t]; }
    const cls = (lo, hi) => { const w = P[hi] - P[lo]; return w ? (S[hi] - S[lo]) ** 2 / w : 0; }; // w·μ²
    let best2 = -1, t2 = 128; for (let t = 1; t < 256; t++) { const v = cls(0, t) + cls(t, 256); if (v > best2) { best2 = v; t2 = t; } }
    let best3 = -1, t1 = t2; for (let a = 1; a < 255; a += 1) for (let c = a + 1; c < 256; c += 2) { const v = cls(0, a) + cls(a, c) + cls(c, 256); if (v > best3) { best3 = v; t1 = a; } }
    const comp = (thr, isFg = (i) => b[i] > thr) => {
      const lab = new Uint8Array(n), stack = new Int32Array(n); let bestComp = null, bestSize = 0;
      for (let i = 0; i < n; i++) {
        if (lab[i] || !isFg(i)) continue;
        let sp = 0, size = 0; stack[sp++] = i; lab[i] = 1;
        let tl = [0, 0, Infinity], tr = [0, 0, -Infinity], bl = [0, 0, Infinity], br = [0, 0, -Infinity];
        while (sp) {
          const p = stack[--sp], px = p % W, py = (p / W) | 0; size++;
          const a = px + py, m = px - py;
          if (a < tl[2]) tl = [px, py, a]; if (a > br[2]) br = [px, py, a];
          if (m > tr[2]) tr = [px, py, m]; if (m < bl[2]) bl = [px, py, m];
          if (px > 0 && !lab[p - 1] && isFg(p - 1)) { lab[p - 1] = 1; stack[sp++] = p - 1; }
          if (px < W - 1 && !lab[p + 1] && isFg(p + 1)) { lab[p + 1] = 1; stack[sp++] = p + 1; }
          if (py > 0 && !lab[p - W] && isFg(p - W)) { lab[p - W] = 1; stack[sp++] = p - W; }
          if (py < H - 1 && !lab[p + W] && isFg(p + W)) { lab[p + W] = 1; stack[sp++] = p + W; }
        }
        if (size > bestSize) { bestSize = size; bestComp = [tl, tr, br, bl]; }
      }
      return { q: bestComp, size: bestSize };
    };
    // 1) tło = obszar połączony z brzegiem zdjęcia, o jasności zbliżonej do brzegu
    const border = []; for (let x = 0; x < W; x++) border.push(b[x], b[(H - 1) * W + x]); for (let y = 0; y < H; y++) border.push(b[y * W], b[y * W + W - 1]);
    border.sort((p, q) => p - q); const bm = border[border.length >> 1];
    const delta = Math.max(7, Math.min(40, (t2 - bm) * 0.1));
    const bg = new Uint8Array(n), st = new Int32Array(n); let sp = 0;
    const seed = (i) => { if (!bg[i] && b[i] < bm + delta) { bg[i] = 1; st[sp++] = i; } };
    for (let x = 0; x < W; x++) { seed(x); seed((H - 1) * W + x); } for (let y = 0; y < H; y++) { seed(y * W); seed(y * W + W - 1); }
    while (sp) { const p = st[--sp], px = p % W; if (px > 0) seed(p - 1); if (px < W - 1) seed(p + 1); if (p >= W) seed(p - W); if (p < n - W) seed(p + W); }
    const ok = (r) => r.q && r.size >= n * 0.12 && r.size <= n * 0.92;
    let r = comp(0, (i) => !bg[i]);
    // 2) jasny obszar (progi Otsu)
    if (!ok(r)) r = comp(Math.min(t1, t2));
    if (!ok(r)) r = comp(t2);
    const bestComp = r.q, bestSize = r.size;
    const inset = () => { const m = 0.04; return [[m, m], [1 - m, m], [1 - m, 1 - m], [m, 1 - m]].map(([u, v]) => [u * src.width, v * src.height]); };
    if (!bestComp || bestSize < n * 0.12) return inset();
    const q = bestComp.map(([px, py]) => [(px + 0.5) / s, (py + 0.5) / s]);
    // odrzuć zdegenerowane czworokąty
    const area = Math.abs(q.reduce((acc, p, i) => { const r = q[(i + 1) % 4]; return acc + p[0] * r[1] - r[0] * p[1]; }, 0)) / 2;
    return area < src.width * src.height * 0.1 ? inset() : q;
  },

  boxBlur(a, W, H, r) {
    const t = new Float32Array(a.length), o = new Float32Array(a.length);
    for (let y = 0; y < H; y++) { let acc = 0; const row = y * W; for (let x = -r; x <= r; x++) acc += a[row + Math.min(W - 1, Math.max(0, x))]; for (let x = 0; x < W; x++) { t[row + x] = acc / (2 * r + 1); acc += a[row + Math.min(W - 1, x + r + 1)] - a[row + Math.max(0, x - r)]; } }
    for (let x = 0; x < W; x++) { let acc = 0; for (let y = -r; y <= r; y++) acc += t[Math.min(H - 1, Math.max(0, y)) * W + x]; for (let y = 0; y < H; y++) { o[y * W + x] = acc / (2 * r + 1); acc += t[Math.min(H - 1, y + r + 1) * W + x] - t[Math.max(0, y - r) * W + x]; } }
    return o;
  },

  /** Homografia odwzorowująca prostokąt wyjściowy (0..w, 0..h) na czworokąt quad w obrazie źródłowym. */
  homography(w, h, quad) {
    const dst = [[0, 0], [w, 0], [w, h], [0, h]], A = [], B = [];
    for (let i = 0; i < 4; i++) {
      const [u, v] = dst[i], [x, y] = quad[i];
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); B.push(x);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); B.push(y);
    }
    // eliminacja Gaussa z wyborem elementu głównego
    for (let c = 0; c < 8; c++) {
      let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
      for (let r = 0; r < 8; r++) { if (r === c) continue; const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; B[r] -= f * B[c]; }
    }
    return B.map((b, i) => b / A[i][i]);
  },

  /** Prostowanie perspektywy z interpolacją dwuliniową. */
  warp(src, quad, w, h) {
    const sx = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, src.width, src.height), sd = sx.data, SW = src.width, SH = src.height;
    const out = document.createElement('canvas'); out.width = w; out.height = h;
    const ox = out.getContext('2d'), od = ox.createImageData(w, h), o = od.data;
    const [a, b, c, d, e, f, g, hh] = this.homography(w, h, quad);
    for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
      const den = g * u + hh * v + 1, X = (a * u + b * v + c) / den, Y = (d * u + e * v + f) / den;
      const x0 = Math.max(0, Math.min(SW - 2, X | 0)), y0 = Math.max(0, Math.min(SH - 2, Y | 0)), fx = Math.min(1, Math.max(0, X - x0)), fy = Math.min(1, Math.max(0, Y - y0));
      const i00 = (y0 * SW + x0) * 4, i10 = i00 + 4, i01 = i00 + SW * 4, i11 = i01 + 4, oi = (v * w + u) * 4;
      for (let k = 0; k < 3; k++) o[oi + k] = (sd[i00 + k] * (1 - fx) + sd[i10 + k] * fx) * (1 - fy) + (sd[i01 + k] * (1 - fx) + sd[i11 + k] * fx) * fy;
      o[oi + 3] = 255;
    }
    ox.putImageData(od, 0, 0);
    return out;
  },

  /** Poprawa obrazu: wyrównanie oświetlenia, biel tła, kontrast, nasycenie. */
  enhance(cv, mode) {
    if (mode === 'none') return cv;
    const W = cv.width, H = cv.height, x = cv.getContext('2d', { willReadFrequently: true }), im = x.getImageData(0, 0, W, H), d = im.data, n = W * H;
    let lum = 0; for (let i = 0; i < n; i += 7) lum += 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    lum /= Math.ceil(n / 7);
    if (mode === 'auto') mode = lum > 105 ? 'white' : 'color';
    if (mode === 'white' || mode === 'gray') {
      // tło = mocno rozmyty obraz w małej skali; dzielenie usuwa winietę i nierówne oświetlenie
      const sw = 64, sh = Math.max(1, Math.round(64 * H / W)), sc = document.createElement('canvas'); sc.width = sw; sc.height = sh;
      const scx = sc.getContext('2d', { willReadFrequently: true }); scx.drawImage(cv, 0, 0, sw, sh);
      const sd = scx.getImageData(0, 0, sw, sh).data, bg = [0, 1, 2].map(k => { const a = new Float32Array(sw * sh); for (let i = 0; i < sw * sh; i++) a[i] = sd[i * 4 + k]; return a; });
      // „maksimum lokalne” zamiast średniej, żeby tekst nie przyciemniał tła
      const dil = bg.map(a => { const o = new Float32Array(a.length); for (let y = 0; y < sh; y++) for (let xx = 0; xx < sw; xx++) { let m = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const yy = Math.min(sh - 1, Math.max(0, y + dy)), x2 = Math.min(sw - 1, Math.max(0, xx + dx)); m = Math.max(m, a[yy * sw + x2]); } o[y * sw + xx] = m; } return this.boxBlur(o, sw, sh, 3); });
      for (let y = 0; y < H; y++) {
        const fy = (y + 0.5) / H * sh - 0.5, y0 = Math.max(0, Math.min(sh - 1, Math.floor(fy))), y1 = Math.min(sh - 1, y0 + 1), ty = Math.min(1, Math.max(0, fy - y0));
        for (let xx = 0; xx < W; xx++) {
          const fx = (xx + 0.5) / W * sw - 0.5, x0 = Math.max(0, Math.min(sw - 1, Math.floor(fx))), x1 = Math.min(sw - 1, x0 + 1), tx = Math.min(1, Math.max(0, fx - x0)), i = (y * W + xx) * 4;
          for (let k = 0; k < 3; k++) {
            const B = dil[k], bgv = (B[y0 * sw + x0] * (1 - tx) + B[y0 * sw + x1] * tx) * (1 - ty) + (B[y1 * sw + x0] * (1 - tx) + B[y1 * sw + x1] * tx) * ty;
            d[i + k] = Math.min(255, d[i + k] / Math.max(30, bgv) * 248);
          }
        }
      }
    }
    // rozciągnięcie poziomów (percentyle 1% i 99,5%) + lekkie podbicie nasycenia
    const hist = [0, 1, 2].map(() => new Uint32Array(256));
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) hist[k][d[i * 4 + k] | 0]++;
    const pct = (h, p) => { let acc = 0; for (let t = 0; t < 256; t++) { acc += h[t]; if (acc >= p * n) return t; } return 255; };
    const lo = hist.map(h => pct(h, 0.01)), hi = hist.map(h => pct(h, 0.995));
    const loAll = Math.min(...lo), hiAll = Math.max(...hi); // wspólne dla kanałów: bez przekłamań kolorów
    const span = Math.max(30, hiAll - loAll), sat = mode === 'color' ? 1.25 : mode === 'white' ? 1.1 : 0;
    for (let i = 0; i < n; i++) {
      const j = i * 4; let r = (d[j] - loAll) / span * 255, gg = (d[j + 1] - loAll) / span * 255, bb = (d[j + 2] - loAll) / span * 255;
      const l = 0.299 * r + 0.587 * gg + 0.114 * bb;
      if (mode === 'gray') { r = gg = bb = l; } else { r = l + (r - l) * sat; gg = l + (gg - l) * sat; bb = l + (bb - l) * sat; }
      d[j] = r; d[j + 1] = gg; d[j + 2] = bb; // Uint8ClampedArray przycina do 0..255
    }
    x.putImageData(im, 0, 0);
    return cv;
  },
};

/* ---------- Minimalny generator PDF (strony z obrazami JPEG) ---------- */
const Pdf = {
  async build(pages) {
    const enc = new TextEncoder(), parts = [], offsets = [];
    let len = 0;
    const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (num, body) => { offsets[num] = len; push(`${num} 0 obj\n`); body(); push('\nendobj\n'); };
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    const n = pages.length, kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
    obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => push(`<< /Type /Pages /Count ${n} /Kids [${kids}] >>`));
    pages.forEach((p, i) => {
      const pn = 3 + i * 3, cn = pn + 1, im = pn + 2, PW = 960, PH = Math.round(960 * p.h / p.w * 100) / 100;
      obj(pn, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im${i} ${im} 0 R >> >> /Contents ${cn} 0 R >>`));
      const cs = `q ${PW} 0 0 ${PH} 0 0 cm /Im${i} Do Q`;
      obj(cn, () => { push(`<< /Length ${cs.length} >>\nstream\n`); push(cs); push('\nendstream'); });
      obj(im, () => { push(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`); push(p.jpeg); push('\nendstream'); });
    });
    const total = 3 + n * 3, xref = len;
    push(`xref\n0 ${total}\n0000000000 65535 f \n`);
    for (let i = 1; i < total; i++) push(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
    push(`trailer\n<< /Size ${total} /Root 1 0 R /Info << /Producer (Korki Studio) >> >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(len); let o = 0; for (const b of parts) { out.set(b, o); o += b.length; }
    return out;
  },
};

/* ---------- Interfejs ---------- */
const Slides = {
  items: [], cur: -1, drag: -1,
  aspects: { '16:9': 16 / 9, '4:3': 4 / 3, 'A4': 297 / 210, 'auto': 0 },

  init() {
    $('#tabSlides').innerHTML = `
      <div class="sl-bar">
        <button id="slAdd">🖼 Dodaj zdjęcia</button>
        <button id="slCam">📷 Aparat</button>
        <span class="sep"></span>
        <label>Proporcje <select id="slAspect"><option value="16:9">16:9</option><option value="4:3">4:3</option><option value="A4">A4 poziomo</option><option value="auto">jak na zdjęciu</option></select></label>
        <label>Poprawa <select id="slMode"><option value="auto">automatyczna</option><option value="white">białe tło (slajd/tablica)</option><option value="color">kolory i kontrast</option><option value="gray">skala szarości</option><option value="none">bez zmian</option></select></label>
        <button id="slDetect" title="Wykryj krawędzie slajdu ponownie">⌖ Wykryj</button>
        <button id="slFull" title="Cały kadr (bez przycinania)">⛶ Cały kadr</button>
        <button id="slRot" title="Obróć o 90°">⟳ 90°</button>
        <span class="sep"></span>
        <button id="slPdf" class="primary">⤓ Zapisz PDF</button>
        <button id="slDoc" title="Wstaw slajdy do pracy jako rysunki">→ dokument</button>
        <span id="slInfo" class="muted small"></span>
        <input type="file" id="slFiles" accept="image/*" multiple hidden>
        <input type="file" id="slCamIn" accept="image/*" capture="environment" hidden>
      </div>
      <div class="sl-main">
        <div class="sl-thumbs" id="slThumbs"></div>
        <div class="sl-edit"><div class="sl-cap muted small">Zdjęcie — przeciągnij narożniki na rogi slajdu</div><canvas id="slCanvas"></canvas></div>
        <div class="sl-prev"><div class="sl-cap muted small">Gotowy slajd</div><canvas id="slPreview"></canvas></div>
      </div>`;
    $('#slAdd').onclick = () => $('#slFiles').click();
    $('#slCam').onclick = () => $('#slCamIn').click();
    $('#slFiles').onchange = e => this.addFiles(e.target.files);
    $('#slCamIn').onchange = e => this.addFiles(e.target.files);
    $('#slAspect').onchange = () => this.setOpt('aspect', $('#slAspect').value);
    $('#slMode').onchange = () => this.setOpt('mode', $('#slMode').value);
    $('#slDetect').onclick = () => { const it = this.items[this.cur]; if (!it) return; it.quad = Img.detect(it.src); this.changed(); };
    $('#slFull').onclick = () => { const it = this.items[this.cur]; if (!it) return; const w = it.src.width, h = it.src.height; it.quad = [[0, 0], [w, 0], [w, h], [0, h]]; this.changed(); };
    $('#slRot').onclick = () => { const it = this.items[this.cur]; if (!it) return; it.src = Img.rotate90(it.src); it.quad = Img.detect(it.src); it.dirtySrc = true; this.changed(); };
    $('#slPdf').onclick = () => this.exportPdf();
    $('#slDoc').onclick = () => this.toDoc();
    const cv = $('#slCanvas');
    cv.addEventListener('pointerdown', e => this.pDown(e));
    cv.addEventListener('pointermove', e => this.pMove(e));
    ['pointerup', 'pointercancel'].forEach(t => cv.addEventListener(t, () => { if (this.drag >= 0) { this.drag = -1; this.changed(); } }));
    new ResizeObserver(() => { this.drawEdit(); this.drawPreview(); }).observe($('#tabSlides'));
    this.restore();
  },

  async restore() {
    const recs = (await SlideDB.all()) || [];
    recs.sort((a, b) => a.order - b.order);
    for (const r of recs) { try { this.items.push({ id: r.id, src: await Img.fromBlob(r.blob), quad: r.quad, aspect: r.aspect, mode: r.mode }); } catch (e) { } }
    if (this.items.length) { this.cur = 0; this.select(0); }
    this.drawThumbs();
  },
  async persist(it) {
    if (!it.blob || it.dirtySrc) { it.blob = await Img.toBlob(it.src, 0.92); it.dirtySrc = false; }
    SlideDB.put({ id: it.id, blob: it.blob, quad: it.quad, aspect: it.aspect, mode: it.mode, order: this.items.indexOf(it) });
  },
  persistOrder() { this.items.forEach(it => this.persist(it)); },

  async addFiles(files) {
    const list = [...files]; if (!list.length) return;
    $('#slInfo').textContent = `Wczytuję ${list.length}…`;
    for (const f of list) {
      try {
        const src = await Img.fromFile(f);
        const it = { id: Date.now() + '-' + Math.random().toString(36).slice(2, 7), src, quad: Img.detect(src), aspect: $('#slAspect').value, mode: $('#slMode').value };
        this.items.push(it); await this.persist(it);
      } catch (e) { App.toast('Nie udało się wczytać: ' + f.name); }
    }
    $('#slFiles').value = ''; $('#slCamIn').value = '';
    this.select(this.items.length - list.length >= 0 ? this.items.length - list.length : 0);
    $('#slInfo').textContent = '';
  },

  setOpt(k, v) { const it = this.items[this.cur]; if (!it) return; it[k] = v; this.changed(); },
  select(i) {
    this.cur = i; const it = this.items[i];
    if (it) { $('#slAspect').value = it.aspect; $('#slMode').value = it.mode; }
    this.drawThumbs(); this.drawEdit(); this.changed(true);
  },
  changed(noPersist) {
    const it = this.items[this.cur]; if (!it) { this.drawEdit(); this.drawPreview(); return; }
    it.out = null; this.drawEdit();
    clearTimeout(this._t); this._t = setTimeout(() => { this.render(it); this.drawPreview(); this.drawThumbs(); if (!noPersist) this.persist(it); }, 60);
  },

  /** Wymiary slajdu wyjściowego. */
  outSize(it, maxW = 1920) {
    let a = this.aspects[it.aspect];
    if (!a) { const q = it.quad, w = (Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) + Math.hypot(q[2][0] - q[3][0], q[2][1] - q[3][1])) / 2, h = (Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]) + Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1])) / 2; a = w / Math.max(1, h); }
    const w = a >= 1 ? maxW : Math.round(maxW * a);
    return [Math.round(w), Math.round(w / a)];
  },
  render(it, maxW = 1280) {
    if (it.out && it.outW === maxW) return it.out;
    const [w, h] = this.outSize(it, maxW);
    it.out = Img.enhance(Img.warp(it.src, it.quad, w, h), it.mode); it.outW = maxW;
    return it.out;
  },

  /* ---- rysowanie ---- */
  fit(cv, w, h) {
    const box = cv.parentElement.getBoundingClientRect(), cap = cv.previousElementSibling?.offsetHeight || 0;
    const bw = Math.max(50, box.width - 8), bh = Math.max(50, box.height - cap - 8), s = Math.min(bw / w, bh / h);
    const dpr = devicePixelRatio || 1; cv.style.width = w * s + 'px'; cv.style.height = h * s + 'px'; cv.width = w * s * dpr; cv.height = h * s * dpr;
    return { s, dpr };
  },
  drawEdit() {
    const cv = $('#slCanvas'), it = this.items[this.cur];
    if (!it) { const x = cv.getContext('2d'); cv.width = 10; cv.height = 10; x.clearRect(0, 0, 10, 10); cv.style.width = cv.style.height = '0px'; $('#slThumbs').classList.toggle('empty', true); return; }
    const { s, dpr } = this.fit(cv, it.src.width, it.src.height); this.view = s;
    const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.drawImage(it.src, 0, 0, it.src.width * s, it.src.height * s);
    const q = it.quad.map(([a, b]) => [a * s, b * s]);
    x.fillStyle = 'rgba(0,0,0,.45)'; x.beginPath(); x.rect(0, 0, it.src.width * s, it.src.height * s);
    x.moveTo(q[0][0], q[0][1]); for (let i = 3; i >= 0; i--) x.lineTo(q[i][0], q[i][1]); x.closePath(); x.fill('evenodd');
    x.strokeStyle = '#4f9cf9'; x.lineWidth = 2; x.beginPath(); q.forEach((p, i) => i ? x.lineTo(...p) : x.moveTo(...p)); x.closePath(); x.stroke();
    const R = matchMedia('(pointer: coarse)').matches ? 15 : 9;
    q.forEach((p, i) => { x.fillStyle = i === this.drag ? '#3ccf91' : '#4f9cf9'; x.beginPath(); x.arc(p[0], p[1], R, 0, 7); x.fill(); x.strokeStyle = '#fff'; x.lineWidth = 2; x.stroke(); });
    // lupa przy przeciąganiu narożnika
    if (this.drag >= 0) {
      const [px, py] = it.quad[this.drag], Z = 3, L = 110, lx = q[this.drag][0] > it.src.width * s / 2 ? 8 : it.src.width * s - L - 8;
      x.save(); x.beginPath(); x.rect(lx, 8, L, L); x.clip();
      const S = L / (Z * s); x.drawImage(it.src, px - S / 2, py - S / 2, S, S, lx, 8, L, L);
      x.strokeStyle = '#3ccf91'; x.beginPath(); x.moveTo(lx + L / 2, 8); x.lineTo(lx + L / 2, 8 + L); x.moveTo(lx, 8 + L / 2); x.lineTo(lx + L, 8 + L / 2); x.stroke();
      x.restore(); x.strokeStyle = '#fff'; x.strokeRect(lx, 8, L, L);
    }
  },
  drawPreview() {
    const cv = $('#slPreview'), it = this.items[this.cur];
    if (!it || !it.out) { cv.style.width = cv.style.height = '0px'; return; }
    const { s, dpr } = this.fit(cv, it.out.width, it.out.height);
    const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.drawImage(it.out, 0, 0, it.out.width * s, it.out.height * s);
  },
  drawThumbs() {
    const box = $('#slThumbs');
    box.classList.toggle('empty', !this.items.length);
    if (!this.items.length) { box.innerHTML = '<div class="muted small sl-empty">Dodaj zdjęcia slajdów (z galerii lub aparatem). Narożniki slajdu wykryją się same — w razie potrzeby popraw je, przeciągając kółka. Potem „Zapisz PDF”.</div>'; return; }
    box.innerHTML = this.items.map((it, i) => `<div class="sl-th ${i === this.cur ? 'on' : ''}" data-i="${i}"><canvas width="160" height="90"></canvas><div class="sl-tb"><span>${i + 1}</span><button data-a="up" title="Wyżej">↑</button><button data-a="down" title="Niżej">↓</button><button data-a="del" title="Usuń">✕</button></div></div>`).join('')
      + `<div class="muted small" style="padding:4px">${this.items.length} slajd(y)</div>`;
    $$('.sl-th', box).forEach((el, i) => {
      const it = this.items[i], c = el.querySelector('canvas'), x = c.getContext('2d'), im = it.out || it.src;
      const s = Math.min(160 / im.width, 90 / im.height); x.fillStyle = '#000'; x.fillRect(0, 0, 160, 90); x.drawImage(im, (160 - im.width * s) / 2, (90 - im.height * s) / 2, im.width * s, im.height * s);
    });
    box.onclick = e => {
      const th = e.target.closest('.sl-th'); if (!th) return; const i = +th.dataset.i, a = e.target.dataset.a;
      if (a === 'del') { SlideDB.del(this.items[i].id); this.items.splice(i, 1); this.cur = Math.min(this.cur, this.items.length - 1); this.persistOrder(); return this.select(this.cur); }
      if (a === 'up' && i > 0) { [this.items[i - 1], this.items[i]] = [this.items[i], this.items[i - 1]]; this.persistOrder(); return this.select(i - 1); }
      if (a === 'down' && i < this.items.length - 1) { [this.items[i + 1], this.items[i]] = [this.items[i], this.items[i + 1]]; this.persistOrder(); return this.select(i + 1); }
      if (!a) this.select(i);
    };
  },

  /* ---- przeciąganie narożników (mysz i dotyk) ---- */
  pos(e) { const r = $('#slCanvas').getBoundingClientRect(); return [(e.clientX - r.left) / this.view, (e.clientY - r.top) / this.view]; },
  pDown(e) {
    const it = this.items[this.cur]; if (!it) return;
    const [px, py] = this.pos(e), R = (matchMedia('(pointer: coarse)').matches ? 34 : 20) / this.view;
    let best = -1, bd = Infinity; it.quad.forEach(([x, y], i) => { const d = Math.hypot(x - px, y - py); if (d < bd) { bd = d; best = i; } });
    if (bd > R * 2.5) return;
    this.drag = best; e.target.setPointerCapture(e.pointerId); e.preventDefault(); this.drawEdit();
  },
  pMove(e) {
    if (this.drag < 0) return; const it = this.items[this.cur]; const [px, py] = this.pos(e);
    it.quad[this.drag] = [Math.max(0, Math.min(it.src.width, px)), Math.max(0, Math.min(it.src.height, py))];
    this.drawEdit();
  },

  /* ---- eksport ---- */
  async exportPdf() {
    if (!this.items.length) return App.toast('Najpierw dodaj zdjęcia slajdów');
    $('#slInfo').textContent = 'Tworzę PDF…'; await new Promise(r => setTimeout(r, 30));
    const pages = [];
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i]; $('#slInfo').textContent = `Slajd ${i + 1}/${this.items.length}…`; await new Promise(r => setTimeout(r, 0));
      const [w, h] = this.outSize(it, 1920), c = Img.enhance(Img.warp(it.src, it.quad, w, h), it.mode);
      const jpeg = new Uint8Array(await (await Img.toBlob(c, 0.9)).arrayBuffer());
      pages.push({ jpeg, w, h });
    }
    const pdf = await Pdf.build(pages);
    const name = `slajdy-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.pdf`;
    await App.exportBinary(name, pdf, 'application/pdf');
    $('#slInfo').textContent = `PDF: ${pages.length} str., ${(pdf.length / 1048576).toFixed(1)} MB`;
  },
  toDoc() {
    if (!this.items.length) return App.toast('Najpierw dodaj zdjęcia slajdów');
    this.items.forEach((it, i) => { const c = this.render(it); Editor.insertFigure(c.toDataURL('image/jpeg', 0.85), 'Slajd ' + (i + 1)); });
    App.toast('Wstawiono ' + this.items.length + ' slajd(ów) do dokumentu');
  },
};
