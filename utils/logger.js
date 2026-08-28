'use strict';

const LEVELS = { ERROR: 0, WARN: 1, INFO: 2, DEBUG: 3, TRACE: 4 };

function resolveLevel(name) {
  const n = String(name || process.env.LOG_LEVEL || 'info').toUpperCase();
  return LEVELS[n] !== undefined ? LEVELS[n] : LEVELS.INFO;
}

const threshold = resolveLevel();

function ts() {
  return new Date().toISOString();
}

function log(level, args) {
  if (LEVELS[level] === undefined || LEVELS[level] > threshold) return;
  const prefix = `[${ts()}] [${level}]`;
  if (level === 'ERROR') console.error(prefix, ...args);
  else if (level === 'WARN') console.warn(prefix, ...args);
  else console.log(prefix, ...args);
}

module.exports = {
  error: (...a) => log('ERROR', a),
  warn: (...a) => log('WARN', a),
  info: (...a) => log('INFO', a),
  debug: (...a) => log('DEBUG', a),
  trace: (...a) => log('TRACE', a)
};