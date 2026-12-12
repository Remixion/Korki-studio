// Mały odtwarzacz muzyki w rogu ekranu (pliki lokalne lub strumień radiowy).
'use strict';
const Player = {
  list: [], idx: -1, shuffle: false, repeat: true,
  init() {
    this.a = $('#plAudio'); this.box = $('#player');
    this.a.volume = +(localStorage.getItem('korki-vol') ?? 0.6); $('#plVol').value = this.a.volume;
    $('#plToggle').onclick = () => { this.box.classList.toggle('collapsed'); $('#plToggle').textContent = this.box.classList.contains('collapsed') ? '▴' : '▾'; };
    $('#plAdd').onclick = () => $('#plFiles').click();
    $('#plFiles').onchange = e => {
      for (const f of e.target.files) this.list.push({ name: f.name.replace(/\.[^.]+$/, ''), url: URL.createObjectURL(f), local: true });
      e.target.value = ''; this.draw(); if (this.idx < 0) this.play(0);
    };
    $('#plAddUrl').onclick = () => { const u = $('#plUrl').value.trim(); if (!/^https?:\/\//.test(u)) return App.toast('Podaj adres http(s) strumienia'); this.list.push({ name: u.replace(/^https?:\/\//, '').slice(0, 40), url: u }); $('#plUrl').value = ''; this.draw(); this.saveUrls(); };
    $('#plPlay').onclick = () => { if (this.idx < 0 && this.list.length) return this.play(0); this.a.paused ? this.a.play() : this.a.pause(); };
    $('#plNext').onclick = () => this.next(); $('#plPrev').onclick = () => this.play(this.a.currentTime > 3 ? this.idx : this.idx - 1);
    $('#plShuffle').onclick = () => { this.shuffle = !this.shuffle; $('#plShuffle').classList.toggle('on', this.shuffle); };
    $('#plRepeat').onclick = () => { this.repeat = !this.repeat; $('#plRepeat').classList.toggle('on', this.repeat); };
    $('#plRepeat').classList.add('on');
    $('#plVol').oninput = e => { this.a.volume = +e.target.value; localStorage.setItem('korki-vol', e.target.value); };
    $('#plSeek').oninput = e => { if (isFinite(this.a.duration)) this.a.currentTime = e.target.value / 1000 * this.a.duration; };
    this.a.addEventListener('timeupdate', () => {
      const d = this.a.duration, t = this.a.currentTime, fm = x => isFinite(x) ? `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}` : '∞';
      $('#plTime').textContent = `${fm(t)} / ${fm(d)}`; if (isFinite(d)) $('#plSeek').value = t / d * 1000;
    });
    this.a.addEventListener('play', () => $('#plPlay').textContent = '⏸');
    this.a.addEventListener('pause', () => $('#plPlay').textContent = '▶');
    this.a.addEventListener('ended', () => this.next(true));
    this.a.addEventListener('error', () => { if (this.idx >= 0) App.toast('Nie można odtworzyć: ' + this.list[this.idx].name); });
    // skróty: Ctrl+Alt+Spacja = pauza, Ctrl+Alt+→ = następny
    document.addEventListener('keydown', e => { if (e.ctrlKey && e.altKey) { if (e.code === 'Space') { e.preventDefault(); $('#plPlay').click(); } if (e.key === 'ArrowRight') this.next(); } });
    this.drag();
    try { (JSON.parse(localStorage.getItem('korki-streams') || '[]')).forEach(s => this.list.push(s)); } catch { }
    this.draw();
  },
  saveUrls() { localStorage.setItem('korki-streams', JSON.stringify(this.list.filter(x => !x.local))); },
  play(i) {
    if (!this.list.length) return;
    this.idx = (i + this.list.length) % this.list.length;
    const it = this.list[this.idx]; this.a.src = it.url; this.a.play().catch(() => { });
    $('#plNow').textContent = it.name; $('#plNow').title = it.name; this.draw();
  },
  next(auto) {
    if (!this.list.length) return;
    if (this.shuffle) return this.play(Math.floor(Math.random() * this.list.length));
    if (auto && !this.repeat && this.idx === this.list.length - 1) return;
    this.play(this.idx + 1);
  },
  draw() {
    $('#plList').innerHTML = this.list.map((x, i) => `<li class="${i === this.idx ? 'playing' : ''}" data-i="${i}"><span>${esc(x.name)}${x.local ? '' : ' 📻'}</span><button data-del="${i}">✕</button></li>`).join('') || '<li class="muted">Dodaj pliki (MP3, FLAC, OGG…) lub adres radia internetowego.</li>';
    $('#plList').onclick = e => {
      if (e.target.dataset.del != null) { const i = +e.target.dataset.del; if (i === this.idx) { this.a.pause(); this.idx = -1; $('#plNow').textContent = 'Brak utworu'; } else if (i < this.idx) this.idx--; this.list.splice(i, 1); this.draw(); this.saveUrls(); return; }
      const li = e.target.closest('li[data-i]'); if (li) this.play(+li.dataset.i);
    };
  },
  drag() {
    const h = $('#plHead');
    h.addEventListener('mousedown', e => {
      if (e.target.closest('button')) return;
      const r = this.box.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
      const mv = ev => { this.box.style.left = Math.max(0, Math.min(innerWidth - r.width, ev.clientX - ox)) + 'px'; this.box.style.top = Math.max(0, Math.min(innerHeight - 40, ev.clientY - oy)) + 'px'; this.box.style.right = 'auto'; this.box.style.bottom = 'auto'; };
      const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); };
      addEventListener('mousemove', mv); addEventListener('mouseup', up);
    });
  },
};
