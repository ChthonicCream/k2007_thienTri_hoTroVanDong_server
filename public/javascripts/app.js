'use strict';

const views = {
  dashboard: { title: 'Dashboard', view: DashboardView },
  exercises: { title: 'Exercises', view: ExercisesView },
  manual: { title: 'Manual Control', view: ManualView },
  raw: { title: 'Raw Data', view: RawDataView },
  sessions: { title: 'Session History', view: SessionsView },
  'session-detail': { title: 'Session Detail', view: SessionDetailView, hasId: true },
  firmware: { title: 'Firmware', view: FirmwareView },
  progress: { title: 'Progress', view: ProgressView }
};

let current = null;
let currentExtra = null;

function go(viewName, extra) {
  if (!views[viewName]) viewName = 'dashboard';
  const cls = views[viewName];
  if (cls.hasId && !extra) {
    viewName = 'sessions';
    currentExtra = null;
    return go.call(window, 'sessions');
  }
  currentExtra = extra !== undefined ? extra : null;

  const host = qs('#view');
  if (current && current.destroy) {
    try { current.destroy(); } catch (e) { console.error('[view destroy]', e); }
  }
  host.innerHTML = '';
  current = cls.view;
  try {
    if (cls.hasId) current.render(host, currentExtra);
    else current.render(host);
  } catch (e) {
    console.error('[view render]', e);
    host.innerHTML = '<div class="muted">View failed to load: ' + esc(e.message) + '</div>';
  }
  qs('#top-title').textContent = cls.title;
  qsa('.nav-item').forEach((a) => a.classList.toggle('active', a.dataset.view === viewName || (a.dataset.view === 'sessions' && viewName === 'session-detail')));
  window.scrollTo(0, 0);
}

window.go = go;

document.addEventListener('DOMContentLoaded', () => {
  qsa('.nav-item').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      go(a.dataset.view);
    });
  });

  qs('#top-emergency').addEventListener('click', () => {
    const d = getSelectedDevice();
    if (!d || !d.online) return toast('Device offline', 'error');
    if (!window.confirm('Confirm EMERGENCY STOP? This halts motors immediately.')) return;
    Socket.sendCommand('emergency_stop', { deviceId: d.id })
      .then((r) => { if (r.ok) toast('EMERGENCY STOP sent', 'error'); })
      .catch((e) => toast(e.message, 'error'));
  });

  // device selection lives only in dashboard; keep sidebar status current
  bus.on('device:status', () => updateSidebar());
  bus.on('devices:changed', () => updateSidebar());

  refreshDevices()
    .then(() => {
      updateSidebar();
      go('dashboard');
    })
    .catch(() => {
      toast('Cannot load devices', 'error');
      go('dashboard');
    });

  setInterval(() => refreshDevices().catch(() => {}), 15000);
});

function updateSidebar() {
  const d = getSelectedDevice();
  const sd = qs('#side-device');
  const topBadge = qs('#top-dev-status');
  if (!d) {
    sd.textContent = 'No device';
    topBadge.textContent = 'NO DEVICE';
    topBadge.className = 'badge badge-off';
    return;
  }
  sd.innerHTML = '<b>' + esc(d.name || d.id) + '</b><br/>' + esc(d.id) + '<br/><span class="muted">' + (d.online ? 'Online' : 'Offline') + '</span>';
  topBadge.textContent = d.online ? 'ONLINE' : 'OFFLINE';
  topBadge.className = 'badge ' + (d.online ? 'badge-on' : 'badge-off');
}
window.updateSidebar = updateSidebar;