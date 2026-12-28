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
let authEnabled = false;
let authAuthenticated = true;
let authModalOpen = false;

function showAuthModal() {
  if (authModalOpen) return;
  authModalOpen = true;
  const wrap = document.createElement('div');
  wrap.id = 'auth-modal-wrap';
  wrap.innerHTML = `
    <div class="overlay"></div>
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title">
      <div class="modal-head">
        <h3 id="auth-modal-title">Sign in</h3>
      </div>
      <div class="modal-body">
        <p class="muted" style="margin-bottom:12px">This server requires an API token to access device controls and telemetry.</p>
        <div class="form-row">
          <label for="auth-token-input">API token</label>
          <input id="auth-token-input" type="password" placeholder="Enter API_TOKEN" autocomplete="current-password" />
        </div>
        <div id="auth-error" class="muted" style="color:var(--err);min-height:18px;font-size:13px"></div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-primary" id="auth-submit">Sign in</button>
      </div>
    </div>
  `;
  document.body.appendChild(wrap);

  const input = qs('#auth-token-input', wrap);
  const btn = qs('#auth-submit', wrap);
  const errEl = qs('#auth-error', wrap);
  if (input) input.focus();

  async function submit() {
    const token = input ? input.value.trim() : '';
    if (!token) {
      if (errEl) errEl.textContent = 'Please enter an API token.';
      return;
    }
    btn.disabled = true;
    errEl.textContent = '';
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token })
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        errEl.textContent = d.message || 'Invalid API token.';
        btn.disabled = false;
        return;
      }
      authAuthenticated = true;
      closeAuthModal();
      Socket.reconnect();
      refreshDevices().then(() => {
        updateSidebar();
        go(current ? (document.querySelector('.nav-item.active')?.dataset.view || 'dashboard') : 'dashboard');
      }).catch(() => go('dashboard'));
    } catch (e) {
      errEl.textContent = 'Cannot reach server.';
      btn.disabled = false;
    }
  }

  btn.addEventListener('click', submit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submit();
  });
}

function closeAuthModal() {
  const wrap = document.getElementById('auth-modal-wrap');
  if (wrap) wrap.remove();
  authModalOpen = false;
}

function bootDashboard() {
  refreshDevices()
    .then(() => {
      updateSidebar();
      go('dashboard');
    })
    .catch(() => {
      toast('Cannot load devices', 'error');
      go('dashboard');
    });
}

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
  bus.on('auth:required', () => {
    authEnabled = true;
    authAuthenticated = false;
    updateSidebar();
    showAuthModal();
  });

  fetch('/api/auth/status')
    .then((r) => r.json())
    .then((s) => {
      authEnabled = !!s.authEnabled;
      authAuthenticated = !!s.authenticated;
      if (authEnabled && !authAuthenticated) {
        showAuthModal();
        return;
      }
      bootDashboard();
    })
    .catch(() => bootDashboard());

  setInterval(() => {
    if (!authEnabled || authAuthenticated) refreshDevices().catch(() => {});
  }, 15000);
});

function updateSidebar() {
  const d = getSelectedDevice();
  const sd = qs('#side-device');
  const topBadge = qs('#top-dev-status');
  const signOutBtn = authEnabled && authAuthenticated
    ? '<div style="margin-top:10px"><button class="btn btn-sm" id="side-signout">Sign out</button></div>'
    : '';
  if (!d) {
    sd.innerHTML = 'No device' + signOutBtn;
    topBadge.textContent = 'NO DEVICE';
    topBadge.className = 'badge badge-off';
  } else {
    sd.innerHTML = '<b>' + esc(d.name || d.id) + '</b><br/>' + esc(d.id) + '<br/><span class="muted">' + (d.online ? 'Online' : 'Offline') + '</span>' + signOutBtn;
    topBadge.textContent = d.online ? 'ONLINE' : 'OFFLINE';
    topBadge.className = 'badge ' + (d.online ? 'badge-on' : 'badge-off');
  }
  const btn = qs('#side-signout');
  if (btn) {
    btn.addEventListener('click', async () => {
      await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
      authAuthenticated = false;
      updateSidebar();
      showAuthModal();
    });
  }
}
window.updateSidebar = updateSidebar;