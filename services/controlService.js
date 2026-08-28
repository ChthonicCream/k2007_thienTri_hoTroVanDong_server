'use strict';

const C = require('../utils/constants');
const validators = require('../utils/validators');
const { isValidCommandId } = require('../utils/id');

module.exports = function createControlService(ctx) {
  const { logger, exerciseRepository } = ctx;

  function onlineOrError(deviceId) {
    if (!deviceId || typeof deviceId !== 'string') {
      return { ok: false, code: 400, error: 'deviceId is required' };
    }
    const device = ctx.deviceService.getById(deviceId);
    if (!device) return { ok: false, code: 404, error: 'Device not found' };
    if (!ctx.deviceService.isOnline(deviceId)) {
      return { ok: false, code: 409, error: 'Device is offline. Cannot execute command.' };
    }
    return { ok: true, device };
  }

  function busyOrError(deviceId, { exceptSession = null } = {}) {
    const active = ctx.sessionService.getActiveForDevice(deviceId);
    if (active && active.id !== exceptSession) {
      return { ok: false, code: 409, error: 'Device is running another session. Stop it first.' };
    }
    return { ok: true };
  }

  function cleanCommandId(raw) {
    if (raw === undefined || raw === null || raw === '') return null;
    return isValidCommandId(raw) ? raw : null;
  }

  function manualControl(deviceId, body, opts = {}) {
    const v = validators.validateManual(body || {});
    if (!v.ok) return { ok: false, code: 400, error: v.error };
    const online = onlineOrError(deviceId);
    if (!online.ok) return online;
    const busy = busyOrError(deviceId);
    if (!busy.ok) return busy;

    const commandId = cleanCommandId(opts.commandId);
    const results = [];
    for (const motor of v.value.motors) {
      const payload = { motor, direction: v.value.direction, speed: v.value.speed };
      const r = ctx.commandService.send(deviceId, 'MANUAL_CONTROL', ctx.E.ESP_MOTOR_CONTROL, payload, { commandId: commandId });
      results.push({ motor, error: r.sent ? null : r.error, commandId: r.command.id });
      if (!r.sent) break;
    }
    const allSent = results.every((r) => !r.error);
    if (allSent) {
      const motors = {};
      for (const m of v.value.motors) {
        motors[String(m)] = { speed: v.value.speed, direction: v.value.direction, running: v.value.direction !== 'STOP' };
      }
      ctx.deviceService.setLiveState(deviceId, { mode: C.DEVICE_MODES.MANUAL, motors, state: 'READY' });
      logger.info(`manual motor=${v.value.motors.join(',')} dir=${v.value.direction} speed=${v.value.speed} device=${deviceId}`);
    }
    return { ok: allSent, results, commandId: results[0] && results[0].commandId };
  }

  function stopAll(deviceId, opts = {}) {
    const online = onlineOrError(deviceId);
    if (!online.ok) return online;
    const busy = busyOrError(deviceId);
    if (!busy.ok) return busy;

    const commandId = cleanCommandId(opts.commandId);
    const r = ctx.commandService.send(deviceId, 'MANUAL_STOP', ctx.E.ESP_MOTOR_STOP, { motor: 'all', speed: 0 }, { commandId });
    if (r.sent) {
      ctx.deviceService.setLiveState(deviceId, {
        mode: C.DEVICE_MODES.READY,
        state: 'READY',
        motors: {
          '1': { speed: 0, direction: 'STOP', running: false },
          '2': { speed: 0, direction: 'STOP', running: false }
        }
      });
      logger.info(`manual stop all device=${deviceId}`);
    }
    return { ok: r.sent, commandId: r.command.id, error: r.sent ? null : r.error };
  }

  function startExercise(deviceId, exerciseId, opts = {}) {
    const online = onlineOrError(deviceId);
    if (!online.ok) return online;
    const busy = busyOrError(deviceId);
    if (!busy.ok) return busy;

    if (!validators.validateExerciseId(exerciseId)) {
      return { ok: false, code: 400, error: 'Invalid exerciseId' };
    }
    const ex = exerciseRepository.getWithSteps(exerciseId);
    if (!ex) return { ok: false, code: 404, error: 'Exercise not found' };
    if (!ex.steps || ex.steps.length === 0) {
      return { ok: false, code: 400, error: 'Exercise has no steps' };
    }

    const session = ctx.sessionService.createSession(deviceId, exerciseId, { totalCycles: ex.cycles });
    const commandId = cleanCommandId(opts.commandId);
    const payload = {
      exerciseId: ex.id,
      name: ex.name,
      cycles: ex.cycles,
      steps: ex.steps
        .sort((a, b) => a.step_index - b.step_index)
        .map((s) => ({ phase: s.phase, direction: s.direction, speed: s.speed, durationMs: s.duration_ms }))
    };
    const r = ctx.commandService.send(deviceId, 'EXERCISE_START', ctx.E.ESP_EXERCISE_START, payload, {
      sessionId: session.id,
      commandId
    });
    if (!r.sent) {
      ctx.sessionService.finish(session.id, C.SESSION_STATUS.ERROR);
      return { ok: false, code: 409, error: 'Failed to send exercise start to device', commandId: r.command.id };
    }
    ctx.deviceService.setLiveState(deviceId, {
      mode: C.DEVICE_MODES.EXERCISE,
      exerciseId,
      state: C.SESSION_STATUS.RUNNING,
      cycle: 0,
      totalCycles: ex.cycles,
      step: -1,
      phase: 'STOP'
    });
    ctx.eventService.recordSystem(deviceId, 'EXERCISE_START', { sessionId: session.id, commandId: r.command.id });
    logger.info(`exercise ${exerciseId} started on ${deviceId} session=${session.id}`);
    return { ok: true, session, commandId: r.command.id, commandStatus: r.command.status };
  }

  function pauseExercise(deviceId, opts = {}) {
    const online = onlineOrError(deviceId);
    if (!online.ok) return online;
    const session = ctx.sessionService.getActiveForDevice(deviceId);
    if (!session) return { ok: false, code: 409, error: 'No active session to pause' };
    if (session.status !== C.SESSION_STATUS.RUNNING) {
      return { ok: false, code: 409, error: `Cannot pause session in state ${session.status}` };
    }
    const commandId = cleanCommandId(opts.commandId);
    const r = ctx.commandService.send(deviceId, 'EXERCISE_PAUSE', ctx.E.ESP_EXERCISE_PAUSE, {}, { sessionId: session.id, commandId });
    if (!r.sent) return { ok: false, code: 409, error: 'Failed to send pause command', commandId: r.command.id };
    ctx.sessionService.setStatus(session.id, C.SESSION_STATUS.PAUSED);
    ctx.deviceService.setLiveState(deviceId, { state: C.SESSION_STATUS.PAUSED });
    ctx.eventService.recordSystem(deviceId, 'EXERCISE_PAUSED', { sessionId: session.id, commandId: r.command.id });
    return { ok: true, session: ctx.sessionService.getSession(session.id), commandId: r.command.id };
  }

  function resumeExercise(deviceId, opts = {}) {
    const online = onlineOrError(deviceId);
    if (!online.ok) return online;
    const session = ctx.sessionService.getActiveForDevice(deviceId);
    if (!session) return { ok: false, code: 409, error: 'No active session to resume' };
    if (session.status !== C.SESSION_STATUS.PAUSED) {
      return { ok: false, code: 409, error: `Cannot resume session in state ${session.status}` };
    }
    const commandId = cleanCommandId(opts.commandId);
    const r = ctx.commandService.send(deviceId, 'EXERCISE_RESUME', ctx.E.ESP_EXERCISE_RESUME, {}, { sessionId: session.id, commandId });
    if (!r.sent) return { ok: false, code: 409, error: 'Failed to send resume command', commandId: r.command.id };
    ctx.sessionService.setStatus(session.id, C.SESSION_STATUS.RUNNING);
    ctx.deviceService.setLiveState(deviceId, { state: C.SESSION_STATUS.RUNNING });
    ctx.eventService.recordSystem(deviceId, 'EXERCISE_RESUMED', { sessionId: session.id, commandId: r.command.id });
    return { ok: true, session: ctx.sessionService.getSession(session.id), commandId: r.command.id };
  }

  function stopExercise(deviceId, opts = {}) {
    const online = onlineOrError(deviceId);
    if (!online.ok) return online;
    const session = ctx.sessionService.getActiveForDevice(deviceId);
    if (!session) return { ok: false, code: 409, error: 'No active session to stop' };

    const commandId = cleanCommandId(opts.commandId);
    const r = ctx.commandService.send(deviceId, 'EXERCISE_STOP', ctx.E.ESP_EXERCISE_STOP, {}, { sessionId: session.id, commandId });
    if (!r.sent) return { ok: false, code: 409, error: 'Failed to send stop command', commandId: r.command.id };
    ctx.sessionService.finish(session.id, C.SESSION_STATUS.STOPPED);
    ctx.deviceService.setLiveState(deviceId, { mode: C.DEVICE_MODES.READY, state: 'READY', cycle: 0, step: -1, phase: 'STOP', exerciseId: null });
    ctx.eventService.recordSystem(deviceId, 'EXERCISE_STOPPED', { sessionId: session.id, commandId: r.command.id });
    return { ok: true, session: ctx.sessionService.getSession(session.id), commandId: r.command.id };
  }

  function emergencyStop(deviceId, opts = {}) {
    const online = onlineOrError(deviceId);
    if (!online.ok) return online;
    const session = ctx.sessionService.getActiveForDevice(deviceId);
    const commandId = cleanCommandId(opts.commandId);
    const r = ctx.commandService.send(deviceId, 'EMERGENCY_STOP', ctx.E.ESP_EMERGENCY_STOP, {
      reason: opts.reason || 'USER_REQUEST'
    }, { sessionId: session ? session.id : null, commandId });
    if (!r.sent) return { ok: false, code: 409, error: 'Failed to send emergency stop', commandId: r.command.id };
    if (session) {
      ctx.sessionService.finish(session.id, C.SESSION_STATUS.EMERGENCY_STOP);
    }
    ctx.deviceService.setLiveState(deviceId, {
      mode: C.DEVICE_MODES.READY,
      state: 'EMERGENCY_STOP',
      cycle: 0,
      step: -1,
      phase: 'STOP',
      motors: {
        '1': { speed: 0, direction: 'STOP', running: false },
        '2': { speed: 0, direction: 'STOP', running: false }
      }
    });
    ctx.eventService.recordSystem(deviceId, 'EMERGENCY_STOP', {
      sessionId: session ? session.id : null,
      commandId: r.command.id,
      reason: opts.reason || 'USER_REQUEST'
    });
    logger.warn(`EMERGENCY STOP on ${deviceId} session=${session ? session.id : 'none'} command=${r.command.id}`);
    return { ok: true, session: session ? ctx.sessionService.getSession(session.id) : null, commandId: r.command.id };
  }

  // ---- bus reactions ----
  ctx.bus.on('command:rejected', (command) => {
    logger.warn(`command ${command.id} REJECTED by device: ${command.rejected_reason}`);
    if (command.session_id) {
      ctx.sessionService.finish(command.session_id, C.SESSION_STATUS.ERROR);
    }
  });

  ctx.bus.on('command:timeout', (command) => {
    logger.warn(`command ${command.id} TIMEOUT device=${command.device_id}`);
    if (command.session_id) {
      ctx.sessionService.finish(command.session_id, C.SESSION_STATUS.ERROR);
    }
  });

  ctx.bus.on('device:offline', ({ deviceId }) => {
    const active = ctx.sessionService.getActiveForDevice(deviceId);
    if (active) {
      logger.warn(`device ${deviceId} offline during session ${active.id} -> ERROR`);
      ctx.sessionService.finish(active.id, C.SESSION_STATUS.ERROR);
    }
  });

  return {
    manualControl,
    stopAll,
    startExercise,
    pauseExercise,
    resumeExercise,
    stopExercise,
    emergencyStop
  };
};