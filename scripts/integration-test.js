'use strict';
// In-process integration test: boots the real app + socket layer, connects a mock ESP32 and a web client.
const http = require('http');
const { io } = require('socket.io-client');

const PORT = 3499;
const BASE = `http://127.0.0.1:${PORT}`;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function waitFor(client, event, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), timeout);
    client.once(event, (p) => {
      clearTimeout(t);
      resolve(p);
    });
  });
}

function waitForAck(client, commandId, wantStatus, timeout = 4000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ack ${wantStatus}`)), timeout);
    const onAck = (a) => {
      if (a.commandId !== commandId) return;
      if (wantStatus && a.status !== wantStatus) return;
      clearTimeout(t);
      client.off('device:ack', onAck);
      resolve(a);
    };
    client.on('device:ack', onAck);
  });
}

async function main() {
  const createContext = require('../context');
  const createApp = require('../app');
  const initSocket = require('../socket');

  const ctx = createContext();
  const appInstance = createApp(ctx);
  const server = http.createServer(appInstance);
  initSocket(server, ctx);

  await new Promise((r) => server.listen(PORT, r));
  console.log('Server up');

  const esp = io(`${BASE}/device`, { transports: ['websocket'], forceNew: true, reconnection: false });
  const web = io(BASE, { transports: ['websocket'], forceNew: true, reconnection: false });

  await Promise.all([
    new Promise((r, j) => { esp.on('connect', r); esp.on('connect_error', j); }),
    new Promise((r, j) => { web.on('connect', r); web.on('connect_error', j); })
  ]);
  console.log('Clients connected');

  const results = {};

  // device:status
  const statusP = waitFor(web, 'device:status');
  esp.emit('device_connected', { id: 'dev-test-01', name: 'X' });
  const st = await statusP;
  results.deviceStatusOnline = st.status === 'ONLINE';
  console.log('[device:status]', st.status);

  // telemetry -> web
  const telP = waitFor(web, 'device:telemetry');
  esp.emit('device_telemetry', {
    state: 'EXERCISE', motor1Speed: 120, motor1Running: true, motor1Direction: 'FORWARD',
    cycle: 3, totalCycles: 10, step: 1, phase: 'FORWARD'
  });
  const tel = await telP;
  results.telemetryForwarded = tel.motor1Speed === 120;
  console.log('[device:telemetry]', JSON.stringify({ motor1Speed: tel.motor1Speed, cycle: tel.cycle }));

  // start exercise -> ESP receives exercise:start
  const cmdP = waitFor(esp, 'exercise:start');
  const sessionP = waitFor(web, 'session:created');
  web.emit('exercise:start', { deviceId: 'dev-test-01', exerciseId: 'basic-knee-01' }, (ack) => {
    results.startAckOk = ack && ack.ok;
    console.log('[start ack]', JSON.stringify({ ok: ack && ack.ok, session: ack && ack.session && ack.session.id }));
  });
  const cmd = await cmdP;
  const session = await sessionP;
  results.exerciseStartDelivered = cmd.commandId && cmd.cycles === 10;
  results.sessionCreated = session.status === 'RUNNING';
  console.log('[ESP exercise:start]', JSON.stringify({ commandId: cmd.commandId, cycles: cmd.cycles, steps: cmd.steps.length }));

  // ack -> web
  const ackP = waitForAck(web, cmd.commandId, 'ACKED');
  esp.emit('device_ack', { commandId: cmd.commandId, status: 'ack' });
  const ackMsg = await ackP;
  results.ackForwarded = ackMsg.status === 'ACKED';
  console.log('[device:ack]', ackMsg.status);

  // session telemetry samples (10 cycles done), then activity timeline
  for (const t of [
    { cycle: 5, totalCycles: 10, step: 1, phase: 'FORWARD', motor1Speed: 120, motor1Direction: 'FORWARD', motor1Running: true, state: 'EXERCISE', sessionId: session.id },
    { cycle: 8, totalCycles: 10, step: 2, phase: 'REST', motor1Speed: 0, motor1Direction: 'STOP', motor1Running: false, state: 'EXERCISE', sessionId: session.id },
    { cycle: 10, totalCycles: 10, step: 4, phase: 'FORWARD', motor1Speed: 140, motor1Direction: 'FORWARD', motor1Running: true, state: 'EXERCISE', sessionId: session.id }
  ]) {
    esp.emit('device_telemetry', t);
    await sleep(20);
  }
  await sleep(50);

  // exercise completion
  const evP = waitFor(web, 'device:event');
  const sUpdP = waitFor(web, 'session:updated');
  esp.emit('device_event', { sessionId: session.id, type: 'EXERCISE_COMPLETED', data: { cycles: 10 } });
  const ev = await evP;
  const sUpd = await sUpdP;
  results.completedEvent = ev.type === 'EXERCISE_COMPLETED';
  results.sessionCompleted = sUpd.status === 'COMPLETED';
  console.log('[event]', ev.type, '[session]', sUpd.status);

  // offline on disconnect
  const offP = waitFor(web, 'device:status');
  esp.close();
  const off = await offP;
  results.deviceOffline = off.status === 'OFFLINE';
  console.log('[offline]', off.status);

  // analytics for completed session
  const analytics = await fetch(`${BASE}/api/sessions/${session.id}/analytics`).then((r) => r.json());
  results.analyticsCompletion = analytics.completionRate === 100;
  console.log('[analytics]', JSON.stringify({ completionRate: analytics.completionRate, avgCmd: analytics.averageMotorCommand }));

  web.close();
  server.close();
  console.log('\n===== RESULTS =====');
  for (const [k, v] of Object.entries(results)) console.log(`${v ? 'PASS' : 'FAIL'}  ${k}`);
  process.exit(Object.values(results).every(Boolean) ? 0 : 1);
}

main().catch((e) => {
  console.error('TEST ERROR:', e.message);
  process.exit(1);
});