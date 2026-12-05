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
      const device = ctx.deviceService.listDevices().find((d) => d.online);
      if (!device) return;
      // map 0..180 -> 0..255
      const speed = Math.max(0, Math.min(255, Math.round((Number(value) / 180) * 255)));
      ctx.commandService.send(device.id, 'MANUAL_CONTROL', E.ESP_MOTOR_CONTROL, {
        motor: motorIndex,
        direction: speed === 0 ? 'STOP' : 'FORWARD',
        speed
      });
    };
    socket.on(E.LEGACY_SERVO1, (value) => forwardLegacyServo(1, value));
    socket.on(E.LEGACY_SERVO2, (value) => forwardLegacyServo(2, value));

    const controls = ctx.controlService;
    function onCommand(event, dispatch) {
      socket.on(event, (payload, ack) => {
        const deviceId = payload?.deviceId || ctx.defaultDeviceId || null;
        const body = { ...payload, deviceId };
        const result = dispatch(body, { commandId: body.commandId });
        if (typeof ack === 'function') ack(result);
      });
    }

    onCommand(E.WEB_MANUAL_CONTROL, (body, options) => controls.manualControl(body.deviceId, body, options));
    onCommand(E.WEB_EXERCISE_START, (body, options) => controls.startExercise(body.deviceId, body.exerciseId, options));
    onCommand(E.WEB_EXERCISE_PAUSE, (body, options) => controls.pauseExercise(body.deviceId, options));
    onCommand(E.WEB_EXERCISE_RESUME, (body, options) => controls.resumeExercise(body.deviceId, options));
    onCommand(E.WEB_EXERCISE_STOP, (body, options) => controls.stopExercise(body.deviceId, options));
    onCommand(E.WEB_STOP, (body, options) => controls.stopAll(body.deviceId, options));
    onCommand(E.WEB_EMERGENCY_STOP, (body, options) => controls.emergencyStop(body.deviceId, {
      ...options,
      reason: body.reason || 'USER_REQUEST'
    }));

    socket.on('disconnect', (reason) => {
      logger.info(`[web] socket disconnected: ${socket.id} reason=${reason}`);
    });
  });

  return io;
};
