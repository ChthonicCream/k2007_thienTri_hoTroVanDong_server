'use strict';

const assert = require('node:assert/strict');
const { io } = require('socket.io-client');
const { withServerProcess } = require('./test-server');

function waitFor(client, event, matches = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off(event, receive);
      reject(new Error(`Timed out waiting for ${event}`));
    }, 4000);
    function receive(payload) {
      if (!matches(payload)) return;
      clearTimeout(timer);
      client.off(event, receive);
      resolve(payload);
    }
    client.on(event, receive);
  });
}

async function main(baseUrl) {
  const dashboard = await fetch(baseUrl);
  assert.equal(dashboard.status, 200);
  assert.match(await dashboard.text(), /id="view"/);
  const health = await fetch(`${baseUrl}/api/health`).then((response) => response.json());
  assert.equal(health.ok, true);

  const deviceId = 'dev-test-01';
  const options = { transports: ['websocket'], forceNew: true, reconnection: false };
  const esp = io(`${baseUrl}/device`, options);
  const web = io(baseUrl, options);

  try {
    await Promise.all([waitFor(esp, 'connect'), waitFor(web, 'connect')]);

    const online = waitFor(web, 'device:status', (status) => status.id === deviceId);
    esp.emit('device_connected', { id: deviceId, name: 'Simulated ESP32' });
    assert.equal((await online).status, 'ONLINE');

    const sample = waitFor(web, 'device:telemetry');
    esp.emit('device_telemetry', {
      state: 'EXERCISE', motor1Speed: 120, motor1Running: true, motor1Direction: 'FORWARD',
      cycle: 3, totalCycles: 10, step: 1, phase: 'FORWARD'
    });
    const telemetry = await sample;
    assert.equal(telemetry.motor1Speed, 120);
    assert.equal(telemetry.phase, 'FORWARD');

    const [command, session, ack] = await Promise.all([
      waitFor(esp, 'exercise:start'),
      waitFor(web, 'session:created'),
      web.timeout(4000).emitWithAck('exercise:start', { deviceId, exerciseId: 'basic-knee-01' })
    ]);
    assert.ok(command.commandId);
    assert.equal(command.cycles, 10);
    assert.equal(command.steps.length, 4);
    assert.ok(session.id);
    assert.equal(session.status, 'RUNNING');
    assert.equal(ack.ok, true);
    assert.equal(ack.session.id, session.id);

    const confirmed = waitFor(web, 'device:ack', (message) => message.commandId === command.commandId && message.status === 'ACKED');
    esp.emit('device_ack', { commandId: command.commandId, status: 'ack' });
    await confirmed;

    const progress = waitFor(web, 'exercise:updated', (update) => update.deviceId === deviceId && update.cycle === 10);
    esp.emit('device_telemetry', {
      sessionId: session.id, state: 'EXERCISE', cycle: 10, totalCycles: 10,
      step: 4, phase: 'FORWARD', motor1Speed: 140, motor1Direction: 'FORWARD', motor1Running: true
    });
    await progress;

    const completedEvent = waitFor(web, 'device:event', (event) => event.type === 'EXERCISE_COMPLETED');
    const completedSession = waitFor(web, 'session:updated', (update) => update.status === 'COMPLETED');
    esp.emit('device_event', { sessionId: session.id, type: 'EXERCISE_COMPLETED', data: { cycles: 10 } });
    const [event, updated] = await Promise.all([completedEvent, completedSession]);
    assert.equal(event.sessionId, session.id);
    assert.equal(updated.id, session.id);
    assert.equal(updated.completed_cycles, 10);

    const offline = waitFor(web, 'device:status', (status) => status.id === deviceId);
    esp.close();
    assert.equal((await offline).status, 'OFFLINE');

    const analytics = await fetch(`${baseUrl}/api/sessions/${session.id}/analytics`).then((response) => response.json());
    assert.equal(analytics.completionRate, 100);
    console.log('PASS: startup, dashboard, exercise lifecycle, telemetry, analytics, and disconnect');
  } finally {
    esp.close();
    web.close();
  }
}

withServerProcess(main).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
