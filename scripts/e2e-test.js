'use strict';
const { io } = require('socket.io-client');

const BASE = 'http://127.0.0.1:3457';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function makeClient(opts) {
  return io(BASE + (opts.ns || ''), { transports: ['websocket'], forceNew: true, reconnection: false, auth: opts.auth || {} });
}

async function waitFor(client, event, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout waiting for ' + event)), timeout);
    client.once(event, (p) => {
      clearTimeout(t);
      resolve(p);
    });
  });
}

function waitForAck(client, commandId, wantStatus, timeout = 4000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout waiting for ack ' + wantStatus)), timeout);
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
  const results = {};
  const esp = makeClient({ ns: '/device' });
  const web = makeClient({ ns: '' });

  await Promise.all([
    new Promise((r, j) => { esp.on('connect', r); esp.on('connect_error', j); }),
    new Promise((r, j) => { web.on('connect', r); web.on('connect_error', j); })
  ]);

  // 1. ESP32 registers with device_connected
  const statusP = waitFor(web, 'device:status');
  esp.emit('device_connected', { id: 'dev-test-01', name: 'Test Device', firmwareVersion: '1.0.0', capabilities: { motors: 2 } });
  const status = await statusP;
  console.log('[device:status]', JSON.stringify({ id: status.id, status: status.status, online: status.online }));
  results.deviceStatusOnline = status.status === 'ONLINE' && status.online === true;

  // 2. Telemetry
  const telP = waitFor(web, 'device:telemetry');
  esp.emit('device_telemetry', {
    state: 'EXERCISE',
    motor1Speed: 120,
    motor1Direction: 'FORWARD',
    motor1Running: true,
    motor2Speed: 0,
    motor2Direction: 'STOP',
    motor2Running: false,
    exerciseId: 'basic-knee-01',
    cycle: 3,
    totalCycles: 10,
    step: 1,
    phase: 'FORWARD'
  });
  const tel = await telP;
  console.log('[device:telemetry]', JSON.stringify({ motor1Speed: tel.motor1Speed, cycle: tel.cycle, phase: tel.phase }));
  results.telemetryForwarded = tel.motor1Speed === 120 && tel.phase === 'FORWARD';
  await sleep(50);

  // 3. Web starts exercise -> ESP32 must receive exercise:start
  const cmdP = waitFor(esp, 'exercise:start');
  const sessionP = waitFor(web, 'session:created');
  web.emit('exercise:start', { deviceId: 'dev-test-01', exerciseId: 'basic-knee-01' }, (ack) => {
    results.startAck = ack && ack.ok;
    results.startSessionId = ack && ack.session && ack.session.id;
    console.log('[exercise:start ack]', JSON.stringify({ ok: ack.ok, session: ack.session && ack.session.id }));
  });
  const cmd = await cmdP;
  const session = await sessionP;
  console.log('[esp exercise:start]', JSON.stringify({ commandId: cmd.commandId, cycles: cmd.cycles, steps: cmd.steps && cmd.steps.length }));
  results.exerciseStartDelivered = cmd.commandId && cmd.cycles === 10 && cmd.steps.length === 4;
  results.sessionCreated = !!session.id && session.status === 'RUNNING';

  // 4. ESP32 acks
  const ackP = waitForAck(web, cmd.commandId, 'ACKED');
  esp.emit('device_ack', { commandId: cmd.commandId, status: 'ack' });
  const ackMsg = await ackP;
  console.log('[device:ack]', JSON.stringify({ commandId: ackMsg.commandId, status: ackMsg.status }));
  results.ackForwarded = ackMsg.status === 'ACKED';

  // 5. ESP32 reports progress + completes
  const updP = waitFor(web, 'exercise:updated');
  esp.emit('device_telemetry', {
    state: 'EXERCISE',
    motor1Speed: 120,
    motor1Direction: 'REVERSE',
    motor1Running: true,
    motor2Speed: 0,
    motor2Direction: 'STOP',
    motor2Running: false,
    cycle: 4,
    totalCycles: 10,
    step: 3,
    phase: 'REVERSE',
    sessionId: session.id
  });
  await updP;
  await sleep(50);

  const completeP = waitFor(web, 'session:updated');
  const evP = waitFor(web, 'device:event');
  esp.emit('device_event', { sessionId: session.id, type: 'EXERCISE_COMPLETED', data: { cycles: 10 } });
  const ev = await evP;
  const sUpd = await completeP;
  console.log('[device:event]', JSON.stringify({ type: ev.type }));
  console.log('[session:updated]', JSON.stringify({ id: sUpd.id, status: sUpd.status, completed: sUpd.completed_cycles }));
  results.completedEvent = ev.type === 'EXERCISE_COMPLETED';
  results.sessionCompleted = sUpd.status === 'COMPLETED';

  // 6. HTTP: session analytics
  const analytics = await fetch(BASE + '/api/sessions/' + session.id + '/analytics').then((r) => r.json());
  console.log('[analytics]', JSON.stringify({ durationMs: analytics.durationMs, completedCycles: analytics.completedCycles, completionRate: analytics.completionRate }));
  results.analyticsOk = analytics.completionRate === 100;

  // 7. Offline on disconnect
  const offlineP = waitFor(web, 'device:status');
  esp.close();
  const offlineStatus = await offlineP;
  console.log('[device:status offline]', JSON.stringify({ status: offlineStatus.status }));
  results.deviceOfflineDetected = offlineStatus.status === 'OFFLINE';

  console.log('\n===== RESULTS =====');
  for (const [k, v] of Object.entries(results)) {
    console.log(`${v ? 'PASS' : 'FAIL'}  ${k}`);
  }
  web.close();
  process.exit(Object.values(results).every(Boolean) ? 0 : 1);
}

main().catch((e) => {
  console.error('TEST ERROR:', e.message);
  process.exit(1);
});