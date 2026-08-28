'use strict';

const { randomUUID } = require('crypto');
const { nowIso } = require('../utils/time');

module.exports = function createCommandService(ctx) {
  const { logger, commandRepository, E } = ctx;
  const ACK_TIMEOUT_MS = parseInt(process.env.COMMAND_TIMEOUT_MS, 10) || 5000;
  const timers = new Map(); // commandId -> timer

  function failNotify(deviceId, commandId, type, reason) {
    commandRepository.updateStatus(commandId, 'REJECTED', { rejectedReason: reason });
    ctx.emitWeb(E.WEB_DEVICE_ACK, { commandId, status: 'REJECTED', reason, deviceId, type });
  }

  function send(deviceId, type, event, payload, { sessionId, commandId } = {}) {
    const id = commandId || `cmd_${randomUUID()}`;
    const createdAt = nowIso();
    const rec = commandRepository.insert({
      id,
      deviceId,
      sessionId: sessionId || null,
      type,
      status: 'PENDING',
      payload: JSON.stringify({ event, ...payload }),
      createdAt
    });

    if (!ctx.deviceService.isOnline(deviceId)) {
      failNotify(deviceId, id, type, 'DEVICE_OFFLINE');
      return { command: commandRepository.get(id), sent: false, error: 'device_offline' };
    }

    const sentOk = ctx.sendToDevice(deviceId, event, { commandId: id, ...payload });
    if (!sentOk) {
      failNotify(deviceId, id, type, 'DEVICE_UNREACHABLE');
      return { command: commandRepository.get(id), sent: false, error: 'device_unreachable' };
    }

    commandRepository.updateStatus(id, 'SENT', { sentAt: nowIso() });
    ctx.emitWeb(E.WEB_DEVICE_ACK, { commandId: id, status: 'SENT', deviceId, type });

    const old = timers.get(id);
    if (old) clearTimeout(old);
    timers.set(
      id,
      setTimeout(() => handleTimeout(id, deviceId, type), ACK_TIMEOUT_MS)
    );
    return { command: commandRepository.get(id), sent: true };
  }

  function handleAck(deviceId, ack) {
    const commandId = ack.commandId;
    if (!commandId) return null;
    const mode = String(ack.status || 'ack').toLowerCase();
    const rec = commandRepository.get(commandId);
    if (!rec) {
      logger.warn(`ack for unknown command ${commandId}`);
      return null;
    }
    const oldTimer = timers.get(commandId);
    if (oldTimer) {
      clearTimeout(oldTimer);
      timers.delete(commandId);
    }
    let updated;
    if (mode === 'ack' || mode === 'ok') {
      updated = commandRepository.updateStatus(commandId, 'ACKED', { ackedAt: nowIso() });
      ctx.emitWeb(E.WEB_DEVICE_ACK, { commandId, status: 'ACKED', deviceId, type: rec.type });
    } else if (mode === 'executed' || mode === 'done') {
      updated = commandRepository.updateStatus(commandId, 'EXECUTED', { ackedAt: nowIso() });
      ctx.emitWeb(E.WEB_DEVICE_ACK, { commandId, status: 'EXECUTED', deviceId, type: rec.type });
      ctx.bus.emit('command:executed', updated);
    } else if (mode === 'rejected' || mode === 'error' || mode === 'fail') {
      updated = commandRepository.updateStatus(commandId, 'REJECTED', {
        ackedAt: nowIso(),
        rejectedReason: ack.message || 'REJECTED_BY_DEVICE'
      });
      ctx.emitWeb(E.WEB_DEVICE_ACK, {
        commandId,
        status: 'REJECTED',
        reason: ack.message || 'REJECTED_BY_DEVICE',
        deviceId,
        type: rec.type
      });
      ctx.bus.emit('command:rejected', updated);
    } else {
      return null;
    }
    return updated;
  }

  function handleTimeout(commandId, deviceId, type) {
    timers.delete(commandId);
    const rec = commandRepository.get(commandId);
    if (!rec) return;
    if (!['PENDING', 'SENT'].includes(rec.status)) return;
    commandRepository.updateStatus(commandId, 'TIMEOUT');
    ctx.emitWeb(E.WEB_DEVICE_ACK, { commandId, status: 'TIMEOUT', deviceId, type });
    ctx.bus.emit('command:timeout', rec);
    logger.warn(`command ${commandId} timed out (${type})`);
  }

  return { send, handleAck };
};