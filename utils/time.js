'use strict';

function nowIso() {
  return new Date().toISOString();
}

function toIso(ms) {
  return new Date(ms).toISOString();
}

function isoToMs(iso) {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : t;
}

function msBetween(fromIso, toIso) {
  const a = isoToMs(fromIso);
  const b = isoToMs(toIso);
  if (a === null || b === null) return null;
  return Math.max(0, b - a);
}

function fmtDuration(ms) {
  if (ms == null || Number.isNaN(ms) || ms < 0) return '0s';
  const totalSec = Math.round(ms / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  if (s || parts.length === 0) parts.push(`${s}s`);
  return parts.join(' ');
}

function fmtClock(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return d.toLocaleTimeString('vi-VN', { hour12: false });
}

function fmtDateTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return d.toLocaleDateString('vi-VN') + ' ' + d.toLocaleTimeString('vi-VN', { hour12: false });
}

function spanMs(startIso, endIso) {
  return msBetween(startIso, endIso);
}

module.exports = { nowIso, toIso, isoToMs, msBetween, fmtDuration, fmtClock, fmtDateTime, spanMs };