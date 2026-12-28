'use strict';

const { Server } = require('socket.io');
const E = require('./socketEvents');
const auth = require('../utils/auth');
const attachDeviceSocket = require('./deviceSocket');
const attachWebSocket = require('./webSocket');

const option = {
  allowEIO3: true,
  cors: {
    origin: process.env.CORS_ORIGIN || '*',
    methods: ['GET', 'POST'],
    transports: ['websocket', 'polling'],
    credentials: true
  }
};

module.exports = function initSocket(server, ctx) {
  const io = new Server(server, option);
  const deviceNs = io.of(E.NAMESPACES.DEVICE);

  io.use((socket, next) => {
    if (!auth.isApiAuthEnabled()) return next();
    if (auth.verifyApiToken(auth.extractSocketToken(socket))) return next();
    next(new Error('UNAUTHORIZED'));
  });

  deviceNs.use((socket, next) => {
    if (!auth.isDeviceAuthEnabled()) return next();
    if (auth.verifyDeviceToken(auth.extractSocketToken(socket))) return next();
    next(new Error('UNAUTHORIZED'));
  });

  ctx.io = io;
  ctx.deviceNs = deviceNs;

  attachWebSocket(io, ctx);
  attachDeviceSocket(deviceNs, ctx);

  return io;
};