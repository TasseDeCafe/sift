export function parts(version) {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version))
    throw Error('Use X.Y.Z without leading zeros.');
  const result = version.split('.').map(Number);
  if (result.some((n) => n > 65535) || result.every((n) => n === 0))
    throw Error('Version outside the Chrome version range.');
  return result;
}
export function compare(a, b) {
  const x = parts(a),
    y = parts(b);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}
export function nextVersion(base, latest) {
  if (!latest || compare(base, latest) > 0) return base;
  const [major, minor, patch] = parts(latest);
  if (patch === 65535) throw Error('Select the next minor or major version explicitly.');
  return [major, minor, patch + 1].join('.');
}
