export const APP_VERSION = '1.2.0';

/**
 * Адрес игрового сервера.
 *
 * - Веб на том же сервере — относительные запросы к своему origin.
 * - APK / файл / Capacitor — абсолютный адрес из js/core/runtime.js.
 * - Можно переопределить без пересборки: ?server=https://... (сохранится).
 */
const PRODUCTION_API = 'https://web-production-c589fc5d.up.railway.app';

function resolveApiBase() {
  try {
    const params = new URLSearchParams(location.search);
    const fromQuery = params.get('server');
    if (fromQuery) {
      const clean = fromQuery.replace(/\/+$/, '');
      localStorage.setItem('golda.apiBase', clean);
      return clean;
    }
    const saved = localStorage.getItem('golda.apiBase');
    if (saved) return saved.replace(/\/+$/, '');
  } catch {
    /* localStorage may be unavailable */
  }

  // runtime.js is loaded before this module; it decides web vs packaged app.
  if (typeof window !== 'undefined' && window.__GOLDA_API_BASE__ !== undefined) {
    return String(window.__GOLDA_API_BASE__ || '').replace(/\/+$/, '');
  }

  if (PRODUCTION_API) return PRODUCTION_API.replace(/\/+$/, '');

  if (location.protocol === 'file:') return 'http://localhost:3000';
  if (location.protocol === 'capacitor:' || location.protocol === 'ionic:') return 'http://localhost:3000';
  return '';
}

export const CONFIG = {
  version: APP_VERSION,
  api: {
    base: resolveApiBase(),
    timeout: 12000,
    pollMs: 2500,
    heartbeatMs: 4000,
  },
  texts: {
    title: 'Голда Ран',
    subtitle: 'Голда, ТЦК и банка кумыса',
    watermark: 'created by : WorkSaturn17940',
    promoOffline: 'Нет соединения с сервером',
  },
  economy: {
    goldBarValue: 1,
    kumysCooldown: 1800,
    kumysDuration: 300,
    baseSpeed: 0.55,
    maxSpeed: 2.2,
    slideDuration: 32,
    gravity: -0.024,
    jumpPower: 0.42,
  },
  casino: {
    minBet: 1,
    maxBet: 50,
    roulette: {
      symbols: [
        { id: 'cherry', emoji: '🍒', weight: 30 },
        { id: 'lemon', emoji: '🍋', weight: 25 },
        { id: 'bell', emoji: '🔔', weight: 18 },
        { id: 'star', emoji: '⭐', weight: 12 },
        { id: 'diamond', emoji: '💎', weight: 9 },
        { id: 'seven', emoji: '7️⃣', weight: 6 },
      ],
      winChance: 0.88,
      tripleChance: 0.2,
      twoOfKind: 2,
      threeOfKind: 3,
    },
    wheel: {
      sectors: [
        { label: '-1', mult: -3, weight: 10 },
        { label: 'x0', mult: 0, weight: 30 },
        { label: 'x1', mult: 1, weight: 15 },
        { label: 'x1.5', mult: 1.5, weight: 15 },
        { label: 'x2', mult: 2, weight: 15 },
        { label: 'x3', mult: 3, weight: 15 },
      ],
    },
  },
  // Заполняется с сервера (/api/config) при запуске.
  skins: [],
  packs: [],
  events: [],
  limits: {},
  ranks: {
    player: { label: 'Игрок', level: 0 },
    moderator: { label: 'Модератор', level: 1 },
    admin: { label: 'Админ', level: 2 },
  },
  features: {
    ota: true,
    casino: true,
    promo: true,
  },
};
