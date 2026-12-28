'use strict';

const ProgressView = (() => {
  let chart = null;
  let stats = null;

  function render(root) {
    root.innerHTML = `
      <h2>Progress</h2>
      <div class="grid grid-3" id="pr-stat"></div>
      <div class="card">
        <div class="card-title">Recent Sessions (completion %)</div>
        <div class="chart-wrap chart-tall"><canvas id="pr-chart"></canvas></div>
      </div>
      <div class="card">
        <div class="card-title">Session Detail</div>
        <div style="overflow-x:auto">
          <table class="table table-sm" id="pr-table">
            <thead><tr>
              <th>Exercise</th><th>Date</th><th>Status</th><th>Duration</th>
              <th>Cycles</th><th>Completion</th><th>Avg cmd</th><th>Active/Rest</th>
            </tr></thead>
            <tbody></tbody>
          </table>
        </div>
      </div>
    `;
    load();
  }

  async function load() {
    try {
      stats = await API.get('/api/progress?limit=30');
      renderStats();
      renderChart();
      renderTable();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function renderStats() {
    const el = qs('#pr-stat');
    el.innerHTML = `
      <div class="card"><div class="card-title">Total Sessions</div>
        <div class="big-num">${stats.totalSessions}</div></div>
      <div class="card"><div class="card-title">Completed</div>
        <div class="big-num">${stats.completedSessions}</div></div>
      <div class="card"><div class="card-title">Avg Completion</div>
        <div class="big-num">${stats.averageCompletionRate == null ? '-' : stats.averageCompletionRate + '%'}</div></div>
    `;
  }

  function renderChart() {
    const cv = qs('#pr-chart');
    if (!cv) return;
    if (chart) chart.destroy();
    if (typeof Chart === 'undefined') return;
    const sessions = (stats.sessions || []).slice(0, 30);
    chart = new Chart(cv.getContext('2d'), {
      type: 'bar',
      data: {
        labels: sessions.map((s) => fmtDate(s.startedAt)),
        datasets: [{
          label: 'Completion %',
          data: sessions.map((s) => s.completionRate == null ? null : s.completionRate),
          backgroundColor: sessions.map((s) => (s.completionRate || 0) >= 80 ? 'rgba(13, 110, 110, 0.85)' : 'rgba(180, 83, 9, 0.78)'),
          borderRadius: 6,
          borderWidth: 0
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: {
            min: 0,
            max: 100,
            grid: { color: '#e2e8f0' },
            ticks: { color: '#4b5c6e', font: { family: 'IBM Plex Sans, sans-serif', size: 12 } },
            title: { display: true, text: 'Completion %', color: '#4b5c6e', font: { family: 'IBM Plex Sans, sans-serif', size: 12, weight: '500' } }
          },
          x: {
            grid: { display: false },
            ticks: { maxRotation: 45, color: '#4b5c6e', font: { family: 'IBM Plex Sans, sans-serif', size: 12 } }
          }
        },
        plugins: { legend: { display: false } }
      }
    });
  }

  function renderTable() {
    const body = qs('#pr-table tbody');
    body.innerHTML = (stats.sessions || []).map((s) => `
      <tr>
        <td>${esc(s.exerciseName)}</td>
        <td>${fmtDT(s.startedAt)}</td>
        <td>${sessionStatusBadge(s.status)}</td>
        <td>${fmtDur(s.durationMs)}</td>
        <td>${s.completedCycles}/${s.totalCycles == null ? '-' : s.totalCycles}</td>
        <td>${s.completionRate == null ? '-' : s.completionRate + '%'}</td>
        <td>${s.averageMotorCommand} PWM</td>
        <td>${fmtDur(s.activeMs)} / ${fmtDur(s.restMs)}</td>
      </tr>`).join('') || '<tr><td colspan="8" class="muted">No sessions yet.</td></tr>';
  }

  function destroy() {
    if (chart) { chart.destroy(); chart = null; }
  }

  return { render, destroy };
})();
window.ProgressView = ProgressView;