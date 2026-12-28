'use strict';

const DashboardView = (() => {
  let chart = null;
  let timer = null;
  let seq = 0;
  let sessionLinks = [];

  function deviceId() {
    const d = getSelectedDevice();
    return d ? d.id : null;
  }

  function render(root) {
    root.innerHTML = `
      <h2>Dashboard</h2>

      <div class="device-select-row">
        <span class="muted">Device:</span>
        <select id="dash-device-select" class="select"></select>
        <span id="dash-device-status" class="badge badge-off">OFFLINE</span>
      </div>

      <div class="grid grid-3">
        <div class="card">
          <div class="card-title">Device State</div>
          <div class="big-state" id="dash-state">READY</div>
          <div class="kv-grid">
            <div><span>Mode</span><b id="dash-mode">-</b></div>
            <div><span>RSSI</span><b id="dash-rssi">-</b></div>
            <div><span>Battery</span><b id="dash-battery">-</b></div>
            <div><span>Last seen</span><b id="dash-lastseen">-</b></div>
            <div><span>Firmware</span><b id="dash-firmware">-</b></div>
            <div><span>Update</span><b id="dash-update">-</b></div>
          </div>
          <div class="btn-row" id="dash-ota-row"></div>
        </div>
        <div class="card motor-card-1">
          <div class="card-title">Motor 1</div>
          <div class="motor-num" id="dash-m1-speed">0</div>
          <div class="motor-sub"><span id="dash-m1-dir">STOP</span> <span class="badge badge-off" id="dash-m1-running">OFF</span></div>
        </div>
        <div class="card motor-card-2">
          <div class="card-title">Motor 2</div>
          <div class="motor-num" id="dash-m2-speed">0</div>
          <div class="motor-sub"><span id="dash-m2-dir">STOP</span> <span class="badge badge-off" id="dash-m2-running">OFF</span></div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">Current Exercise / Session</div>
        <div id="dash-exercise-body">
          <div class="muted">No active exercise</div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">Live Motor Command (PWM 0-255)</div>
        <div class="chart-wrap"><canvas id="dash-chart"></canvas></div>
      </div>
    `;

    const sel = qs('#dash-device-select');
    sel.addEventListener('change', () => {
      setSelectedDevice(sel.value);
      refreshDevices();
    });

    buildChart();
    timer = setInterval(() => {
      if (seq++ % 5 === 0) drawChart();
    }, 250);

    sessionLinks = [
      bus.on('devices:changed', () => updateDeviceSelect()),
      bus.on('device:status', () => updateAll()),
      bus.on('device:telemetry', () => updateAll()),
      bus.on('exercise:updated', () => updateExercise()),
      bus.on('session:updated', () => loadSession()),
      bus.on('ota:status', () => updateAll()),
      bus.on('ota:success', () => updateAll()),
      bus.on('ota:failed', () => updateAll()),
      bus.on('device:selected', () => {
        updateDeviceSelect();
        refreshDevices();
      })
    ];

    loadSession();
    updateAll();
  }

  function updateDeviceSelect() {
    const sel = qs('#dash-device-select');
    if (!sel) return;
    const cur = getSelectedDevice();
    sel.innerHTML = Store.devices.length
      ? Store.devices
        .map((d) => `<option value="${esc(d.id)}" ${cur && cur.id === d.id ? 'selected' : ''}>${esc(d.name || d.id)} · ${d.online ? 'ONLINE' : 'OFFLINE'}</option>`)
        .join('')
      : '<option value="">No device</option>';
    const badge = qs('#dash-device-status');
    if (badge) {
      badge.textContent = cur ? (cur.online ? 'ONLINE' : 'OFFLINE') : 'NO DEVICE';
      badge.className = 'badge ' + (cur && cur.online ? 'badge-on' : cur && cur.status === 'ERROR' ? 'badge-err' : 'badge-off');
    }
  }

  function updateAll() {
    const d = getSelectedDevice();
    const live = Store.live;
    if (!d) {
      setText('#dash-state', 'NO DEVICE');
      updateDeviceSelect();
      return;
    }
    setText('#dash-state', (live.state.state || live.state.mode || 'READY').replace('_', ' '));
    setText('#dash-mode', live.state.mode || live.state.state || '-');
    setText('#dash-rssi', live.state.rssi != null ? live.state.rssi + ' dBm' : '-');
    const batPct = live.state.batteryPct != null ? live.state.batteryPct : d.batteryPct;
    const batV = live.state.batteryVoltage != null ? live.state.batteryVoltage : d.batteryVoltage;
    const batEl = qs('#dash-battery');
    if (batEl) {
      if (batPct != null && batV != null) batEl.textContent = `${batPct}% (${batV}V)`;
      else if (batPct != null) batEl.textContent = `${batPct}%`;
      else if (batV != null) batEl.textContent = `${batV}V`;
      else batEl.textContent = '-';
      batEl.style.color = (batPct != null && batPct < 20) ? 'var(--err)' : '';
    }
    setText('#dash-lastseen', d.last_seen ? fmtClock(d.last_seen) : '-');
    setText('#dash-firmware', d.firmware_version || '-');

    updateOtaRow(d);

    updateMotor('#dash-m1-', live.motor1);
    updateMotor('#dash-m2-', live.motor2);

    updateDeviceSelect();
    updateExercise();
  }

  function updateMotor(prefix, m) {
    setText(prefix + 'speed', (m.speed == null ? 0 : m.speed) + ' PWM');
    setText(prefix + 'dir', m.direction || 'STOP');
    const b = qs(prefix + 'running');
    if (b) {
      b.textContent = m.running ? 'ON' : 'OFF';
      b.className = 'badge ' + (m.running ? 'badge-on' : 'badge-off');
    }
  }

  function updateOtaRow(d) {
    const row = qs('#dash-ota-row');
    const up = qs('#dash-update');
    if (!row) return;
    if (Store.otaActive) {
      if (up) up.textContent = '…';
      row.innerHTML = '<span class="badge badge-warn">OTA in progress</span>';
      return;
    }
    if (!d.online) {
      if (up) up.textContent = '-';
      row.innerHTML = '';
      return;
    }
    if (!window.FirmwareList) window.FirmwareList = [];
    API.get('/api/firmware').then((res) => {
      window.FirmwareList = res.firmware || [];
      const cur = d.firmware_version || '';
      const avails = window.FirmwareList
        .filter((f) => f.hardware_model ? (!d.hardware_model || f.hardware_model === d.hardware_model) : true)
        .filter((f) => f.protocol_version ? (!d.protocol_version || f.protocol_version === d.protocol_version) : true)
        .filter((f) => cmpDashVers(f.version, cur) > 0)
        .sort((a, b) => cmpDashVers(b.version, a.version));
      if (!avails.length) {
        if (up) up.textContent = 'Up to date';
        row.innerHTML = '';
        return;
      }
      if (up) up.textContent = avails[0].version + ' available';
      row.innerHTML = avails.map((f) => `
        <button class="btn btn-sm btn-primary" data-dash-update="${esc(f.id)}">Update to ${esc(f.version)}</button>
      `).join('');
      qsa('[data-dash-update]', row).forEach((btn) => {
        btn.addEventListener('click', () => OtaUi.prompt(avails.find((f) => f.id === btn.dataset.dashUpdate)));
      });
    }).catch(() => {});
  }

  function cmpDashVers(a, b) {
    const parse = (v) => String(v || '').split('.').map((n) => parseInt(n, 10) || 0);
    const pa = parse(a);
    const pb = parse(b);
    for (let i = 0; i < 3; i++) {
      if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
    }
    return 0;
  }

  function setText(sel, v) {
    const el = qs(sel);
    if (el) el.textContent = v;
  }

  function updateExercise() {
    const body = qs('#dash-exercise-body');
    if (!body) return;
    const live = Store.live;
    const d = getSelectedDevice();
    const session = Store.session && Store.session.device_id === (d && d.id) ? Store.session : null;
    if (!session || !live.state.exerciseId) {
      body.innerHTML = `<div class="muted">No active exercise</div>`;
      return;
    }
    const cycle = live.state.cycle || 0;
    const total = live.state.totalCycles || null;
    const pct = total ? clamp(Math.round((cycle / total) * 100), 0, 100) : 0;
    const phase = (live.state.phase || 'STOP');
    const st = session.status || 'RUNNING';
    body.innerHTML = `
      <div class="ex-nameline">
        <b>${esc(Store.exercises.find((e) => e.id === live.state.exerciseId)?.name || live.state.exerciseId)}</b>
        ${sessionStatusBadge(st)}
      </div>
      <div class="cycle-row">
        <div class="progress"><div class="progress-fill" style="width:${pct}%"></div></div>
        <span>${cycle} / ${total}</span>
      </div>
      <div class="phase-line">
        Phase: <span class="phase-tag" style="background:${phaseColor(phase)}">${esc(phase)}</span>
        &nbsp;Step: ${live.state.step != null ? live.state.step : '-'}
      </div>
      <div class="btn-row">
        ${st === 'RUNNING' ? '<button class="btn" data-act="pause">Pause</button>' : ''}
        ${st === 'PAUSED' ? '<button class="btn" data-act="resume">Resume</button>' : ''}
        ${st === 'RUNNING' || st === 'PAUSED' ? '<button class="btn btn-warn" data-act="stop">Stop</button>' : ''}
      </div>`;
    qsa('button[data-act]', body).forEach((btn) => {
      btn.addEventListener('click', () => onAction(btn.dataset.act));
    });
  }

  function onAction(act) {
    const d = getSelectedDevice();
    if (!d) return;
    if (Store.otaActive) return toast('OTA in progress — exercise control disabled', 'error');
    let p;
    switch (act) {
      case 'pause': p = Socket.sendCommand('exercise:pause', { deviceId: d.id }); break;
      case 'resume': p = Socket.sendCommand('exercise:resume', { deviceId: d.id }); break;
      case 'stop': p = Socket.sendCommand('exercise:stop', { deviceId: d.id }); break;
    }
    p.catch((e) => toast(e.message, 'error')).then((r) => {
      if (r && r.ok) toast('Command ' + act + ' sent');
    });
  }

  function loadSession() {
    const d = getSelectedDevice();
    if (!d) return;
    API.get('/api/devices/' + encodeURIComponent(d.id)).then((dev) => {
      if (dev.sessionId) return API.get('/api/sessions/' + encodeURIComponent(dev.sessionId));
      return null;
    }).then((s) => {
      if (s) Store.session = s;
      updateExercise();
    }).catch(() => {});
  }

  function buildChart() {
    const cv = qs('#dash-chart');
    if (!cv || typeof Chart === 'undefined') return;
    chart = new Chart(cv.getContext('2d'), {
      type: 'line',
      data: {
        labels: [],
        datasets: [
          { label: 'Motor 1', data: [], borderColor: '#1d4ed8', backgroundColor: 'rgba(29, 78, 216, 0.08)', borderWidth: 2, pointRadius: 0, fill: true, tension: 0.2 },
          { label: 'Motor 2', data: [], borderColor: '#c2410c', backgroundColor: 'rgba(194, 65, 12, 0.08)', borderWidth: 2, pointRadius: 0, fill: true, tension: 0.2 }
        ]
      },
      options: {
        animation: false,
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: {
            min: 0,
            max: 255,
            grid: { color: '#e2e8f0' },
            ticks: { color: '#4b5c6e', font: { family: 'IBM Plex Sans, sans-serif', size: 12 } },
            title: { display: true, text: 'PWM command', color: '#4b5c6e', font: { family: 'IBM Plex Sans, sans-serif', size: 12, weight: '500' } }
          },
          x: {
            grid: { display: false },
            ticks: { maxTicksLimit: 12, maxRotation: 0, color: '#4b5c6e', font: { family: 'IBM Plex Sans, sans-serif', size: 12 } }
          }
        },
        plugins: {
          legend: {
            align: 'end',
            labels: { usePointStyle: true, boxWidth: 8, color: '#0f1720', font: { family: 'IBM Plex Sans, sans-serif', size: 12, weight: '500' } }
          }
        },
        interaction: { mode: 'index', intersect: false }
      }
    });
    drawChart();
  }

  function drawChart() {
    if (!chart) return;
    chart.data.labels = Store.series.labels.slice();
    chart.data.datasets[0].data = Store.series.motor1.slice();
    chart.data.datasets[1].data = Store.series.motor2.slice();
    chart.update();
  }

  function destroy() {
    if (timer) clearInterval(timer);
    sessionLinks.forEach((fn) => fn());
  }

  return { render, destroy };
})();
window.DashboardView = DashboardView;