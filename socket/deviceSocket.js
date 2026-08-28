'use strict';

const E = require('./socketEvents');

module.exports = function attachDeviceSocket(deviceNs, ctx) {
  const { logger } = ctx;

  deviceNs.on('connection', (socket) => {
    logger.info(`[device] socket connected: ${socket.id} (${socket.handshake.address || 'unknown'})`);

    const handshakeDeviceId = socket.handshake.auth && socket.handshake.auth.deviceId;

    socket.on(E.DEVICE_CONNECTED, (payload) => {
      const info = payload || {};
      const deviceId = info.id || info.deviceId || handshakeDeviceId;
      if (!deviceId) {
        logger.warn(`[device] ${socket.id} device_connected without id, ignoring`);
        return;
      }
      const device = ctx.deviceService.onDeviceConnected(socket, {
        id: deviceId,
        name: info.name,
        firmwareVersion: info.firmwareVersion,
        capabilities: info.capabilities,
        rssi: info.rssi
      });
      if (device) {
        socket.join(`device:${deviceId}`);
        socket.data.deviceId = deviceId;
        ctx.eventService.record(deviceId, { type: 'DEVICE_CONNECTED', data: { rssi: info.rssi ?? null } }, { route: true });
      }
    });

    // If the device sent auth.deviceId, register immediately too
    if (handshakeDeviceId && !socket.data.deviceId) {
      const device = ctx.deviceService.onDeviceConnected(socket, { id: handshakeDeviceId });
      if (device) {
        socket.join(`device:${handshakeDeviceId}`);
        socket.data.deviceId = handshakeDeviceId;
        ctx.eventService.record(handshakeDeviceId, { type: 'DEVICE_CONNECTED', data: {} }, { route: true });
      }
    }

    socket.on(E.DEVICE_HEARTBEAT, (payload) => {
      const deviceId = socket.data.deviceId || (payload && payload.deviceId);
      if (!deviceId) return;
      ctx.deviceService.onHeartbeat(deviceId, { rssi: payload && payload.rssi });
    });

    socket.on(E.DEVICE_TELEMETRY, (payload) => {
      const deviceId = socket.data.deviceId || (payload && payload.deviceId);
      logger.debug(`[device] telemetry event socket=${socket.id} deviceId=${deviceId} payload=${JSON.stringify(payload)}`);
      if (!deviceId) return;
      try {
        ctx.telemetryService.handletTelemetry(deviceId, payload || {});
      } catch (err) {
        logger.error(`[device] telemetry handler error device=${deviceId}:`, err);
      }
    });

    socket.on(E.DEVICE_EVENT, (payload) => {
      const deviceId = socket.data.deviceId || (payload && payload.deviceId);
      if (!deviceId) return;
      const p = payload || {};
      ctx.eventService.record(deviceId, {
        type: String(p.type || 'UNKNOWN').toUpperCase(),
        sessionId: p.sessionId || null,
        data: p.data || null,
        ts: p.ts || null
      });
    });

    socket.on(E.DEVICE_ACK, (payload) => {
      const deviceId = socket.data.deviceId || (payload && payload.deviceId);
      const ack = payload || {};
      if (!deviceId || !ack.commandId) return;
      ctx.commandService.handleAck(deviceId, ack);
    });

    socket.on(E.DEVICE_ERROR, (payload) => {
      const deviceId = socket.data.deviceId || (payload && payload.deviceId);
      const p = payload || {};
      if (!deviceId) {
        logger.error(`[device] ${socket.id} error without deviceId:`, p.message);
        return;
      }
      ctx.deviceService.markError(deviceId, String(p.message || 'DEVICE_ERROR'));
      ctx.eventService.record(deviceId, { type: 'ERROR', sessionId: p.sessionId || null, data: p.data || { message: p.message } });
    });

    socket.on('disconnect', (reason) => {
      const deviceId = socket.data.deviceId;
      if (!deviceId) {
        ctx.deviceService.onSocketDisconnected(socket.id);
        return;
      }
      ctx.deviceService.onSocketDisconnected(socket.id);
      ctx.eventService.record(deviceId, { type: 'DEVICE_DISCONNECTED', data: { reason } }, { route: false });
      logger.info(`[device] socket disconnected: ${socket.id} device=${deviceId} reason=${reason}`);
    });

    socket.on('connect_error', (err) => {
      logger.error(`[device] connect_error socket=${socket.id}:`, err.message);
    });
  });
};