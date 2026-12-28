'use strict';

const ManualView = (() => {
  let links = [];

  function render(root) {
    root.innerHTML = `
      <h2>Manual Control</h2>
      <div id="manual-status-line" class="device-select-row">
        <span class="muted">Device:</span> <span id="manual-devname">-</span>
        <span id="manual-devbadge" class="badge badge-off">OFFLINE</span>
      </div>
      <div class="grid grid-2">
        ${motorCard(1)}
        ${motorCard(2)}
      </div>
      <div class="card danger-card">
        <div class="card-title">Emergency</div>
        <div class="btn-row">
          <button class="btn btn-danger btn-lg" id="manual-stopall">Stop All Motors</button>
          <button class="btn btn-red-glow btn-lg" id="manual-emergency">EMERGENCY STOP</button>
        </div>
      </div>
      <div class="card" id="manual-log-card">
        <div class="card-title">Last Commands</div>
        <div id="manual-log"></div>
      </div>
    `;

    qsa('.motor-panel').forEach((panel) => {
      const motor = Number(panel.dataset.motor);
      const speedInput = qs('.m-speed', panel);
      speedInput.addEventListener('input', () => {
        qs('.m-speedval', panel).textContent = speedInput.value;
      });
      qsa('.m-dpad button', panel).forEach((btn) => {
        btn.addEventListener('click', () => {
          qsa('.m-dpad button', panel).forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          sendPreset(motor, btn.dataset.dir);
        });
      });
      qs('.m-apply', panel).addEventListener('click', () => applyCustom(motor));
      qs('.m-stop', panel).addEventListener('click', () => sendPreset(motor, 'STOP'));
    });

    qs('#manual-stopall').addEventListener('click', () => stopAll());
    qs('#manual-emergency').addEventListener('click', () => emergencyStop());

    links = [
      bus.on('device:status', updateHeader),
      bus.on('devices:changed', updateHeader),
      bus.on('device:ack', (a) => log('ack', a))
    ];
    updateHeader();
    renderLog();
  }

  function motorCard(i) {
    return `
      <div class="card motor-panel motor-card-${i}" data-motor="${i}">
        <div class="card-title">Motor ${i}</div>
        <div class="m-dpad">
          <button class="btn btn-lg" data-dir="FORWARD">FORWARD &#9650;</button>
          <button class="btn btn-lg" data-dir="REVERSE">REVERSE &#9660;</button>
        </div>
        <div class="form-row">
          <label>Speed (PWM)</label>
          <input class="m-speed" type="range" min="0" max="255" value="100" />
          <b class="m-speedval">100</b>
        </div>
        <div class="btn-row">
          <button class="btn btn-primary m-apply">Apply</button>
          <button class="btn btn-warn m-stop">Stop</button>
        </div>
      </div>`;
  }

  function device() {
    const d = getSelectedDevice();
    return d;
  }

  function updateHeader() {
    const d = device();
    const dev = qs('#manual-devname');
    const badge = qs('#manual-devbadge');
    if (!d) {
      dev.textContent = '-';
      badge.textContent = 'NO DEVICE';
      badge.className = 'badge badge-off';
      return;
    }
    dev.textContent = d.name + ' (' + d.id + ')';
    badge.textContent = d.online ? 'ONLINE' : 'OFFLINE';
    badge.className = 'badge ' + (d.online ? 'badge-on' : 'badge-off');
    qsa('.motor-panel .btn').forEach((b) => { b.disabled = !d.online || !!Store.otaActive; });
  }

  function requireOnline() {
    const d = device();
    if (!d) return toast('No device', 'error');
    if (Store.otaActive) {
      toast('OTA in progress — manual control disabled', 'error');
      return null;
    }
    if (!d.online) {
      toast('Device offline - command not sent', 'error');
      return null;
    }
    return d;
  }

  async function sendPreset(motor, direction) {
    const d = requireOnline();
    if (!d) return;
    let payload;
    if (direction === 'STOP') {
      payload = { deviceId: d.id, motor, direction: 'STOP' };
    } else {
      payload = { deviceId: d.id, motor, direction, speed: 120 };
    }
    try {
      const res = await Socket.sendCommand('command:manual', payload);
      if (res.ok) log('command', 'Motor ' + motor + ' ' + direction);
    } catch (e) {
      toast(e.message, 'error');
      log('error', e.message);
    }
  }

  function applyCustom(motor) {
    const d = requireOnline();
    if (!d) return;
    const panel = document.querySelector('.motor-panel[data-motor="' + motor + '"]');
    const active = panel.querySelector('.m-dpad button.active');
    const dir = active ? active.dataset.dir : 'FORWARD';
    const speed = Number(panel.querySelector('.m-speed').value);
    Socket.sendCommand('command:manual', { deviceId: d.id, motor, direction: dir, speed })
      .then((res) => {
        if (res.ok) log('command', 'Motor ' + motor + ' ' + dir + ' @ ' + speed);
      })
      .catch((e) => {
        toast(e.message, 'error');
        log('error', e.message);
      });
  }

  function stopAll() {
    const d = requireOnline();
    if (!d) return;
    Socket.sendCommand('stop', { deviceId: d.id })
      .then((res) => {
        if (res.ok) log('command', 'Stop all motors');
      })
      .catch((e) => {
        toast(e.message, 'error');
        log('error', e.message);
      });
  }

  function emergencyStop() {
    const d = requireOnline();
    if (!d) return;
    if (!window.confirm('Confirm EMERGENCY STOP? This halts motors immediately.')) return;
    Socket.sendCommand('emergency_stop', { deviceId: d.id })
      .then((res) => {
        if (res.ok) log('EMERGENCY', 'Emergency stop sent');
      })
      .catch((e) => {
        toast(e.message, 'error');
        log('error', e.message);
      });
  }

  function log(kind, msg) {
    const t = new Date().toLocaleTimeString();
    const entry = { t, kind, msg };
    const history = (window._manualLog = window._manualLog || []);
    history.push(entry);
    if (history.length > 20) history.shift();
    renderLog();
  }

  function renderLog() {
    const el = qs('#manual-log');
    if (!el) return;
    const history = window._manualLog || [];
    el.innerHTML = history.length ? history.map((h) => `
      <div class="log-line">
        <span class="muted">${h.t}</span>
        <span class="log-${h.kind}">[${esc(h.kind)}]</span>
        ${esc(h.msg)}
      </div>`).join('')
      : '<div class="muted">No commands yet.</div>';
  }

  function destroy() {
    links.forEach((fn) => fn());
  }

  return { render, destroy };
})();
window.ManualView = ManualView;