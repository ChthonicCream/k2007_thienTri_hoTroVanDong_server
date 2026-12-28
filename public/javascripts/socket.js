'use strict';

const Socket = (() => {
  const socket = io();
  const SERIES_MAX = 240;

  function pushSeries(t) {
    const s = Store.series;
    s.labels.push(t.ts ? fmtClock(t.ts) : fmtClock(new Date().toISOString()));
    s.motor1.push(t.motor1Speed == null ? null : t.motor1Speed);
    s.motor2.push(t.motor2Speed == null ? null : t.motor2Speed);
    if (s.labels.length > SERIES_MAX) {
      s.labels.shift();
      s.motor1.shift();
      s.motor2.shift();
    }
  }

  socket.on('connect', () => {
    refreshDevices();
  });

  socket.on('disconnect', () => {
    bus.emit('socket:disconnect');
  });

  socket.on('connect_error', (err) => {
    if (err && err.message === 'UNAUTHORIZED') {
      bus.emit('auth:required');
    }
  });

  socket.on('device:status', (d) => {
    const idx = Store.devices.findIndex((x) => x.id === d.id);
    if (idx >= 0) Store.devices[idx] = d;
    else Store.devices.push(d);
    if (getSelectedDevice() && getSelectedDevice().id === d.id) {
      Store.live.online = d.online === true;
      Store.live.status = d.status;
      Store.live.device = d;
      Store.live.state = d.currentState || {};
      if (Store.live.state.motors && Store.live.state.motors['1']) {
        Store.live.motor1 = Store.live.state.motors['1'];
        Store.live.motor2 = Store.live.state.motors['2'] || Store.live.motor2;
      }
    }
    bus.emit('device:status', d);
  });

  socket.on('device:telemetry', (t) => {
    pushSeries(t);
    const d = getSelectedDevice();
    if (d && d.id === t.deviceId) {
      Store.live.motor1 = {
        speed: t.motor1Speed == null ? 0 : t.motor1Speed,
        direction: t.motor1Direction || 'STOP',
        running: !!t.motor1Running
      };
      Store.live.motor2 = {
        speed: t.motor2Speed == null ? 0 : t.motor2Speed,
        direction: t.motor2Direction || 'STOP',
        running: !!t.motor2Running
      };
      if (t.state) Store.live.state.mode = t.state;
      if (t.phase) Store.live.state.phase = t.phase;
      if (t.cycle !== undefined && t.cycle !== null) Store.live.state.cycle = t.cycle;
      if (t.totalCycles !== undefined && t.totalCycles !== null) Store.live.state.totalCycles = t.totalCycles;
      if (t.step !== undefined && t.step !== null) Store.live.state.step = t.step;
      if (t.exerciseId) Store.live.state.exerciseId = t.exerciseId;
      if (t.rssi != null) Store.live.state.rssi = t.rssi;
      if (t.batteryPct != null) Store.live.state.batteryPct = t.batteryPct;
      if (t.batteryVoltage != null) Store.live.state.batteryVoltage = t.batteryVoltage;
    }
    bus.emit('device:telemetry', t);
  });

  socket.on('device:event', (e) => {
    bus.emit('device:event', e);
  });

  socket.on('device:ack', (a) => {
    Store.ackStatus[a.commandId] = a;
    bus.emit('device:ack', a);
  });

  socket.on('exercise:updated', (p) => {
    Store.live.state.cycle = p.cycle;
    Store.live.state.totalCycles = p.totalCycles;
    Store.live.state.phase = p.phase;
    Store.live.state.state = p.state;
    if (p.exerciseId) Store.live.state.exerciseId = p.exerciseId;
    bus.emit('exercise:updated', p);
  });

  socket.on('session:created', (s) => {
    Store.session = s;
    bus.emit('session:created', s);
  });
  socket.on('session:updated', (s) => {
    Store.session = s;
    bus.emit('session:updated', s);
  });

  const OTA_ACTIVE = ['PENDING', 'SENT', 'ACCEPTED', 'DOWNLOADING', 'VERIFYING', 'INSTALLING', 'REBOOTING', 'SUCCESS'];
  function setOta(p) {
    const ota = p && p.ota;
    if (ota) Store.ota = ota;
    // SUCCESS is only still "active" until the device reconnects with the new firmware (confirmed).
    const confirmed = !!(ota && ota.status === 'SUCCESS' && ota.confirmed_firmware_version);
    Store.otaActive = !!(ota && !confirmed && OTA_ACTIVE.indexOf(ota.status) >= 0);
  }
  socket.on('ota:status', (p) => {
    setOta(p);
    bus.emit('ota:status', p);
  });
  socket.on('ota:success', (p) => {
    setOta(p);
    bus.emit('ota:success', p);
  });
  socket.on('ota:failed', (p) => {
    setOta(p);
    bus.emit('ota:failed', p);
  });

  function emit(event, payload, ack) {
    socket.emit(event, payload || {}, ack || function () {});
  }

  // command helpers (frontend → backend)
  function sendCommand(event, payload) {
    const commandId = 'c' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('No response from server (timeout)'));
      }, 10000);
      Store.ackStatus[commandId] = { status: 'SENDING', ts: new Date().toISOString() };
      emit(event, Object.assign({}, payload, { commandId }), (res) => {
        clearTimeout(timer);
        if (res && res.ok) {
          Store.ackStatus[commandId] = { status: 'SENT', ts: new Date().toISOString() };
          resolve(res);
        } else {
          Store.ackStatus[commandId] = { status: 'REJECTED', error: res && res.error, ts: new Date().toISOString() };
          reject(new Error((res && res.error) || 'Command rejected'));
        }
      });
    });
  }

  function reconnect() {
    socket.disconnect();
    socket.connect();
  }

  return { socket, emit, sendCommand, reconnect };
})();
window.Socket = Socket;
