'use strict';

const { Server } = require('socket.io');
const E = require('./socketEvents');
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

  ctx.io = io;
  ctx.deviceNs = deviceNs;

  attachWebSocket(io, ctx);
  attachDeviceSocket(deviceNs, ctx);

  return io;
};