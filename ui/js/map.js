// Mapa (OpenStreetMap + Leaflet): wyszukiwanie, punkty pomiarowe, pomiar odległości.
'use strict';
const MapView = {
  points: [], mode: null, measure: [],
  init() {
    this.map = L.map('map', { zoomControl: true }).setView([52.2297, 21.0122], 12);
    const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' });
    const topo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: '© OpenTopoMap, © OpenStreetMap' });
    const hot = L.tileLayer('https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OSM France, © OpenStreetMap' });
    osm.addTo(this.map);
    L.control.layers({ 'OpenStreetMap': osm, 'Humanitarna (czytelne drogi)': hot, 'Topograficzna': topo }).addTo(this.map);
    L.control.scale({ imperial: false }).addTo(this.map);
    this.layer = L.layerGroup().addTo(this.map);
    this.mLayer = L.layerGroup().addTo(this.map);

    $('#mapGo').onclick = () => this.search();
    $('#mapSearch').addEventListener('keydown', e => { if (e.key === 'Enter') this.search(); });
    $('#mapMarkMode').onclick = () => this.setMode(this.mode === 'mark' ? null : 'mark');
    $('#mapMeasure').onclick = () => this.setMode(this.mode === 'measure' ? null : 'measure');
    $('#mapToSheet').onclick = () => {
      if (!this.points.length) return App.toast('Dodaj najpierw punkty na mapie');
      Sheet.addSheet('Punkty pomiarowe', [['Nr', 'Nazwa / opis', 'Szer. geogr.', 'Dł. geogr.']].concat(this.points.map((p, i) => [i + 1, p.note, p.lat.toFixed(6), p.lng.toFixed(6)])));
    };
    $('#mapTraffic').onclick = () => { const c = this.map.getCenter(); App.openUrl(`https://www.google.com/maps/@${c.lat.toFixed(5)},${c.lng.toFixed(5)},${this.map.getZoom()}z/data=!5m1!1e1`); };
    this.map.on('click', e => this.onClick(e));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && this.mode) this.setMode(null); });
    window.addEventListener('resize', () => this.map.invalidateSize());
    new ResizeObserver(() => this.map.invalidateSize()).observe($('#map'));
  },
  setMode(m) {
    this.mode = m;
    $('#mapMarkMode').classList.toggle('on', m === 'mark'); $('#mapMeasure').classList.toggle('on', m === 'measure');
    if (m !== 'measure') { this.measure = []; this.mLayer.clearLayers(); }
    $('#mapInfo').textContent = m === 'mark' ? 'Kliknij na mapie, aby dodać punkt' : m === 'measure' ? 'Klikaj kolejne punkty trasy (Esc kończy)' : '';
    this.map.getContainer().style.cursor = m ? 'crosshair' : '';
  },
  onClick(e) {
    if (this.mode === 'mark') {
      const note = prompt('Opis punktu (np. „Skrzyżowanie A – pomiar natężenia”):', 'Punkt ' + (this.points.length + 1));
      if (note === null) return;
      this.points.push({ lat: e.latlng.lat, lng: e.latlng.lng, note }); this.drawPoints(); App.markDirty();
    } else if (this.mode === 'measure') {
      this.measure.push(e.latlng); this.mLayer.clearLayers();
      L.polyline(this.measure, { color: '#ef5b5b', weight: 3 }).addTo(this.mLayer);
      this.measure.forEach(p => L.circleMarker(p, { radius: 4, color: '#ef5b5b' }).addTo(this.mLayer));
      let d = 0; for (let i = 1; i < this.measure.length; i++) d += this.map.distance(this.measure[i - 1], this.measure[i]);
      const t50 = d / (50 / 3.6), t30 = d / (30 / 3.6);
      $('#mapInfo').textContent = `Długość: ${d >= 1000 ? (d / 1000).toFixed(2) + ' km' : d.toFixed(0) + ' m'} · czas przejazdu przy 50 km/h: ${(t50 / 60).toFixed(1)} min, przy 30 km/h: ${(t30 / 60).toFixed(1)} min`;
    }
  },
  drawPoints() {
    this.layer.clearLayers();
    this.points.forEach((p, i) => {
      const m = L.marker([p.lat, p.lng]).addTo(this.layer);
      const div = document.createElement('div');
      div.innerHTML = `<b>${i + 1}. ${esc(p.note)}</b><br><small>${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}</small><br><button data-a="ren">Zmień opis</button> <button data-a="del">Usuń</button>`;
      div.onclick = ev => {
        const a = ev.target.dataset.a;
        if (a === 'del') { this.points.splice(i, 1); this.drawPoints(); App.markDirty(); }
        if (a === 'ren') { const n = prompt('Opis:', p.note); if (n) { p.note = n; this.drawPoints(); App.markDirty(); } }
      };
      m.bindPopup(div).bindTooltip(String(i + 1), { permanent: true, direction: 'top', offset: [-15, -12] });
    });
  },
  async search() {
    const q = $('#mapSearch').value.trim(); if (!q) return;
    try {
      const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=pl&q=' + encodeURIComponent(q));
      const j = await r.json();
      if (!j.length) return App.toast('Nie znaleziono: ' + q);
      const b = j[0].boundingbox.map(Number);
      this.map.fitBounds([[b[0], b[2]], [b[1], b[3]]], { maxZoom: 17 });
      $('#mapInfo').textContent = j[0].display_name;
    } catch (e) { App.toast('Wyszukiwanie niedostępne (brak internetu?)'); }
  },
};
App.modules.map = {
  serialize: () => ({ points: MapView.points, center: MapView.map.getCenter(), zoom: MapView.map.getZoom() }),
  load: (o) => { MapView.points = o.points || []; MapView.drawPoints(); if (o.center) MapView.map.setView(o.center, o.zoom || 12); },
};
