import { CONFIG } from '../core/config.js';
import { state } from '../core/state.js';
import { bus } from '../core/bus.js';
import { getClientInfo } from '../core/appinfo.js';

export class ApiError extends Error {
  constructor(status, code, message, data) {
    super(message || 'Ошибка сервера');
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data || null;
  }
}

export class BanError extends ApiError {
  constructor(data) {
    super(403, 'banned', data?.reason || 'Вы забанены', data);
    this.name = 'BanError';
    this.until = Number(data?.until) || 0;
    this.reason = data?.reason || 'без причины';
  }
}

export class AuthError extends ApiError {
  constructor(message) {
    super(401, 'unauthorized', message || 'Нужен вход в аккаунт');
    this.name = 'AuthError';
  }
}

// Время ответа сервера (мс) последнего успешного запроса: уходит на сервер как «пинг» игрока.
let lastRtt = 0;

function url(path) {
  return `${CONFIG.api.base}${path}`;
}

/** Ссылка на скачивание приложения: platform = 'android' | 'windows'. */
export function appDownloadUrl(platform) {
  return url(`/api/app/download/${encodeURIComponent(platform)}`);
}

async function request(path, { method = 'GET', body = null, auth = true, timeout = CONFIG.api.timeout } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== null) headers['Content-Type'] = 'application/json';
  if (auth && state.token) headers.Authorization = `Bearer ${state.token}`;

  // Паспорт клиента: сервер по нему отличает приложение от браузера и знает версию приложения.
  const info = getClientInfo();
  headers['X-Golda-Client'] = info.client;
  headers['X-Golda-Platform'] = info.platform;
  if (info.appVersion) headers['X-Golda-App-Version'] = info.appVersion;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const startedAt = performance.now();

  let response;
  try {
    response = await fetch(url(path), {
      method,
      headers,
      body: body === null ? undefined : JSON.stringify(body),
      signal: controller.signal,
      cache: 'no-store',
    });
  } catch (error) {
    clearTimeout(timer);
    if (error?.name === 'AbortError') throw new ApiError(0, 'timeout', 'Сервер не отвечает');
    throw new ApiError(0, 'network', 'Нет соединения с сервером');
  }
  clearTimeout(timer);
  if (response.ok) lastRtt = Math.max(1, Math.round(performance.now() - startedAt));

  let payload = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { message: text.slice(0, 200) };
    }
  }

  if (response.ok) return payload ?? {};

  const data = payload || {};
  if (response.status === 401) throw new AuthError(data.message);
  if (response.status === 403 && data.error === 'banned') throw new BanError(data);
  if (response.status === 403 && data.error === 'app_outdated') {
    bus.emit('server:app-outdated', data);
    throw new ApiError(403, 'app_outdated', data.message || 'Обновите приложение', data);
  }
  if (response.status === 403 && data.error === 'account_deleted') {
    bus.emit('server:deleted', data);
    throw new ApiError(403, 'account_deleted', data.message || 'Ваш аккаунт удалён', data);
  }
  if (response.status === 403 && data.error === 'ip_banned') {
    bus.emit('server:ipban', data);
    throw new ApiError(403, 'ip_banned', data.message || 'Ваш IP заблокирован', data);
  }
  throw new ApiError(response.status, data.error || `http_${response.status}`, data.message || 'Ошибка сервера', data);
}

export const API = {
  health: () => request('/api/health', { auth: false, timeout: 6000 }),
  config: () => request('/api/config', { auth: false }),
  authStart: (deviceId) => request('/api/auth/start', { method: 'POST', auth: false, body: { deviceId } }),
  login: (hvid, password) => request('/api/auth/login', { method: 'POST', auth: false, body: { hvid, password, deviceId: state.deviceId } }),
  setPassword: (password, oldPassword) => request('/api/auth/set-password', { method: 'POST', body: { password, oldPassword } }),
  me: () => request('/api/me'),
  state: () => request(lastRtt > 0 ? `/api/state?ping=${lastRtt}` : '/api/state'),
  runStart: () => request('/api/run/start', { method: 'POST', body: {} }),
  finishRun: (payload) => {
    // runId выдан сервером в начале забега и годится только один раз.
    const runId = state.runId || '';
    state.runId = '';
    return request('/api/run/finish', { method: 'POST', body: { ...payload, runId } });
  },
  leaderboard: (type = 'gold') => request(`/api/leaderboard?type=${encodeURIComponent(type)}`),
  music: () => request('/api/music', { auth: false }),
  buySkin: (skinId) => request('/api/shop/buy', { method: 'POST', body: { skinId } }),
  equipSkin: (skinId) => request('/api/shop/equip', { method: 'POST', body: { skinId } }),
  casino: (game, bet) => request('/api/casino/play', { method: 'POST', body: { game, bet } }),
  grantPack: (amount) => request('/api/admin/pack', { method: 'POST', body: { amount } }),
  adminEvent: (payload) => request('/api/admin/event', { method: 'POST', body: payload }),
  command: (line) => request('/api/admin/command', { method: 'POST', body: { line } }),
  adminStorage: () => request('/api/admin/storage'),
  adminServerStats: () => request('/api/admin/server-stats', { timeout: 6000 }),
  adminExportDb: () => request('/api/admin/db/export'),
  adminBackup: () => request('/api/admin/db/backup', { method: 'POST' }),
  adminPlayers: (search = '') => request(`/api/admin/players?search=${encodeURIComponent(search)}`),
  adminPlayer: (hvid) => request(`/api/admin/players/${encodeURIComponent(hvid)}`),
  adminResetPassword: (hvid) => request(`/api/admin/players/${encodeURIComponent(hvid)}/reset-password`, { method: 'POST' }),
  promo: (code) => request('/api/promo/apply', { method: 'POST', body: { code } }),
  updates: (version) => request(`/api/updates/check?version=${encodeURIComponent(version)}`, { auth: false }),

  // --- новые методы ---
  setNick: (nick) => request('/api/profile/nick', { method: 'POST', body: { nick } }),
  appDownloads: () => request('/api/app/downloads', { auth: false }),
  adminPlayerExtra: (hvid) => request(`/api/admin/players/${encodeURIComponent(hvid)}/extra`),
  bossStart: () => request('/api/boss/start', { method: 'POST', body: {} }),
  bossWin: () => request('/api/boss/win', { method: 'POST', body: {} }),
  bossMe: () => request('/api/boss/me'),
  adminSkin: (hvid, skinId, action) => request(`/api/admin/players/${encodeURIComponent(hvid)}/skins`, { method: 'POST', body: { skinId, action } }),
  adminBossKills: (hvid, kills) => request(`/api/admin/players/${encodeURIComponent(hvid)}/bosskills`, { method: 'POST', body: { kills } }),
  adminStopPlayerEvent: (hvid, eventId) => request(`/api/admin/players/${encodeURIComponent(hvid)}/events/${encodeURIComponent(eventId)}/stop`, { method: 'POST' }),
};
