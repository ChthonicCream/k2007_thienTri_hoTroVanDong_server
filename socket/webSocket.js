'use strict';

const E = require('./socketEvents');

const LEGACY_RING = [];
const LEGACY_RING_MAX = 100;

module.exports = function attachWebSocket(io, ctx) {
  const { logger } = ctx;

  io.on('connection', (socket) => {
    logger.info(`[web] socket connected: ${socket.id}`);

    socket.on(E.LEGACY_MESSAGE, (newData) => {
      // Backward compatibility with old ESP32 protocol (temp/humidity).
      const entry = {
        clientID: newData && newData.clientID,
        temp: newData && newData.temp != null ? Number(newData.temp).toFixed(2) : null,
        humi: newData && newData.humi != null ? Number(newData.humi).toFixed(2) : null,
        time: new Date().toLocaleString('vi-VN')
      };
      LEGACY_RING.push(entry);
      if (LEGACY_RING.length > LEGACY_RING_MAX) LEGACY_RING.shift();
      socket.broadcast.emit(E.LEGACY_MESSAGE, entry);
    });

    socket.on(E.LEGACY_GET_DATA, () => {
      socket.emit(E.LEGACY_SEND_DATA, [...LEGACY_RING]);
    });

    // Legacy servo control (compat): forward to an online device if present.
    const forwardLegacyServo = (motorIndex, value) => {
      const devices = ctx.deviceService.listDevices().filter((d) => d.online);
      if (!devices.length) return;
      // map 0..180 -> 0..255
      const speed = Math.max(0, Math.min(255, Math.round((Number(value) / 180) * 255)));
      const direction = speed >= 128 ? 'FORWARD' : speed === 0 ? 'STOP' : 'FORWARD';
      const device = devices[0];
      ctx.commandService.send(device.id, 'MANUAL_CONTROL', E.ESP_MOTOR_CONTROL, {
        motor: motorIndex,
        direction: speed === 0 ? 'STOP' : direction,
        speed
      });
    };
    socket.on(E.LEGACY_SERVO1, (value) => forwardLegacyServo(1, value));
    socket.on(E.LEGACY_SERVO2, (value) => forwardLegacyServo(2, value));

    // ---- new protocol: frontend -> backend commands ----
    const withDeviceId = (payload) => {
      const p = payload || {};
      return { ...p, deviceId: p.deviceId || ctx.defaultDeviceId || null };
    };

    socket.on(E.WEB_MANUAL_CONTROL, (payload, ack) => {
      const p = withDeviceId(payload);
      const result = ctx.controlService.manualControl(p.deviceId, p, { commandId: p.commandId });
      if (typeof ack === 'function') ack(result);
    });

    socket.on(E.WEB_EXERCISE_START, (payload, ack) => {
      const p = withDeviceId(payload);
      const result = ctx.controlService.startExercise(p.deviceId, p.exerciseId, { commandId: p.commandId });
      if (typeof ack === 'function') ack(result);
    });

    socket.on(E.WEB_EXERCISE_PAUSE, (payload, ack) => {
      const p = withDeviceId(payload);
      const result = ctx.controlService.pauseExercise(p.deviceId, { commandId: p.commandId });
      if (typeof ack === 'function') ack(result);
    });

    socket.on(E.WEB_EXERCISE_RESUME, (payload, ack) => {
      const p = withDeviceId(payload);
      const result = ctx.controlService.resumeExercise(p.deviceId, { commandId: p.commandId });
      if (typeof ack === 'function') ack(result);
    });

    socket.on(E.WEB_EXERCISE_STOP, (payload, ack) => {
      const p = withDeviceId(payload);
      const result = ctx.controlService.stopExercise(p.deviceId, { commandId: p.commandId });
      if (typeof ack === 'function') ack(result);
    });

    socket.on(E.WEB_STOP, (payload, ack) => {
      const p = withDeviceId(payload);
      const result = ctx.controlService.stopAll(p.deviceId, { commandId: p.commandId });
      if (typeof ack === 'function') ack(result);
    });

    socket.on(E.WEB_EMERGENCY_STOP, (payload, ack) => {
      const p = withDeviceId(payload);
      const result = ctx.controlService.emergencyStop(p.deviceId, {
        commandId: p.commandId,
        reason: p.reason || 'USER_REQUEST'
      });
      if (typeof ack === 'function') ack(result);
    });

    socket.on('disconnect', (reason) => {
      logger.info(`[web] socket disconnected: ${socket.id} reason=${reason}`);
    });
  });

  return io;
};