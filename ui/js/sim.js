// Interfejs symulatora ruchu. Obliczenia wykonuje rdzeń w Rust (src-tauri/src/sim.rs).
'use strict';
const Sim = {
  params: [
    // [klucz, etykieta, min, max, krok, scenariusz (all/ring/signal/bn)]
    ['roadLength', 'Długość drogi [m]', 300, 5000, 50, 'all'],
    ['vehicles', 'Liczba pojazdów', 5, 200, 1, 'ring'],
    ['inflowVph', 'Dopływ [poj/h]', 100, 2400, 50, 'signal'],
    ['signalPos', 'Linia zatrzymania [m]', 50, 4900, 10, 'signal'],
    ['cycleS', 'Cykl sygnalizacji [s]', 30, 180, 5, 'signal'],
    ['greenS', 'Czas zielony [s]', 5, 150, 1, 'signal'],
    ['desiredSpeedKmh', 'Prędkość pożądana v₀ [km/h]', 10, 130, 1, 'all'],
    ['timeHeadway', 'Czas następowania T [s]', 0.5, 3, 0.1, 'all'],
    ['maxAccel', 'Przyspieszenie a [m/s²]', 0.2, 3, 0.05, 'all'],
    ['comfortDecel', 'Opóźnienie b [m/s²]', 0.5, 4, 0.1, 'all'],
    ['minGap', 'Odstęp minimalny s₀ [m]', 0.5, 5, 0.1, 'all'],
    ['driverSpreadPct', 'Zróżnicowanie kierowców [%]', 0, 30, 1, 'all'],
    ['bottleneckStart', 'Wąskie gardło: od [m]', 0, 5000, 10, 'bn'],
    ['bottleneckEnd', 'Wąskie gardło: do [m]', 0, 5000, 10, 'bn'],
    ['bottleneckSpeedKmh', 'Wąskie gardło: v maks. [km/h]', 5, 100, 1, 'bn'],
  ],
  cfg: {
    scenario: 'ring', roadLength: 1000, vehicles: 50, desiredSpeedKmh: 50, timeHeadway: 1.5, maxAccel: 0.7, comfortDecel: 1.5,
    minGap: 2, driverSpreadPct: 10, inflowVph: 900, signalPos: 700, cycleS: 90, greenS: 45,
    bottleneckEnabled: false, bottleneckStart: 400, bottleneckEnd: 500, bottleneckSpeedKmh: 20, seed: 42,
  },
  running: false, snap: null, history: [], dt: 0.1,

  init() {
    this.cv = $('#simCanvas'); this.st = $('#simSpark');
    this.stBuf = document.createElement('canvas');
    $('#simScenario').onchange = e => { this.cfg.scenario = e.target.value; this.buildParams(); this.reset(); };
    $('#simPlay').onclick = () => this.toggle();
    $('#simReset').onclick = () => this.reset();
    $('#simToSheet').onclick = () => this.toSheet();
    $('#simFd').onclick = () => this.fundamental();
    $('#simFigure').onclick = () => {
      const c = document.createElement('canvas'); c.width = this.cv.width; c.height = this.cv.height + this.st.height;
      const x = c.getContext('2d'); x.drawImage(this.cv, 0, 0); x.drawImage(this.st, 0, this.cv.height);
      Editor.insertFigure(c.toDataURL('image/png'), this.cfg.scenario === 'ring' ? 'Symulacja IDM na drodze okrężnej (u góry) i diagram czasoprzestrzenny (u dołu)' : 'Symulacja IDM odcinka z sygnalizacją świetlną i diagram czasoprzestrzenny');
    };
    this.buildParams();
    new ResizeObserver(() => this.resize()).observe(this.cv.parentElement);
    if (!App.isTauri) {
      $('#simNote').innerHTML = '⚠ Symulator liczy w rdzeniu Rust — uruchom aplikację desktopową (<code>cargo tauri dev</code>), aby go użyć.';
      ['simPlay', 'simReset', 'simToSheet', 'simFd'].forEach(id => $('#' + id).disabled = true);
    } else this.reset();
    this.resize();
  },

  buildParams() {
    const sc = this.cfg.scenario, box = $('#simParams');
    let h = '';
    for (const [k, label, min, max, step, sce] of this.params) {
      if (sce !== 'all' && sce !== sc && !(sce === 'bn' && this.cfg.bottleneckEnabled)) continue;
      h += `<label>${label}<span class="val" id="v_${k}">${this.cfg[k]}</span><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${this.cfg[k]}"></label>`;
    }
    h += `<label class="chk"><input type="checkbox" id="bnChk" ${this.cfg.bottleneckEnabled ? 'checked' : ''}> Strefa ograniczenia prędkości (wąskie gardło)</label>`;
    box.innerHTML = h;
    $$('input[type=range]', box).forEach(inp => inp.addEventListener('input', () => {
      this.cfg[inp.dataset.k] = +inp.value; $('#v_' + inp.dataset.k).textContent = inp.value;
      clearTimeout(this._rt); this._rt = setTimeout(() => this.reset(true), 250); App.markDirty();
    }));
    $('#bnChk').onchange = e => { this.cfg.bottleneckEnabled = e.target.checked; this.buildParams(); this.reset(true); };
  },

  async reset(keepRunning) {
    if (!App.isTauri) return;
    this.snap = await App.invoke('sim_reset', { cfg: this.cfg });
    this.history = []; this.lastSample = -1;
    const b = this.stBuf.getContext('2d'); b.clearRect(0, 0, this.stBuf.width, this.stBuf.height);
    if (!keepRunning && this.running) this.toggle();
    this.drawAll();
  },

  toggle() {
    this.running = !this.running;
    $('#simPlay').textContent = this.running ? '⏸ Pauza' : '▶ Start';
    if (this.running) { this.last = performance.now(); this.owed = 0; this.loop(); }
  },

  async loop() {
    if (!this.running) return;
    const now = performance.now(), real = Math.min((now - this.last) / 1000, 0.1); this.last = now;
    this.owed += real * +$('#simSpeed').value;
    const steps = Math.floor(this.owed / this.dt);
    if (steps > 0) {
      this.owed -= steps * this.dt;
      try { this.snap = await App.invoke('sim_step', { steps, dt: this.dt }); } catch (e) { console.error(e); }
      this.sample(); this.drawAll();
    }
    requestAnimationFrame(() => this.loop());
  },

  sample() {
    const s = this.snap; if (!s) return;
    const sec = Math.floor(s.t);
    if (sec === this.lastSample) return;
    this.lastSample = sec;
    const st = s.stats;
    this.history.push({ t: sec, v: st.meanSpeedKmh, k: st.densityVpkm, q: st.flowVph, stopped: st.stopped, thr: st.throughput, delay: st.meanDelayS, tt: st.meanTravelTimeS });
    if (this.history.length > 7200) this.history.shift();
    this.spaceTimeColumn();
  },

  resize() {
    const r = this.cv.parentElement.getBoundingClientRect(); if (!r.width) return;
    const dpr = devicePixelRatio || 1;
    const sh = Math.max(80, Math.round(r.height * 0.38));
    this.st.style.height = sh + 'px';
    this.cv.width = r.width * dpr; this.cv.height = Math.max(50, r.height - sh) * dpr;
    const old = this.stBuf.width ? this.stBuf : null;
    const nb = document.createElement('canvas'); nb.width = Math.floor(r.width); nb.height = sh - 18;
    if (old) nb.getContext('2d').drawImage(old, nb.width - old.width, 0, old.width, nb.height);
    this.stBuf = nb;
    this.st.width = r.width * dpr; this.st.height = sh * dpr;
    this.drawAll();
  },

  speedColor(v, v0) {
    const f = Math.max(0, Math.min(1, v / v0));
    // czerwony (stoi) → żółty → zielony (swobodnie)
    const h = f * 120; return `hsl(${h},85%,${document.body.classList.contains('light') ? 42 : 55}%)`;
  },

  drawAll() { this.drawRoad(); this.drawSpaceTime(); this.drawStats(); },

  drawRoad() {
    const c = this.cv, x = c.getContext('2d'), dpr = devicePixelRatio || 1, W = c.width / dpr, H = c.height / dpr;
    x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
    const s = this.snap, light = document.body.classList.contains('light');
    const road = light ? '#9aa3ae' : '#39404b', fg = light ? '#222' : '#dfe4ec';
    if (!s) { x.fillStyle = fg; x.font = '13px sans-serif'; x.fillText('Symulator gotowy po uruchomieniu aplikacji desktopowej.', 16, 28); return; }
    const L = s.roadLength, v0 = this.cfg.desiredSpeedKmh / 3.6;
    x.font = '12px "Segoe UI",sans-serif'; x.fillStyle = fg;
    x.fillText(`t = ${s.t.toFixed(0)} s`, 10, 18);
    if (s.scenario === 'ring') {
      const cx = W / 2, cy = H / 2, R = Math.max(20, Math.min(W, H) / 2 - 26);
      x.lineWidth = 18; x.strokeStyle = road; x.beginPath(); x.arc(cx, cy, R, 0, 7); x.stroke();
      if (this.cfg.bottleneckEnabled) { x.strokeStyle = 'rgba(242,184,75,.35)'; x.beginPath(); x.arc(cx, cy, R, this.cfg.bottleneckStart / L * 2 * Math.PI - Math.PI / 2, this.cfg.bottleneckEnd / L * 2 * Math.PI - Math.PI / 2); x.stroke(); }
      x.lineWidth = 1; x.setLineDash([6, 8]); x.strokeStyle = light ? '#fff' : '#6b7380'; x.beginPath(); x.arc(cx, cy, R, 0, 7); x.stroke(); x.setLineDash([]);
      for (const v of s.vehicles) {
        const a = v.x / L * 2 * Math.PI - Math.PI / 2;
        x.save(); x.translate(cx + R * Math.cos(a), cy + R * Math.sin(a)); x.rotate(a + Math.PI / 2);
        const len = Math.max(4, 5 / L * 2 * Math.PI * R);
        x.fillStyle = this.speedColor(v.v, v0); x.fillRect(-len / 2, -5, len, 10); x.restore();
      }
      x.fillStyle = fg; x.textAlign = 'center'; x.fillText(`${s.vehicles.length} poj. · ${L} m`, cx, cy - 4);
      x.fillStyle = light ? '#555' : '#9aa3ae'; x.fillText('detektor ▲ u góry', cx, cy + 14); x.textAlign = 'left';
    } else {
      const m = 30, y = H / 2, w = W - 2 * m, X = (p) => m + p / L * w;
      x.fillStyle = road; x.fillRect(m, y - 12, w, 24);
      if (this.cfg.bottleneckEnabled) { x.fillStyle = 'rgba(242,184,75,.35)'; x.fillRect(X(this.cfg.bottleneckStart), y - 12, X(this.cfg.bottleneckEnd) - X(this.cfg.bottleneckStart), 24); }
      const sx = X(s.signalPos);
      x.fillStyle = s.lightGreen ? '#3ccf91' : '#ef5b5b'; x.fillRect(sx - 1.5, y - 22, 3, 44);
      x.beginPath(); x.arc(sx, y - 30, 7, 0, 7); x.fill();
      for (const v of s.vehicles) { x.fillStyle = this.speedColor(v.v, v0); x.fillRect(X(v.x) - Math.max(3, 5 / L * w), y - 6, Math.max(3, 5 / L * w), 12); }
      x.fillStyle = fg; x.fillText('wjazd →', m, y + 32); x.textAlign = 'right'; x.fillText('→ wyjazd', W - m, y + 32); x.textAlign = 'left';
      x.fillText(`cykl ${this.cfg.cycleS} s · zielone ${this.cfg.greenS} s`, sx - 40, y - 44);
    }
    // legenda prędkości
    const gx = W - 130; for (let i = 0; i < 100; i++) { x.fillStyle = this.speedColor(i / 100 * v0, v0); x.fillRect(gx + i, 8, 1, 8); }
    x.fillStyle = fg; x.font = '10px sans-serif'; x.fillText('0', gx - 8, 16); x.fillText(this.cfg.desiredSpeedKmh + ' km/h', gx + 103, 16);
  },

  /** Diagram czasoprzestrzenny: każda sekunda symulacji to jedna kolumna pikseli. */
  spaceTimeColumn() {
    const b = this.stBuf, x = b.getContext('2d'), s = this.snap; if (!b.width || !s) return;
    x.drawImage(b, -1, 0);
    x.clearRect(b.width - 1, 0, 1, b.height);
    const v0 = this.cfg.desiredSpeedKmh / 3.6;
    for (const v of s.vehicles) { x.fillStyle = this.speedColor(v.v, v0); x.fillRect(b.width - 1, b.height - 1 - v.x / s.roadLength * (b.height - 1), 1, 2); }
  },
  drawSpaceTime() {
    const c = this.st, x = c.getContext('2d'), dpr = devicePixelRatio || 1, W = c.width / dpr, H = c.height / dpr;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const light = document.body.classList.contains('light');
    x.fillStyle = light ? '#fff' : '#0c1016'; x.fillRect(0, 0, W, H);
    x.imageSmoothingEnabled = false; x.drawImage(this.stBuf, 0, 0);
    x.fillStyle = light ? '#555' : '#8a94a6'; x.font = '10px sans-serif';
    x.fillText(`Diagram czasoprzestrzenny x(t) — ostatnie ${Math.floor(W)} s, kolor = prędkość`, 6, H - 5);
    // mini‑wykres średniej prędkości
    const hs = this.history.slice(-Math.floor(W)); if (hs.length < 2) return;
    x.strokeStyle = '#4f9cf9'; x.lineWidth = 1.5; x.beginPath();
    hs.forEach((p, i) => { const px = W - hs.length + i, py = (H - 18) - p.v / this.cfg.desiredSpeedKmh * (H - 24); i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.stroke();
    x.fillStyle = '#4f9cf9'; x.textAlign = 'right'; x.fillText('— v śr. [km/h]', W - 6, H - 5); x.textAlign = 'left';
  },

  drawStats() {
    const s = this.snap; if (!s) return; const t = s.stats, sig = s.scenario === 'signal';
    const rows = [
      ['Prędkość średnia', t.meanSpeedKmh.toFixed(1) + ' km/h'],
      ['Gęstość k', t.densityVpkm.toFixed(1) + ' poj/km'],
      ['Natężenie q = k·v', t.flowVph.toFixed(0) + ' poj/h'],
      ['Stojące (v<5 km/h)', t.stopped + ' poj'],
      [sig ? 'Wyjechało' : 'Przejazdy detektora', t.throughput + ' poj'],
    ];
    if (sig) rows.push(['Śr. czas przejazdu', t.meanTravelTimeS.toFixed(1) + ' s'], ['Śr. strata czasu', t.meanDelayS.toFixed(1) + ' s/poj'], ['LOS (HCM, wg straty)', Tools.los(t.meanDelayS)]);
    $('#simStats').innerHTML = rows.map(([a, b]) => `<span>${a}</span><b>${b}</b>`).join('');
  },

  toSheet() {
    if (!this.history.length) return App.toast('Uruchom najpierw symulację');
    const sig = this.cfg.scenario === 'signal';
    const rows = [['t [s]', 'v śr. [km/h]', 'k [poj/km]', 'q [poj/h]', 'stojące [poj]', 'przejazdy [poj]'].concat(sig ? ['strata [s/poj]'] : [])];
    const step = Math.max(1, Math.ceil(this.history.length / 600));
    this.history.forEach((h, i) => { if (i % step === 0) rows.push([h.t, +h.v.toFixed(2), +h.k.toFixed(2), +h.q.toFixed(0), h.stopped, h.thr].concat(sig ? [+h.delay.toFixed(1)] : [])); });
    const params = Object.entries(this.cfg).filter(([k]) => k !== 'seed').map(([k, v]) => [k, v]);
    rows[0].push('', 'Parametr', 'Wartość'); params.forEach((p, i) => { (rows[i + 1] ||= []); while (rows[i + 1].length < rows[0].length - 2) rows[i + 1].push(''); rows[i + 1].push(...p.map(String)); });
    Sheet.addSheet(sig ? 'Symulacja sygnalizacja' : 'Symulacja pierścień', rows);
    $('#chartRange').value = `A1:B${Math.min(rows.length, 601)}`; $('#chartType').value = 'line'; $('#chartTitle').value = 'Średnia prędkość w czasie'; Chart.draw();
  },

  async fundamental() {
    if (!App.isTauri) return;
    const L = this.cfg.roadLength, nMax = Math.floor(L / (5 + this.cfg.minGap + 0.5));
    App.toast('Liczę wykres podstawowy (seria symulacji w Rust)…', 6000);
    $('#simFd').disabled = true;
    try {
      const pts = await App.invoke('sim_fundamental', { cfg: { ...this.cfg, scenario: 'ring' }, nMin: 2, nMax, nStep: Math.max(1, Math.round(nMax / 40)), warmupS: 300, measureS: 200 });
      const rows = [['k [poj/km]', 'q [poj/h]', 'v [km/h]', 'pojazdy']].concat(pts.map(p => [+p.densityVpkm.toFixed(2), +p.flowVph.toFixed(0), +p.meanSpeedKmh.toFixed(2), p.vehicles]));
      const qmax = pts.reduce((a, b) => b.flowVph > a.flowVph ? b : a, pts[0]);
      rows[0].push('', 'Przepustowość q_max', 'k krytyczne'); rows[1].push('', +qmax.flowVph.toFixed(0), +qmax.densityVpkm.toFixed(1));
      Sheet.addSheet('Diagram podstawowy', rows);
      $('#chartRange').value = `A1:B${rows.length}`; $('#chartType').value = 'scatter'; $('#chartTitle').value = 'Wykres podstawowy q(k) — model IDM'; Chart.draw();
    } catch (e) { App.toast('Błąd: ' + e); }
    $('#simFd').disabled = false;
  },
};
App.modules.sim = {
  serialize: () => ({ ...Sim.cfg }),
  load: (o) => { Object.assign(Sim.cfg, o); $('#simScenario').value = Sim.cfg.scenario; Sim.buildParams(); Sim.reset(); },
};
