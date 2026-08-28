'use strict';

function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtDur(ms) {
  if (ms == null || Number.isNaN(ms) || ms < 0) return '0s';
  const totalSec = Math.round(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const parts = [];
  if (h) parts.push(h + 'h');
  if (m) parts.push(m + 'm');
  if (s || !parts.length) parts.push(s + 's');
  return parts.join(' ');
}

function fmtClock(iso) {
  if (!iso) return '--:--:--';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

function fmtDT(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + fmtClock(iso);
}

function fmtDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear();
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function debounce(fn, delay) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), delay);
  };
}

function phaseColor(phase) {
  const p = String(phase || '').toUpperCase();
  if (p === 'FORWARD') return 'var(--phase-forward)';
  if (p === 'REVERSE') return 'var(--phase-reverse)';
  if (p === 'REST' || p === 'STOP') return 'var(--phase-rest)';
  return 'var(--muted)';
}

function statusBadge(status) {
  const s = String(status || 'OFFLINE').toUpperCase();
  const cls = (s === 'ONLINE') ? 'badge-on' : (s === 'ERROR') ? 'badge-err' : 'badge-off';
  return '<span class="badge ' + cls + '">' + esc(s) + '</span>';
}

function sessionStatusBadge(status) {
  const s = String(status || '');
  const cls = {
    RUNNING: 'badge-on',
    PAUSED: 'badge-warn',
    COMPLETED: 'badge-ok',
    STOPPED: 'badge-off',
    EMERGENCY_STOP: 'badge-err',
    ERROR: 'badge-err'
  }[s] || 'badge-off';
  return '<span class="badge ' + cls + '">' + esc(s.replace('_', ' ')) + '</span>';
}

function toast(message, type) {
  const box = document.getElementById('toast-box');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast ' + (type || 'info');
  el.textContent = message;
  box.appendChild(el);
  setTimeout(() => {
    el.classList.add('toast-out');
    setTimeout(() => el.remove(), 400);
  }, 4000);
}

function qs(sel, root) {
  return (root || document).querySelector(sel);
}

function qsa(sel, root) {
  return Array.from((root || document).querySelectorAll(sel));
}

window.esc = esc;
window.fmtDur = fmtDur;
window.fmtClock = fmtClock;
window.fmtDT = fmtDT;
window.fmtDate = fmtDate;
window.debounce = debounce;
window.phaseColor = phaseColor;
window.statusBadge = statusBadge;
window.sessionStatusBadge = sessionStatusBadge;
window.toast = toast;
window.clamp = clamp;