'use strict';

const express = require('express');
const path = require('path');
const logger = require('morgan');
const auth = require('./utils/auth');

module.exports = function createApp(ctx) {
  const app = express();

  app.use(logger('dev'));
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      name: 'k2007-thientri-hotrovandong-server',
      time: new Date().toISOString(),
      storage: ctx.firmwareService.getStorageSummary()
    });
  });

  app.get('/api/auth/status', (req, res) => {
    const authEnabled = auth.isApiAuthEnabled();
    const authenticated = !authEnabled || auth.verifyApiToken(auth.extractApiToken(req));
    res.json({ ok: true, authEnabled, authenticated });
  });

  app.post('/api/auth/login', (req, res) => {
    if (!auth.isApiAuthEnabled()) {
      return res.json({ ok: true, authEnabled: false, authenticated: true });
    }
    const token = req.body && req.body.token;
    if (!auth.verifyApiToken(token)) {
      return res.status(401).json({ ok: false, error: 'UNAUTHORIZED', message: 'Invalid API token' });
    }
    res.cookie(auth.COOKIE_NAME, String(token), {
      httpOnly: true,
      sameSite: 'lax',
      path: '/'
    });
    res.json({ ok: true, authEnabled: true, authenticated: true });
  });

  app.post('/api/auth/logout', (req, res) => {
    res.clearCookie(auth.COOKIE_NAME, { path: '/' });
    res.json({ ok: true });
  });

  app.use('/api/devices', auth.requireApiAuth, require('./routes/devices')(ctx));
  app.use('/api/devices', auth.requireApiAuth, require('./routes/controls')(ctx));
  app.use('/api/devices/:deviceId/ota', auth.requireApiAuth, require('./routes/ota')(ctx));
  app.use('/api/exercises', auth.requireApiAuth, require('./routes/exercises')(ctx));
  app.use('/api/sessions', auth.requireApiAuth, require('./routes/sessions')(ctx));
  app.use('/api/telemetry', auth.requireApiAuth, require('./routes/telemetry')(ctx));
  app.use('/api/progress', auth.requireApiAuth, require('./routes/progress')(ctx));
  app.use('/api/firmware', auth.requireApiAuth, require('./routes/firmware')(ctx));
  app.use('/api/ota', auth.requireApiAuth, require('./routes/ota')(ctx));
  app.use('/firmware', require('./routes/firmwareDownload')(ctx));

  app.use(express.static(path.join(__dirname, 'public')));
  app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'views', 'index.html'));
  });

  // 404 handler for API
  app.use('/api', (req, res) => {
    res.status(404).json({ ok: false, error: 'Not found' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error('Unhandled error:', err);
    res.status(500).json({ ok: false, error: 'Internal server error' });
  });

  return app;
};
