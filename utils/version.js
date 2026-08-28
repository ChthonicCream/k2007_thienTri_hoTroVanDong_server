'use strict';

// Minimal semantic versioning (semver) helpers: major.minor.patch.
// "1.10.0" > "1.9.0" is handled numerically, never as a plain string compare.

const VERSION_RE = /^\s*v?(\d+)\.(\d+)\.(\d+)\s*$/;

function parse(v) {
  if (typeof v !== 'string') return null;
  const m = VERSION_RE.exec(v);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

function isValid(v) {
  return parse(v) !== null;
}

// Returns -1, 0 or 1. Invalid input is treated as lower than valid input.
function compare(a, b) {
  const pa = parse(a);
  const pb = parse(b);
  if (!pa) return pb ? -1 : 0;
  if (!pb) return 1;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  return 0;
}

function isGreater(a, b) {
  return compare(a, b) > 0;
}

// pick the semver-greatest from a list of version strings (ignores invalid)
function greatest(list) {
  let best = null;
  for (const v of list || []) {
    if (best === null || isGreater(v, best)) best = v;
  }
  return best;
}

module.exports = { parse, isValid, compare, isGreater, greatest };