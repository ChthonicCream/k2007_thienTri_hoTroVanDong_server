'use strict';

const SessionDetailView = (() => {
  let currentId = null;
  let details = null;
  let links = [];

  function render(root, sessionId) {
    currentId = sessionId || null;
    root.innerHTML = `
      <h2>Session Detail</h2>
      <div id="sd-body"><div class="muted">Loading&hellip;</div></div>
    `;
    links = [bus.on('session:updated', (s) => {
      if (details && s && s.id === details.id) load();
    })];
    load();
  }

  async function load() {
    const body = qs('#sd-body');
    if (!currentId || !body) return;
    try {
      const [sess, analytics, eventsData, tele] = await Promise.all([
        API.get('/api/sessions/' + encodeURIComponent(currentId)),
        API.get('/api/sessions/' + encodeURIComponent(currentId) + '/analytics'),
        API.get('/api/sessions/' + encodeURIComponent(currentId) + '/events'),
        API.get('/api/sessions/' + encodeURIComponent(currentId) + '/telemetry?limit=20')
      ]);
      details = sess;
      renderBody(sess, analytics, eventsData.events, tele.telemetry);
    } catch (e) {
      body.innerHTML = '<div class="muted">' + esc(e.message) + '</div>';
    }
  }

  function renderBody(sess, a, events, tele) {
    const body = qs('#sd-body');
    body.innerHTML = `
      <div class="device-select-row">
        <button class="btn btn-sm" id="sd-back">&#8592; Back</button>
        ${sessionStatusBadge(sess.status)}
      </div>

      <div class="grid grid-3">
        <div class="card">
          <div class="card-title">Session</div>
          <div class="kv-grid">
            <div><span>Session</span><b class="mono">${esc(sess.id)}</b></div>
            <div><span>Device</span><b>${esc(sess.device_id)}</b></div>
            <div><span>Exercise</span><b>${esc(sess.exercise_name || sess.exercise_id)}</b></div>
            <div><span>Started</span><b>${fmtDT(sess.started_at)}</b></div>
            <div><span>Ended</span><b>${sess.ended_at ? fmtDT(sess.ended_at) : '-'}</b></div>
            <div><span>Duration</span><b>${fmtDur(a.durationMs)}</b></div>
          </div>
        </div>
        <div class="card">
          <div class="card-title">Motion</div>
          <div class="kv-grid">
            <div><span>Active</span><b>${fmtDur(a.activeMs)}</b></div>
            <div><span>Rest</span><b>${fmtDur(a.restMs)}</b></div>
            <div><span>Forward</span><b>${fmtDur(a.forwardMs)}</b></div>
            <div><span>Reverse</span><b>${fmtDur(a.reverseMs)}</b></div>
            <div><span>Avg cmd</span><b>${a.averageMotorCommand} PWM</b></div>
            <div><span>Max cmd</span><b>${a.maximumMotorCommand} PWM</b></div>
          </div>
        </div>
        <div class="card">
          <div class="card-title">Cycles</div>
          <div class="kv-grid">
            <div><span>Completed</span><b>${a.completedCycles} / ${a.totalCycles || '-'}</b></div>
            <div><span>Completion</span><b>${a.completionRate == null ? '-' : a.completionRate + '%'}</b></div>
            <div><span>Pauses</span><b>${a.pauseCount}</b></div>
            <div><span>Stops</span><b>${a.stopCount}</b></div>
            <div><span>Emergencies</span><b>${a.emergencyStopCount}</b></div>
            <div><span>Errors</span><b>${a.errorCount}</b></div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">Events</div>
        <div id="sd-events">${events.map((e) => `
          <div class="log-line">
            <span class="muted">${fmtDT(e.ts)}</span>
            <span class="badge ${e.type.startsWith('EMERGENCY') || e.type.startsWith('ERROR') ? 'badge-err' : e.type.includes('STOP') ? 'badge-off' : 'badge-ok'}">${esc(e.type)}</span>
            ${esc(e.data ? JSON.stringify(e.data) : '')}
          </div>`).join('') || '<div class="muted">No events.</div>'}
        </div>
      </div>

      <div class="card">
        <div class="card-title">Latest Telemetry Samples</div>
        <table class="table table-sm">
          <thead><tr><th>Time</th><th>State</th><th>M1</th><th>M1 Dir</th><th>M2</th><th>M2 Dir</th><th>Cycle</th><th>Phase</th></tr></thead>
          <tbody>
            ${tele.map((t) => `
              <tr>
                <td>${fmtDT(t.ts)}</td>
                <td>${esc(t.state || '-')}</td>
                <td>${t.motor1_speed == null ? '-' : t.motor1_speed}</td>
                <td>${esc(t.motor1_direction || '-')}</td>
                <td>${t.motor2_speed == null ? '-' : t.motor2_speed}</td>
                <td>${esc(t.motor2_direction || '-')}</td>
                <td>${t.cycle == null ? '-' : t.cycle}</td>
                <td>${esc(t.phase || '-')}</td>
              </tr>`).join('') || '<tr><td colspan="8" class="muted">No samples.</td></tr>'}
          </tbody>
        </table>
      </div>
    `;

    qs('#sd-back').addEventListener('click', () => go('sessions'));
  }

  function destroy() {
    links.forEach((fn) => fn());
    currentId = null;
    details = null;
  }

  return { render, destroy };
})();
window.SessionDetailView = SessionDetailView;