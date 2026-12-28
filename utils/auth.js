'use strict';

const crypto = require('crypto');

const COOKIE_NAME = 'auth_token';

function getApiToken() {
  return process.env.API_TOKEN ? String(process.env.API_TOKEN) : '';
}

function getDeviceToken() {
  return process.env.DEVICE_TOKEN ? String(process.env.DEVICE_TOKEN) : '';
}

function isApiAuthEnabled() {
  return getApiToken().length > 0;
}

function isDeviceAuthEnabled() {
  return getDeviceToken().length > 0;
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyApiToken(token) {
  const expected = getApiToken();
  if (!expected) return true;
  if (!token) return false;
  return safeEqual(String(token), expected);
}

function verifyDeviceToken(token) {
  const expected = getDeviceToken();
  if (!expected) return true;
  if (!token) return false;
  return safeEqual(String(token), expected);
}

function parseBearer(header) {
  if (!header || typeof header !== 'string') return '';
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  return m ? m[1].trim() : '';
}

function parseCookieHeader(cookieHeader, name) {
  if (!cookieHeader || typeof cookieHeader !== 'string') return '';
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return '';
}

function extractApiToken(req) {
  const bearer = parseBearer(req.headers && req.headers.authorization);
  if (bearer) return bearer;
  const apiKey = req.headers && req.headers['x-api-key'];
  if (apiKey) return String(apiKey).trim();
  if (req.cookies && req.cookies[COOKIE_NAME]) return String(req.cookies[COOKIE_NAME]);
  return parseCookieHeader(req.headers && req.headers.cookie, COOKIE_NAME);
}

function extractDeviceToken(req) {
  const devHeader = req.headers && req.headers['x-device-token'];
  if (devHeader) return String(devHeader).trim();
  return extractApiToken(req);
}

function extractSocketToken(socket) {
  const hs = (socket && socket.handshake) || {};
  const auth = hs.auth || {};
  if (auth.token) return String(auth.token).trim();
  const headers = hs.headers || {};
  const bearer = parseBearer(headers.authorization);
  if (bearer) return bearer;
  if (headers['x-api-key']) return String(headers['x-api-key']).trim();
  if (headers['x-device-token']) return String(headers['x-device-token']).trim();
  if (hs.query && hs.query.token) return String(hs.query.token).trim();
  return parseCookieHeader(headers.cookie, COOKIE_NAME);
}

function requireApiAuth(req, res, next) {
  if (!isApiAuthEnabled()) return next();
  if (verifyApiToken(extractApiToken(req))) return next();
  res.status(401).json({ ok: false, error: 'UNAUTHORIZED', message: 'Authentication required' });
}

function getSigningKey() {
  return getDeviceToken() || getApiToken();
}

function computeSignature(pathname, exp, key) {
  return crypto.createHmac('sha256', key).update(`${pathname}:${exp}`).digest('hex');
}

function signFirmwareUrl(relativePath, ttlMs = 6 * 60 * 1000) {
  const key = getSigningKey();
  if (!key) return relativePath;
  const exp = Date.now() + ttlMs;
  const sig = computeSignature(relativePath, exp, key);
  const sep = relativePath.includes('?') ? '&' : '?';
  return `${relativePath}${sep}exp=${encodeURIComponent(String(exp))}&sig=${encodeURIComponent(sig)}`;
}

function verifyFirmwareSignature(req) {
  const key = getSigningKey();
  if (!key) return true;
  const expRaw = req.query && req.query.exp;
  const sig = req.query && req.query.sig;
  if (!expRaw || !sig) return false;
  const exp = parseInt(expRaw, 10);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  const pathname = `${req.baseUrl || ''}${req.path || ''}`;
  const expected = computeSignature(pathname, exp, key);
  return safeEqual(String(sig), expected);
}

function requireFirmwareDownloadAuth(req, res, next) {
  if (!isApiAuthEnabled() && !isDeviceAuthEnabled()) return next();
  const apiToken = extractApiToken(req);
  if (isApiAuthEnabled() && verifyApiToken(apiToken)) return next();
  const devToken = extractDeviceToken(req);
  if (isDeviceAuthEnabled() && verifyDeviceToken(devToken)) return next();
  if (verifyFirmwareSignature(req)) return next();
  res.status(401).json({ ok: false, error: 'UNAUTHORIZED', message: 'Authentication or valid signature required' });
}

module.exports = {
  COOKIE_NAME,
  isApiAuthEnabled,
  isDeviceAuthEnabled,
  verifyApiToken,
  verifyDeviceToken,
  extractApiToken,
  extractSocketToken,
  requireApiAuth,
  signFirmwareUrl,
  verifyFirmwareSignature,
  requireFirmwareDownloadAuth
};
