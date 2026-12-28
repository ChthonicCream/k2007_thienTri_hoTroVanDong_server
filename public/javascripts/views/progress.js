'use strict';

const ProgressView = (() => {
  let chart = null;
  let healthChart = null;
  let stats = null;
  let deviceAnalytics = null;
  let selectedDeviceId = '';

  function render(root) {
    root.innerHTML = `
      <div class="page-head">
        <h2>Progress &amp; Analytics</h2>
        <div class="device-select-row" style="margin-bottom:0">
          <span class="muted">Device:</span>
          <select id="pr-device" class="select"></select>
        </div>
      </div>
      <div class="grid grid-3" id="pr-stat"></div>
      <div class="card" id="pr-health-card" style="display:none">
        <div class="card-title">Battery &amp; Signal History</div>
        <div class="kv-grid" id="pr-health-kv" style="margin-bottom:14px"></div>
        <div class="chart-wrap"><canvas id="pr-health-chart"></canvas></div>
      </div>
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

    const sel = qs('#pr-device');
    const cur = getSelectedDevice();
    selectedDeviceId = cur ? cur.id : '';
    sel.innerHTML = '<option value="">All devices</option>' + Store.devices
      .map((d) => `<option value="${esc(d.id)}" ${d.id === selectedDeviceId ? 'selected' : ''}>${esc(d.name || d.id)}</option>`)
      .join('');
    sel.addEventListener('change', () => {
      selectedDeviceId = sel.value;
      load();
    });

    load();
  }

  async function load() {
    try {
      const q = '/api/progress?limit=30' + (selectedDeviceId ? '&deviceId=' + encodeURIComponent(selectedDeviceId) : '');
      const reqs = [API.get(q)];
      if (selectedDeviceId) {
        reqs.push(API.get('/api/devices/' + encodeURIComponent(selectedDeviceId) + '/analytics?limit=120').catch(() => null));
      }
      const results = await Promise.all(reqs);
      stats = results[0];
      deviceAnalytics = results[1] || null;
      renderStats();
      renderHealth();
      renderChart();
      renderTable();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function formatBattery(pct, v) {
    if (pct != null && v != null) return `${pct}% (${v}V)`;
    if (pct != null) return `${pct}%`;
    if (v != null) return `${v}V`;
    return '-';
  }

  function renderStats() {
    const el = qs('#pr-stat');
    const extra = deviceAnalytics ? `
      <div class="card"><div class="card-title">Avg RSSI</div>
        <div class="big-num">${deviceAnalytics.averageRssi == null ? '-' : deviceAnalytics.averageRssi + ' dBm'}</div></div>
      <div class="card"><div class="card-title">Latest Battery</div>
        <div class="big-num" style="${deviceAnalytics.latestBatteryPct != null && deviceAnalytics.latestBatteryPct < 20 ? 'color:var(--err)' : ''}">${esc(formatBattery(deviceAnalytics.latestBatteryPct, deviceAnalytics.latestBatteryVoltage))}</div></div>
      <div class="card"><div class="card-title">OTA Updates</div>
        <div class="big-num">${deviceAnalytics.otaCount}</div></div>
    ` : '';
    el.innerHTML = `
      <div class="card"><div class="card-title">Total Sessions</div>
        <div class="big-num">${stats.totalSessions}</div></div>
      <div class="card"><div class="card-title">Completed</div>
        <div class="big-num">${stats.completedSessions}</div></div>
      <div class="card"><div class="card-title">Avg Completion</div>
        <div class="big-num">${stats.averageCompletionRate == null ? '-' : stats.averageCompletionRate + '%'}</div></div>
      <div class="card"><div class="card-title">Total Exercise Time</div>
        <div class="big-num">${fmtDur(stats.totalExerciseMs || 0)}</div></div>
      <div class="card"><div class="card-title">Total Cycles</div>
        <div class="big-num">${stats.totalCycles || 0}</div></div>
      ${extra}
    `;
  }

  function renderHealth() {
    const card = qs('#pr-health-card');
    if (!card) return;
    if (!deviceAnalytics || !deviceAnalytics.history || !deviceAnalytics.history.length) {
      card.style.display = 'none';
      if (healthChart) { healthChart.destroy(); healthChart = null; }
      return;
    }
    card.style.display = '';
    const kv = qs('#pr-health-kv');
    if (kv) {
      kv.innerHTML = `
        <div><span>Latest RSSI</span><b>${deviceAnalytics.latestRssi == null ? '-' : deviceAnalytics.latestRssi + ' dBm'}</b></div>
        <div><span>Min RSSI</span><b>${deviceAnalytics.minRssi == null ? '-' : deviceAnalytics.minRssi + ' dBm'}</b></div>
        <div><span>Min Battery</span><b>${deviceAnalytics.minBatteryPct == null ? '-' : deviceAnalytics.minBatteryPct + '%'}</b></div>
        <div><span>Emergency Stops / Errors</span><b>${deviceAnalytics.emergencyStopCount} / ${deviceAnalytics.errorCount}</b></div>
      `;
    }
    const cv = qs('#pr-health-chart');
    if (!cv || typeof Chart === 'undefined') return;
    if (healthChart) healthChart.destroy();
    const h = deviceAnalytics.history;
    healthChart = new Chart(cv.getContext('2d'), {
      type: 'line',
      data: {
        labels: h.map((p) => fmtClock(p.ts)),
        datasets: [
          {
            label: 'Battery (%)',
            data: h.map((p) => p.batteryPct),
            yAxisID: 'yBat',
            borderColor: '#0d6e6e',
            backgroundColor: 'rgba(13, 110, 110, 0.08)',
            borderWidth: 2,
            pointRadius: 0,
            spanGaps: true,
            tension: 0.2
          },
          {
            label: 'RSSI (dBm)',
            data: h.map((p) => p.rssi),
            yAxisID: 'yRssi',
            borderColor: '#1d4ed8',
            backgroundColor: 'rgba(29, 78, 216, 0.06)',
            borderWidth: 2,
            pointRadius: 0,
            spanGaps: true,
            tension: 0.2
          }
        ]
      },
      options: {
        animation: false,
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          yBat: {
            type: 'linear',
            position: 'left',
            min: 0,
            max: 100,
            grid: { color: '#e2e8f0' },
            ticks: { color: '#4b5c6e', font: { family: 'IBM Plex Sans, sans-serif', size: 12 } },
            title: { display: true, text: 'Battery %', color: '#4b5c6e' }
          },
          yRssi: {
            type: 'linear',
            position: 'right',
            grid: { drawOnChartArea: false },
            ticks: { color: '#4b5c6e', font: { family: 'IBM Plex Sans, sans-serif', size: 12 } },
            title: { display: true, text: 'RSSI dBm', color: '#4b5c6e' }
          },
          x: {
            grid: { display: false },
            ticks: { maxTicksLimit: 12, maxRotation: 0, color: '#4b5c6e', font: { family: 'IBM Plex Sans, sans-serif', size: 12 } }
          }
        },
        plugins: {
          legend: {
            align: 'end',
            labels: { usePointStyle: true, boxWidth: 8, color: '#0f1720' }
          }
        }
      }
    });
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
    if (healthChart) { healthChart.destroy(); healthChart = null; }
  }

  return { render, destroy };
})();
window.ProgressView = ProgressView;
