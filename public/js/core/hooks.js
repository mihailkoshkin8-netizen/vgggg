/**
 * Tiny hook registry used by OTA hotfixes.
 *
 * A module can read a replaceable implementation through hooks.get(name, fallback)
 * and a hotfix can install its own version with hooks.set(name, fn) without
 * shipping a new APK.  Kept intentionally small.
 */
const registry = new Map();

export const hooks = {
  get(name, fallback) {
    return registry.has(name) ? registry.get(name) : fallback;
  },
  set(name, fn) {
    registry.set(name, fn);
  },
  has(name) {
    return registry.has(name);
  },
  remove(name) {
    registry.delete(name);
  },
};
