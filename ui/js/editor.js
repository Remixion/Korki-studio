// Edytor dokumentu (jak Word): style, numeracja rysunków/wzorów/tabel, spis treści, eksport.
'use strict';
const Editor = {
  init() {
    this.el = $('#doc');
    if (!this.el.innerHTML.trim()) this.el.innerHTML = this.template();
    document.execCommand('defaultParagraphSeparator', false, 'p');
    $$('#docToolbar [data-cmd]').forEach(b => b.addEventListener('mousedown', e => { e.preventDefault(); document.execCommand(b.dataset.cmd); this.changed(); }));
    $('#docBlock').addEventListener('change', e => { this.el.focus(); this.restore(); document.execCommand('formatBlock', false, e.target.value); e.target.value = 'p'; this.changed(); });
    this.el.addEventListener('input', () => this.changed());
    this.el.addEventListener('keyup', () => this.remember());
    this.el.addEventListener('mouseup', () => this.remember());
    this.el.addEventListener('paste', e => {
      // wklejanie jako czysty tekst (bez śmieciowego formatowania z przeglądarek/PDF)
      const html = e.clipboardData.getData('text/html');
      if (html && /<table/i.test(html)) return; // tabele z Excela zostawiamy
      e.preventDefault();
      document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
    });
    $('#docImage').onclick = () => $('#docImageFile').click();
    $('#docImageFile').onchange = e => {
      const f = e.target.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => this.insertFigure(r.result, f.name.replace(/\.[^.]+$/, ''));
      r.readAsDataURL(f); e.target.value = '';
    };
    $('#docFigure').onclick = () => this.insertFigure(Chart.toDataURL(), $('#chartTitle').value || 'Wykres');
    $('#docTable').onclick = () => this.insertTableFromSheet();
    $('#docEq').onclick = () => {
      const tex = prompt('Wzór (tekst, np. q = k · v):', 'q = k · v'); if (!tex) return;
      this.insertHTML(`<div class="eq" contenteditable="true"><span>${esc(tex)}</span><span class="eqn">(#)</span></div><p><br></p>`);
    };
    $('#docToc').onclick = () => this.toc(true);
    $('#docExport').onclick = () => this.export();
    $('#docPrint').onclick = () => { this.renumber(); window.print(); };
    this.changed(true);
  },

  template() {
    return `<h1 class="nocap">Wpływ zarządzania ruchem na redukcję kongestii w sieci drogowej miasta</h1>
<p class="center" style="text-align:center">Praca inżynierska — wersja robocza</p>
<div class="toc"></div>
<h1>1. Wstęp</h1>
<p>Kongestia ruchu drogowego jest jednym z kluczowych problemów współczesnych aglomeracji. Celem pracy jest …</p>
<h1>2. Przegląd literatury</h1>
<h2>2.1. Modele makroskopowe</h2>
<p>Podstawową zależnością teorii ruchu jest równanie ciągłości strumienia:</p>
<div class="eq"><span>q = k · v</span><span class="eqn">(#)</span></div>
<p>gdzie q — natężenie [poj/h], k — gęstość [poj/km], v — prędkość średnia [km/h].</p>
<h2>2.2. Modele mikroskopowe</h2>
<p>Model IDM (Intelligent Driver Model) opisuje przyspieszenie pojedynczego pojazdu w zależności od odstępu i różnicy prędkości względem pojazdu poprzedzającego …</p>
<h1>3. Metodyka badań</h1>
<p></p>
<h1>4. Wyniki symulacji</h1>
<p></p>
<h1>5. Wnioski</h1>
<p></p>
<h1 class="nocap">Bibliografia</h1>
<div id="bibList"></div>`;
  },

  remember() { const s = getSelection(); if (s.rangeCount && this.el.contains(s.anchorNode)) this.range = s.getRangeAt(0).cloneRange(); },
  restore() { if (this.range) { const s = getSelection(); s.removeAllRanges(); s.addRange(this.range); } },
  insertHTML(html) {
    this.el.focus(); this.restore();
    if (!this.range) { const r = document.createRange(); r.selectNodeContents(this.el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
    document.execCommand('insertHTML', false, html);
    this.changed();
  },
  insertFigure(src, caption) {
    if (!src) return App.toast('Brak obrazu');
    this.insertHTML(`<figure contenteditable="false"><img src="${src}"><figcaption contenteditable="true">Rys. # ${esc(caption)}</figcaption></figure><p><br></p>`);
  },
  insertTableFromSheet() {
    const data = Sheet.selectionValues();
    if (!data || !data.length) return App.toast('Zaznacz najpierw zakres w arkuszu');
    const rows = data.map((r, i) => '<tr>' + r.map(v => i === 0 ? `<th>${esc(v)}</th>` : `<td>${esc(v)}</td>`).join('') + '</tr>').join('');
    this.insertHTML(`<p class="tcap">Tabela # Tytuł tabeli</p><table>${rows}</table><p class="nocap" style="font-size:10pt;text-indent:0">Źródło: opracowanie własne.</p><p><br></p>`);
  },

  /** Automatyczna numeracja rysunków, tabel i wzorów (z numerem rozdziału). */
  renumber() {
    let ch = 0, fig = 0, tab = 0, eq = 0;
    const walker = this.el.querySelectorAll('h1, figcaption, .tcap, .eq .eqn');
    walker.forEach(n => {
      if (n.tagName === 'H1') { if (/^\d+\./.test(n.textContent.trim())) { ch = parseInt(n.textContent); fig = tab = eq = 0; } return; }
      const pre = ch ? ch + '.' : '';
      if (n.tagName === 'FIGCAPTION') n.textContent = n.textContent.replace(/^Rys\.\s*[\d.#]*/, 'Rys. ' + pre + (++fig) + '.');
      else if (n.classList.contains('tcap')) n.textContent = n.textContent.replace(/^Tabela\s*[\d.#]*/, 'Tabela ' + pre + (++tab) + '.');
      else n.textContent = '(' + pre + (++eq) + ')';
    });
  },

  toc(force) {
    const box = this.el.querySelector('.toc'); if (!box) { if (force) { this.insertHTML('<div class="toc"></div>'); return this.toc(); } return; }
    const hs = $$('h1, h2, h3', this.el).filter(h => !h.closest('.toc') && h !== this.el.querySelector('h1.nocap'));
    box.contentEditable = 'false';
    box.innerHTML = '<b>Spis treści</b>' + hs.map(h => `<div style="padding-left:${(+h.tagName[1] - 1) * 14}pt">${esc(h.textContent)}</div>`).join('');
  },

  stats() {
    const txt = this.el.innerText || '';
    const chars = txt.replace(/\n/g, '').length;
    const words = (txt.match(/[\p{L}\p{N}]+/gu) || []).length;
    // strona znormalizowana = 1800 znaków ze spacjami
    $('#docStats').innerHTML = `<span>Słowa: <b>${words}</b></span><span>Znaki: <b>${chars}</b></span><span>Stron znorm.: <b>${(chars / 1800).toFixed(1).replace('.', ',')}</b></span><span>Rozdziały: <b>${this.el.querySelectorAll('h1').length}</b></span><span class="muted">Ctrl+B/I/U · Ctrl+S zapis · Esc zamyka maksymalizację</span>`;
  },

  changed(initial) {
    clearTimeout(this._t);
    this._t = setTimeout(() => { this.renumber(); this.toc(); this.stats(); }, initial ? 0 : 400);
    if (!initial) App.markDirty();
  },

  export() {
    this.renumber(); this.toc();
    const css = `body{font-family:"Times New Roman",serif;font-size:12pt;line-height:1.5;text-align:justify}
h1{font-size:16pt}h2{font-size:14pt}h3{font-size:12pt}p{margin:0 0 6pt;text-indent:1.25cm}
figure{text-align:center}figcaption,.tcap{font-size:10pt;text-align:center}table{border-collapse:collapse;margin:auto}td,th{border:1px solid #000;padding:2px 6px}
.eq{text-align:center;font-style:italic}.toc{margin:8pt 0}`;
    const body = this.el.innerHTML;
    const name = ($('#projName').value || 'praca') + '';
    const doc = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(name)}</title><style>@page{size:21cm 29.7cm;margin:2.5cm 2cm 2.5cm 3.5cm}${css}</style></head><body>${body}</body></html>`;
    App.exportFile(name + '.doc', doc, 'application/msword');
    App.exportFile(name + '.html', doc, 'text/html');
  },
};
App.modules.doc = { serialize: () => Editor.el.innerHTML, load: (h) => { Editor.el.innerHTML = h; Editor.changed(true); } };
