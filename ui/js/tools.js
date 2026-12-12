// Narzędzia: kalkulatory inżynierii ruchu, zadania, bibliografia, SUMO i źródła.
'use strict';
const Tools = {
  todos: [], notes: '', bib: [],

  los(d) {
    // HCM, skrzyżowania z sygnalizacją: strata czasu [s/poj]
    const t = [[10, 'A', '#3ccf91'], [20, 'B', '#8fdc6a'], [35, 'C', '#e8d84a'], [55, 'D', '#f2b84b'], [80, 'E', '#f28c4b'], [Infinity, 'F', '#ef5b5b']];
    const [, l, c] = t.find(x => d <= x[0]);
    return `<span class="los" style="background:${c}">${l}</span>`;
  },

  /** LOS dla skrzyżowań bez sygnalizacji i rond (HCM). */
  losU(d, x) {
    const t = [[10, 'A', '#3ccf91'], [15, 'B', '#8fdc6a'], [25, 'C', '#e8d84a'], [35, 'D', '#f2b84b'], [50, 'E', '#f28c4b'], [Infinity, 'F', '#ef5b5b']];
    const [, l, c] = x > 1 ? t[5] : t.find(r => d <= r[0]);
    return `<span class="los" style="background:${c}">${l}</span>`;
  },
  rbParams() { return { qk: this.val('rb', 'qk'), q: this.val('rb', 'q'), nk: Math.max(1, this.val('rb', 'nk')), ne: Math.max(1, this.val('rb', 'ne')), tg: this.val('rb', 'tg'), tf: this.val('rb', 'tf'), d: this.val('rb', 'd') }; },
  brilonWu({ qk, nk, ne, tg, tf, d }) { const base = Math.max(0, 1 - d * qk / (3600 * nk)); return 3600 * base ** nk * (ne / tf) * Math.exp(-qk / 3600 * (tg - tf / 2 - d)); },
  /** Średnia strata czasu na wlocie bez sygnalizacji (HCM 2010, okres T = 0,25 h). */
  hcmDelay(C, q, T = 0.25) { const x = q / C, a = 3600 / C; return a + 900 * T * ((x - 1) + Math.sqrt((x - 1) ** 2 + a * x / (450 * T))) + 5 * Math.min(x, 1); },
  hcmQueue95(C, q, T = 0.25) { const x = q / C, a = 3600 / C; return 900 * T * ((x - 1) + Math.sqrt((x - 1) ** 2 + a * x / (150 * T))) * (C / 3600); },

  /* ---------- Model CTM (Daganzo) ---------- */
  ctmFields: [
    ['lengthKm', 'Długość odcinka [km]', 8], ['lanes', 'Liczba pasów', 2], ['vfKmh', 'Prędkość swobodna v<sub>f</sub> [km/h]', 90], ['wKmh', 'Prędkość fali wstecznej w [km/h]', 18],
    ['kj', 'Gęstość zatoru k<sub>j</sub> [poj/km/pas]', 120], ['dtS', 'Krok czasowy Δt [s]', 5], ['durationMin', 'Czas symulacji [min]', 90],
    ['demandBase', 'Popyt bazowy [poj/h]', 2400], ['demandPeak', 'Popyt w szczycie [poj/h]', 3300], ['peakFromMin', 'Szczyt od [min]', 10], ['peakToMin', 'Szczyt do [min]', 50],
    ['bnPosKm', 'Incydent / zwężenie: km', 6.5], ['bnLenKm', 'Długość zwężenia [km]', 0.2], ['bnCapacityPct', 'Przepustowość w zwężeniu [% Q]', 50], ['bnFromMin', 'Incydent od [min]', 20], ['bnToMin', 'Incydent do [min]', 40],
  ],
  ctmCard() {
    return `<div class="card" id="ctm" style="margin-top:10px"><h4>Model transmisji komórkowej CTM (Daganzo) — fale uderzeniowe</h4>
      <div class="ctm-grid"><div class="f">${this.ctmFields.map(([k, l, v]) => `<label for="ctm_${k}">${l}</label><input id="ctm_${k}" value="${String(v).replace('.', ',')}">`).join('')}</div>
      <div class="ctm-right"><div style="display:flex;gap:6px;margin-bottom:6px"><button id="ctmRun">▶ Licz CTM</button><button id="ctmSheet">→ arkusz</button><button id="ctmFig">→ dokument</button><span id="ctmMsg" class="muted small"></span></div>
      <canvas id="ctmCanvas"></canvas><div class="out" id="ctmOut">Ustaw parametry i kliknij „Licz CTM”. Wykres pokaże gęstość w przestrzeni i czasie — czerwone pasma przesuwające się w górę wykresu w lewo to fale uderzeniowe cofające się pod prąd.</div></div></div>
      <div class="hint">Trójkątny wykres podstawowy q(k) = min(v<sub>f</sub>·k, Q, w·(k<sub>j</sub> − k)); komórka Δx = v<sub>f</sub>·Δt (warunek CFL). Przepływ między komórkami = min(popyt, podaż). Rdzeń obliczeń w Rust (src-tauri/src/ctm.rs).</div></div>`;
  },
  ctmCfg() { const o = {}; this.ctmFields.forEach(([k]) => o[k] = toNum($('#ctm_' + k).value)); return o; },
  ctmInit() {
    $('#ctmRun').onclick = () => this.ctmRun();
    $('#ctmSheet').onclick = () => {
      const r = this.ctmRes; if (!r) return App.toast('Najpierw policz CTM');
      const rows = [['t [min]', 'odpływ [poj/h]', 'kolejka przed wjazdem [poj]', 'długość zatoru [km]']];
      r.frameTimesMin.forEach((t, i) => rows.push([+t.toFixed(2), Math.round(r.outflow[i]), +r.entryQueue[i].toFixed(1), +r.jamLengthKm[i].toFixed(3)]));
      Sheet.addSheet('CTM przebieg', rows);
      $('#chartRange').value = 'A1:B' + rows.length; $('#chartType').value = 'line'; $('#chartTitle').value = 'CTM — natężenie odpływu w czasie'; Chart.draw();
    };
    $('#ctmFig').onclick = () => { if (!this.ctmRes) return App.toast('Najpierw policz CTM'); const c = document.createElement('canvas'); this.ctmDraw(c, 900, 420, 2, true); Editor.insertFigure(c.toDataURL('image/png'), 'Rozkład gęstości ruchu w przestrzeni i czasie — model CTM'); };
    new ResizeObserver(() => { if (this.ctmRes) this.ctmDraw($('#ctmCanvas')); }).observe($('#ctmCanvas'));
    if (!App.isTauri) $('#ctmMsg').textContent = 'Obliczenia CTM działają w aplikacji desktopowej.';
  },
  async ctmRun() {
    if (!App.isTauri) return App.toast('CTM liczy rdzeń Rust — uruchom aplikację desktopową');
    const cfg = this.ctmCfg();
    try { this.ctmRes = await App.invoke('ctm_run', { cfg }); } catch (e) { return App.toast('Błąd CTM: ' + e); }
    const r = this.ctmRes, f = (x, d = 1) => isFinite(x) ? (+x.toFixed(d)).toLocaleString('pl-PL') : '—';
    // fale uderzeniowe (analitycznie, na pas): A = szczyt swobodny, B = zator przed zwężeniem, D = rozładowanie z przepustowością
    const vf = cfg.vfKmh, w = Math.min(cfg.wKmh, vf), kj = cfg.kj, Q = r.capacityLane, L = Math.max(1, cfg.lanes);
    const qA = Math.min(cfg.demandPeak / L, Q), kA = qA / vf, qB = Q * cfg.bnCapacityPct / 100, kB = kj - qB / w;
    const wAB = (qB - qA) / (kB - kA);
    $('#ctmOut').innerHTML = `Q = <b>${f(Q, 0)} poj/h/pas</b> (przekrój ${f(Q * L, 0)} poj/h), k<sub>c</sub> = ${f(r.kc)} poj/km/pas, ${r.cells} komórek po ${f(r.dxKm * 1000, 0)} m<br>`
      + `Maks. długość zatoru: <b>${f(r.maxJamKm, 2)} km</b>, maks. kolejka przed odcinkiem: <b>${f(r.maxEntryQueue, 0)} poj</b><br>`
      + `Łączny czas w sieci: ${f(r.totalTravelTimeVh, 1)} poj·h, w ruchu swobodnym: ${f(r.freeTravelTimeVh, 1)} poj·h → <b>strata ${f(r.totalDelayVh, 1)} poj·h</b><br>`
      + (qA > qB ? `Fala uderzeniowa tworzenia zatoru: w<sub>AB</sub> = (q<sub>B</sub> − q<sub>A</sub>)/(k<sub>B</sub> − k<sub>A</sub>) = <b>${f(wAB, 1)} km/h</b>; fala rozładowania po usunięciu incydentu: <b>−${f(w, 1)} km/h</b> (ujemna = pod prąd)` : 'Popyt w szczycie nie przekracza przepustowości zwężenia — fala uderzeniowa nie powstaje.');
    this.ctmDraw($('#ctmCanvas'));
  },
  ctmDraw(cv, W, H, scale, print) {
    const r = this.ctmRes; if (!r) return;
    if (!W) { const b = cv.getBoundingClientRect(); W = b.width; H = b.height; scale = devicePixelRatio || 1; if (!W) return; }
    cv.width = W * scale; cv.height = H * scale; const x = cv.getContext('2d'); x.scale(scale, scale);
    const light = print || document.body.classList.contains('light'), fg = light ? '#222' : '#dfe4ec';
    x.fillStyle = print ? '#fff' : (light ? '#f8f9fb' : '#141920'); x.fillRect(0, 0, W, H);
    const Lm = 46, Rm = 70, Tm = 10, Bm = 30, pw = W - Lm - Rm, ph = H - Tm - Bm, F = r.density.length, N = r.cells, kj = this.ctmCfg().kj;
    const col = k => { const f = Math.min(1, k / kj); if (k <= r.kc) return `hsl(${130 - 50 * k / r.kc},70%,${light ? 55 : 45}%)`; return `hsl(${Math.max(0, 50 - 50 * (k - r.kc) / (kj - r.kc))},85%,${light ? 55 - 25 * f : 50 - 20 * f}%)`; };
    const cw = pw / F, ch = ph / N;
    for (let i = 0; i < F; i++) for (let j = 0; j < N; j++) { x.fillStyle = col(r.density[i][j]); x.fillRect(Lm + i * cw, Tm + ph - (j + 1) * ch, cw + 0.6, ch + 0.6); }
    x.fillStyle = fg; x.font = '11px "Segoe UI",sans-serif'; x.textAlign = 'center';
    const T = r.frameTimesMin[F - 1] || 1, tstep = T > 120 ? 30 : T > 40 ? 10 : 5;
    for (let t = 0; t <= T; t += tstep) x.fillText(t + '', Lm + t / T * pw, H - 14);
    x.fillText('czas [min]', Lm + pw / 2, H - 2);
    x.textAlign = 'right'; const Lk = N * r.dxKm;
    for (let k = 0; k <= Lk + 1e-9; k += Lk > 8 ? 2 : Lk > 3 ? 1 : 0.5) x.fillText(k.toFixed(1).replace('.', ','), Lm - 5, Tm + ph - k / Lk * ph + 4);
    x.save(); x.translate(10, Tm + ph / 2); x.rotate(-Math.PI / 2); x.textAlign = 'center'; x.fillText('położenie [km] (ruch ↑)', 0, 0); x.restore();
    // legenda
    for (let i = 0; i < ph; i++) { x.fillStyle = col(kj * (1 - i / ph)); x.fillRect(W - Rm + 14, Tm + i, 12, 1.5); }
    x.fillStyle = fg; x.textAlign = 'left'; x.fillText(kj + '', W - Rm + 30, Tm + 9); x.fillText('k_c', W - Rm + 30, Tm + ph * (1 - r.kc / kj) + 4); x.fillText('0', W - Rm + 30, Tm + ph); x.fillText('poj/km/pas', W - Rm + 4, H - 2);
  },

  init() { this.renderCalc(); this.renderNotes(); this.renderBib(); this.renderLinks(); },

  card(id, title, fields, hint) {
    return `<div class="card" id="${id}"><h4>${title}</h4><div class="f">${fields.map(([k, l, v]) => `<label for="${id}_${k}">${l}</label><input id="${id}_${k}" value="${v}">`).join('')}</div><div class="out"></div>${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
  },
  val(id, k) { return toNum($(`#${id}_${k}`).value); },

  renderCalc() {
    $('#tabCalc').innerHTML = '<div class="calc-grid">' + [
      this.card('gs', 'Model Greenshieldsa q(k)', [['vf', 'Prędkość swobodna v<sub>f</sub> [km/h]', 60], ['kj', 'Gęstość zatoru k<sub>j</sub> [poj/km]', 140], ['k', 'Gęstość k [poj/km]', 40]], 'v = v<sub>f</sub>(1 − k/k<sub>j</sub>), q = k·v. <button id="gsSheet">→ arkusz + wykres</button>'),
      this.card('wb', 'Cykl optymalny Webstera', [['L', 'Czas stracony w cyklu L [s]', 12], ['y', 'Wsp. obciążenia faz y<sub>i</sub> (przez ;)', '0,32; 0,25; 0,12']], 'C₀ = (1,5L + 5)/(1 − Y), g<sub>i</sub> = (C₀ − L)·y<sub>i</sub>/Y, y = q/s.'),
      this.card('dl', 'Strata czasu (Webster) i LOS', [['C', 'Cykl C [s]', 90], ['g', 'Zielone efektywne g [s]', 40], ['q', 'Natężenie q [poj/h]', 650], ['s', 'Natężenie nasycenia s [poj/h]', 1800]], 'Wzór Webstera (3 człony). LOS wg HCM dla skrzyżowań z sygnalizacją.'),
      this.card('qu', 'Kolejka na czerwonym', [['q', 'Natężenie dopływu [poj/h]', 600], ['r', 'Czas czerwony [s]', 45], ['s', 'Natężenie nasycenia [poj/h]', 1800], ['l', 'Długość na pojazd w kolejce [m]', 7]], 'Model deterministyczny (D/D/1).'),
      this.card('pcu', 'Przeliczenie na pojazdy umowne', [['os', 'Osobowe (wsp. 1,0)', 820], ['dost', 'Dostawcze (wsp. 1,1)', 90], ['ciez', 'Ciężarowe (wsp. 1,7)', 45], ['ciezp', 'Ciężarowe z przyczepą (wsp. 2,5)', 20], ['bus', 'Autobusy (wsp. 2,0)', 12], ['moto', 'Motocykle (wsp. 0,5)', 8]], 'Współczynniki przykładowe — sprawdź wartości w wytycznych, z których korzystasz w pracy.'),
      this.card('rb', 'Przepustowość wlotu ronda (Brilon-Wu)', [['qk', 'Natężenie na jezdni ronda Q<sub>k</sub> [E/h]', 700], ['q', 'Natężenie na wlocie q [E/h]', 550], ['nk', 'Pasy na jezdni ronda n<sub>k</sub>', 1], ['ne', 'Pasy na wlocie n<sub>e</sub>', 1], ['tg', 'Odstęp graniczny t<sub>g</sub> [s]', 4.1], ['tf', 'Odstęp następczy t<sub>f</sub> [s]', 2.9], ['d', 'Min. odstęp na rondzie Δ [s]', 2.1]], 'C = 3600·(1 − Δ·Q<sub>k</sub>/(3600·n<sub>k</sub>))<sup>n<sub>k</sub></sup>·(n<sub>e</sub>/t<sub>f</sub>)·exp(−Q<sub>k</sub>/3600·(t<sub>g</sub> − t<sub>f</sub>/2 − Δ)). Wartości domyślne t<sub>g</sub>, t<sub>f</sub>, Δ — niemieckie HBS; przy metodzie polskiej (GDDKiA) podstaw parametry z wytycznych. Strata czasu wg HCM (T = 15 min). <button id="rbSheet">→ arkusz + wykres C(Q<sub>k</sub>)</button>'),
      this.card('us', 'Skrzyżowanie bez sygnalizacji — luki krytyczne', [['qp', 'Natężenie kolizyjne (główna) q<sub>p</sub> [E/h]', 800], ['q', 'Natężenie relacji podporządkowanej [E/h]', 250], ['tg', 'Odstęp graniczny t<sub>g</sub> [s]', 7.1], ['tf', 'Odstęp następczy t<sub>f</sub> [s]', 3.5]], '<label>Manewr: <select id="usMan"><option value="7.1,3.5">lewoskręt z podporządkowanej</option><option value="6.5,4.0">przejazd na wprost z podporządkowanej</option><option value="6.2,3.3">prawoskręt z podporządkowanej</option><option value="4.1,2.2">lewoskręt z drogi głównej</option></select></label> (wartości bazowe HCM, droga główna 2-pasowa).<br>Harders: C = q<sub>p</sub>·e<sup>−q<sub>p</sub>t<sub>g</sub></sup>/(1 − e<sup>−q<sub>p</sub>t<sub>f</sub></sup>); Siegloch: C = (3600/t<sub>f</sub>)·e<sup>−q<sub>p</sub>(t<sub>g</sub> − t<sub>f</sub>/2)</sup>.'),
      this.card('cv', 'Przeliczenia jednostek', [['kmh', 'Prędkość [km/h]', 50], ['hw', 'Odstęp czasowy [s]', 2], ['n', 'Pojazdy w okresie', 150], ['min', 'Okres pomiaru [min]', 15]], ''),
    ].join('') + '</div>' + this.ctmCard();
    const upd = () => this.calc(); $$('#tabCalc input').forEach(i => i.addEventListener('input', upd)); upd();
    $('#usMan').onchange = e => { const [tg, tf] = e.target.value.split(','); $('#us_tg').value = tg.replace('.', ','); $('#us_tf').value = tf.replace('.', ','); upd(); };
    $('#rbSheet').onclick = () => {
      const rows = [['Q_k [E/h]', 'C wlotu [E/h]']], p = this.rbParams();
      for (let qk = 0; qk <= 1800; qk += 100) rows.push([qk, Math.round(this.brilonWu({ ...p, qk }))]);
      Sheet.addSheet('Rondo Brilon-Wu', rows); $('#chartRange').value = `A1:B${rows.length}`; $('#chartType').value = 'line'; $('#chartTitle').value = 'Przepustowość wlotu ronda w funkcji natężenia na jezdni ronda'; Chart.draw();
    };
    this.ctmInit();
    $('#gsSheet').onclick = () => {
      const vf = this.val('gs', 'vf'), kj = this.val('gs', 'kj'), rows = [['k [poj/km]', 'q [poj/h]', 'v [km/h]']];
      for (let k = 0; k <= kj; k += kj / 28) rows.push([+k.toFixed(1), +(k * vf * (1 - k / kj)).toFixed(0), +(vf * (1 - k / kj)).toFixed(1)]);
      Sheet.addSheet('Greenshields', rows); $('#chartRange').value = `A1:B${rows.length}`; $('#chartType').value = 'line'; $('#chartTitle').value = 'Wykres podstawowy — model Greenshieldsa'; Chart.draw();
    };
  },

  calc() {
    const f = (x, d = 1) => isFinite(x) ? (+x.toFixed(d)).toLocaleString('pl-PL') : '—';
    { const vf = this.val('gs', 'vf'), kj = this.val('gs', 'kj'), k = this.val('gs', 'k'); const v = vf * (1 - k / kj);
      $('#gs .out').innerHTML = `Przepustowość q<sub>max</sub> = <b>${f(vf * kj / 4, 0)} poj/h</b> przy k<sub>kr</sub> = ${f(kj / 2)} poj/km, v<sub>kr</sub> = ${f(vf / 2)} km/h<br>Dla k = ${f(k)}: v = <b>${f(v)} km/h</b>, q = <b>${f(k * v, 0)} poj/h</b> ${k > kj / 2 ? '(stan zatłoczony)' : '(ruch swobodny)'}`; }
    { const L = this.val('wb', 'L'), ys = $('#wb_y').value.split(';').map(toNum).filter(x => !isNaN(x)), Y = ys.reduce((a, b) => a + b, 0);
      if (Y >= 1) $('#wb .out').innerHTML = `Y = ${f(Y, 2)} ≥ 1 — <b style="color:var(--bad)">skrzyżowanie przeciążone</b>, brak cyklu optymalnego.`;
      else { const C = (1.5 * L + 5) / (1 - Y); $('#wb .out').innerHTML = `Y = ${f(Y, 2)} → C₀ = <b>${f(C)} s</b> (w praktyce zaokr. do ${Math.ceil(C / 5) * 5} s)<br>Zielone efektywne: ${ys.map((y, i) => `F${i + 1}: <b>${f((C - L) * y / Y)} s</b>`).join(', ')}`; } }
    { const C = this.val('dl', 'C'), g = this.val('dl', 'g'), q = this.val('dl', 'q') / 3600, s = this.val('dl', 's') / 3600;
      const lam = g / C, x = q / (lam * s), cap = lam * s * 3600;
      if (x >= 1) $('#dl .out').innerHTML = `Przepustowość c = ${f(cap, 0)} poj/h, stopień obciążenia X = <b style="color:var(--bad)">${f(x, 2)}</b> — przeciążenie, wzór nie obowiązuje. LOS ${this.los(999)}`;
      else { const d = C * (1 - lam) ** 2 / (2 * (1 - lam * x)) + x * x / (2 * q * (1 - x)) - 0.65 * Math.cbrt(C / (q * q)) * x ** (2 + 5 * lam);
        $('#dl .out').innerHTML = `Przepustowość c = <b>${f(cap, 0)} poj/h</b>, X = q/c = <b>${f(x, 2)}</b><br>Średnia strata czasu d = <b>${f(d)} s/poj</b> → LOS ${this.los(d)}`; } }
    { const q = this.val('qu', 'q') / 3600, r = this.val('qu', 'r'), s = this.val('qu', 's') / 3600, l = this.val('qu', 'l');
      const N = q * r, tc = N / (s - q);
      $('#qu .out').innerHTML = `Kolejka na koniec czerwonego: <b>${f(N)} poj</b> ≈ <b>${f(N * l, 0)} m</b><br>Czas rozładowania: <b>${s > q ? f(tc) + ' s' : '∞ (q ≥ s)'}</b>, zatrzymanych: ${s > q ? f(q * (r + tc), 0) : '—'} poj/cykl`; }
    { const w = { os: 1, dost: 1.1, ciez: 1.7, ciezp: 2.5, bus: 2, moto: 0.5 }; let sum = 0, raw = 0, heavy = 0;
      for (const k in w) { const n = this.val('pcu', k) || 0; raw += n; sum += n * w[k]; if (['ciez', 'ciezp', 'bus'].includes(k)) heavy += n; }
      $('#pcu .out').innerHTML = `Pojazdy rzeczywiste: ${f(raw, 0)} → <b>${f(sum, 1)} poj. umownych</b><br>Udział pojazdów ciężkich: <b>${f(heavy / raw * 100)}%</b>`; }
    { const p = this.rbParams(), C = this.brilonWu(p), x = p.q / C, d = this.hcmDelay(C, p.q);
      $('#rb .out').innerHTML = `Przepustowość wlotu C = <b>${f(C, 0)} E/h</b>, rezerwa ${f(C - p.q, 0)} E/h (${f((C - p.q) / C * 100, 0)}%)<br>Stopień obciążenia X = <b ${x > 1 ? 'style="color:var(--bad)"' : ''}>${f(x, 2)}</b>, średnia strata d = <b>${x >= 1.5 ? '> 300' : f(d)} s/poj</b> → LOS ${this.losU(d, x)}`; }
    { const qp = this.val('us', 'qp'), q = this.val('us', 'q'), tg = this.val('us', 'tg'), tf = this.val('us', 'tf'), v = qp / 3600;
      const cH = qp > 0 ? qp * Math.exp(-v * tg) / (1 - Math.exp(-v * tf)) : 3600 / tf, cS = 3600 / tf * Math.exp(-v * (tg - tf / 2));
      const x = q / cH, d = this.hcmDelay(cH, q), q95 = this.hcmQueue95(cH, q);
      $('#us .out').innerHTML = `Przepustowość: Harders <b>${f(cH, 0)} E/h</b>, Siegloch <b>${f(cS, 0)} E/h</b><br>X = q/C = <b ${x > 1 ? 'style="color:var(--bad)"' : ''}>${f(x, 2)}</b>, strata d = <b>${x >= 1.5 ? '> 300' : f(d)} s/poj</b> → LOS ${this.losU(d, x)}<br>Kolejka 95-percentylowa ≈ <b>${f(q95, 1)} poj</b>`; }
    { const kmh = this.val('cv', 'kmh'), hw = this.val('cv', 'hw'), n = this.val('cv', 'n'), mn = this.val('cv', 'min');
      $('#cv .out').innerHTML = `${f(kmh)} km/h = <b>${f(kmh / 3.6, 2)} m/s</b>; droga hamowania (b=4 m/s², reakcja 1 s): ${f(kmh / 3.6 + (kmh / 3.6) ** 2 / 8, 0)} m<br>Odstęp ${f(hw)} s → natężenie <b>${f(3600 / hw, 0)} poj/h</b>, odstęp drogowy ${f(kmh / 3.6 * hw, 0)} m<br>${f(n, 0)} poj w ${f(mn, 0)} min → <b>${f(n * 60 / mn, 0)} poj/h</b> (PHF liczony z 4×15 min)`; }
  },

  renderNotes() {
    $('#tabNotes').innerHTML = `<div style="display:flex;gap:6px;margin-bottom:6px"><input id="todoIn" placeholder="Nowe zadanie, np. „Pomiar natężenia na skrzyżowaniu X”" style="flex:1"><input id="todoDate" type="date"><button id="todoAdd">Dodaj</button></div>
      <div id="todoList"></div><h4 style="margin:12px 0 4px">Notatki robocze</h4><textarea id="notes" rows="8" placeholder="Pomysły, uwagi promotora, wyniki do sprawdzenia…"></textarea>`;
    const add = () => { const t = $('#todoIn').value.trim(); if (!t) return; this.todos.push({ t, d: $('#todoDate').value, done: false }); $('#todoIn').value = ''; this.drawTodos(); App.markDirty(); };
    $('#todoAdd').onclick = add; $('#todoIn').addEventListener('keydown', e => { if (e.key === 'Enter') add(); });
    $('#notes').addEventListener('input', e => { this.notes = e.target.value; App.markDirty(); });
    if (!this.todos.length) this.todos = [
      { t: 'Ustalić z promotorem zakres i cel pracy', d: '', done: false },
      { t: 'Przegląd literatury: modele makro- i mikroskopowe', d: '', done: false },
      { t: 'Wybrać obszar badań i punkty pomiarowe na mapie', d: '', done: false },
      { t: 'Pomiary natężenia i prędkości (godziny szczytu)', d: '', done: false },
      { t: 'Kalibracja modelu symulacyjnego (IDM / SUMO)', d: '', done: false },
      { t: 'Warianty: zmiana sygnalizacji / organizacji ruchu', d: '', done: false },
    ];
    this.drawTodos();
  },
  drawTodos() {
    const today = new Date().toISOString().slice(0, 10);
    $('#todoList').innerHTML = this.todos.map((x, i) => `<div class="todo ${x.done ? 'done' : ''}"><input type="checkbox" data-i="${i}" ${x.done ? 'checked' : ''}><span>${esc(x.t)}</span>${x.d ? `<small style="color:${!x.done && x.d < today ? 'var(--bad)' : 'var(--muted)'}">${x.d}</small>` : ''}<button class="x" data-del="${i}">✕</button></div>`).join('')
      + `<div class="muted small" style="margin-top:6px">Ukończone: ${this.todos.filter(t => t.done).length}/${this.todos.length}</div>`;
    $('#todoList').onclick = e => {
      if (e.target.dataset.i != null) { this.todos[e.target.dataset.i].done = e.target.checked; }
      else if (e.target.dataset.del != null) { this.todos.splice(+e.target.dataset.del, 1); }
      else return;
      this.drawTodos(); App.markDirty();
    };
  },

  bibFormat(b) {
    // uproszczony styl PN-ISO 690
    let s = (b.authors ? esc(b.authors) + '. ' : '') + `<i>${esc(b.title)}</i>. `;
    if (b.source) s += esc(b.source) + ', ';
    s += esc(b.year || 'b.r.');
    if (b.pages) s += ', s. ' + esc(b.pages);
    s += '.';
    if (b.url) s += ` Dostępne: ${esc(b.url)}` + (b.access ? ` [dostęp: ${esc(b.access)}]` : '') + '.';
    return s;
  },
  renderBib() {
    $('#tabBib').innerHTML = `<div class="card"><div class="f">
      <label>Autorzy (Nazwisko I., …)</label><input id="bibA" placeholder="Treiber M., Kesting A.">
      <label>Tytuł</label><input id="bibT" placeholder="Traffic Flow Dynamics">
      <label>Wydawca / czasopismo</label><input id="bibS" placeholder="Berlin: Springer">
      <label>Rok</label><input id="bibY" placeholder="2013">
      <label>Strony</label><input id="bibP" placeholder="">
      <label>URL / DOI</label><input id="bibU" placeholder="">
      </div><div style="margin-top:6px;display:flex;gap:6px"><button id="bibAdd">Dodaj pozycję</button><button id="bibToDoc" title="Wstaw/odśwież listę w rozdziale Bibliografia">Wstaw listę do dokumentu</button></div></div>
      <div id="bibList2" style="margin-top:8px"></div>`;
    if (!this.bib.length) this.bib = [
      { authors: 'Treiber M., Kesting A.', title: 'Traffic Flow Dynamics: Data, Models and Simulation', source: 'Berlin: Springer', year: '2013' },
      { authors: 'Treiber M., Hennecke A., Helbing D.', title: 'Congested traffic states in empirical observations and microscopic simulations', source: 'Physical Review E, 62(2)', year: '2000', pages: '1805–1824' },
      { authors: 'Sugiyama Y. i in.', title: 'Traffic jams without bottlenecks — experimental evidence for the physical mechanism of the formation of a jam', source: 'New Journal of Physics, 10', year: '2008' },
      { authors: 'Webster F.V.', title: 'Traffic Signal Settings', source: 'Road Research Technical Paper No. 39, London: HMSO', year: '1958' },
      { authors: 'Transportation Research Board', title: 'Highway Capacity Manual, 7th Edition', source: 'Washington, D.C.: The National Academies Press', year: '2022' },
    ];
    $('#bibAdd').onclick = () => {
      const b = { authors: $('#bibA').value.trim(), title: $('#bibT').value.trim(), source: $('#bibS').value.trim(), year: $('#bibY').value.trim(), pages: $('#bibP').value.trim(), url: $('#bibU').value.trim(), access: $('#bibU').value.trim() ? new Date().toLocaleDateString('pl-PL') : '' };
      if (!b.title) return App.toast('Podaj co najmniej tytuł');
      this.bib.push(b); ['bibA', 'bibT', 'bibS', 'bibY', 'bibP', 'bibU'].forEach(id => $('#' + id).value = ''); this.drawBib(); App.markDirty();
    };
    $('#bibToDoc').onclick = () => this.bibToDoc();
    this.drawBib();
  },
  sorted() { return this.bib.map((b, i) => ({ b, i })).sort((x, y) => (x.b.authors || x.b.title).localeCompare(y.b.authors || y.b.title, 'pl')); },
  drawBib() {
    $('#bibList2').innerHTML = this.sorted().map(({ b, i }, n) => `<div class="bib-item"><span>[${n + 1}]</span><span class="txt">${this.bibFormat(b)}</span><button data-cite="${n + 1}" title="Wstaw odwołanie w miejscu kursora">cytuj</button><button data-del="${i}">✕</button></div>`).join('');
    $('#bibList2').onclick = e => {
      if (e.target.dataset.cite) Editor.insertHTML('&nbsp;[' + e.target.dataset.cite + ']');
      if (e.target.dataset.del != null) { this.bib.splice(+e.target.dataset.del, 1); this.drawBib(); App.markDirty(); }
    };
  },
  bibToDoc() {
    let box = Editor.el.querySelector('#bibList');
    if (!box) { Editor.insertHTML('<h1 class="nocap">Bibliografia</h1><div id="bibList"></div>'); box = Editor.el.querySelector('#bibList'); }
    box.innerHTML = this.sorted().map(({ b }, n) => `<p class="bibl">${n + 1}. ${this.bibFormat(b)}</p>`).join('');
    Editor.changed(); App.toast('Zaktualizowano bibliografię w dokumencie');
  },

  renderLinks() {
    const L = (u, t, d) => `<li><a href="#" data-url="${u}">${t}</a> <span class="muted small">— ${d}</span></li>`;
    $('#tabLinks').innerHTML = `<div class="links">
      <div class="card"><h4>SUMO — symulacja mikroskopowa sieci</h4>
        <div id="sumoStatus" class="small muted">Sprawdzam instalację…</div>
        <div style="display:flex;gap:6px;margin-top:6px"><input id="sumoCfg" placeholder="Ścieżka do pliku .sumocfg" style="flex:1"><button id="sumoRun">▶ sumo</button><button id="sumoGui">▶ sumo-gui</button></div>
        <pre id="sumoOut" class="small" style="max-height:140px;overflow:auto;white-space:pre-wrap;margin:6px 0 0"></pre>
        <div class="hint">Typowy przepływ: OSM Web Wizard (eksport fragmentu mapy) → netconvert → randomTrips/route → plik .sumocfg → uruchomienie tutaj. Wyniki (tripinfo, summary) wczytasz do arkusza przez „⇪ CSV” po konwersji xml2csv.</div>
      </div>
      <h4>Oprogramowanie do symulacji ruchu</h4><ul>
        ${L('https://eclipse.dev/sumo/', 'Eclipse SUMO', 'darmowy, open source, mikrosymulacja sieci')}
        ${L('https://sumo.dlr.de/docs/Tutorials/OSMWebWizard.html', 'SUMO OSM Web Wizard', 'scenariusz z mapy OSM w kilka minut')}
        ${L('https://www.ptvgroup.com/en/products/ptv-vissim', 'PTV Vissim', 'komercyjny standard, licencje studenckie')}
        ${L('https://www.aimsun.com/', 'Aimsun Next', 'mikro/mezo/makro, licencje akademickie')}
        ${L('https://traffic-simulation.de/', 'traffic-simulation.de', 'interaktywne demo IDM/MOBIL (M. Treiber)')}
        ${L('https://www.matsim.org/', 'MATSim', 'symulacja agentowa dużych sieci')}
      </ul>
      <h4>Dane o ruchu (Polska)</h4><ul>
        ${L('https://www.gov.pl/web/gddkia/generalny-pomiar-ruchu', 'GDDKiA — Generalny Pomiar Ruchu', 'średni dobowy ruch na drogach krajowych')}
        ${L('https://www.openstreetmap.org/', 'OpenStreetMap', 'sieć drogowa, eksport do SUMO')}
        ${L('https://overpass-turbo.eu/', 'Overpass Turbo', 'zapytania o sygnalizacje, pasy, ograniczenia prędkości')}
        ${L('https://www.tomtom.com/traffic-index/', 'TomTom Traffic Index', 'ranking zatłoczenia miast')}
      </ul>
      <h4>Literatura</h4><ul>
        ${L('https://scholar.google.com/', 'Google Scholar', 'wyszukiwarka publikacji')}
        ${L('https://bazekon.uek.krakow.pl/', 'BazEkon', 'polskie publikacje z ekonomii transportu')}
        ${L('https://www.sciencedirect.com/journal/transportation-research-part-c-emerging-technologies', 'Transportation Research Part C', 'czasopismo')}
      </ul></div>`;
    $('#tabLinks').addEventListener('click', e => { const a = e.target.closest('a[data-url]'); if (a) { e.preventDefault(); App.openUrl(a.dataset.url); } });
    if (App.isTauri) App.invoke('sumo_version').then(v => { $('#sumoStatus').innerHTML = v ? '✅ Wykryto: ' + esc(v) : '❌ SUMO nie znalezione w PATH. Zainstaluj z eclipse.dev/sumo i uruchom aplikację ponownie.'; });
    else $('#sumoStatus').textContent = 'Uruchamianie SUMO działa w aplikacji desktopowej.';
    const run = async gui => { try { $('#sumoOut').textContent = await App.invoke('run_sumo', { configPath: $('#sumoCfg').value.trim(), gui }); } catch (e) { $('#sumoOut').textContent = String(e); } };
    $('#sumoRun').onclick = () => run(false); $('#sumoGui').onclick = () => run(true);
  },
};
App.modules.tools = {
  serialize: () => ({ todos: Tools.todos, notes: Tools.notes, bib: Tools.bib, sumoCfg: $('#sumoCfg').value }),
  load: (o) => { Tools.todos = o.todos || []; Tools.notes = o.notes || ''; Tools.bib = o.bib || []; $('#notes').value = Tools.notes; $('#sumoCfg').value = o.sumoCfg || ''; Tools.drawTodos(); Tools.drawBib(); },
};
