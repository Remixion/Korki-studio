// Arkusz kalkulacyjny (jak Excel): formuły z polskimi i angielskimi nazwami funkcji,
// wiele arkuszy, kopiuj/wklej z Excela (TSV), import/eksport CSV.
'use strict';
const colName = (i) => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
const colIndex = (s) => { let n = 0; for (const ch of s) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
const parseRef = (ref) => { const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(ref.toUpperCase()); return m ? { c: colIndex(m[1]), r: +m[2] - 1 } : null; };
const toNum = (v) => {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === '' || v == null) return 0;
  const s = String(v).trim().replace(/\s/g, '').replace(',', '.');
  return /^[-+]?\d*\.?\d+(e[-+]?\d+)?%?$/i.test(s) ? (s.endsWith('%') ? parseFloat(s) / 100 : parseFloat(s)) : NaN;
};

const FUNCS = (() => {
  const nums = (args) => args.flat(Infinity).map(toNum).filter(x => !isNaN(x));
  const f = {
    SUM: a => nums(a).reduce((x, y) => x + y, 0),
    AVERAGE: a => { const n = nums(a); return n.length ? f.SUM(n) / n.length : NaN; },
    MIN: a => Math.min(...nums(a)), MAX: a => Math.max(...nums(a)),
    COUNT: a => nums(a).length,
    ROUND: a => { const p = 10 ** (toNum(a[1]) || 0); return Math.round(toNum(a[0]) * p) / p; },
    SQRT: a => Math.sqrt(toNum(a[0])), ABS: a => Math.abs(toNum(a[0])),
    POWER: a => toNum(a[0]) ** toNum(a[1]), LN: a => Math.log(toNum(a[0])), EXP: a => Math.exp(toNum(a[0])),
    LOG10: a => Math.log10(toNum(a[0])), PI: () => Math.PI,
    IF: a => (toNum(a[0]) ? a[1] : (a[2] ?? 0)),
    MEDIAN: a => { const n = nums(a).sort((x, y) => x - y); const m = n.length >> 1; return n.length % 2 ? n[m] : (n[m - 1] + n[m]) / 2; },
    STDEV: a => { const n = nums(a), m = f.AVERAGE(n); return Math.sqrt(n.reduce((s, x) => s + (x - m) ** 2, 0) / (n.length - 1)); },
    PERCENTILE: a => { const n = nums([a[0]]).sort((x, y) => x - y), p = toNum(a[1]); const i = (n.length - 1) * p, lo = Math.floor(i); return n[lo] + (n[Math.ceil(i)] - n[lo]) * (i - lo); },
    SLOPE: a => regress(nums([a[1]]), nums([a[0]])).b, INTERCEPT: a => regress(nums([a[1]]), nums([a[0]])).a,
    CORREL: a => regress(nums([a[0]]), nums([a[1]])).r,
  };
  // polskie aliasy (jak w polskim Excelu)
  Object.assign(f, {
    SUMA: f.SUM, 'ŚREDNIA': f.AVERAGE, SREDNIA: f.AVERAGE, 'ILE.LICZB': f.COUNT, ZAOKR: f.ROUND, PIERWIASTEK: f.SQRT,
    'POTĘGA': f.POWER, POTEGA: f.POWER, 'JEŻELI': f.IF, JEZELI: f.IF, MEDIANA: f.MEDIAN, 'ODCH.STANDARDOWE': f.STDEV,
    'PERCENTYL': f.PERCENTILE, NACHYLENIE: f.SLOPE, ODCIĘTA: f.INTERCEPT, ODCIETA: f.INTERCEPT, 'WSP.KORELACJI': f.CORREL,
  });
  return f;
})();
function regress(x, y) {
  const n = Math.min(x.length, y.length), mx = x.slice(0, n).reduce((a, b) => a + b, 0) / n, my = y.slice(0, n).reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  const b = sxy / sxx; return { a: my - b * mx, b, r: sxy / Math.sqrt(sxx * syy) };
}

/** Parser formuł metodą zejść rekurencyjnych (bez eval). */
function evalFormula(src, getCell) {
  // polski zapis: średnik rozdziela argumenty, przecinek to separator dziesiętny
  if (src.includes(';')) src = src.replace(/(\d),(\d)/g, '$1.$2');
  const toks = [];
  const re = /\s*(?:(\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)|("(?:[^"]|"")*")|(\$?[A-Za-z]+\$?\d+(?::\$?[A-Za-z]+\$?\d+)?)|([A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż][A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż0-9.]*)|(<>|<=|>=|[-+*/^(),;:<>=&%]))/y;
  let m, pos = 0;
  while (pos < src.length) {
    re.lastIndex = pos; m = re.exec(src);
    if (!m || m[0] === '') { if (/^\s*$/.test(src.slice(pos))) break; throw new Error('#SKŁADNIA'); }
    pos = re.lastIndex;
    if (m[1]) toks.push({ t: 'n', v: parseFloat(m[1]) });
    else if (m[2]) toks.push({ t: 's', v: m[2].slice(1, -1).replace(/""/g, '"') });
    else if (m[3]) toks.push({ t: 'ref', v: m[3].toUpperCase() });
    else if (m[4]) toks.push({ t: 'id', v: m[4].toUpperCase() });
    else toks.push({ t: 'op', v: m[5] });
  }
  let i = 0;
  const peek = () => toks[i], eat = (v) => { if (toks[i] && toks[i].v === v) { i++; return true; } return false; };
  const range = (ref) => {
    const [a, b] = ref.split(':').map(parseRef); const out = [];
    for (let r = Math.min(a.r, b.r); r <= Math.max(a.r, b.r); r++) { const row = []; for (let c = Math.min(a.c, b.c); c <= Math.max(a.c, b.c); c++) row.push(getCell(c, r)); out.push(row); }
    return out;
  };
  const cmp = () => {
    let l = concat();
    const ops = ['=', '<>', '<', '>', '<=', '>='];
    while (peek() && ops.includes(peek().v)) {
      const op = toks[i++].v, r = concat(), a = toNum(l), b = toNum(r);
      const [x, y] = isNaN(a) || isNaN(b) ? [String(l), String(r)] : [a, b];
      l = { '=': x === y, '<>': x !== y, '<': x < y, '>': x > y, '<=': x <= y, '>=': x >= y }[op] ? 1 : 0;
    }
    return l;
  };
  const concat = () => { let l = add(); while (eat('&')) l = String(l) + String(add()); return l; };
  const add = () => { let l = mul(); for (;;) { if (eat('+')) l = toNum(l) + toNum(mul()); else if (eat('-')) l = toNum(l) - toNum(mul()); else return l; } };
  const mul = () => { let l = pow(); for (;;) { if (eat('*')) l = toNum(l) * toNum(pow()); else if (eat('/')) { const d = toNum(pow()); if (d === 0) throw new Error('#DZIEL/0!'); l = toNum(l) / d; } else return l; } };
  const pow = () => { let l = unary(); while (eat('^')) l = toNum(l) ** toNum(unary()); return l; };
  const unary = () => { if (eat('-')) return -toNum(unary()); if (eat('+')) return toNum(unary()); let v = primary(); if (eat('%')) v = toNum(v) / 100; return v; };
  const primary = () => {
    const t = toks[i++];
    if (!t) throw new Error('#SKŁADNIA');
    if (t.t === 'n' || t.t === 's') return t.v;
    if (t.t === 'ref') { if (t.v.includes(':')) return range(t.v); const p = parseRef(t.v); return getCell(p.c, p.r); }
    if (t.t === 'id') {
      if (t.v === 'PRAWDA' || t.v === 'TRUE') return 1;
      if (t.v === 'FAŁSZ' || t.v === 'FALSE') return 0;
      const fn = FUNCS[t.v]; if (!fn) throw new Error('#NAZWA?');
      if (!eat('(')) throw new Error('#SKŁADNIA');
      const args = [];
      if (!eat(')')) { do { args.push(cmp()); } while (eat(';') || eat(',')); if (!eat(')')) throw new Error('#SKŁADNIA'); }
      return fn(args);
    }
    if (t.v === '(') { const v = cmp(); if (!eat(')')) throw new Error('#SKŁADNIA'); return v; }
    throw new Error('#SKŁADNIA');
  };
  const v = cmp();
  if (i < toks.length) throw new Error('#SKŁADNIA');
  if (Array.isArray(v)) return v[0][0];
  return v;
}

const Sheet = {
  sheets: [], cur: 0, sel: { c: 0, r: 0, c2: 0, r2: 0 }, editing: null,

  init() {
    this.table = $('#sheet'); this.wrap = $('#sheetWrap');
    if (!this.sheets.length) this.sheets = [this.blank('Dane pomiarowe', this.demoData())];
    this.render();
    this.table.addEventListener('mousedown', e => this.onMouseDown(e));
    this.table.addEventListener('dblclick', e => { const td = e.target.closest('td'); if (td) this.startEdit(); });
    this.wrap.addEventListener('keydown', e => this.onKey(e));
    this.wrap.addEventListener('paste', e => this.onPaste(e));
    this.wrap.addEventListener('copy', e => { if (this.editing) return; e.preventDefault(); e.clipboardData.setData('text/plain', this.selectionValues(true).map(r => r.join('\t')).join('\n')); });
    const fb = $('#formulaBar');
    fb.addEventListener('keydown', e => {
      if (e.key === 'Enter') { this.setRaw(this.sel.c, this.sel.r, fb.value); this.move(0, 1); this.wrap.focus(); e.preventDefault(); }
      if (e.key === 'Escape') { this.showSel(); this.wrap.focus(); }
    });
    $('#sheetAddRow').onclick = () => { this.s.rows += 20; this.render(); };
    $('#sheetAddCol').onclick = () => { this.s.cols += 1; this.render(); };
    $('#sheetCsvOut').onclick = () => App.exportFile(this.s.name.replace(/\s+/g, '_') + '.csv', this.toCSV(), 'text/csv');
    $('#sheetCsvIn').onclick = () => $('#sheetCsvFile').click();
    $('#sheetCsvFile').onchange = async e => { const f = e.target.files[0]; if (!f) return; this.addSheet(f.name.replace(/\.[^.]+$/, ''), this.parseCSV(await f.text())); e.target.value = ''; };
  },

  get s() { return this.sheets[this.cur]; },
  blank(name, rows2d = []) {
    const cells = {};
    rows2d.forEach((row, r) => row.forEach((v, c) => { if (v !== '' && v != null) cells[colName(c) + (r + 1)] = String(v); }));
    return { name, cells, cols: Math.max(12, (rows2d[0] || []).length + 2), rows: Math.max(60, rows2d.length + 20) };
  },
  demoData() {
    const rows = [['Godzina', 'Natężenie [poj/h]', 'Prędkość [km/h]', 'Gęstość [poj/km]', 'Uwagi']];
    const q = [420, 380, 510, 1150, 1720, 1890, 1540, 1210, 1180, 1250, 1320, 1400, 1460, 1520, 1690, 1840, 1910, 1650, 1240, 890];
    const v = [52, 53, 51, 44, 31, 22, 35, 43, 44, 43, 42, 41, 40, 38, 33, 25, 21, 30, 42, 49];
    q.forEach((x, i) => rows.push([`${String(5 + i).padStart(2, '0')}:00`, x, v[i], `=ZAOKR(B${i + 2}/C${i + 2};1)`, i === 5 || i === 16 ? 'szczyt' : '']));
    rows.push([]); rows.push(['Średnio', '=ŚREDNIA(B2:B21)', '=ŚREDNIA(C2:C21)', '=ŚREDNIA(D2:D21)']);
    rows.push(['Maks.', '=MAX(B2:B21)', '=MIN(C2:C21)', '=MAX(D2:D21)', 'q maks., v min.']);
    rows.push(['Korelacja q–v', '=WSP.KORELACJI(B2:B21;C2:C21)']);
    return rows;
  },
  addSheet(name, rows2d) {
    let n = name, k = 2; while (this.sheets.some(s => s.name === n)) n = name + ' ' + k++;
    this.sheets.push(this.blank(n, rows2d)); this.cur = this.sheets.length - 1; this.sel = { c: 0, r: 0, c2: 0, r2: 0 };
    this.render(); App.markDirty(); App.toast('Utworzono arkusz „' + n + '”');
    return n;
  },

  /* ---- obliczenia ---- */
  value(c, r, sheet = this.s, stack = new Set()) {
    const key = colName(c) + (r + 1);
    const raw = sheet.cells[key];
    if (raw == null || raw === '') return '';
    if (!raw.startsWith('=')) { const n = toNum(raw); return isNaN(n) ? raw : n; }
    sheet._cache = sheet._cache || {};
    if (key in sheet._cache) { const cv = sheet._cache[key]; if (cv && cv.err) throw new Error(cv.err); return cv; }
    if (stack.has(key)) throw new Error('#CYKL!');
    stack.add(key);
    let v;
    try {
      v = evalFormula(raw.slice(1), (cc, rr) => this.value(cc, rr, sheet, stack));
      if (typeof v === 'number' && !isFinite(v)) v = { err: '#LICZBA!' };
    } catch (e) { v = { err: e.message.startsWith('#') ? e.message : '#ARG!' }; }
    finally { stack.delete(key); }
    sheet._cache[key] = v;
    if (v && v.err) throw new Error(v.err);
    return v;
  },
  display(c, r) {
    try {
      const v = this.value(c, r);
      if (typeof v === 'number') return { text: this.fmt(v), num: true };
      return { text: String(v), num: false };
    } catch (e) { return { text: e.message, err: true }; }
  },
  fmt(v) { if (Number.isInteger(v)) return String(v); const a = Math.abs(v); return (a >= 1e6 || a < 1e-3 ? v.toPrecision(4) : String(+v.toFixed(a < 1 ? 4 : 2))).replace('.', ','); },
  recalc() { this.s._cache = {}; for (const td of this.table.querySelectorAll('td')) { if (td === this.editing) continue; const d = this.display(+td.dataset.c, +td.dataset.r); td.textContent = d.text; td.className = (d.num ? 'num' : '') + (d.err ? ' err' : ''); } this.paintSel(); },

  /* ---- interfejs ---- */
  render() {
    const s = this.s; let h = '<thead><tr><th class="rowh corner"></th>';
    for (let c = 0; c < s.cols; c++) h += `<th>${colName(c)}</th>`;
    h += '</tr></thead><tbody>';
    for (let r = 0; r < s.rows; r++) { h += `<tr><th class="rowh">${r + 1}</th>`; for (let c = 0; c < s.cols; c++) h += `<td data-c="${c}" data-r="${r}"></td>`; h += '</tr>'; }
    this.table.innerHTML = h + '</tbody>';
    this.editing = null;
    this.recalc(); this.renderTabs(); this.showSel();
  },
  renderTabs() {
    const t = $('#sheetTabs');
    t.innerHTML = this.sheets.map((s, i) => `<button data-i="${i}" class="${i === this.cur ? 'active' : ''}" title="Dwuklik: zmień nazwę">${esc(s.name)}</button>`).join('') + '<button data-new>+ arkusz</button><button data-del title="Usuń bieżący arkusz">🗑</button>';
    t.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-new')) return this.addSheet('Arkusz', []);
      if (b.hasAttribute('data-del')) { if (this.sheets.length > 1 && confirm('Usunąć arkusz „' + this.s.name + '”?')) { this.sheets.splice(this.cur, 1); this.cur = 0; this.render(); App.markDirty(); } return; }
      this.cur = +b.dataset.i; this.sel = { c: 0, r: 0, c2: 0, r2: 0 }; this.render(); Chart.draw();
    };
    t.ondblclick = e => { const b = e.target.closest('button[data-i]'); if (!b) return; const n = prompt('Nazwa arkusza:', this.sheets[+b.dataset.i].name); if (n) { this.sheets[+b.dataset.i].name = n; this.renderTabs(); App.markDirty(); } };
  },
  td(c, r) { return this.table.querySelector(`td[data-c="${c}"][data-r="${r}"]`); },
  norm() { const s = this.sel; return { c1: Math.min(s.c, s.c2), c2: Math.max(s.c, s.c2), r1: Math.min(s.r, s.r2), r2: Math.max(s.r, s.r2) }; },
  paintSel() {
    this.table.querySelectorAll('td.sel,td.cur').forEach(td => td.classList.remove('sel', 'cur'));
    const n = this.norm();
    if (n.c2 - n.c1 + n.r2 - n.r1 > 0) for (let r = n.r1; r <= n.r2; r++) for (let c = n.c1; c <= n.c2; c++) this.td(c, r)?.classList.add('sel');
    this.td(this.sel.c, this.sel.r)?.classList.add('cur');
  },
  showSel() {
    this.paintSel();
    const n = this.norm();
    $('#cellName').textContent = this.selectionRef();
    $('#formulaBar').value = this.s.cells[colName(this.sel.c) + (this.sel.r + 1)] ?? '';
    const td = this.td(this.sel.c, this.sel.r); if (td) td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (n.r2 > n.r1 || n.c2 > n.c1) { // suma/średnia zaznaczenia jak w Excelu
      const vals = this.selectionValues(false, true).flat().filter(x => typeof x === 'number');
      if (vals.length) $('#cellName').title = `Suma: ${this.fmt(vals.reduce((a, b) => a + b, 0))}  Średnia: ${this.fmt(vals.reduce((a, b) => a + b, 0) / vals.length)}  Liczba: ${vals.length}`;
    }
  },
  selectionRef() { const n = this.norm(); const a = colName(n.c1) + (n.r1 + 1), b = colName(n.c2) + (n.r2 + 1); return a === b ? a : a + ':' + b; },
  selectionValues(raw = false, typed = false) {
    const n = this.norm(), out = [];
    for (let r = n.r1; r <= n.r2; r++) {
      const row = [];
      for (let c = n.c1; c <= n.c2; c++) {
        if (raw) row.push(this.s.cells[colName(c) + (r + 1)] ?? '');
        else if (typed) { try { row.push(this.value(c, r)); } catch { row.push(''); } }
        else row.push(this.display(c, r).text);
      }
      out.push(row);
    }
    return out;
  },
  /** Wartości z zakresu A1:C30 (liczby jako number) — dla wykresu. */
  rangeValues(ref) {
    const [a, b] = ref.toUpperCase().split(':').map(parseRef); if (!a || !b) return null;
    this.s._cache = {};
    const out = [];
    for (let r = Math.min(a.r, b.r); r <= Math.max(a.r, b.r); r++) { const row = []; for (let c = Math.min(a.c, b.c); c <= Math.max(a.c, b.c); c++) { try { row.push(this.value(c, r)); } catch { row.push(NaN); } } out.push(row); }
    return out;
  },
  setRaw(c, r, v) {
    const key = colName(c) + (r + 1);
    if (v === '' || v == null) delete this.s.cells[key]; else this.s.cells[key] = String(v);
    if (r >= this.s.rows - 1) { this.s.rows += 20; this.render(); } else this.recalc();
    App.markDirty(); Chart.schedule();
  },
  onMouseDown(e) {
    const td = e.target.closest('td'); if (!td || td === this.editing) return;
    if (this.editing) this.commitEdit();
    const c = +td.dataset.c, r = +td.dataset.r;
    // klik podczas wpisywania formuły w pasku = wstaw odwołanie
    if (document.activeElement === $('#formulaBar') && $('#formulaBar').value.startsWith('=')) { e.preventDefault(); const fb = $('#formulaBar'); fb.setRangeText(colName(c) + (r + 1), fb.selectionStart, fb.selectionEnd, 'end'); return; }
    const again = !e.shiftKey && this.sel.c === c && this.sel.r === r && this.sel.c2 === c && this.sel.r2 === r;
    if (again && document.body.classList.contains('mobile')) { e.preventDefault(); return this.startEdit(); }
    if (e.shiftKey) { this.sel.c2 = c; this.sel.r2 = r; } else this.sel = { c, r, c2: c, r2: r };
    this.showSel(); this.wrap.focus();
    const over = ev => { const t = ev.target.closest('td'); if (t) { this.sel.c2 = +t.dataset.c; this.sel.r2 = +t.dataset.r; this.paintSel(); } };
    const up = () => { this.table.removeEventListener('mouseover', over); removeEventListener('mouseup', up); this.showSel(); };
    this.table.addEventListener('mouseover', over); addEventListener('mouseup', up);
  },
  move(dc, dr, extend) {
    const s = this.sel;
    if (extend) { s.c2 = Math.max(0, Math.min(this.s.cols - 1, s.c2 + dc)); s.r2 = Math.max(0, Math.min(this.s.rows - 1, s.r2 + dr)); }
    else { s.c = Math.max(0, Math.min(this.s.cols - 1, s.c + dc)); s.r = Math.max(0, Math.min(this.s.rows - 1, s.r + dr)); s.c2 = s.c; s.r2 = s.r; }
    this.showSel();
  },
  startEdit(initial) {
    const td = this.td(this.sel.c, this.sel.r); if (!td || this.editing === td) return;
    if (this.editing) this.commitEdit();
    this.editing = td;
    const raw = this.s.cells[colName(this.sel.c) + (this.sel.r + 1)] ?? '';
    td.innerHTML = '<input>'; const inp = td.firstChild;
    inp.value = initial ?? raw; inp.focus();
    inp.addEventListener('input', () => { $('#formulaBar').value = inp.value; });
    inp.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); this.commitEdit(); this.move(e.key === 'Tab' ? 1 : 0, e.key === 'Enter' ? (e.shiftKey ? -1 : 1) : 0); this.wrap.focus(); }
      if (e.key === 'Escape') { this.editing = null; this.recalc(); this.wrap.focus(); }
    });
    inp.addEventListener('blur', () => { if (this.editing === td) this.commitEdit(); });
  },
  commitEdit() {
    const td = this.editing; if (!td) return;
    const v = td.firstChild?.value ?? ''; this.editing = null;
    this.setRaw(+td.dataset.c, +td.dataset.r, v);
  },
  onKey(e) {
    if (this.editing || e.target !== this.wrap) return;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey;
    const moves = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], Tab: [1, 0], Enter: [0, 1] };
    if (moves[k]) { e.preventDefault(); return this.move(...moves[k], e.shiftKey && k.startsWith('Arrow')); }
    if (k === 'F2') { e.preventDefault(); return this.startEdit(); }
    if (k === 'Delete' || k === 'Backspace') {
      e.preventDefault(); const n = this.norm();
      for (let r = n.r1; r <= n.r2; r++) for (let c = n.c1; c <= n.c2; c++) delete this.s.cells[colName(c) + (r + 1)];
      this.recalc(); this.showSel(); App.markDirty(); Chart.schedule(); return;
    }
    if (ctrl && k.toLowerCase() === 'a') { e.preventDefault(); this.sel = { c: 0, r: 0, c2: this.s.cols - 1, r2: this.s.rows - 1 }; return this.showSel(); }
    if (!ctrl && !e.altKey && k.length === 1) { e.preventDefault(); this.startEdit(k); }
  },
  onPaste(e) {
    if (this.editing) return;
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain'); if (!text) return;
    const rows = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map(l => l.split('\t'));
    rows.forEach((row, i) => row.forEach((v, j) => {
      const key = colName(this.sel.c + j) + (this.sel.r + i + 1);
      if (v === '') delete this.s.cells[key]; else this.s.cells[key] = v;
    }));
    this.s.rows = Math.max(this.s.rows, this.sel.r + rows.length + 5);
    this.s.cols = Math.max(this.s.cols, this.sel.c + Math.max(...rows.map(r => r.length)));
    this.sel.c2 = this.sel.c + Math.max(...rows.map(r => r.length)) - 1; this.sel.r2 = this.sel.r + rows.length - 1;
    this.render(); App.markDirty(); Chart.schedule();
  },
  toCSV() {
    const s = this.s; let maxR = 0, maxC = 0;
    for (const k of Object.keys(s.cells)) { const p = parseRef(k); maxR = Math.max(maxR, p.r); maxC = Math.max(maxC, p.c); }
    s._cache = {};
    const lines = [];
    for (let r = 0; r <= maxR; r++) {
      const row = [];
      for (let c = 0; c <= maxC; c++) { let v; try { v = this.value(c, r); } catch (e) { v = e.message; } v = typeof v === 'number' ? String(v).replace('.', ',') : String(v); row.push(/[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v); }
      lines.push(row.join(';'));
    }
    return '﻿' + lines.join('\r\n'); // BOM + średnik: polski Excel otwiera poprawnie
  },
  parseCSV(text) {
    text = text.replace(/^﻿/, '');
    const first = text.split('\n')[0];
    const sep = first.includes('\t') ? '\t' : (first.split(';').length >= first.split(',').length ? ';' : ',');
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  },
};
App.modules.sheet = {
  serialize: () => ({ cur: Sheet.cur, sheets: Sheet.sheets.map(({ name, cells, cols, rows }) => ({ name, cells, cols, rows })) }),
  load: (o) => { Sheet.sheets = o.sheets; Sheet.cur = Math.min(o.cur || 0, o.sheets.length - 1); Sheet.render(); },
};
