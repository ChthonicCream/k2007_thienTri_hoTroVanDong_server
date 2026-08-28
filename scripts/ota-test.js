'use strict';
// OTA end-to-end test: boots the real app + socket layer, connects mock ESP32 clients,
// and exercises the full firmware upload → download → ota:start → progress → reboot →
// reconnect → confirm flow, plus validation/guard rails.
const http = require('http');
const crypto = require('crypto');
const { io } = require('socket.io-client');

const PORT = 3599;
const BASE = `http://127.0.0.1:${PORT}`;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function waitFor(client, event, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), timeout);
    client.once(event, (p) => {
      clearTimeout(t);
      resolve(p);
    });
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

  // clean prior-test state so the suite is repeatable across crashes
  ctx.db.prepare(`DELETE FROM ota_updates WHERE id LIKE 'ota_%' OR device_id LIKE 'dev-ota-%'`).run();
  ctx.db.prepare(`DELETE FROM commands WHERE device_id LIKE 'dev-ota-%'`).run();
  ctx.db.prepare(`DELETE FROM events WHERE device_id LIKE 'dev-ota-%'`).run();
  ctx.db.prepare(`DELETE FROM devices WHERE id LIKE 'dev-ota-%'`).run();
  ctx.db.prepare(`DELETE FROM firmware`).run();

  const results = {};

  function check(name, cond, extra) {
    results[name] = !!cond;
    console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  →  ' + extra : ''}`);
  }

  // ---- unauthenticated upload validations (no device needed) ----
  let res = await fetch(`${BASE}/api/firmware`, {
    method: 'POST', body: form({ version: 'banana', firmware: blobify(Buffer.alloc(6), 'fw.bin') })
  });
  check('upload invalid semver rejected', res.status === 400, `status=${res.status}`);

  res = await fetch(`${BASE}/api/firmware`, {
    method: 'POST', body: form({ version: '1.0.0', firmware: blobify(Buffer.from('hello'), 'fw.txt') })
  });
  check('upload non-bin rejected', res.status === 400, `status=${res.status}`);

  res = await fetch(`${BASE}/api/firmware`, {
    method: 'POST', body: form({ version: '9.9.9', firmware: blobify(Buffer.alloc(ctx.firmwareService.MAX_SIZE + 1), 'fw.bin') })
  });
  check('oversize firmware rejected', res.status === 413, `status=${res.status}`);

  const BODY = Buffer.alloc(1024).fill(0xab);
  const sha = crypto.createHash('sha256').update(BODY).digest('hex');
  res = await fetch(`${BASE}/api/firmware`, {
    method: 'POST', body: form({
      version: '1.1.0',
      hardwareModel: 'esp32-c3',
      protocolVersion: '1',
      releaseNotes: 'OTA test build',
      firmware: blobify(BODY, 'fw.bin')
    })
  });
  check('upload valid bin accepted', res.status === 201, `status=${res.status}`);
  const fw = (await res.json()).firmware;
  check('sha256 computed by backend', fw.sha256 === sha, fw.sha256);
  check('size recorded', fw.size === 1024, `size=${fw.size}`);
  check('hardware/protocol recorded', fw.hardware_model === 'esp32-c3' && fw.protocol_version === '1', `${fw.hardware_model}/${fw.protocol_version}`);

  res = await fetch(`${BASE}/api/firmware`, {
    method: 'POST', body: form({ version: '1.1.0', firmware: blobify(Buffer.alloc(2), 'fw.bin') })
  });
  check('duplicate version rejected', res.status === 409, `status=${res.status}`);

  // ---- binary download endpoint ----
  const dl = await fetch(`${BASE}/firmware/${fw.id}/firmware.bin`);
  const buf = Buffer.from(await dl.arrayBuffer());
  check('firmware download 200', dl.status === 200, `status=${dl.status}`);
  check('download content matches', buf.length === 1024 && crypto.createHash('sha256').update(buf).digest('hex') === sha, 'bytes+hash');
  check('download sha256 header', (dl.headers.get('x-checksum-sha256') || '') === sha, dl.headers.get('x-checksum-sha256'));

  const dlNotFound = await fetch(`${BASE}/firmware/nope/firmware.bin`);
  check('unknown firmware download 404', dlNotFound.status === 404, `status=${dlNotFound.status}`);

  // ---- device clients ----
  const esp = io(`${BASE}/device`, { transports: ['websocket'], forceNew: true, reconnection: false });
  const web = io(BASE, { transports: ['websocket'], forceNew: true, reconnection: false });
  await Promise.all([
    new Promise((r, j) => { esp.on('connect', r); esp.on('connect_error', j); }),
    new Promise((r, j) => { web.on('connect', r); web.on('connect_error', j); })
  ]);

  // offline device -> DEVICE_OFFLINE
  esp.emit('device_connected', { id: 'dev-ota-off', name: 'Off' });
  await sleep(50);
  esp.close();
  await sleep(50);
  res = await fetch(`${BASE}/api/devices/dev-ota-off/ota`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ firmwareId: fw.id })
  });
  const offlineBody = await res.json();
  check('offline device rejected', res.status === 409 && offlineBody.error === 'DEVICE_OFFLINE', JSON.stringify(offlineBody));

  // incompatible hardware -> FIRMWARE_INCOMPATIBLE
  const espIncompat = io(`${BASE}/device`, { transports: ['websocket'], forceNew: true, reconnection: false });
  await new Promise((r, j) => { espIncompat.on('connect', r); espIncompat.on('connect_error', j); });
  espIncompat.emit('device_connected', { id: 'dev-wrong-hw', name: 'Other', firmwareVersion: '1.0.0', hardwareModel: 'esp32' });
  await sleep(50);
  res = await fetch(`${BASE}/api/devices/dev-wrong-hw/ota`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ firmwareId: fw.id })
  });
  check('incompatible hardware rejected', res.status === 409 && (await res.json()).error === 'FIRMWARE_INCOMPATIBLE', `status=${res.status}`);

  // missing firmware id
  res = await fetch(`${BASE}/api/devices/dev-wrong-hw/ota`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({})
  });
  check('missing firmwareId rejected', res.status === 400, `status=${res.status}`);
  espIncompat.close();

  // ---- main device; full happy path ----
  const espMain = io(`${BASE}/device`, { transports: ['websocket'], forceNew: true, reconnection: false });
  await new Promise((r, j) => { espMain.on('connect', r); espMain.on('connect_error', j); });
  espMain.emit('device_connected', {
    id: 'dev-ota-01', name: 'OTA Dev', firmwareVersion: '1.0.0', hardwareModel: 'esp32-c3', protocolVersion: '1'
  });
  await sleep(50);

  // busy device -> DEVICE_BUSY (simulated running exercise state)
  ctx.deviceService.setLiveState('dev-ota-01', { mode: 'EXERCISE', state: 'EXERCISE' }, { emit: false });
  res = await fetch(`${BASE}/api/devices/dev-ota-01/ota`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ firmwareId: fw.id })
  });
  check('busy device rejected', res.status === 409 && (await res.json()).error === 'DEVICE_BUSY', `status=${res.status}`);
  ctx.deviceService.setLiveState('dev-ota-01', { mode: 'READY', state: 'READY' }, { emit: false });

  const otaP = waitFor(espMain, 'ota:start');
  res = await fetch(`${BASE}/api/devices/dev-ota-01/ota`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ firmwareId: fw.id })
  });
  const reqBody = await res.json();
  check('ota request accepted', res.status === 202 && reqBody.ok && reqBody.ota.status === 'SENT', `status=${res.status} ota=${reqBody.ota && reqBody.ota.status}`);
  const otaId = reqBody.ota.id;

  const startMsg = await otaP;
  check('ota:start delivered to ESP', startMsg.type === 'ota:start' && startMsg.version === '1.1.0');
  check('ota:start carries download url', String(startMsg.url).endsWith(`/firmware/${fw.id}/firmware.bin`), startMsg.url);
  check('ota:start carries sha256', startMsg.sha256 === sha, startMsg.sha256);
  check('ota:start carries size + commandId', startMsg.size === 1024 && !!startMsg.commandId);
  check('ota:start carries hardware/protocol', startMsg.hardwareModel === 'esp32-c3' && startMsg.protocolVersion === '1');

  // OTA while another active -> OTA_IN_PROGRESS
  res = await fetch(`${BASE}/api/devices/dev-ota-01/ota`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ firmwareId: fw.id })
  });
  check('second concurrent OTA rejected', res.status === 409 && (await res.json()).error === 'OTA_IN_PROGRESS', `status=${res.status}`);

  // firmware in use cannot be deleted
  res = await fetch(`${BASE}/api/firmware/${fw.id}`, { method: 'DELETE' });
  check('delete firmware-in-use blocked', res.status === 409 && (await res.json()).error === 'FIRMWARE_IN_USE', `status=${res.status}`);

  // --- ESP drives the OTA state machine ---
  const ackSt = waitFor(web, 'ota:status').then((p) => p.ota.status);
  espMain.emit('command_ack', { commandId: startMsg.commandId, status: 'ack' });
  check('ACCEPTED after command_ack', (await ackSt) === 'ACCEPTED', await ackSt);

  const progSt = waitFor(web, 'ota:status').then((p) => ({ s: p.ota.status, pr: p.ota.progress }));
  espMain.emit('ota:progress', { progress: 42, downloadedBytes: 430, totalBytes: 1024 });
  let p = await progSt;
  check('DOWNLOADING + progress', p.s === 'DOWNLOADING' && p.pr === 42, JSON.stringify(p));

  const verifySt = waitFor(web, 'ota:status').then((x) => x.ota.status);
  espMain.emit('ota:verifying');
  check('VERIFYING', (await verifySt) === 'VERIFYING');

  const installSt = waitFor(web, 'ota:status').then((x) => x.ota.status);
  espMain.emit('ota:installing');
  check('INSTALLING', (await installSt) === 'INSTALLING');

  const rebootSt = waitFor(web, 'ota:status').then((x) => x.ota.status);
  espMain.emit('ota:rebooting');
  check('REBOOTING', (await rebootSt) === 'REBOOTING');

  const compSt = waitFor(web, 'ota:status').then((x) => x.ota.status);
  espMain.emit('ota:completed');
  check('SUCCESS (before reconnect)', (await compSt) === 'SUCCESS');

  // device reboots: socket drops, reconnects with new firmware
  espMain.close();
  await sleep(80);
  const successP = waitFor(web, 'ota:success', 6000);
  const espMain2 = io(`${BASE}/device`, { transports: ['websocket'], forceNew: true, reconnection: false });
  await new Promise((r, j) => { espMain2.on('connect', r); espMain2.on('connect_error', j); });
  espMain2.emit('device_connected', { id: 'dev-ota-01', name: 'OTA Dev', firmwareVersion: '1.1.0', hardwareModel: 'esp32-c3', protocolVersion: '1' });
  const succ = await successP;
  check('ota:success after reconnect', !!succ && succ.confirmedFirmwareVersion === '1.1.0', JSON.stringify(succ));
  check('web device firmware updated in DB', succ.ota.confirmed_firmware_version === '1.1.0', succ.ota.confirmed_firmware_version);

  const dbOta = await fetch(`${BASE}/api/ota/${otaId}`).then((r) => r.json());
  check('ota record final SUCCESS', dbOta.ota.status === 'SUCCESS' && dbOta.ota.confirmed_firmware_version === '1.1.0', JSON.stringify(dbOta.ota && { status: dbOta.ota.status, confirmed: dbOta.ota.confirmed_firmware_version }));

  const devRow = await fetch(`${BASE}/api/devices/dev-ota-01`).then((r) => r.json());
  check('device firmware_version persisted', devRow.firmware_version === '1.1.0', devRow.firmware_version);

  const hist = await fetch(`${BASE}/api/devices/dev-ota-01/ota`).then((r) => r.json());
  check('device OTA history listed', hist.ota.length === 1 && hist.ota[0].id === otaId, `len=${hist.ota.length}`);

  // delete should now work (no active OTA)
  res = await fetch(`${BASE}/api/firmware/${fw.id}`, { method: 'DELETE' });
  check('delete firmware after OTA allowed', res.status === 200, `status=${res.status}`);
  const fwList = await fetch(`${BASE}/api/firmware`).then((r) => r.json());
  check('firmware removed from list', !fwList.firmware.some((f) => f.id === fw.id), `count=${fwList.firmware.length}`);

  web.close();
  espMain2.close();
  server.close();
  console.log('\n===== OTA RESULTS =====');
  for (const [k, v] of Object.entries(results)) console.log(`${v ? 'PASS' : 'FAIL'}  ${k}`);
  process.exit(Object.values(results).every(Boolean) ? 0 : 1);
}

function form(fields) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (Array.isArray(v)) fd.append(k, v[0], v[1]);
    else fd.append(k, v);
  }
  return fd;
}

function blobify(buf, name) {
  return [new Blob([buf], { type: 'application/octet-stream' }), name];
}

main().catch((e) => {
  console.error('TEST ERROR:', e.message);
  process.exit(1);
});