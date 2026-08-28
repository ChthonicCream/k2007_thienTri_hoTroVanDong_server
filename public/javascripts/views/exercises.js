'use strict';

const ExercisesView = (() => {
  let links = [];
  let list = [];
  let editingId = null;

  function render(root) {
    editingId = null;
    root.innerHTML = `
      <div class="page-head">
        <h2>Exercises</h2>
        <button class="btn btn-primary" id="ex-new">+ New Exercise</button>
      </div>
      <div id="ex-list" class="ex-list"></div>
      <div id="ex-editor-host"></div>
    `;

    qs('#ex-new').addEventListener('click', () => openBuilder(null));
    links = [
      bus.on('device:status', () => renderList()),
      bus.on('devices:changed', () => renderList())
    ];
    load();
  }

  async function load() {
    try {
      list = await API.get('/api/exercises');
      Store.exercises = list;
      renderList();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function renderList() {
    const el = qs('#ex-list');
    if (!el) return;
    const d = getSelectedDevice();
    const online = !!(d && d.online && !Store.otaActive);
    el.innerHTML = list.map((ex) => `
      <div class="card ex-card" data-eid="${esc(ex.id)}">
        <div class="ex-card-head">
          <div>
            <b>${esc(ex.name)}</b>
            <span class="muted"> · ${ex.cycles} cycles · ${ex.step_count} steps · ${esc(ex.type || 'custom')}</span>
          </div>
          <div class="btn-row">
            <button class="btn btn-sm" data-act="view">Detail</button>
            <button class="btn btn-sm" data-act="edit">Edit</button>
            <button class="btn btn-sm btn-danger" data-act="del">Delete</button>
            <button class="btn btn-sm btn-primary" data-act="start" ${online ? '' : 'disabled'}>Start</button>
          </div>
        </div>
        ${ex.description ? `<div class="muted card-p">${esc(ex.description)}</div>` : ''}
      </div>
    `).join('') || '<div class="muted">No exercises yet. Create one with "+ New Exercise".</div>';

    qsa('[data-act]', el).forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.closest('.ex-card').dataset.eid;
        const ex = list.find((x) => x.id === id);
        const act = btn.dataset.act;
        if (act === 'view') viewDetail(ex);
        else if (act === 'edit') openBuilder(ex);
        else if (act === 'del') delExercise(ex);
        else if (act === 'start') startExercise(ex);
      });
    });
  }

  async function getFull(id) {
    return API.get('/api/exercises/' + encodeURIComponent(id));
  }

  function closeModal() {
    const host = qs('#ex-editor-host');
    if (host) host.innerHTML = '';
    editingId = null;
    document.removeEventListener('keydown', escKey);
  }

  function escKey(e) {
    if (e.key === 'Escape') closeModal();
  }
  function bindClose(host) {
    qsa('[data-close]', host).forEach((el) => el.addEventListener('click', closeModal));
    document.addEventListener('keydown', escKey);
  }

  async function viewDetail(ex) {
    let full = ex;
    if (!full.steps) {
      try {
        full = await getFull(ex.id);
      } catch (e) {
        return toast(e.message, 'error');
      }
    }
    const d = getSelectedDevice();
    const online = !!(d && d.online && !Store.otaActive);
    const host = qs('#ex-editor-host');
    host.innerHTML = `
      <div class="overlay"></div>
      <div class="modal">
        <div class="modal-head">
          <h3>${esc(full.name)}</h3>
          <button class="modal-x" data-close>&#10005;</button>
        </div>
        <div class="modal-body">
          <p class="muted">${esc(full.description || 'No description')}</p>
          <div class="kv-grid">
            <div><span>Type</span><b>${esc(full.type)}</b></div>
            <div><span>Cycles</span><b>${full.cycles}</b></div>
            <div><span>Steps</span><b>${full.steps.length}</b></div>
          </div>
          <table class="table">
            <thead><tr><th>#</th><th>Phase</th><th>Direction</th><th>Speed</th><th>Duration</th></tr></thead>
            <tbody>
              ${full.steps.map((s) => `
                <tr>
                  <td>${s.step_index}</td>
                  <td><span class="phase-tag" style="background:${phaseColor(s.phase)}">${esc(s.phase)}</span></td>
                  <td>${esc(s.direction)}</td>
                  <td>${s.speed}</td>
                  <td>${fmtDur(s.duration_ms)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        <div class="modal-foot">
          <button class="btn" data-close>Close</button>
          <button class="btn btn-primary" id="ex-start" ${online ? '' : 'disabled'}>Start Exercise</button>
          ${!online ? '<span class="muted">Device offline</span>' : ''}
        </div>
      </div>
    `;
    bindClose(host);
    qs('#ex-start').addEventListener('click', () => {
      closeModal();
      startExercise(full);
    });
  }

  function defaultSteps() {
    return [
      { phase: 'FORWARD', direction: 'FORWARD', speed: 80, durationMs: 3000 },
      { phase: 'REST', direction: 'STOP', speed: 0, durationMs: 1000 },
      { phase: 'REVERSE', direction: 'REVERSE', speed: 80, durationMs: 3000 },
      { phase: 'REST', direction: 'STOP', speed: 0, durationMs: 1000 }
    ];
  }

  async function openBuilder(ex) {
    editingId = ex ? ex.id : null;
    let steps = defaultSteps();
    let cycles = 10;
    let name = '';
    let desc = '';
    if (ex) {
      cycles = ex.cycles;
      name = ex.name;
      desc = ex.description || '';
      try {
        const full = ex.steps ? ex : await getFull(ex.id);
        name = full.name;
        desc = full.description || '';
        cycles = full.cycles;
        steps = full.steps.map((s) => ({
          phase: s.phase,
          direction: s.direction,
          speed: s.speed,
          durationMs: s.duration_ms
        }));
      } catch (e) {
        toast(e.message, 'error');
      }
    }

    const d = getSelectedDevice();
    const online = !!(d && d.online && !Store.otaActive);
    const host = qs('#ex-editor-host');
    host.innerHTML = `
      <div class="overlay"></div>
      <div class="modal modal-wide">
        <div class="modal-head">
          <h3>${ex ? 'Edit Exercise' : 'New Exercise'}</h3>
          <button class="modal-x" data-close>&#10005;</button>
        </div>
        <div class="modal-body">
          <div class="form-row">
            <label>Name</label>
            <input id="ex-name" value="${esc(name)}" placeholder="e.g. Slow recovery" />
          </div>
          <div class="form-row">
            <label>Description</label>
            <textarea id="ex-desc" rows="2">${esc(desc)}</textarea>
          </div>
          <div class="form-row">
            <label>Cycles</label>
            <input id="ex-cycles" type="number" min="1" max="999" value="${cycles}" />
          </div>
          <div class="form-row">
            <label>Steps</label>
            <div id="ex-steps" class="steps-wrap"></div>
            <button class="btn btn-sm" id="ex-add-step">+ Add Step</button>
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn" data-close>Cancel</button>
          <button class="btn btn-primary" id="ex-save">Save</button>
          ${online ? '<button class="btn btn-success" id="ex-save-start">Save & Start</button>' : ''}
        </div>
      </div>
    `;
    bindClose(host);
    renderStepEditor(steps);
    qs('#ex-add-step').addEventListener('click', () => {
      const s = readSteps();
      s.push({ phase: 'FORWARD', direction: 'FORWARD', speed: 100, durationMs: 3000 });
      renderStepEditor(s);
    });
    const saveBtn = qs('#ex-save');
    saveBtn.addEventListener('click', () => saveBuilder(false));
    const ss = qs('#ex-save-start');
    if (ss) ss.addEventListener('click', () => saveBuilder(true));
  }

  function readSteps() {
    const host = qs('#ex-steps');
    if (!host) return [];
    return qsa('.step-item', host).map((el) => ({
      phase: qs('.st-phase', el).value,
      direction: qs('.st-dir', el).value,
      speed: Number(qs('.st-speed', el).value) || 0,
      durationMs: Number(qs('.st-dur', el).value) * 1000
    }));
  }

  function renderStepEditor(steps) {
    const host = qs('#ex-steps');
    if (!host) return;
    host.innerHTML = steps.map((s, i) => `
      <div class="step-item" data-i="${i}">
        <span class="step-idx">${i + 1}</span>
        <select class="st-phase select-sm">
          ${['FORWARD', 'REVERSE', 'REST'].map((p) => `<option ${s.phase === p ? 'selected' : ''}>${p}</option>`).join('')}
        </select>
        <select class="st-dir select-sm">
          ${['FORWARD', 'REVERSE', 'STOP'].map((p) => `<option ${s.direction === p ? 'selected' : ''}>${p}</option>`).join('')}
        </select>
        <input class="st-speed input-sm" type="number" min="0" max="255" value="${s.speed}" title="Speed (PWM 0-255)" />
        <input class="st-dur input-sm" type="number" min="1" max="600" value="${Math.round(s.durationMs / 1000)}" title="Seconds" />
        <span class="muted">sec</span>
        <button class="btn btn-sm" data-step="up" ${i === 0 ? 'disabled' : ''}>&#8593;</button>
        <button class="btn btn-sm" data-step="down" ${i === steps.length - 1 ? 'disabled' : ''}>&#8595;</button>
        <button class="btn btn-sm btn-danger" data-step="del">&times;</button>
      </div>`).join('');

    qsa('[data-step]', host).forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = readSteps();
        const i = Number(btn.closest('.step-item').dataset.i);
        if (btn.dataset.step === 'del') s.splice(i, 1);
        else if (btn.dataset.step === 'up' && i > 0) [s[i - 1], s[i]] = [s[i], s[i - 1]];
        else if (btn.dataset.step === 'down' && i < s.length - 1) [s[i + 1], s[i]] = [s[i], s[i + 1]];
        renderStepEditor(s);
      });
    });
  }

  async function saveBuilder(alsoStart) {
    const name = qs('#ex-name').value.trim();
    const desc = qs('#ex-desc').value;
    const cycles = Number(qs('#ex-cycles').value) || 1;
    const steps = readSteps();
    if (!name) return toast('Name is required', 'error');
    if (!steps.length) return toast('Add at least 1 step', 'error');

    const body = { name, description: desc, cycles, steps, type: 'custom' };
    try {
      let result;
      if (editingId) result = await API.put('/api/exercises/' + encodeURIComponent(editingId), body);
      else result = await API.post('/api/exercises', body);
      closeModal();
      toast('Exercise saved', 'ok');
      await load();
      if (alsoStart) {
        const created = result.exercise;
        startExercise(created);
      }
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function delExercise(ex) {
    if (!window.confirm('Delete exercise "' + ex.name + '"?')) return;
    try {
      await API.del('/api/exercises/' + encodeURIComponent(ex.id));
      toast('Exercise deleted', 'ok');
      await load();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function startExercise(ex) {
    const d = getSelectedDevice();
    if (!d) return toast('No device', 'error');
    if (Store.otaActive) return toast('OTA in progress — exercise disabled', 'error');
    if (!d.online) return toast('Device is offline. Cannot start exercise.', 'error');
    try {
      const res = await Socket.sendCommand('exercise:start', { deviceId: d.id, exerciseId: ex.id });
      if (res.ok) {
        toast('Exercise started: ' + ex.name, 'ok');
        go('dashboard');
      }
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function destroy() {
    links.forEach((fn) => fn());
    closeModal();
  }

  return { render, destroy };
})();
window.ExercisesView = ExercisesView;