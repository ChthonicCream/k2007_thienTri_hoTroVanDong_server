'use strict';

const RawDataView = (() => {
  let page = 0;
  const PAGE = 200;
  let total = 0;

  function render(root) {
    root.innerHTML = `
      <div class="page-head">
        <h2>Raw Telemetry Data</h2>
        <button class="btn" id="raw-csv">Export CSV</button>
      </div>
      <div class="device-select-row">
        <span class="muted">Device:</span>
        <select id="raw-device" class="select"></select>
      </div>
      <div class="card">
        <div style="overflow-x:auto">
          <table class="table table-sm" id="raw-table">
            <thead><tr>
              <th>ID</th><th>Time</th><th>State</th><th>M1</th><th>M1 Dir</th><th>M2</th><th>M2 Dir</th>
              <th>Cycle</th><th>Step</th><th>Phase</th><th>Battery</th><th>Session</th>
            </tr></thead>
            <tbody></tbody>
          </table>
        </div>
        <div class="pager">
          <button class="btn btn-sm" id="raw-prev">&#8592; Prev</button>
          <span id="raw-info"></span>
          <button class="btn btn-sm" id="raw-next">Next &#8594;</button>
        </div>
      </div>
    `;

    const devSel = qs('#raw-device');
    const d = getSelectedDevice();
    devSel.innerHTML = Store.devices.map((x) =>
      `<option value="${esc(x.id)}" ${d && x.id === d.id ? 'selected' : ''}>${esc(x.name || x.id)}</option>`).join('')
      || '<option value="">(no devices)</option>';

    devSel.addEventListener('change', () => {
      page = 0;
      load();
    });
    qs('#raw-prev').addEventListener('click', () => {
      if (page > 0) { page -= 1; load(); }
    });
    qs('#raw-next').addEventListener('click', () => {
      if ((page + 1) * PAGE < total) { page += 1; load(); }
    });
    qs('#raw-csv').addEventListener('click', exportCsv);
    load();
  }

  async function load() {
    const dev = qs('#raw-device');
    const deviceId = dev && dev.value ? dev.value : '';
    let q = '/api/telemetry?limit=' + PAGE + '&offset=' + (page * PAGE);
    if (deviceId) q += '&deviceId=' + encodeURIComponent(deviceId);
    try {
      const data = await API.get(q);
      total = data.total;
      renderRows(data.telemetry);
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function renderRows(rows) {
    const body = qs('#raw-table tbody');
    body.innerHTML = rows.map((r) => `
      <tr>
        <td>${r.id}</td>
        <td>${fmtDT(r.ts)}</td>
        <td>${esc(r.state || '-')}</td>
        <td>${r.motor1_speed == null ? '-' : r.motor1_speed}</td>
        <td>${esc(r.motor1_direction || '-')}</td>
        <td>${r.motor2_speed == null ? '-' : r.motor2_speed}</td>
        <td>${esc(r.motor2_direction || '-')}</td>
        <td>${r.cycle == null ? '-' : r.cycle}</td>
        <td>${r.step == null ? '-' : r.step}</td>
        <td>${esc(r.phase || '-')}</td>
        <td>${r.battery_pct != null ? esc(r.battery_pct + '%' + (r.battery_voltage != null ? ' (' + r.battery_voltage + 'V)' : '')) : (r.battery_voltage != null ? esc(r.battery_voltage + 'V') : '-')}</td>
        <td class="muted">${r.session_id ? '<button class="btn btn-sm" data-sid="' + esc(r.session_id) + '">' + esc(r.session_id.slice(0, 8)) + '&hellip;</button>' : '-'}</td>
      </tr>`).join('') || '<tr><td colspan="12" class="muted">No telemetry samples.</td></tr>';

    qsa('[data-sid]', body).forEach((btn) => {
      btn.addEventListener('click', () => go('session-detail', btn.dataset.sid));
    });
    const info = qs('#raw-info');
    if (info) {
      const from = total === 0 ? 0 : page * PAGE + 1;
      const to = Math.min((page + 1) * PAGE, total);
      info.textContent = from + '-' + to + ' of ' + total;
    }
    qs('#raw-next').disabled = (page + 1) * PAGE >= total;
    qs('#raw-prev').disabled = page === 0;
  }

  function exportCsv() {
    const rows = qsa('#raw-table tbody tr').map((tr) =>
      qsa('td', tr).map((td) => td.textContent.trim())
    );
    if (!rows.length) return toast('Nothing to export', 'error');
    const head = ['ID', 'Time', 'State', 'M1 Speed', 'M1 Dir', 'M2 Speed', 'M2 Dir', 'Cycle', 'Step', 'Phase', 'Battery', 'Session'];
    const csv = [head.join(',')].concat(
      rows.map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(','))
    ).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'telemetry-' + new Date().toISOString().slice(0, 19) + '.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function destroy() {}

  return { render, destroy };
})();
window.RawDataView = RawDataView;