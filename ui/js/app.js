// Start aplikacji.
'use strict';
window.addEventListener('DOMContentLoaded', async () => {
  Layout.init(); Widgets.init(); Mobile.init();
  Editor.init(); Sheet.init(); Chart.init(); MapView.init(); Tools.init(); Player.init(); Sim.init(); Slides.init();
  // przywróć ostatni stan (autozapis)
  try { const s = localStorage.getItem('korki-autosave'); if (s) App.load(JSON.parse(s)); } catch (e) { console.error(e); }
  $('#btnSave').onclick = () => App.saveProject();
  $('#btnLoad').onclick = () => App.loadProject();
  document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); App.saveProject(); } });
  addEventListener('beforeunload', () => App.autosave());
  if (App.isTauri) App.invoke('workspace_dir').then(d => $('#saveStatus').title = 'Folder roboczy: ' + d).catch(() => { });
  else $('#saveStatus').textContent = 'tryb przeglądarki';
});
