var express = require('express');
var path = require('path');
var cookieParser = require('cookie-parser');
var logger = require('morgan');

module.exports = function createApp(ctx) {
  var app = express();

  app.use(logger('dev'));
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));
  app.use(cookieParser());

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, name: 'k2007-thientri-hotrovandong-server', time: new Date().toISOString() });
  });

  app.use('/api/devices', require('./routes/devices')(ctx));
  app.use('/api/devices', require('./routes/controls')(ctx));
  app.use('/api/devices/:deviceId/ota', require('./routes/ota')(ctx));
  app.use('/api/exercises', require('./routes/exercises')(ctx));
  app.use('/api/sessions', require('./routes/sessions')(ctx));
  app.use('/api/telemetry', require('./routes/telemetry')(ctx));
  app.use('/api/progress', require('./routes/progress')(ctx));
  app.use('/api/firmware', require('./routes/firmware')(ctx));
  app.use('/api/ota', require('./routes/ota')(ctx));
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