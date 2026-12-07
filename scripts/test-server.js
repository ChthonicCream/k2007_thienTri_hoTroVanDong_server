'use strict';

const http = require('node:http');
const { spawn } = require('node:child_process');
const { on } = require('node:events');
const { mkdtempDisposableSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createInterface } = require('node:readline');

async function withTestServer(test) {
  using firmware = mkdtempDisposableSync(join(tmpdir(), 'assistive-frame-test-'));
  process.env.DB_PATH = ':memory:';
  process.env.FIRMWARE_DIR = firmware.path;

  const ctx = require('../context')();
  const server = http.createServer(require('../app')(ctx));
  const io = require('../socket')(server, ctx);

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    await test({ ctx, baseUrl: `http://127.0.0.1:${server.address().port}` });
  } finally {
    await io.close();
  }
}

async function withServerProcess(test) {
  using firmware = mkdtempDisposableSync(join(tmpdir(), 'assistive-frame-test-'));
  const child = spawn(process.execPath, [join(__dirname, '..', 'bin', 'www')], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0', DB_PATH: ':memory:', FIRMWARE_DIR: firmware.path, LOG_LEVEL: 'info' },
    stdio: ['ignore', 'pipe', 'inherit']
  });
  const lines = createInterface({ input: child.stdout });
  const closed = new Promise((resolve) => child.once('close', resolve));
  child.once('error', (error) => lines.emit('error', error));

  try {
    let port;
    try {
      for await (const [line] of on(lines, 'line', { signal: AbortSignal.timeout(20000), close: ['close'] })) {
        port = /listening on port (\d+)$/.exec(line)?.[1];
        if (port) break;
      }
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('Server did not begin listening within 20 seconds', { cause: error });
      throw error;
    }
    if (!port) throw new Error('Server exited before listening');
    await test(`http://127.0.0.1:${port}`);
  } finally {
    child.kill();
    await closed;
    lines.close();
  }
}

module.exports = { withTestServer, withServerProcess };
