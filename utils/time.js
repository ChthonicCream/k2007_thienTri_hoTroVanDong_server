'use strict';

function nowIso() {
  return new Date().toISOString();
}

function isoToMs(iso) {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : t;
}

function spanMs(fromIso, toIso) {
  const a = isoToMs(fromIso);
  const b = isoToMs(toIso);
  if (a === null || b === null) return null;
  return Math.max(0, b - a);
}

module.exports = { nowIso, isoToMs, spanMs };