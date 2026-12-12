// Wykresy z danych arkusza (canvas, bez zewnętrznych bibliotek).
'use strict';
const Chart = {
  palette: ['#4f9cf9', '#3ccf91', '#f2b84b', '#ef5b5b', '#b07cf7', '#3cc8d8', '#f07cc0'],
  init() {
    this.cv = $('#chart');
    $('#chartRange').value = $('#chartRange').value || 'A1:B21';
    ['chartType', 'chartRange', 'chartTitle'].forEach(id => $('#' + id).addEventListener('input', () => { this.draw(); App.markDirty(); }));
    $('#chartFromSel').onclick = () => { $('#chartRange').value = Sheet.selectionRef(); this.draw(); App.markDirty(); };
    $('#chartPng').onclick = () => {
      const url = this.toDataURL(); const a = document.createElement('a'); a.href = url; a.download = ($('#chartTitle').value || 'wykres') + '.png'; a.click();
    };
    new ResizeObserver(() => this.draw()).observe(this.cv.parentElement);
    this.draw();
  },
  schedule() { clearTimeout(this._t); this._t = setTimeout(() => this.draw(), 200); },
  data() {
    const v = Sheet.rangeValues($('#chartRange').value || ''); if (!v || !v.length) return null;
    let header = null;
    if (v[0].some(x => typeof x === 'string' && x !== '') && v.length > 1) header = v.shift().map(String);
    const ncol = v[0].length;
    const xs = v.map(r => r[0]);
    const xNumeric = xs.every(x => typeof x === 'number');
    const series = [];
    for (let c = ncol === 1 ? 0 : 1; c < ncol; c++) series.push({ name: header ? header[c] : 'Seria ' + c, ys: v.map(r => typeof r[c] === 'number' ? r[c] : NaN) });
    return { xs: ncol === 1 ? v.map((_, i) => i + 1) : xs, xNumeric: ncol === 1 || xNumeric, xName: header && ncol > 1 ? header[0] : '', series };
  },
  /** Rysuje do dowolnego canvasa (także do eksportu w wysokiej rozdzielczości). */
  render(cv, w, h, scale, print) {
    const ctx = cv.getContext('2d'); cv.width = w * scale; cv.height = h * scale; ctx.scale(scale, scale);
    const light = print || document.body.classList.contains('light');
    const fg = light ? '#222' : '#dfe4ec', grid = light ? '#ddd' : '#2b3340';
    ctx.fillStyle = print ? '#fff' : (light ? '#f8f9fb' : '#181d26'); ctx.fillRect(0, 0, w, h);
    const d = this.data(); ctx.font = '12px "Segoe UI",sans-serif'; ctx.fillStyle = fg;
    if (!d || !d.series.length) { ctx.fillText('Podaj zakres danych (np. A1:C21) lub zaznacz go w arkuszu i kliknij „⇠ zaznaczenie”.', 14, 24); return; }
    const type = $('#chartType').value, title = $('#chartTitle').value;
    const L = 58, R = 16, T = title ? 34 : 18, B = 46 + (d.series.length > 1 ? 18 : 0);
    const all = d.series.flatMap(s => s.ys).filter(isFinite);
    let ymin = Math.min(0, ...all), ymax = Math.max(...all); if (ymax === ymin) ymax = ymin + 1;
    const nice = (r) => { const p = 10 ** Math.floor(Math.log10(r)); const f = r / p; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p; };
    const ystep = nice((ymax - ymin) / 6); ymax = Math.ceil(ymax / ystep) * ystep; ymin = Math.floor(ymin / ystep) * ystep;
    const xsNum = d.xNumeric && type !== 'bar';
    let xmin = 0, xmax = d.xs.length - 1;
    if (xsNum) { const xv = d.xs.filter(isFinite); xmin = Math.min(...xv); xmax = Math.max(...xv); if (xmax === xmin) xmax++; }
    const pw = w - L - R, ph = h - T - B;
    const X = (i) => xsNum ? L + (d.xs[i] - xmin) / (xmax - xmin) * pw : L + (type === 'bar' ? (i + 0.5) / d.xs.length : (d.xs.length > 1 ? i / (d.xs.length - 1) : 0.5)) * pw;
    const Y = (v) => T + ph - (v - ymin) / (ymax - ymin) * ph;
    if (title) { ctx.font = 'bold 13px "Segoe UI",sans-serif'; ctx.textAlign = 'center'; ctx.fillText(title, w / 2, 20); }
    ctx.font = '11px "Segoe UI",sans-serif'; ctx.textAlign = 'right'; ctx.strokeStyle = grid; ctx.lineWidth = 1;
    for (let v = ymin; v <= ymax + 1e-9; v += ystep) { const y = Y(v); ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke(); ctx.fillText(Sheet.fmt(+v.toPrecision(6)), L - 6, y + 4); }
    ctx.textAlign = 'center';
    const every = Math.ceil(d.xs.length / Math.max(2, pw / 60));
    if (xsNum) { const xs = nice((xmax - xmin) / 6); for (let v = Math.ceil(xmin / xs) * xs; v <= xmax + 1e-9; v += xs) { const x = L + (v - xmin) / (xmax - xmin) * pw; ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, T + ph); ctx.stroke(); ctx.fillText(Sheet.fmt(+v.toPrecision(6)), x, T + ph + 15); } }
    else d.xs.forEach((x, i) => { if (i % every === 0) ctx.fillText(String(x), X(i), T + ph + 15); });
    ctx.strokeStyle = fg; ctx.beginPath(); ctx.moveTo(L, T); ctx.lineTo(L, T + ph); ctx.lineTo(L + pw, T + ph); ctx.stroke();
    if (d.xName) ctx.fillText(d.xName, L + pw / 2, T + ph + 31);
    const bw = pw / d.xs.length * 0.8 / d.series.length;
    d.series.forEach((s, si) => {
      const col = this.palette[si % this.palette.length]; ctx.strokeStyle = ctx.fillStyle = col; ctx.lineWidth = 2;
      if (type === 'bar') s.ys.forEach((v, i) => { if (!isFinite(v)) return; const x = X(i) - pw / d.xs.length * 0.4 + si * bw; ctx.fillRect(x, Y(Math.max(v, 0)), bw - 1, Math.abs(Y(v) - Y(0))); });
      else {
        if (type === 'line') { ctx.beginPath(); let pen = false; s.ys.forEach((v, i) => { if (!isFinite(v) || !isFinite(X(i))) { pen = false; return; } pen ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v)); pen = true; }); ctx.stroke(); }
        s.ys.forEach((v, i) => { if (isFinite(v) && isFinite(X(i))) { ctx.beginPath(); ctx.arc(X(i), Y(v), type === 'scatter' ? 3.5 : 2.5, 0, 7); ctx.fill(); } });
      }
    });
    // legenda
    ctx.textAlign = 'left'; ctx.font = '11px "Segoe UI",sans-serif';
    let lx = L; const ly = h - 10;
    if (d.series.length > 1 || !d.xName) d.series.forEach((s, si) => { ctx.fillStyle = this.palette[si % 7]; ctx.fillRect(lx, ly - 8, 10, 10); ctx.fillStyle = fg; ctx.fillText(s.name, lx + 14, ly + 1); lx += ctx.measureText(s.name).width + 32; });
    else { ctx.save(); ctx.translate(14, T + ph / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillStyle = fg; ctx.fillText(d.series[0].name, 0, 0); ctx.restore(); }
  },
  draw() {
    const p = this.cv.parentElement.getBoundingClientRect(); if (!p.width) return;
    this.cv.style.width = p.width + 'px'; this.cv.style.height = p.height + 'px';
    this.render(this.cv, p.width, p.height, devicePixelRatio || 1, false);
  },
  /** Obraz do dokumentu/eksportu: białe tło, 2× rozdzielczość. */
  toDataURL() { const c = document.createElement('canvas'); this.render(c, 800, 420, 2, true); return c.toDataURL('image/png'); },
};
App.modules.chart = {
  serialize: () => ({ type: $('#chartType').value, range: $('#chartRange').value, title: $('#chartTitle').value }),
  load: (o) => { $('#chartType').value = o.type || 'line'; $('#chartRange').value = o.range || ''; $('#chartTitle').value = o.title || ''; Chart.draw(); },
};
