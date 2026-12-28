'use strict';

/**
 * Verifies fixes for documented limitations:
 *   1. Optional REST API authentication (API_TOKEN) + login cookie flow
 *   2. Web (/) and Device (/device) Socket.IO authentication
 *   3. Signed HMAC firmware download URLs when auth is enabled
 *   4. Unified DATA_DIR firmware storage (<DATA_DIR>/firmware) + integrity check
 *   5. Server-side OTA rollback (POST /api/devices/:deviceId/ota/rollback)
 */

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { io: ioClient } = require('socket.io-client');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'assistive-limitations-'));
process.env.DATA_DIR = tmpRoot;
process.env.DB_PATH = path.join(tmpRoot, 'rehab.db');
delete process.env.FIRMWARE_DIR;
process.env.API_TOKEN = 'test-api-secret-123';
process.env.DEVICE_TOKEN = 'test-device-secret-456';

const createContext = require('../context');
const createApp = require('../app');
const initSocket = require('../socket');

let passed = 0;
function check(name, cond, detail) {
  assert(cond, `FAIL: ${name}${detail ? ` (${detail})` : ''}`);
  console.log(`PASS  ${name}${detail ? ` -> ${detail}` : ''}`);
  passed += 1;
}

async function waitFor(fn, ms = 4000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const val = await fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 25));
  }
  return null;
}

function connectSocket(base, ns, auth) {
  return ioClient(base + ns, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    auth: auth || {}
  });
}

(async () => {
  const ctx = createContext();
  const app = createApp(ctx);
  const server = http.createServer(app);
  const io = initSocket(server, ctx);

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const expectedFwDir = path.join(tmpRoot, 'firmware');

  try {
    // 1. Storage unification
    check(
      'DATA_DIR unifies firmware dir',
      path.resolve(ctx.firmwareService.FIRMWARE_DIR) === path.resolve(expectedFwDir),
      ctx.firmwareService.FIRMWARE_DIR
    );
    const healthRes = await fetch(`${base}/api/health`);
    const health = await healthRes.json();
    check('health is public and reports storage', healthRes.status === 200 && health.storage.persistentDataDir === true);

    // 2. REST Auth
    const unauthDevices = await fetch(`${base}/api/devices`);
    check('REST rejects missing token with 401', unauthDevices.status === 401);

    const bearerDevices = await fetch(`${base}/api/devices`, {
      headers: { Authorization: 'Bearer test-api-secret-123' }
    });
    check('REST accepts valid Bearer token', bearerDevices.status === 200);

    const statusBefore = await (await fetch(`${base}/api/auth/status`)).json();
    check('auth/status reports enabled & unauthenticated', statusBefore.authEnabled === true && statusBefore.authenticated === false);

    const badLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'wrong' })
    });
    check('auth/login rejects wrong token', badLogin.status === 401);

    const goodLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'test-api-secret-123' })
    });
    const setCookie = goodLogin.headers.get('set-cookie') || '';
    const cookiePair = setCookie.split(';')[0];
    check('auth/login issues auth_token cookie', goodLogin.status === 200 && cookiePair.startsWith('auth_token='));

    const cookieDevices = await fetch(`${base}/api/devices`, {
      headers: { Cookie: cookiePair }
    });
    check('REST accepts auth_token cookie', cookieDevices.status === 200);

    // 3. Socket.IO Auth (web / and device /device)
    const badWeb = connectSocket(base, '/', {});
    const badWebErr = await new Promise((resolve) => {
      badWeb.once('connect_error', (e) => resolve(e.message));
      badWeb.once('connect', () => resolve('CONNECTED'));
    });
    badWeb.disconnect();
    check('web socket rejects unauthenticated connection', badWebErr === 'UNAUTHORIZED', badWebErr);

    const goodWeb = connectSocket(base, '/', { token: 'test-api-secret-123' });
    const goodWebOk = await new Promise((resolve) => {
      goodWeb.once('connect', () => resolve(true));
      goodWeb.once('connect_error', () => resolve(false));
    });
    check('web socket accepts valid API_TOKEN', goodWebOk === true);

    const badDev = connectSocket(base, '/device', { deviceId: 'dev-auth-1', token: 'nope' });
    const badDevErr = await new Promise((resolve) => {
      badDev.once('connect_error', (e) => resolve(e.message));
      badDev.once('connect', () => resolve('CONNECTED'));
    });
    badDev.disconnect();
    check('device socket rejects invalid DEVICE_TOKEN', badDevErr === 'UNAUTHORIZED', badDevErr);

    const esp = connectSocket(base, '/device', { deviceId: 'dev-auth-1', token: 'test-device-secret-456' });
    const espOk = await new Promise((resolve) => {
      esp.once('connect', () => resolve(true));
      esp.once('connect_error', () => resolve(false));
    });
    check('device socket accepts valid DEVICE_TOKEN', espOk === true);

    esp.emit('device_connected', {
      id: 'dev-auth-1',
      name: 'Auth Frame',
      firmwareVersion: '1.1.0',
      hardwareModel: 'esp32-c3',
      protocolVersion: '1'
    });
    await waitFor(() => ctx.deviceService.isOnline('dev-auth-1'));

    // Upload v1.0.0 firmware for rollback & signed download test
    const fwBuf = Buffer.alloc(512, 0xAB);
    const fd = new FormData();
    fd.append('firmware', new Blob([fwBuf], { type: 'application/octet-stream' }), 'fw-1.0.0.bin');
    fd.append('version', '1.0.0');
    fd.append('hardwareModel', 'esp32-c3');
    fd.append('protocolVersion', '1');
    const upRes = await fetch(`${base}/api/firmware`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-api-secret-123' },
      body: fd
    });
    const upJson = await upRes.json();
    check('firmware 1.0.0 uploaded under DATA_DIR', upRes.status === 201 && upJson.firmware);
    const fw100 = upJson.firmware;

    // Unsigned download must be rejected when auth enabled
    const unsignedDl = await fetch(`${base}${fw100.downloadUrl}`);
    check('unsigned firmware download rejected with 401', unsignedDl.status === 401);

    // 4. Server-side rollback (1.1.0 -> 1.0.0)
    let startPayload = null;
    esp.once('ota:start', (p) => { startPayload = p; });

    const rbRes = await fetch(`${base}/api/devices/dev-auth-1/ota/rollback`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-api-secret-123',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({})
    });
    const rbJson = await rbRes.json();
    check('rollback endpoint accepted 202', rbRes.status === 202 && rbJson.ota.to_version === '1.0.0', rbJson.ota && rbJson.ota.to_version);

    await waitFor(() => startPayload);
    check('ota:start carries signed download URL', Boolean(startPayload && startPayload.url.includes('exp=') && startPayload.url.includes('sig=')));

    // ESP32 downloads using signed URL without headers
    const signedDl = await fetch(startPayload.url);
    check('signed firmware download succeeds 200', signedDl.status === 200);
    const dlBuf = Buffer.from(await signedDl.arrayBuffer());
    check('signed firmware download content matches', dlBuf.equals(fwBuf));

    // Confirm rollback reconnect
    esp.emit('device_ack', { commandId: rbJson.commandId, status: 'ack' });
    esp.emit('ota:installing', {});
    esp.emit('ota:rebooting', {});
    esp.emit('ota:completed', {});
    await new Promise((r) => setTimeout(r, 40));
    esp.emit('device_connected', {
      id: 'dev-auth-1',
      firmwareVersion: '1.0.0',
      hardwareModel: 'esp32-c3',
      protocolVersion: '1'
    });
    const confirmed = await waitFor(() => {
      const rec = ctx.otaService.get(rbJson.ota.id);
      return rec && rec.confirmed_firmware_version === '1.0.0' ? rec : null;
    });
    check('rollback confirmed on reconnect', Boolean(confirmed));

    // No lower version left -> 404
    const noTargetRes = await fetch(`${base}/api/devices/dev-auth-1/ota/rollback`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-api-secret-123',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({})
    });
    check('rollback returns 404 when no previous version exists', noTargetRes.status === 404);

    // 5. Battery & RSSI telemetry persistence + device analytics
    esp.emit('device_telemetry', {
      state: 'READY',
      motor1Speed: 0,
      motor1Direction: 'STOP',
      motor1Running: false,
      rssi: -62,
      batteryPct: 84.5,
      batteryVoltage: 4.02
    });
    await new Promise((r) => setTimeout(r, 80));

    const devAnalyticRes = await fetch(`${base}/api/devices/dev-auth-1/analytics`, {
      headers: { Authorization: 'Bearer test-api-secret-123' }
    });
    const devAnalytic = await devAnalyticRes.json();
    check(
      'device analytics returns battery & RSSI history',
      devAnalyticRes.status === 200 &&
        devAnalytic.latestBatteryPct === 84.5 &&
        devAnalytic.latestBatteryVoltage === 4.02 &&
        devAnalytic.latestRssi === -62 &&
        Array.isArray(devAnalytic.history) &&
        devAnalytic.history.length >= 1,
      `bat=${devAnalytic.latestBatteryPct}% rssi=${devAnalytic.latestRssi}`
    );

    const progFilteredRes = await fetch(`${base}/api/progress?deviceId=dev-auth-1`, {
      headers: { Authorization: 'Bearer test-api-secret-123' }
    });
    const progFiltered = await progFilteredRes.json();
    check('progress supports deviceId filter', progFilteredRes.status === 200 && typeof progFiltered.totalSessions === 'number');

    // 6. Integrity check detects missing binary
    fs.rmSync(ctx.firmwareService.storagePath(fw100.id), { force: true });
    const integrity = ctx.firmwareService.verifyIntegrity();
    check('verifyIntegrity detects missing firmware binary', integrity.missing.length === 1 && integrity.missing[0].id === fw100.id);

    goodWeb.disconnect();
    esp.disconnect();
    console.log(`\n===== LIMITATIONS TEST RESULTS: ${passed} PASS =====`);
  } finally {
    await new Promise((r) => io.close(r));
    server.close();
    try { ctx.db.close(); } catch (_) {}
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
