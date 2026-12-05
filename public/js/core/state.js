import { bus } from './bus.js';
import { randomId, safeStorageGet, safeStorageSet, safeStorageRemove } from './utils.js';

const SESSION_KEY = 'golda.session.v1';
const DEVICE_KEY = 'golda.device.v1';

function loadDeviceId() {
  let id = safeStorageGet(DEVICE_KEY);
  if (!id) {
    id = `web-${randomId(12)}`;
    safeStorageSet(DEVICE_KEY, id);
  }
  return id;
}

function loadSession() {
  let parsed = {};
  try {
    parsed = JSON.parse(safeStorageGet(SESSION_KEY) || '{}') || {};
  } catch {
    parsed = {};
  }
  return {
    token: parsed.token || '',
    hvid: parsed.hvid || '',
    kickSeq: Number(parsed.kickSeq) || 0,
  };
}

export const state = {
  ...loadSession(),
  deviceId: loadDeviceId(),
  profile: null,
  events: [],
  packs: [],
  announcements: [],
  online: false,
  serverVersion: '1.0.0',
  lastAnnouncementId: 0,
  booted: false,
  startedAt: Date.now(),
  lastSyncAt: 0,
  connection: 'boot', // boot | online | offline | banned | kicked
};

export function saveSession() {
  safeStorageSet(SESSION_KEY, JSON.stringify({
    token: state.token,
    hvid: state.hvid,
    kickSeq: state.kickSeq,
  }));
}

export function clearSession() {
  state.token = '';
  state.hvid = '';
  state.kickSeq = 0;
  safeStorageRemove(SESSION_KEY);
  bus.emit('session:cleared');
}

export function setProfile(profile) {
  if (!profile) return;
  const previous = state.profile;
  const previousHvid = state.hvid;
  const previousKick = state.kickSeq;
  state.profile = profile;
  state.hvid = profile.hvid;
  state.kickSeq = Number(profile.kickSeq) || state.kickSeq;
  if (previousHvid !== state.hvid || previousKick !== state.kickSeq) saveSession();

  const changed = !previous
    || previous.gold !== profile.gold
    || previous.best !== profile.best
    || previous.rank !== profile.rank
    || previous.skin !== profile.skin
    || (previous.skins || []).join(',') !== (profile.skins || []).join(',');
  if (changed) bus.emit('profile', profile);
  if (!previous || previous.rank !== profile.rank) bus.emit('rank', profile.rank);
}

export function getRank() {
  return state.profile?.rank || 'player';
}

export function rankLevel(rank = getRank()) {
  return { player: 0, moderator: 1, admin: 2 }[rank] ?? 0;
}

export function isStaff() {
  return rankLevel() >= 1;
}

export function isAdmin() {
  return getRank() === 'admin';
}

export function goldBalance() {
  return Math.trunc(Number(state.profile?.gold) || 0);
}

/** Active events (server timestamps are authoritative). */
export function activeEvents(now = Date.now()) {
  return state.events.filter((event) => Number(event.endsAt) > now);
}

/**
 * Game modifiers from active events. Highest gold/luck multiplier wins;
 * snow and immunity are flags.
 */
export function eventModifiers(now = Date.now()) {
  let gold = 1;
  let luck = 1;
  let snow = false;
  let immunity = false;
  for (const event of activeEvents(now)) {
    if (event.kind === 'gold') gold = Math.max(gold, Number(event.mult) || 1);
    if (event.kind === 'luck') luck = Math.max(luck, Number(event.mult) || 1);
    if (event.kind === 'snow') snow = true;
    if (event.kind === 'immunity') immunity = true;
  }
  return { gold, luck, snow, immunity };
}

export function setEvents(events) {
  const next = Array.isArray(events) ? events : [];
  const signature = (list) => list.map((e) => `${e.id}:${e.endsAt}`).join('|');
  const changed = signature(state.events) !== signature(next);
  state.events = next;
  if (changed) bus.emit('events', next);
}
