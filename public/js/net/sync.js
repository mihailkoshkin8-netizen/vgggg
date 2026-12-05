import { API, ApiError, AuthError, BanError } from './api.js';
import { state, setProfile, setEvents } from '../core/state.js';
import { CONFIG } from '../core/config.js';
import { bus } from '../core/bus.js';
import { notify } from '../ui/notifications.js';
import { isFatal } from '../ui/fatal.js';

let timer = null;
let inFlight = false;
let failures = 0;
let firstState = true;

function handleAnnouncements(list) {
  if (!Array.isArray(list) || !list.length) return;
  const maxId = Math.max(...list.map((item) => Number(item.id) || 0));
  if (firstState) {
    state.lastAnnouncementId = maxId;
    return;
  }
  const fresh = list
    .filter((item) => Number(item.id) > state.lastAnnouncementId)
    .sort((a, b) => a.id - b.id);
  for (const item of fresh) {
    notify(item.text, 'gold', 5000);
    state.lastAnnouncementId = Math.max(state.lastAnnouncementId, Number(item.id) || 0);
  }
}

export async function pollOnce() {
  if (inFlight || isFatal() || state.connection === 'banned' || state.connection === 'kicked') return;
  inFlight = true;
  try {
    const data = await API.state();
    failures = 0;
    state.online = true;
    state.connection = 'online';
    state.lastSyncAt = Date.now();
    state.serverVersion = data.serverVersion || state.serverVersion;

    if (Number(data.kickSeq) !== Number(state.kickSeq)) {
      state.kickSeq = Number(data.kickSeq) || 0;
      timer && clearInterval(timer);
      bus.emit('server:kick');
      return;
    }

    setProfile(data.profile);
    setEvents(data.events || []);
    if (Array.isArray(data.packs)) state.packs = data.packs;
    handleAnnouncements(data.announcements);
    firstState = false;
    bus.emit('sync', data);
  } catch (error) {
    if (error instanceof BanError) {
      stopSync();
      bus.emit('server:ban', { until: error.until, reason: error.reason });
      return;
    }
    if (error instanceof AuthError) {
      stopSync();
      bus.emit('server:auth-lost');
      return;
    }
    failures += 1;
    if (error instanceof ApiError && error.code === 'network') {
      state.online = false;
      state.connection = 'offline';
      if (failures >= 2) bus.emit('server:offline');
    }
    if (failures >= 2) console.warn('[sync]', error.message);
  } finally {
    inFlight = false;
  }
}

export function startSync() {
  stopSync();
  firstState = true;
  failures = 0;
  timer = setInterval(pollOnce, CONFIG.api.pollMs);
  pollOnce();
}

export function stopSync() {
  if (timer) clearInterval(timer);
  timer = null;
}

export function isSyncing() {
  return Boolean(timer);
}
