'use strict';

const SessionsView = (() => {
  let page = 0;
  const PAGE = 20;
  let total = 0;
  let filter = {};

  function render(root) {
    root.innerHTML = `
      <h2>Session History</h2>
      <div class="device-select-row">
        <span class="muted">Filter:</span>
        <select id="ses-status" class="select">
          <option value="">All statuses</option>
          <option>RUNNING</option>
          <option>PAUSED</option>
          <option>COMPLETED</option>
          <option>STOPPED</option>
          <option>EMERGENCY_STOP</option>
          <option>ERROR</option>
        </select>
        <select id="ses-device" class="select"><option value="">All devices</option></select>
        <button class="btn btn-sm" id="ses-apply">Apply</button>
      </div>
      <div id="ses-list"></div>
      <div class="pager">
        <button class="btn btn-sm" id="ses-prev">&#8592; Prev</button>
        <span id="ses-info"></span>
        <button class="btn btn-sm" id="ses-next">Next &#8594;</button>
      </div>
    `;

    const devSel = qs('#ses-device');
    devSel.innerHTML = '<option value="">All devices</option>' + Store.devices.map((x) =>
      `<option value="${esc(x.id)}">${esc(x.name || x.id)}</option>`).join('');

    qs('#ses-apply').addEventListener('click', () => {
      page = 0;
      filter.status = qs('#ses-status').value;
      filter.deviceId = qs('#ses-device').value;
      load();
    });
    qs('#ses-prev').addEventListener('click', () => {
      if (page > 0) { page -= 1; load(); }
    });
    qs('#ses-next').addEventListener('click', () => {
      if ((page + 1) * PAGE < total) { page += 1; load(); }
    });

    bus.on('session:updated', loadIfActive);
    bus.on('session:created', loadIfActive);
    load();
  }

  function loadIfActive() {
    if (document.getElementById('ses-list')) load({ silent: true });
  }

  async function load(opts) {
    const silent = opts && opts.silent;
    let q = '/api/sessions?limit=' + PAGE + '&offset=' + (page * PAGE);
    if (filter.status) q += '&status=' + encodeURIComponent(filter.status);
    if (filter.deviceId) q += '&deviceId=' + encodeURIComponent(filter.deviceId);
    try {
      const data = await API.get(q);
      total = data.total;
      renderList(data.sessions);
    } catch (e) {
      if (!silent) toast(e.message, 'error');
    }
  }

  function renderList(sessions) {
    const el = qs('#ses-list');
    el.innerHTML = sessions.map((s) => `
      <div class="card ses-row" data-sid="${esc(s.id)}">
        <div class="ses-head">
          <b>${esc(s.exercise_name || s.exercise_id || '-')}</b>
          ${sessionStatusBadge(s.status)}
        </div>
        <div class="ses-meta muted">
          ${esc(s.device_id)} · ${fmtDT(s.started_at)} · dur ${fmtDur(s.duration_ms)}
          &nbsp;cycles ${s.completed_cycles || 0}/${s.total_cycles || '-'}
        </div>
        <div class="btn-row">
          <button class="btn btn-sm btn-primary" data-act="detail">Detail &amp; Analytics</button>
        </div>
      </div>`).join('') || '<div class="muted">No sessions.</div>';

    qsa('[data-act="detail"]', el).forEach((btn) => {
      btn.addEventListener('click', () => {
        go('session-detail', btn.closest('.ses-row').dataset.sid);
      });
    });

    const info = qs('#ses-info');
    if (info) {
      const from = total === 0 ? 0 : page * PAGE + 1;
      info.textContent = from + '-' + Math.min((page + 1) * PAGE, total) + ' of ' + total;
    }
    qs('#ses-next').disabled = (page + 1) * PAGE >= total;
    qs('#ses-prev').disabled = page === 0;
  }

  function destroy() {
    bus.off('session:updated', loadIfActive);
    bus.off('session:created', loadIfActive);
  }

  return { render, destroy };
})();
window.SessionsView = SessionsView;