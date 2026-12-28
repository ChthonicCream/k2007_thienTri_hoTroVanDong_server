'use strict';

const FirmwareView = (() => {
  let list = [];
  let links = [];
  let devices = [];

  function render(root) {
    root.innerHTML = `
      <h2>Firmware Management</h2>

      <div class="device-select-row">
        <span class="muted">Device:</span>
        <select id="fw-device-select" class="select"></select>
        <span id="fw-device-status" class="badge badge-off">OFFLINE</span>
      </div>

      <div class="grid grid-2">
        <div class="card">
          <div class="card-title">Device Firmware</div>
          <div class="kv-grid" id="fw-device-fw">
            <div class="muted">No device</div>
          </div>
          <div class="btn-row" id="fw-update-row"></div>
        </div>
        <div class="card">
          <div class="card-title">Upload New Firmware</div>
          <div class="form-row">
            <label>Version (semver)</label>
            <input id="fw-version" placeholder="1.1.0" />
          </div>
          <div class="form-row">
            <label>Firmware file (.bin)</label>
            <input id="fw-file" type="file" accept=".bin,application/octet-stream" />
          </div>
          <div class="form-row">
            <label>Hardware model (optional)</label>
            <input id="fw-hw" placeholder="esp32-c3" />
          </div>
          <div class="form-row">
            <label>Protocol version (optional)</label>
            <input id="fw-proto" placeholder="1" />
          </div>
          <div class="form-row">
            <label>Release notes</label>
            <textarea id="fw-notes" rows="3" placeholder="What changed in this build"></textarea>
          </div>
          <div class="btn-row">
            <button class="btn btn-primary" id="fw-upload">Upload</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">Firmware Versions</div>
        <div id="fw-list"></div>
      </div>

      <div class="card">
        <div class="card-title">OTA History</div>
        <div id="fw-ota-history"></div>
      </div>
    `;

    qs('#fw-device-select').addEventListener('change', (e) => {
      setSelectedDevice(e.target.value);
      refreshDevices();
    });
    qs('#fw-upload').addEventListener('click', upload);

    links = [
      bus.on('devices:changed', () => updateDeviceSelect()),
      bus.on('device:status', () => updateDeviceSelect()),
      bus.on('ota:status', refreshOta),
      bus.on('ota:success', refreshOta),
      bus.on('ota:failed', refreshOta)
    ];

    load();
  }

  async function load() {
    try {
      const res = await API.get('/api/firmware');
      list = res.firmware || [];
      renderList();
    } catch (e) {
      toast('Cannot load firmware: ' + e.message, 'error');
    }
    updateDeviceSelect();
    refreshOta();
  }

  function compatibleForDevice(device) {
    return list.filter((fw) => {
      if (fw.hardware_model && device && device.hardware_model && fw.hardware_model !== device.hardware_model) return false;
      if (fw.protocol_version && device && device.protocol_version && fw.protocol_version !== device.protocol_version) return false;
      return true;
    });
  }

  function availableForDevice(device) {
    if (!device || !device.online) return [];
    const cur = device.firmware_version || '';
    return compatibleForDevice(device)
      .filter((fw) => (fw.version !== cur && cmpVers(fw.version, cur) > 0))
      .sort((a, b) => cmpVers(b.version, a.version) || 0);
  }

  function updateDeviceSelect() {
    const sel = qs('#fw-device-select');
    if (!sel) return;
    const cur = getSelectedDevice();
    sel.innerHTML = Store.devices
      .map((d) => `<option value="${esc(d.id)}" ${cur && cur.id === d.id ? 'selected' : ''}>${esc(d.name || d.id)} · ${d.online ? 'ONLINE' : 'OFFLINE'}</option>`)
      .join('') || '<option value="">No devices</option>';
    const badge = qs('#fw-device-status');
    if (badge) {
      badge.textContent = cur ? (cur.online ? 'ONLINE' : 'OFFLINE') : 'NO DEVICE';
      badge.className = 'badge ' + (cur && cur.online ? 'badge-on' : cur && cur.status === 'ERROR' ? 'badge-err' : 'badge-off');
    }
    renderDeviceFw(cur);
  }

  function renderDeviceFw(device) {
    const el = qs('#fw-device-fw');
    const row = qs('#fw-update-row');
    if (!el) return;
    if (!device) {
      el.innerHTML = '<div class="muted">No device</div>';
      if (row) row.innerHTML = '';
      return;
    }
    const avails = availableForDevice(device);
    el.innerHTML = `
      <div><span>Firmware</span><b>${esc(device.firmware_version || '-')}</b></div>
      <div><span>Hardware</span><b>${esc(device.hardware_model || '-')}</b></div>
      <div><span>Protocol</span><b>${esc(device.protocol_version || '-')}</b></div>
      <div><span>Status</span><b>${esc(device.status || '-')}</b></div>
    `;
    if (row) {
      const cur = device.firmware_version || '';
      const older = compatibleForDevice(device)
        .filter((fw) => cur && cmpVers(fw.version, cur) < 0)
        .sort((a, b) => cmpVers(b.version, a.version));
      const rollbackTarget = older[0] || null;
      const rollbackBtn = (device.online && rollbackTarget)
        ? `<button class="btn" id="fw-rollback" data-rollback="${esc(rollbackTarget.id)}">Rollback to ${esc(rollbackTarget.version)}</button>`
        : '';

      if (Store.otaActive) {
        row.innerHTML = '<span class="badge badge-warn">OTA in progress…</span>';
      } else if (device.online && avails.length) {
        row.innerHTML = avails.map((f) => `
          <button class="btn btn-primary" data-update="${esc(f.id)}">Update to ${esc(f.version)}</button>
        `).join('') + rollbackBtn + '<span class="muted">Update available</span>';
        qsa('[data-update]', row).forEach((btn) => {
          btn.addEventListener('click', () => OtaUi.prompt(avails.find((f) => f.id === btn.dataset.update), device));
        });
      } else if (!device.online) {
        row.innerHTML = '<span class="muted">Device offline — update disabled</span>';
      } else {
        row.innerHTML = '<span class="badge badge-ok">Up to date</span>' + rollbackBtn;
      }

      const rb = qs('#fw-rollback', row);
      if (rb && rollbackTarget) {
        rb.addEventListener('click', async () => {
          if (!window.confirm(`Rollback ${device.name || device.id} to firmware ${rollbackTarget.version}?`)) return;
          try {
            rb.disabled = true;
            await API.post(`/api/devices/${encodeURIComponent(device.id)}/ota/rollback`, { firmwareId: rollbackTarget.id });
            toast('Rollback started to ' + rollbackTarget.version, 'ok');
          } catch (e) {
            toast(e.message, 'error');
            rb.disabled = false;
          }
        });
      }
    }
  }

  function renderList() {
    const el = qs('#fw-list');
    if (!el) return;
    el.innerHTML = list.length ? `
      <table class="table">
        <thead><tr><th>Version</th><th>File</th><th>Size</th><th>SHA-256</th><th>Hardware / Protocol</th><th>Notes</th><th>Created</th><th></th></tr></thead>
        <tbody>
          ${list.map((f) => `
            <tr>
              <td><b>${esc(f.version)}</b></td>
              <td>${esc(f.filename)}</td>
              <td>${fmtBytes(f.size)}</td>
              <td><code title="${esc(f.sha256)}">${esc(shortSha(f.sha256))}</code></td>
              <td>${esc(f.hardware_model || 'any')} / ${esc(f.protocol_version || 'any')}</td>
              <td class="muted">${esc((f.release_notes || '').slice(0, 60))}</td>
              <td class="muted">${esc(fmtDate(f.created_at))}</td>
              <td>
                <div class="btn-row">
                  <button class="btn btn-sm btn-primary" data-update="${esc(f.id)}" ${Store.otaActive ? 'disabled' : ''}>OTA</button>
                  <button class="btn btn-sm btn-danger" data-delete="${esc(f.id)}" ${Store.otaActive ? 'disabled' : ''}>Delete</button>
                </div>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>
    ` : '<div class="muted">No firmware uploaded yet.</div>';

    qsa('[data-update]', el).forEach((btn) => {
      btn.addEventListener('click', () => OtaUi.prompt(list.find((f) => f.id === btn.dataset.update)));
    });
    qsa('[data-delete]', el).forEach((btn) => {
      btn.addEventListener('click', () => delFirmware(list.find((f) => f.id === btn.dataset.delete)));
    });
  }

  async function upload() {
    const version = qs('#fw-version').value.trim();
    const file = qs('#fw-file').files[0];
    if (!version) return toast('Version is required (e.g. 1.1.0)', 'error');
    if (!file) return toast('Select a .bin firmware file', 'error');
    const fd = new FormData();
    fd.append('firmware', file);
    fd.append('version', version);
    fd.append('releaseNotes', qs('#fw-notes').value);
    fd.append('hardwareModel', qs('#fw-hw').value.trim());
    fd.append('protocolVersion', qs('#fw-proto').value.trim());
    const btn = qs('#fw-upload');
    try {
      btn.disabled = true;
      btn.textContent = 'Uploading…';
      const res = await API.upload('/api/firmware', fd);
      toast('Firmware ' + res.firmware.version + ' uploaded', 'ok');
      qs('#fw-version').value = '';
      qs('#fw-file').value = '';
      qs('#fw-notes').value = '';
      await load();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Upload';
    }
  }

  async function delFirmware(fw) {
    if (!window.confirm('Delete firmware ' + fw.version + '?')) return;
    try {
      await API.del('/api/firmware/' + encodeURIComponent(fw.id));
      toast('Firmware deleted', 'ok');
      await load();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function refreshOta() {
    const el = qs('#fw-ota-history');
    if (!el) return;
    const d = getSelectedDevice();
    try {
      const res = d ? await API.get('/api/devices/' + encodeURIComponent(d.id) + '/ota') : { ota: [] };
      const rows = res.ota || [];
      el.innerHTML = rows.length ? `
        <table class="table">
          <thead><tr><th>Time</th><th>From</th><th>To</th><th>Firmware</th><th>Status</th><th>Progress</th><th>Error</th></tr></thead>
          <tbody>
            ${rows.map((o) => `
              <tr>
                <td class="muted">${esc(fmtDT(o.created_at))}</td>
                <td>${esc(o.from_version || '-')}</td>
                <td><b>${esc(o.to_version)}</b></td>
                <td>${esc(o.firmware_version || '-')}</td>
                <td>${otaStatusBadge(o.status)}</td>
                <td>${o.status === 'DOWNLOADING' ? o.progress + '%' : o.progress || '-'}</td>
                <td class="muted">${esc(o.error_code || '')}${o.error_message ? ' — ' + esc(o.error_message) : ''}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      ` : '<div class="muted">No OTA history for this device.</div>';
    } catch (e) {
      el.innerHTML = '<div class="muted">Cannot load OTA history</div>';
    }
  }

  function destroy() {
    links.forEach((fn) => fn());
  }

  return { render, destroy };
})();
window.FirmwareView = FirmwareView;

function fmtBytes(n) {
  if (n == null) return '-';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}

function shortSha(s) {
  return s ? s.slice(0, 12) + '…' : '-';
}

function cmpVers(a, b) {
  const parse = (v) => String(v || '').split('.').map((n) => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

function otaStatusBadge(status) {
  const s = String(status || '');
  const done = ['SUCCESS', 'FAILED', 'TIMEOUT'];
  const cls = done.indexOf(s) >= 0 ? 'badge-off' : 'badge-warn';
  return '<span class="badge ' + cls + '">' + esc(s) + '</span>';
}

const OtaUi = (() => {
  function overlayHost() {
    let el = qs('#ota-ui-host');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ota-ui-host';
      document.body.appendChild(el);
    }
    return el;
  }

  async function prompt(fw, device) {
    const d = device || getSelectedDevice();
    if (!d) return toast('No device selected', 'error');
    if (Store.otaActive) return toast('OTA already in progress', 'error');
    if (!d.online) return toast('Device is offline', 'error');

    const host = overlayHost();
    host.innerHTML = `
      <div class="overlay"></div>
      <div class="modal">
        <div class="modal-head"><h3>Update device firmware</h3><button class="modal-x" id="ota-confirm-x">&#10005;</button></div>
        <div class="modal-body">
          <div class="kv-grid">
            <div><span>Device</span><b>${esc(d.name || d.id)}</b></div>
            <div><span>Current</span><b>${esc(d.firmware_version || '-')}</b></div>
            <div><span>Target</span><b>${esc(fw.version)}</b></div>
            <div><span>SHA-256</span><b style="word-break:break-all">${esc(fw.sha256)}</b></div>
          </div>
          ${fw.release_notes ? '<p class="muted">' + esc(fw.release_notes) + '</p>' : ''}
          <p class="muted">The device will download firmware ${esc(fw.version)}, verify the SHA-256 hash, flash it and reboot. The device automatically returns after the update. Do not disconnect power.</p>
        </div>
        <div class="modal-foot">
          <button class="btn" id="ota-confirm-cancel">Cancel</button>
          <button class="btn btn-primary" id="ota-confirm-ok">Start Update</button>
        </div>
      </div>
    `;
    qs('#ota-confirm-x').addEventListener('click', closeConfirm);
    qs('#ota-confirm-cancel').addEventListener('click', closeConfirm);
    qs('#ota-confirm-ok').addEventListener('click', () => {
      closeConfirm();
      request(fw, d);
    });
  }

  function closeConfirm() {
    overlayHost().innerHTML = '';
  }

  async function request(fw, d) {
    try {
      const res = await API.post('/api/devices/' + encodeURIComponent(d.id) + '/ota', { firmwareId: fw.id });
      if (res.ok) show(res.ota);
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function show(ota) {
    const host = overlayHost();
    host.innerHTML = `
      <div class="overlay"></div>
      <div class="modal ota-modal">
        <div class="modal-head"><h3>OTA Update</h3></div>
        <div class="modal-body">
          <div id="ota-phase" class="ota-phase">Preparing</div>
          <div class="progress ota-bar"><div class="progress-fill" id="ota-bar-fill" style="width:0%"></div></div>
          <div class="muted" id="ota-detail">Device is sent the update command…</div>
        </div>
      </div>
    `;
    applyPhase(ota);
  }

  function applyPhase(ota) {
    if (!ota) return;
    const phaseEl = qs('#ota-phase');
    const barEl = qs('#ota-bar-fill');
    const detailEl = qs('#ota-detail');
    const phase = ota.phase || ota.status;
    const labels = {
      PENDING: 'Queued',
      SENT: 'Command sent',
      ACCEPTED: 'Accepted by device',
      DOWNLOADING: 'Downloading firmware',
      VERIFYING: 'Verifying SHA-256',
      INSTALLING: 'Flashing',
      REBOOTING: 'Rebooting device',
      SUCCESS: 'Awaiting reconnect',
      FAILED: 'Failed',
      TIMEOUT: 'Timed out'
    };
    if (phaseEl) phaseEl.textContent = labels[String(phase).toUpperCase()] || String(phase || '');
    const bar = ota.downloadedBytes && ota.totalBytes ? Math.round((ota.downloadedBytes / ota.totalBytes) * 100) : (ota.progress || 0);
    if (barEl) barEl.style.width = clamp(bar, 0, 100) + '%';
    if (detailEl) {
      if (ota.error_code) detailEl.textContent = ota.error_code + (ota.error_message ? ': ' + ota.error_message : '');
      else if (phase === 'DOWNLOADING') detailEl.textContent = ota.downloadedBytes && ota.totalBytes ? fmtBytes(ota.downloadedBytes) + ' / ' + fmtBytes(ota.totalBytes) : 'Downloading from server…';
      else if (phase === 'REBOOTING') detailEl.textContent = 'Waiting for the device to reconnect…';
      else if (phase === 'SUCCESS') detailEl.textContent = 'Waiting for the device to come back online…';
      else detailEl.textContent = '';
    }
  }

  function close() {
    overlayHost().innerHTML = '';
  }

  function init() {
    bus.on('ota:status', (p) => {
      if (p && p.ota) applyPhase(p.ota);
    });
    bus.on('ota:success', (p) => {
      const ota = p && p.ota;
      if (!ota) return close();
      overlayHost().innerHTML = `
        <div class="overlay"></div>
        <div class="modal">
          <div class="modal-head"><h3>OTA Update</h3></div>
          <div class="modal-body">
            <div class="ota-phase ota-ok">Update successful</div>
            <p class="muted">Device is now running firmware ${esc(ota.to_version)}</p>
            <button class="btn btn-primary modal-ok" id="ota-success-close">OK</button>
          </div>
        </div>
      `;
      qs('#ota-success-close').addEventListener('click', close);
      toast('Device updated to ' + ota.to_version, 'ok');
    });
    bus.on('ota:failed', (p) => {
      const ota = p && p.ota;
      overlayHost().innerHTML = `
        <div class="overlay"></div>
        <div class="modal">
          <div class="modal-head"><h3>OTA Update</h3></div>
          <div class="modal-body">
            <div class="ota-phase ota-err">Update failed</div>
            <p>${esc((ota && (ota.error_code || '')) || 'Unknown error')}${ota && ota.error_message ? ' — ' + esc(ota.error_message) : ''}</p>
            <p class="muted">The device may still be running its previous firmware.</p>
            <button class="btn btn-primary modal-ok" id="ota-fail-close">Close</button>
          </div>
        </div>
      `;
      qs('#ota-fail-close').addEventListener('click', close);
      toast((ota && ota.error_code) || 'OTA failed', 'error');
    });
  }

  init();

  return { prompt, request, show, close };
})();
window.OtaUi = OtaUi;