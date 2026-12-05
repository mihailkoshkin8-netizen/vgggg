import { API, ApiError } from './api.js';
import { state } from '../core/state.js';
import { CONFIG } from '../core/config.js';

let heartbeatTimer = null;
let failures = 0;
let lost = false;
let booted = false;
const handlers = { lost: null, restored: null };

function reportLost(reason) {
  if (!booted || lost) return;
  lost = true;
  state.online = false;
  state.connection = 'offline';
  try { handlers.lost?.(reason); } catch (error) { console.error(error); }
}

function reportBack() {
  if (!lost) return;
  lost = false;
  state.online = true;
  state.connection = 'online';
  try { handlers.restored?.(); } catch (error) { console.error(error); }
}

export const Connection = {
  onLost(handler) { handlers.lost = handler; },
  onRestored(handler) { handlers.restored = handler; },

  /** Called once during boot: several attempts with a short pause. */
  async boot(attempts = 3) {
    for (let attempt = 0; attempt < attempts; attempt++) {
      try {
        await API.health();
        state.online = true;
        state.connection = 'online';
        booted = true;
        failures = 0;
        this.start();
        return true;
      } catch (error) {
        state.online = false;
        if (attempt < attempts - 1) await new Promise((r) => setTimeout(r, 900));
      }
    }
    return false;
  },

  start() {
    this.stop();
    if (!booted) return;
    heartbeatTimer = setInterval(() => this.ping(), CONFIG.api.heartbeatMs);
  },

  stop() {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  },

  async ping() {
    if (!booted) return;
    if (document.hidden) return; // do not kill a paused/background tab
    try {
      await API.health();
      failures = 0;
      if (lost) reportBack();
      state.online = true;
    } catch (error) {
      failures += 1;
      if (failures >= 2) reportLost(error?.message || 'Сервер недоступен');
    }
  },

  /** Force a connection failure (e.g. navigator.onLine went false). */
  async checkNow() {
    try {
      await API.health();
      failures = 0;
      state.online = true;
      return true;
    } catch {
      failures += 1;
      if (failures >= 1) reportLost('Интернет отключён');
      return false;
    }
  },

  isLost() { return lost; },

  shutdown() {
    this.stop();
    booted = false;
    lost = false;
  },
};

window.addEventListener('offline', () => {
  state.online = false;
  if (booted) reportLost('Интернет отключён');
});

window.addEventListener('online', () => {
  // Do not auto-recover from a crash; a normal boot/retry handles it.
});

window.addEventListener('visibilitychange', () => {
  if (!document.hidden && booted && !lost) failures = 0;
});
